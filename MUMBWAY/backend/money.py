import hashlib, hmac, json, jwt
from typing import Literal
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, ConfigDict
from .store import tx, get, put, listing, now, iso, uid, env, demo
from .security import passenger, operator, key, keys, kid
from . import rail, wallet
from .telemetry import count

router = APIRouter()


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_max_length=128)


AC = [
    [10, 35],
    [15, 50],
    [25, 70],
    [35, 95],
    [45, 100],
    [55, 105],
    [65, 115],
    [70, 120],
    [80, 125],
    [95, 140],
    [105, 145],
    [120, 160],
]


def radius():
    return max(0, int(env("GPS_RADIUS_M", "0")))


class Fare(Input):
    via: str = ""
    preference: Literal["shortest", "fewest"] = "shortest"
    product: Literal["Journey", "Monthly", "Quarterly", "Platform"] = "Journey"
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    accuracy: float | None = Field(None, ge=0)
    source: str
    destination: str
    journey_type: Literal["SINGLE", "RETURN"] = "SINGLE"
    travel_class: Literal["SECOND_CLASS", "FIRST_CLASS", "AC_LOCAL"] = "SECOND_CLASS"
    passenger_count: int = Field(1, ge=1, le=6)
    children: int = Field(0, ge=0, le=5)
    slot: int = Field(0, ge=0)


class Booking(Input):
    quote_id: str


class Order(Input):
    booking_id: str
    demo_card: Literal["4242", "5555", "6789"] | None = None
    method: Literal["Card", "UPI", "Demo", "Wallet"] = "Demo"


class Decision(Input):
    action: Literal["approve", "decline", "cancel"] | None = None
    app: Literal["Google Pay", "PhonePe", "Paytm", "Demo QR"] | None = None


class Verify(Input):
    order_ref: str


class Scenario(Input):
    scenario: Literal[
        "success", "failure", "delayed", "lost_callback", "issue_failure", "unknown"
    ]


@router.post("/fares/quote", status_code=201)
def quote(f: Fare, u=Depends(passenger)):
    if f.travel_class == "AC_LOCAL" and f.slot:
        raise HTTPException(
            422, "AC schedules are unavailable. Choose an untimed demo ticket."
        )
    platform = f.product == "Platform"
    if f.product != "Journey" and (
        f.slot
        or f.children
        or f.passenger_count != 1
        or f.journey_type != "SINGLE"
        or (platform and f.travel_class != "SECOND_CLASS")
    ):
        raise HTTPException(422, "Choose one adult and no departure for this product")
    if platform:
        if f.via:
            raise HTTPException(422, "Platform entry has no via station")
        c = rail.resolve(f.source)
        p = dict(source=c, destination=c, distance_km=0, legs=[], stops=[c], duration=0)
    else:
        p = rail.plan(f.source, f.destination, f.preference, via=f.via)
    if radius():
        if (
            None in (f.latitude, f.longitude, f.accuracy)
            or rail.km(
                rail.stations[p["source"]],
                dict(latitude=f.latitude, longitude=f.longitude),
            )
            * 1000
            + f.accuracy
            > radius()
        ):
            raise HTTPException(
                422, "Location outside the demo booking radius or too imprecise"
            )
    if (
        f.slot
        and not now() * 1000
        < f.slot
        < (now() + rail.validity[f.journey_type] * 60) * 1000
    ):
        raise HTTPException(422, "Choose a departure within ticket validity")
    check_codes = [p["source"], p["destination"]]
    if p.get("via"):
        check_codes.append(p["via"])
    if f.children >= f.passenger_count or any(
        "cabin" in (rail.stations[c]["name"] + rail.stations[c]["status"]).lower()
        for c in check_codes
    ):
        raise HTTPException(422, "Invalid booking")
    d = p["distance_km"]
    if not platform and not 0 < d <= rail.slabs[-1][0]:
        raise HTTPException(422, "Unsupported distance")
    fare = next(
        row[1 + (f.travel_class != "SECOND_CLASS")] for row in rail.slabs if d <= row[0]
    )
    if f.travel_class == "AC_LOCAL":
        fare = next((v for limit, v in AC if d <= limit), fare + rail.AC_SUPPLEMENT)
    fare = (
        10
        if platform
        else fare * {"Journey": 1, "Monthly": 20, "Quarterly": 55}[f.product]
    )
    amount = (
        fare
        * 100
        * f.passenger_count
        * (rail.return_multiplier if f.journey_type == "RETURN" else 1)
    )
    exp = now() + 300
    via_code = p.get("via") or ""
    q = {
        **f.model_dump(exclude={"latitude", "longitude", "accuracy"}),
        "route": p,
        "quote_id": uid(),
        "amount_paise": amount,
        "currency": "INR",
        "distance_km": d,
        "via": via_code,
        "via_name": rail.stations[via_code]["name"] if via_code else "",
        "rule_version": rail.rule_version
        + "-"
        + rail.version
        + ("-ac-chart2022" if f.travel_class == "AC_LOCAL" else ""),
        "demo_only": True,
        "expires_at": iso(exp),
        "exp": exp,
        "names": [rail.stations[c]["name"] for c in (p["source"], p["destination"])],
        "valid_minutes": {"Monthly": 43200, "Quarterly": 129600, "Platform": 120}.get(
            f.product, rail.validity[f.journey_type]
        ),
    }
    with tx() as db:
        return put(db, "quote", q["quote_id"], u, q)


