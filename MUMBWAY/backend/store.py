from contextlib import contextmanager
from datetime import datetime, timezone
import os, time, uuid
from pathlib import Path
from dotenv import load_dotenv
import sqlalchemy as sa
from fastapi import HTTPException

load_dotenv()
env = os.getenv
demo = env("DEMO_MODE", "true").lower() == "true"
local = env("APP_ENV", "development") == "development"
home = Path(env("STATE_DIR", ".state"))
home.mkdir(exist_ok=True, parents=True)
url = (env("DATABASE_URL") or "sqlite:///" + str(home / "demo.db")).replace(
    "postgresql://", "postgresql+psycopg://", 1
)
pg = url.startswith("postgresql")
if not local and (
    not pg or not env("SUPABASE_URL") or not env("TICKET_SIGNING_PRIVATE_KEY")
):
    raise RuntimeError("Hosted mode requires PostgreSQL, Supabase and signing key")
engine = sa.create_engine(
    url,
    pool_pre_ping=True,
    **(
        {"pool_size": 4, "max_overflow": 2} if pg else {"connect_args": {"timeout": 20}}
    ),
)
meta = sa.MetaData()
# Each aggregate has its own namespace. Deterministic keys enforce one ticket/job/order per booking.
records = sa.Table(
    "mw_records",
    meta,
    sa.Column("kind", sa.String(48), primary_key=True),
    sa.Column("id", sa.String(180), primary_key=True),
    sa.Column("owner", sa.String(128), nullable=False),
    sa.Column("body", sa.JSON, nullable=False),
    sa.Column("changed", sa.BigInteger, nullable=False),
)
sa.Index("mw_owner", records.c.owner, records.c.kind, records.c.changed)


def uid():
    return uuid.uuid4().hex


def now():
    return int(time.time())


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()


@contextmanager
def tx():
    from .telemetry import transaction, count

    started = time.monotonic()
    try:
        from .telemetry import tracer
        from opentelemetry import trace
        from contextlib import nullcontext

        active = trace.get_current_span().get_span_context().is_valid
        span = (
            tracer.start_as_current_span(
                "database transaction",
                kind=trace.SpanKind.CLIENT,
                attributes={"db.system": engine.dialect.name},
                record_exception=False,
            )
            if active
            else nullcontext()
        )
        events = []
        with span, engine.begin() as db:
            # Short serialized transactions for the demo. No provider calls inside this lock.
            db.exec_driver_sql(
                "SELECT pg_advisory_xact_lock(7081831)" if pg else "BEGIN IMMEDIATE"
            )
            db.info["mw_events"] = events
            try:
                yield db
            finally:
                db.info.pop("mw_events", None)
        if events:
            from .commerce import transaction_event

            for event in events:
                try:
                    transaction_event(*event)
                except Exception:
                    # A telemetry failure cannot change the committed result.
                    pass
    except sa.exc.SQLAlchemyError:
        count("database_errors")
        raise
    finally:
        transaction.record(time.monotonic() - started)


def get(db, k, i, u=None, required=True):
    q = sa.select(records.c.body).where(records.c.kind == k, records.c.id == i)
    if u is not None:
        q = q.where(records.c.owner == u)
    v = db.scalar(q)
    if required and v is None:
        raise HTTPException(404, "Record not found")
    return v


def put(db, k, i, u, val):
    data = dict(owner=u, body=val, changed=time.time_ns())
    if not db.execute(
        records.update()
        .where(records.c.kind == k, records.c.id == i, records.c.owner == u)
        .values(**data)
    ).rowcount:
        db.execute(records.insert().values(kind=k, id=i, **data))
    if k == "booking" and "mw_events" in db.info:
        quote = val.get("quote", {})
        db.info["mw_events"].append(
            (
                i,
                val.get("state"),
                quote.get("product", "Journey"),
                quote.get("amount_paise", 0),
                val.get("method"),
            )
        )
    return val


def listing(db, k, u=None, limit=100, offset=0, since=0):
    q = sa.select(records.c.body).where(records.c.kind == k, records.c.changed > since)
    if u is not None:
        q = q.where(records.c.owner == u)
    return list(
        db.scalars(q.order_by(records.c.changed.desc()).limit(limit).offset(offset))
    )
