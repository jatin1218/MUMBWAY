"""Read-only app-wide aggregates. Never export passenger IDs, station searches or prompts."""

import time
import sqlalchemy as sa
from .store import records, engine
from .telemetry import meter, logger

totals = meter.create_gauge("mumbway_records")
healthy = meter.create_gauge("mumbway_snapshot_ok")
heartbeat = meter.create_gauge("mumbway_heartbeat_seconds")


def snapshot():
    c = records.c
    state = c.body["state"].as_string()
    payment = c.body["status"].as_string()
    attempts = c.body["attempts"].as_integer()

    def tally(condition):
        return sa.func.count(sa.case((condition, 1)))

    paid = records.alias("paid").c
    q = sa.select(
        tally(c.kind == "booking").label("bookings"),
        tally(c.kind == "ticket").label("tickets"),
        tally((c.kind == "payment") & (payment == "CAPTURED")).label("captured"),
        tally((c.kind == "payment") & (payment == "FAILED")).label("failed"),
        tally(
            (c.kind == "payment") & (payment.in_(["PENDING", "UNKNOWN", "CREATED"]))
        ).label("unresolved"),
        tally((c.kind == "booking") & (state == "ISSUANCE_PENDING")).label(
            "awaiting_ticket"
        ),
        tally((c.kind == "job") & (state == "MANUAL_REVIEW")).label("review"),
        tally((c.kind == "job") & (state == "WAITING") & (attempts > 0)).label(
            "retrying"
        ),
        tally(
            (c.kind == "job")
            & (state == "DONE")
            & (attempts > 0)
            & c.id.in_(
                sa.select(paid.id).where(
                    paid.kind == "payment",
                    paid.body["status"].as_string() == "CAPTURED",
                )
            )
        ).label("recovered"),
    ).where(c.kind.in_(["booking", "payment", "ticket", "job"]))
    with engine.connect() as db:
        return dict(db.execute(q).mappings().one())


def run(stop):
    while not stop.is_set():
        heartbeat.set(time.time())
        try:
            data = snapshot()
            for kind, value in data.items():
                totals.set(value, {"kind": kind})
            healthy.set(1)
        except Exception as exc:
            healthy.set(0)
            logger.warning(
                '{"event":"snapshot_failed","reason":"%s"}', type(exc).__name__
            )
        stop.wait(15)