def idem(db, k, u, token, f):
    if not token.strip() or len(token) > 128:
        raise HTTPException(422, "Invalid Idempotency-Key")
    i = hashlib.sha256((u + "/" + k + "/" + token).encode()).hexdigest()
    old = get(db, "idem", i, u, False)
    if old and old != f.model_dump():
        raise HTTPException(409, "Key used for different input")
    if not old:
        put(db, "idem", i, u, f.model_dump())
    return old


@router.post("/bookings", status_code=201)
def book(f: Booking, idempotency_key: str = Header(), u=Depends(passenger)):
    with tx() as db:
        q = get(db, "quote", f.quote_id, u)
        prior = idem(db, "book", u, idempotency_key, f)
        if prior:
            return get(db, "booking", q["booking_id"], u)
        if q["exp"] <= now() or "booking_id" in q:
            raise HTTPException(409, "Expired or used quote")
        b = uid()
        q["booking_id"] = b
        put(db, "quote", f.quote_id, u, q)
        count("bookings")
        return put(
            db,
            "booking",
            b,
            u,
            dict(
                booking_id=b,
                state="PENDING_PAYMENT",
                payment_state="CREATED",
                ticket_state="NOT_ISSUED",
                quote=q,
                booked=now() * 1000,
            ),
        )


@router.get("/bookings")
def history(page: int = 1, u=Depends(passenger)):
    with tx() as db:
        return listing(db, "booking", u, 50, max(0, page - 1) * 50)


@router.post("/payments/orders", status_code=201)
def order(f: Order, idempotency_key: str = Header(), u=Depends(passenger)):
    with tx() as db:
        b = get(db, "booking", f.booking_id, u)
        idem(db, "order", u, idempotency_key, f)
        ref = "MOCK-" + f.booking_id
        old = get(db, "payment", ref, u, False)
        if old:
            return old
        obj = dict(
            order_ref=ref,
            booking_id=f.booking_id,
            amount_paise=b["quote"]["amount_paise"],
            currency="INR",
            status="PENDING",
            method=f.method,
        )
        if f.method == "Card":
            obj["demo_card"] = f.demo_card or "4242"
        if f.method == "UPI":
            obj.update(awaiting_approval=True, expires_at=now() + 120)
            schedule(db, dict(obj, owner=u), 120)
        put(
            db,
            "ledger",
            ref,
            u,
            dict(**obj, owner=u, scenario="success", confirmed=False),
        )
        put(
            db,
            "booking",
            f.booking_id,
            u,
            dict(b, payment_state="PENDING", order_ref=ref, method=f.method),
        )
        return put(db, "payment", ref, u, obj)


