"""Single read-only snapshot per Prometheus scrape. No email or idempotency data exported."""

import os
from fastapi import FastAPI, Response
from prometheus_client import (
    CollectorRegistry,
    Gauge,
    generate_latest,
    CONTENT_TYPE_LATEST,
)
from sqlalchemy import create_engine, text

app = FastAPI()
db = create_engine(os.environ["OBSERVER_URL"], pool_pre_ping=True)
lines = {1: "Western", 2: "Central", 3: "Harbour"}
states = ["HELD", "CONFIRMED", "EXPIRED", "CANCELLED"]


@app.get("/metrics")
def snapshot():
    reg = CollectorRegistry()
    bookings = Gauge(
        "rail_bookings", "Current bookings", ["corridor", "state"], registry=reg
    )
    risk = Gauge(
        "rail_risk_inr", "Settled amount without ticket", ["corridor"], registry=reg
    )
    limbo = Gauge(
        "rail_limbo", "Settled payments without ticket", ["corridor"], registry=reg
    )
    sales = Gauge(
        "rail_revenue_inr", "Confirmed corridor fare", ["product"], registry=reg
    )
    sales.labels("Corridor")
    for line in [*lines.values(), "Other"]:
        risk.labels(line)
        limbo.labels(line)
        for state in states:
            bookings.labels(line, state)
    with db.connect() as conn:
        sources = Gauge(
            "rail_sales_inr", "Net confirmed sales by source", ["origin"], registry=reg
        )
        for source in ("user", "simulator"):
            sources.labels(source)
        # Only successful idempotency records classify a settled booking.
        # DISTINCT prevents duplicate payment retries from multiplying the amount.
        for source, amount in conn.execute(text("""
            SELECT source_name, SUM(amount) FROM (
                SELECT IF(sim.booking_id IS NULL, 'user', 'simulator') AS source_name, p.amount
                FROM payment_db.payments p
                JOIN booking_db.bookings b ON b.id=p.booking_id
                LEFT JOIN (
                    SELECT DISTINCT k.booking_id
                    FROM booking_db.idempotency_keys k
                    JOIN booking_db.bookings legacy ON legacy.id=k.booking_id
                    WHERE k.response_code=200 AND (
                        k.idem_key LIKE 'sim-%'
                        OR k.idem_key REGEXP '^(rush|dup-key|expired-pay|limbo-pay)-[a-f0-9]{8}-[0-9]+(-alt)?$'
                        OR k.idem_key REGEXP '^(pay-[a-f0-9]{6}-[0-9]+|idem-[a-f0-9]{6}(-d[0-9]+)?)$'
                        OR (k.idem_key REGEXP '^[a-f0-9]{32}$'
                            AND legacy.customer_email=CONCAT(k.idem_key,'@example.invalid'))
                    )
                ) sim ON sim.booking_id=b.id
                WHERE p.status='CONFIRMED' AND b.status='CONFIRMED'
            ) classified GROUP BY source_name""")):
            sources.labels(source).inc(float(amount))
            sales.labels("Corridor").inc(float(amount))
        for eid, state, n in conn.execute(text("""
            SELECT event_id, CASE WHEN status='HELD' AND hold_expires_at<UTC_TIMESTAMP()
              AND pay_lock IS NULL THEN 'EXPIRED' ELSE status END AS effective, COUNT(*)
            FROM booking_db.bookings GROUP BY event_id,effective""")):
            if state in states:
                bookings.labels(lines.get(eid, "Other"), state).inc(n)
        for eid, n, amount in conn.execute(text("""
            SELECT b.event_id,COUNT(*),SUM(p.amount)
            FROM payment_db.payments p JOIN booking_db.bookings b ON b.id=p.booking_id
            WHERE p.status='CONFIRMED' AND b.status<>'CONFIRMED'
              AND (b.pay_lock IS NULL OR b.pay_locked_at < UTC_TIMESTAMP()-INTERVAL 10 SECOND)
            GROUP BY b.event_id""")):
            line = lines.get(eid, "Other")
            risk.labels(line).inc(float(amount))
            limbo.labels(line).inc(n)
    return Response(generate_latest(reg), headers={"Content-Type": CONTENT_TYPE_LATEST})


# Local-only Grafana receiver. Keep a bounded operational history, without raw payloads.
from collections import deque
import time

history = deque(maxlen=50)


@app.post("/alerts")
def receive(payload: dict):
    for alert in payload.get("alerts", []):
        item = {
            "at": int(time.time()),
            "state": alert.get("status"),
            "name": alert.get("labels", {}).get("alertname"),
            "summary": alert.get("annotations", {}).get("summary"),
        }
        history.appendleft(item)
        print(item, flush=True)
    return {"received": True}


@app.get("/alerts")
def recent():
    return list(history)
