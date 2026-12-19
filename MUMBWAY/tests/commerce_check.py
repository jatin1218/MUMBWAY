"""Run in a separate Python process from MUMBWAY with python tests/commerce_check.py."""

import json, os, tempfile, threading, uuid, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from prometheus_client.openmetrics.parser import text_string_to_metric_families
from opentelemetry.proto.collector.logs.v1.logs_service_pb2 import (
    ExportLogsServiceRequest,
)
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
)

data = {}


class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        data.setdefault(self.path, []).append(
            self.rfile.read(int(self.headers["Content-Length"]))
        )
        self.send_response(200)
        self.end_headers()


server = ThreadingHTTPServer(("127.0.0.1", 0), Receiver)
threading.Thread(target=server.serve_forever, daemon=True).start()
tmp = tempfile.TemporaryDirectory()
os.environ.update(
    STATE_DIR=tmp.name,
    DATABASE_URL="",
    SUPABASE_URL="",
    APP_ENV="development",
    EMBED_WORKER="false",
    DEMO_MODE="true",
    NO_PROXY="localhost,127.0.0.1",
    no_proxy="localhost,127.0.0.1",
    OTEL_EXPORTER_OTLP_ENDPOINT=f"http://127.0.0.1:{server.server_port}",
    OTEL_TRACES_SAMPLER="always_on",
)
from fastapi.testclient import TestClient
from backend.main import app
from backend.money import tick
from backend import telemetry


def metrics(c):
    return [
        s
        for f in text_string_to_metric_families(c.get("/metrics").text)
        for s in f.samples
    ]


def total(c, name, **labels):
    return sum(
        s.value
        for s in metrics(c)
        if s.name == name and s.labels.items() >= labels.items()
    )


with TestClient(app) as c:

    def post(path, body):
        r = c.post("/api/v1/" + path, json=body)
        r.raise_for_status()
        return r.json()

    token = post("auth/guest", {})["token"]
    c.headers["Authorization"] = "Bearer " + token

    def buy(method, decision):
        c.headers["Idempotency-Key"] = uuid.uuid4().hex
        q = post(
            "fares/quote", dict(source="VR", destination="NSP", journey_type="RETURN")
        )
        assert q["amount_paise"] == 1000
        b = post("bookings", dict(quote_id=q["quote_id"]))["booking_id"]
        ref = post("payments/orders", dict(booking_id=b, method=method))["order_ref"]
        for _ in range(2):
            post("payments/orders/" + ref + "/confirm", decision)
        return b

    one = buy("Card", {})
    assert total(c, "rail_risk_inr") == 10 and total(c, "rail_revenue_inr") == 0
    tick()
    two = buy("UPI", dict(action="approve", app="PhonePe"))
    tick()
    buy("UPI", dict(action="decline"))
    assert total(c, "mw_bookings", state="PAYMENT_FAILED") == 1
    assert total(c, "rail_revenue_inr") == 20 and total(c, "rail_risk_inr") == 0
    assert total(c, "mw_issued_by_fare", fare="10") == 2
    assert total(c, "mw_payments", method="UPI", state="COMPLETED") == 1
    assert total(c, "mw_payments", method="Card", state="COMPLETED") == 1
    print(
        "PASS two INR 10 tickets, INR 20 net, zero risk, one declined UPI, repeated confirmations"
    )
    telemetry.logs.force_flush()
    telemetry.provider.force_flush()
    logs = [
        r
        for buf in data["/v1/logs"]
        for a in ExportLogsServiceRequest.FromString(buf).resource_logs
        for s in a.scope_logs
        for r in s.log_records
    ]
    spans = [
        r
        for buf in data["/v1/traces"]
        for a in ExportTraceServiceRequest.FromString(buf).resource_spans
        for s in a.scope_spans
        for r in s.spans
    ]
    assert all(token.encode() not in x for group in data.values() for x in group)
    assert any(s.name == "issue ticket" and s.links for s in spans)
    assert any(
        one in r.body.string_value
        and "COMPLETED" in r.body.string_value
        and r.trace_id.hex() == json.loads(r.body.string_value)["trace_id"]
        and any(s.trace_id == r.trace_id for s in spans)
        for r in logs
    )
    print(
        "PASS OTLP transaction log matches trace, worker link present, bearer token excluded"
    )
with TestClient(app) as c:
    assert total(c, "rail_revenue_inr") == 20
    c.headers["Authorization"] = "Bearer " + token
    post("bookings/" + one + "/refund", {})
    assert total(c, "rail_revenue_inr") == 10 and total(c, "mw_refunded_inr") == 10
    print("PASS persisted totals after app reopen, refund deducted once")
telemetry.logs.shutdown()
telemetry.provider.shutdown()
from opentelemetry import metrics as otelmetrics

otelmetrics.get_meter_provider().shutdown()
server.shutdown()