@router.post("/demo/orders/{ref}/scenario", dependencies=[Depends(operator)])
def scenario(ref: str, f: Scenario):
    with tx() as db:
        l = get(db, "ledger", ref)
        if l["confirmed"]:
            raise HTTPException(409)
        put(db, "ledger", ref, l["owner"], dict(l, scenario=f.scenario))
        return put(
            db,
            "audit",
            uid(),
            l["owner"],
            dict(ref=ref, scenario=f.scenario, at=iso(now())),
        )


def schedule(db, l, delay=0):
    from opentelemetry.trace.propagation.tracecontext import (
        TraceContextTextMapPropagator,
    )

    origin = {}
    TraceContextTextMapPropagator().inject(origin)
    ref = l["order_ref"]
    u = l["owner"]
    put(
        db,
        "job",
        ref,
        u,
        dict(
            origin=origin.get("traceparent"),
            ref=ref,
            owner=u,
            due=now() + delay,
            attempts=0,
            state="WAITING",
        ),
    )


def reconcile(db, ref, u):
    p = get(db, "payment", ref, u)
    l = get(db, "ledger", ref, u)
    i = p["booking_id"]
    b = get(db, "booking", i, u)
    if b["state"] == "REFUNDED":
        return p
    if not l["confirmed"] and l["method"] == "UPI" and now() >= l.get("expires_at", 0):
        l.update(confirmed=True, status="EXPIRED", available=now())
        put(db, "ledger", ref, u, l)
    if not l["confirmed"] or b["state"] in (
        "REFUNDED",
        "COMPLETED",
        "PAYMENT_FAILED",
        "ISSUANCE_PENDING",
    ):
        return p
    if (
        any(
            l[k] != p[k]
            for k in ("amount_paise", "currency", "booking_id", "order_ref")
        )
        or p["amount_paise"] != b["quote"]["amount_paise"]
    ):
        raise HTTPException(409, "Ledger mismatch")
    if (
        l["status"] == "PENDING"
        and l["scenario"] == "delayed"
        and now() >= l["available"]
    ):
        l["status"] = "CAPTURED"
        put(db, "ledger", ref, u, l)
    state = l["status"]
    if l["method"] == "UPI" and p.get("awaiting_approval"):
        p.update(awaiting_approval=False, app=l.get("app"))
        put(db, "payment", ref, u, p)
    if state == p["status"]:
        return p
    b["payment_state"] = state
    p["status"] = state
    if state == "CAPTURED":
        if p["method"] == "Wallet":
            wallet.change(db, u, -int(p["amount_paise"]), "Payment", i)
        count("payment_success")
        b["state"] = "ISSUANCE_PENDING"
        b["receipt_id"] = ref
        put(db, "receipt", ref, u, dict(p, paid_at=iso(l["available"]), demo_only=True))
    elif state in ("CANCELLED", "EXPIRED"):
        b["state"] = state
        put(db, "job", ref, u, dict(state="DONE"))
    elif state == "FAILED":
        count("payment_failure")
        b["state"] = "PAYMENT_FAILED"
        put(db, "job", ref, u, dict(state="DONE"))
    put(db, "booking", i, u, b)
    return put(db, "payment", ref, u, p)


@router.post("/payments/orders/{ref}/confirm", status_code=202)
def confirm(ref: str, choice: Decision, u=Depends(passenger)):
    if not demo:
        raise HTTPException(403)
    with tx() as db:
        l = get(db, "ledger", ref, u)
        if l["confirmed"]:
            return get(db, "payment", ref, u)
        if l["method"] == "UPI":
            if now() >= l.get("expires_at", 0):
                return reconcile(db, ref, u)
            if not choice.action or (choice.action == "approve" and not choice.app):
                raise HTTPException(
                    422, "Select an app and explicitly approve the demo request"
                )
            l["app"] = choice.app
            if choice.action in ("decline", "cancel"):
                l.update(
                    confirmed=True,
                    available=now(),
                    status="FAILED" if choice.action == "decline" else "CANCELLED",
                )
                put(db, "ledger", ref, u, l)
                return reconcile(db, ref, u)
        s = l["scenario"]
        l.update(
            confirmed=True,
            available=now() + (5 if s == "delayed" else 0),
            status={
                "failure": "FAILED",
                "unknown": "UNKNOWN",
                "delayed": "PENDING",
            }.get(s, "CAPTURED"),
        )
        put(db, "ledger", ref, u, l)
        schedule(db, l, 3 if s == "lost_callback" else 0)
        if s == "lost_callback":
            return get(db, "payment", ref, u)
        return reconcile(db, ref, u)


