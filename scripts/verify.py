"""Local integration proof. Uses synthetic bookings, never prints the test email."""

import argparse, json, time, uuid, datetime, random
import httpx

parser = argparse.ArgumentParser()
parser.add_argument(
    "--chaos",
    action="store_true",
    help="Also trigger one delayed approval and a 503 burst. Use an isolated demo.",
)
args = parser.parse_args()
client = httpx.Client(timeout=20, trust_env=False)
tag = "sim-"+uuid.uuid4().hex
email = tag + "@example.invalid"


def get(port, path, **params):
    r = client.get(f"http://127.0.0.1:{port}" + path, params=params)
    r.raise_for_status()
    return r.json()


def post(port, path, body=None, **h):
    return client.post(f"http://127.0.0.1:{port}" + path, json=body, headers=h)


def metric(expr):
    return float(
        get(9090, "/api/v1/query", query=expr)["data"]["result"][0]["value"][1]
    )


def logquery(q):
    return get(3100, "/loki/api/v1/query_range", query=q, limit=500)["data"]["result"]


def wait(fn, timeout=40):
    deadline = time.monotonic() + timeout
    while True:
        try:
            result = fn()
            if result:
                return result
        except (httpx.HTTPError, IndexError, KeyError):
            pass
        if time.monotonic() > deadline:
            raise TimeoutError(fn)
        time.sleep(1)


def create(n=1):
    slots = [
        s["seatNo"]
        for s in get(8002, "/api/v1/events/2/seats")
        if s["status"] == "AVAILABLE"
    ]
    r = post(
        8001,
        "/api/v1/bookings",
        dict(eventId=2, seats=random.sample(slots, n), customerEmail=email),
    )
    r.raise_for_status()
    return r.json(), r.headers["x-trace-id"]


def pay(b, key):
    return post(
        8001, "/api/v1/bookings/" + b["bookingId"] + "/pay", **{"Idempotency-Key": key}
    )


def mode(m):
    post(8005, "/admin/mode", {"mode": m}).raise_for_status()


def trace(t):
    return get(3200, "/api/traces/" + t)


def check(t):
    tr = trace(t)
    text = json.dumps(tr)
    assert email not in text and "customerEmail" not in text
    return all(
        name in text
        for name in (
            "booking-service",
            "seat-service",
            "payment-service",
            "notification-service",
            "mock-gateway",
            "mysql",
        )
    )


assert get(8005, "/health")["mode"] == "ok", "Set the simulator to ok first"
for port in range(8001, 8006):
    get(port, "/health")
wait(lambda: metric('sum(up{job="ticketing"})') == 5)
wait(lambda: metric('up{job="risk"}') == 1)
b, hold = create()
r = pay(b, tag)
assert r.status_code == 200, r.status_code
t = r.headers["x-trace-id"]
print("Confirmed", b["bookingId"], "trace", t, flush=True)
wait(lambda: check(t))
assert r.headers["x-correlation-id"] in json.dumps(trace(t))
q = '{service_name=~".+-service|mock-gateway"}'
wait(lambda: len(logquery(q + ' |= "' + t + '"')) >= 5)
assert not logquery(q + ' |= "' + email + '"')
assert not logquery(q + ' |= `"route":"/health","status":200`')
wait(lambda: metric("sum(otelcol_processor_filter_spans_filtered)") > 0)
wait(lambda: metric("sum(otelcol_processor_filter_logs_filtered)") > 0)


def exemplar():
    result = get(
        9090,
        "/api/v1/query_exemplars",
        query='rail_requests_total{service="booking-service",status="200"}',
    )["data"]
    return any(
        x["labels"].get("trace_id") == t
        for series in result
        for x in series["exemplars"]
    )


wait(exemplar)
assert pay(b, tag).headers.get("Idempotent-Replayed") == "true"
assert pay(b, tag + "2").status_code == 409
assert pay({"bookingId": str(uuid.uuid4())}, tag).status_code == 422

for name in get(9090, "/api/v1/labels")["data"]:
    assert name.lower() not in (
        "bookingid",
        "booking_id",
        "seat_no",
        "customeremail",
        "customer_email",
        "idem_key",
        "trace_id",
    )
for uid in ("rail-red", "mumbai-sre"):
    for panel in get(3000, "/api/dashboards/uid/" + uid)["dashboard"]["panels"]:
        for target in panel["targets"]:
            expr = target["expr"]
            if panel["type"] == "logs":
                logquery(expr)
            else:
                get(9090, "/api/v1/query", query=expr)
rules = get(3000, "/api/prometheus/grafana/api/v1/rules")["data"]["groups"]
assert sum(len(g["rules"]) for g in rules) >= 3
print(
    "PASS five services, MySQL, replay, 409, 422, Loki, PII canary, probes, labels, exemplar, dashboards and rules",
    flush=True,
)
if args.chaos:
    before = metric("sum(rail_risk_inr)")
    try:
        mode("down")
        for i in range(12):
            assert (
                post(
                    8005, "/charge", dict(bookingId=str(uuid.uuid4()), amount=35)
                ).status_code
                == 503
            )
        mode("limbo")
        create(5)
        create(4)
        b, origin = create()
        until = datetime.datetime.fromisoformat(
            b["holdExpiresAt"].replace("Z", "+00:00")
        ).timestamp()
        time.sleep(max(0, until - time.time() - 1.7))
        r = pay(b, tag + "delay")
        assert r.status_code == 409, r.status_code
        tid = r.headers["x-trace-id"]
    finally:
        mode("ok")
    print("Limbo", b["bookingId"], "origin", origin, "pay", tid, flush=True)
    wait(lambda: logquery(q + ' |= "' + tid + '" |= "REFUND_REQUIRED"'))
    wait(lambda: "REFUND_REQUIRED" in json.dumps(trace(tid)))
    wait(lambda: metric("sum(rail_risk_inr)") >= before + b["amount"])
    import base64

    def linked():
        rows = logquery(
            '{service_name="seat-service"} |= "HOLD_EXPIRED" |= "'
            + b["bookingId"]
            + '"'
        )
        sweep = json.loads(rows[0]["values"][0][1])["trace_id"]
        spans = [
            s
            for batch in trace(sweep)["batches"]
            for scope in batch["scopeSpans"]
            for s in scope["spans"]
        ]
        if any(
            base64.b64decode(link["traceId"]).hex() == origin
            for s in spans
            for link in s.get("links", [])
        ):
            return sweep

    print("PASS expiry link", wait(linked), "INR at risk", metric("sum(rail_risk_inr)"))
