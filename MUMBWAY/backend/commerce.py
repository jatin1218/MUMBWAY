"""Current booking facts. Only bounded categories leave the database as labels."""

import json, re
import sqlalchemy as sa
from fastapi import Response
from prometheus_client import CollectorRegistry, Gauge, Counter, Histogram
from prometheus_client.openmetrics.exposition import (
    generate_latest,
    CONTENT_TYPE_LATEST,
)
from opentelemetry import trace
from .store import records, engine, now, env
from .telemetry import logger

registry = CollectorRegistry()
requests = Counter(
    "rail_requests", "HTTP requests", ["route", "status"], registry=registry
)
latency = Histogram(
    "rail_latency_seconds", "HTTP duration", ["route"], registry=registry
)
products = ("Journey", "Monthly", "Quarterly", "Platform")
methods = ("UPI", "Card", "Demo", "Wallet")
states = (
    "COMPLETED",
    "ISSUANCE_PENDING",
    "PENDING_PAYMENT",
    "PAYMENT_FAILED",
    "CANCELLED",
    "EXPIRED",
    "REFUNDED",
)
bands = ("5", "10", "35", "500", "Other")


def request(route, status, elapsed):
    ctx = trace.get_current_span().get_span_context()
    ex = (
        {"trace_id": format(ctx.trace_id, "032x")}
        if ctx.is_valid and ctx.trace_flags.sampled
        else None
    )
    requests.labels(route, status).inc(exemplar=ex)
    latency.labels(route).observe(elapsed, exemplar=ex)


def transaction_event(bid, state, product, paise, method):
    if not re.fullmatch("[a-f0-9]{32}", bid):
        return
    fields = dict(
        bookingId=bid,
        state=state if state in states else "Other",
        product=product if product in products else "Other",
        inr=int(paise) / 100,
        method=method if method in methods else "Unknown",
    )
    span = trace.get_current_span()
    span.set_attributes(fields)
    span.add_event("booking_state", fields)
    logger.info(
        json.dumps(dict(event="booking_state", **fields), separators=(",", ":"))
    )


def google_limit():
    try:
        return min(80, max(0, int(env("GOOGLE_ROUTES_DAILY_LIMIT") or 80)))
    except ValueError:
        return 0


def metrics():
    reg = CollectorRegistry()

    def gauge(name, labels):
        return Gauge(
            name, "Current records from the Mumbway store", labels, registry=reg
        )

    counts = gauge("mw_bookings", ["product", "state"])
    sales = gauge("rail_revenue_inr", ["product"])
    by_method = gauge("mw_payments", ["method", "state"])
    fares = gauge("mw_issued_by_fare", ["fare"])
    origin = gauge("rail_sales_inr", ["origin"]).labels("user")
    refunds = gauge("mw_refunded_inr", ["product"])
    risk = gauge("rail_risk_inr", ["corridor"])
    unresolved = gauge("rail_limbo", ["corridor"])
    for product in products:
        sales.labels(product)
        refunds.labels(product)
        risk.labels(product)
        unresolved.labels(product)
        for state in states:
            counts.labels(product, state)
    for band in bands:
        fares.labels(band)
    b, p = records.alias("b"), records.alias("p")
    q = b.c.body["quote"]
    keys = [
        q["product"].as_string(),
        b.c.body["state"].as_string(),
        q["amount_paise"].as_integer(),
        p.c.body["method"].as_string(),
    ]
    stmt = (
        sa.select(*keys, sa.func.count())
        .select_from(
            b.outerjoin(
                p,
                sa.and_(
                    p.c.kind == "payment",
                    p.c.id == b.c.body["order_ref"].as_string(),
                    p.c.owner == b.c.owner,
                ),
            )
        )
        .where(b.c.kind == "booking")
        .group_by(*keys)
    )
    with engine.connect() as db:
        budget = gauge("mw_google_daily_requests", ["type"])
        budget.labels("limit").set(google_limit())
        used = db.execute(
            sa.select(records.c.body).where(
                records.c.kind == "quota",
                records.c.id == "google-global:" + str(now() // 86400),
                records.c.owner == "service",
            )
        ).scalar()
        budget.labels("used").set(used or 0)
        for product, state, amount, method, n in db.execute(stmt):
            product = product or "Journey"
            if product not in products:
                product = "Other"
            if state not in states:
                state = "Other"
            total = n * int(amount) / 100
            counts.labels(product, state).inc(n)
            if method:
                by_method.labels(method if method in methods else "Other", state).inc(n)
            if state == "COMPLETED":
                sales.labels(product).inc(total)
                origin.inc(total)
                band = {500: "5", 1000: "10", 3500: "35", 50000: "500"}.get(
                    amount, "Other"
                )
                fares.labels(band).inc(n)
            elif state == "REFUNDED":
                refunds.labels(product).inc(total)
            elif state == "ISSUANCE_PENDING":
                risk.labels(product).inc(total)
                unresolved.labels(product).inc(n)
    return Response(
        generate_latest(registry).removesuffix(b"# EOF\n") + generate_latest(reg),
        headers={"Content-Type": CONTENT_TYPE_LATEST},
    )