@router.post("/payments/verify")
@router.post("/sync/reconcile")
def verify(f: Verify, u=Depends(passenger)):
    with tx() as db:
        return reconcile(db, f.order_ref, u)


@router.post("/payments/webhooks/mock")
async def webhook(request: Request, x_signature: str = Header()):
    raw = await request.body()
    secret = env("MOCK_PAYMENT_WEBHOOK_SECRET")
    if (
        not demo
        or not secret
        or not hmac.compare_digest(
            hmac.new(secret.encode(), raw, "sha256").hexdigest(), x_signature
        )
    ):
        raise HTTPException(403)
    try:
        event = json.loads(raw)
        eid = event["event_id"]
        ref = event["order_ref"]
        if not all(isinstance(x, str) and 0 < len(x) < 120 for x in [eid, ref]):
            raise ValueError
    except (KeyError, ValueError, TypeError):
        raise HTTPException(422)
    with tx() as db:
        l = get(db, "ledger", ref)
        u = l["owner"]
        if any(event.get(k) != l[k] for k in ["amount_paise", "currency", "status"]):
            raise HTTPException(409)
        if get(db, "event", eid, None, False):
            return {"duplicate": True}
        put(db, "event", eid, u, dict(ref=ref, at=iso(now())))
        return reconcile(db, ref, u)


def issue(db, j):
    ref = j["ref"]
    u = j["owner"]
    p = reconcile(db, ref, u)
    if p["status"] in ("REFUNDED", "FAILED", "CANCELLED", "EXPIRED"):
        return True
    if p["status"] != "CAPTURED":
        return False
    i = p["booking_id"]
    b = get(db, "booking", i, u)
    q = b["quote"]
    if get(db, "ticket", i, u, False):
        return True
    if get(db, "ledger", ref, u)["scenario"] == "issue_failure" and not j["attempts"]:
        return False
    start = now()
    end = start + 60 * q["valid_minutes"]
    data = dict(
        iss="mumbway-demo",
        sub=u,
        iat=start,
        nbf=start,
        exp=end,
        id=i,
        product=q.get("product", "Journey"),
        codes=[q["route"]["source"], q["route"]["destination"]],
        r=q["names"],
        cls=("SECOND_CLASS", "FIRST_CLASS", "AC_LOCAL").index(q["travel_class"]),
        ret=q["journey_type"] == "RETURN",
        a=q["passenger_count"] - q["children"],
        k=q["children"],
        fare=p["amount_paise"] // 100,
        booked=b["booked"],
        slot=q["slot"],
        method=p["method"],
        demo_card=p.get("demo_card"),
        upi_app=p.get("app"),
        ref=ref,
        demo_only=True,
        rule=q["rule_version"],
    )
    if q.get("via"):
        data["via"] = q["via"]
        data["via_name"] = q.get("via_name") or rail.stations.get(q["via"], {}).get(
            "name", q["via"]
        )
    if q.get("distance_km") is not None:
        data["distance_km"] = q["distance_km"]
    if q.get("route", {}).get("legs"):
        data["route_label"] = " + ".join(
            dict.fromkeys(leg["line"] for leg in q["route"]["legs"])
        ).replace("_", " ")
    signed = jwt.encode(data, key, algorithm="ES256", headers={"kid": kid})
    put(
        db,
        "ticket",
        i,
        u,
        dict(id=i, signed=signed, state="ISSUED", valid_until=iso(end), exp=end),
    )
    put(
        db,
        "booking",
        i,
        u,
        dict(b, state="COMPLETED", ticket_state="ISSUED", ticket_id=i),
    )
    count("ticket_issued")
    if j["attempts"]:
        count("ticket_recovery")
    return True


def tick():
    with tx() as db:
        jobs = [
            j
            for j in listing(db, "job", limit=None)
            if j["state"] == "WAITING" and j["due"] <= now()
        ][:20]
        for j in jobs:
            j.update(state="WAITING", due=now() + 30, lease=uid())
            put(db, "job", j["ref"], j["owner"], j)
    for j in jobs:
        from .telemetry import tracer
        from opentelemetry import trace
        from opentelemetry.trace.propagation.tracecontext import (
            TraceContextTextMapPropagator,
        )

        parent = TraceContextTextMapPropagator().extract(
            {"traceparent": j.get("origin") or ""}
        )
        ctx = trace.get_current_span(parent).get_span_context()
        links = [trace.Link(ctx)] if ctx.is_valid else []
        with tracer.start_as_current_span(
            "issue ticket", links=links, record_exception=False
        ), tx() as db:
            ref = j["ref"]
            u = j["owner"]
            if get(db, "job", ref, u).get("lease") != j["lease"]:
                continue
            mark = len(db.info["mw_events"])
            try:
                with db.begin_nested():
                    done = issue(db, j)
            except Exception as exc:
                del db.info["mw_events"][mark:]
                j["error"] = type(exc).__name__
                done = False
            if done:
                j["state"] = "DONE"
            else:
                count("recovery_retry")
                j["attempts"] += 1
                j["due"] = now() + min(60, 2 ** j["attempts"])
                if j["attempts"] >= 8:
                    j["state"] = "MANUAL_REVIEW"
            put(db, "job", ref, u, j)


@router.get("/bookings/{i}/status")
def status(i: str, u=Depends(passenger)):
    with tx() as db:
        b = get(db, "booking", i, u)
        j = get(db, "job", b.get("order_ref", ""), u, False) or {}
        t = get(db, "ticket", i, u, False)
        if t and t["exp"] <= now():
            b["ticket_state"] = "EXPIRED"
        return dict(
            b,
            booking_state=b["state"],
            recovery=j.get("state"),
            attempts=j.get("attempts", 0),
        )


@router.get("/payments/{i}")
def payment(i: str, u=Depends(passenger)):
    with tx() as db:
        return get(db, "payment", i, u)


@router.get("/receipts/{i}")
def receipt(i: str, u=Depends(passenger)):
    with tx() as db:
        return get(db, "receipt", i, u)


@router.get("/tickets/keys")
def public():
    return {"keys": keys}


@router.get("/tickets")
def tickets(page: int = 1, u=Depends(passenger)):
    with tx() as db:
        return listing(db, "ticket", u, 50, max(0, page - 1) * 50)


@router.get("/tickets/{i}")
def ticket(i: str, u=Depends(passenger)):
    with tx() as db:
        return get(db, "ticket", i, u)


@router.post("/bookings/{i}/refund")
def refund(i: str, u=Depends(passenger)):
    with tx() as db:
        b = get(db, "booking", i, u)
        old = get(db, "refund", i, u, False)
        if old:
            return old
        if b["state"] != "COMPLETED":
            raise HTTPException(409, "Only issued demo tickets can be refunded")
        t = get(db, "ticket", i, u)
        if t["exp"] <= now():
            raise HTTPException(409, "Ticket expired")
        ref = b["order_ref"]
        for kind in ("payment", "ledger", "receipt"):
            row = get(db, kind, ref, u)
            if row["status"] != "CAPTURED":
                raise HTTPException(409, "Payment is not captured")
            put(db, kind, ref, u, dict(row, status="REFUNDED"))
        if row.get("method") == "Wallet":
            wallet.change(db, u, int(row["amount_paise"]), "Refund", i)
        put(db, "ticket", i, u, dict(t, state="REFUNDED"))
        put(
            db,
            "booking",
            i,
            u,
            dict(
                b, state="REFUNDED", payment_state="REFUNDED", ticket_state="REFUNDED"
            ),
        )
        return put(
            db,
            "refund",
            i,
            u,
            dict(id=i, amount_paise=row["amount_paise"], at=iso(now()), demo_only=True),
        )
