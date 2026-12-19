"""Explicit telemetry allowlist. Never export bodies, SQL text, paths, baggage or exceptions."""

import json, logging, os, re, time, uuid
from contextvars import ContextVar
from contextlib import contextmanager

from fastapi import Response
from opentelemetry import trace
from opentelemetry.trace import SpanKind, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.sampling import ALWAYS_ON
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.exporter.otlp.proto.http._log_exporter import OTLPLogExporter
from prometheus_client import Counter, Histogram, CollectorRegistry
from prometheus_client.openmetrics.exposition import (
    generate_latest,
    CONTENT_TYPE_LATEST,
)
from sqlalchemy import event
from sqlalchemy.engine import Engine
from starlette.datastructures import Headers, MutableHeaders

registry = CollectorRegistry()
requests = Counter(
    "rail_requests", "HTTP responses", ["route", "status"], registry=registry
)
latency = Histogram(
    "rail_latency_seconds",
    "HTTP duration",
    ["route"],
    registry=registry,
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 8, 12, 20),
)
events = Counter("rail_events", "Business events", ["event"], registry=registry)
gateway = Counter(
    "rail_gateway", "Charge SLO (2 seconds)", ["result"], registry=registry
)
cid = ContextVar("cid", default="-")
w3c = TraceContextTextMapPropagator()
tracer = trace.get_tracer("rail")
logger = logging.getLogger("rail.safe")
logger.propagate = False
logger.setLevel(logging.INFO)
logger.addHandler(logging.NullHandler())


def exemplar():
    ctx = trace.get_current_span().get_span_context()
    return (
        {"trace_id": format(ctx.trace_id, "032x")}
        if ctx.is_valid and ctx.trace_flags.sampled
        else None
    )


def emit(name, booking=None, amount=None, count=1, **fields):
    span = trace.get_current_span()
    if booking and re.fullmatch(r"[0-9a-fA-F-]{36}", str(booking)):
        fields["bookingId"] = str(booking)
    if amount is not None:
        fields["inr"] = float(amount)
    if name != "http":
        events.labels(name).inc(count, exemplar=exemplar())
        span.add_event(name, fields)
        if name != "REJECTED":
            span.set_attribute("rail.event", name)
        if name in ("REFUND_REQUIRED", "PENDING_CONFIRMATION", "GATEWAY_FAILURE"):
            span.set_status(StatusCode.ERROR)
    for key, value in fields.items():
        span.set_attribute(key, value)
    record = dict(event=name, correlationId=cid.get(), **fields, **(exemplar() or {}))
    logger.info(
        json.dumps(record, separators=(",", ":")),
        extra={
            "rail.probe": fields.get("route") == "/health"
            and fields.get("status") == 200
        },
    )


@contextmanager
def operation(name, **kwargs):
    with tracer.start_as_current_span(
        name, record_exception=False, set_status_on_exception=False, **kwargs
    ) as s:
        try:
            yield s
        except Exception as exc:
            s.set_status(StatusCode.ERROR)
            s.set_attribute("error.type", type(exc).__name__)
            raise


def post(send, peer, url, **kwargs):
    with operation(
        "POST " + peer, kind=SpanKind.CLIENT, attributes={"peer.service": peer}
    ) as s:
        w3c.inject(kwargs["headers"])
        response = send(url, **kwargs)
        s.set_attribute("http.response.status_code", response.status_code)
        if response.status_code >= 400:
            s.set_status(StatusCode.ERROR)
        return response


class Observe:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] == "/metrics":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        value = headers.get("x-correlation-id", "")
        token = cid.set(
            value
            if re.fullmatch(r"[a-zA-Z0-9_.:-]{1,96}", value)
            else str(uuid.uuid4())
        )
        MutableHeaders(scope=scope)["x-correlation-id"] = cid.get()
        status = 500
        started = time.monotonic()
        try:
            with operation(
                "HTTP",
                kind=SpanKind.SERVER,
                context=w3c.extract({"traceparent": headers.get("traceparent", "")}),
            ) as span:

                async def capture(message):
                    nonlocal status
                    if message["type"] == "http.response.start":
                        status = message["status"]
                        out = MutableHeaders(scope=message)
                        out["X-Trace-Id"] = format(
                            span.get_span_context().trace_id, "032x"
                        )
                        out.setdefault("X-Correlation-Id", cid.get())
                        if out.get("Idempotent-Replayed") == "true":
                            emit("REPLAY")
                    await send(message)

                try:
                    await self.app(scope, receive, capture)
                finally:
                    elapsed = time.monotonic() - started
                    route = getattr(scope.get("route"), "path", "unmatched")
                    method = (
                        scope["method"]
                        if scope["method"] in ("GET", "POST", "PUT", "DELETE", "PATCH")
                        else "OTHER"
                    )
                    span.update_name(method + " " + route)
                    span.set_attributes(
                        {
                            "http.route": route,
                            "http.response.status_code": status,
                            "correlationId": cid.get(),
                        }
                    )
                    if status >= 400:
                        span.set_status(StatusCode.ERROR)
                    if route != "/health" or status != 200:
                        requests.labels(route, status).inc(exemplar=exemplar())
                        latency.labels(route).observe(elapsed, exemplar=exemplar())
                    if route == "/charge":
                        gateway.labels(
                            "bad" if status >= 500 or elapsed > 2 else "good"
                        ).inc(exemplar=exemplar())
                    emit(
                        "http",
                        scope.get("path_params", {}).get("booking_id"),
                        route=route,
                        status=status,
                        ms=round(elapsed * 1000),
                    )
        finally:
            cid.reset(token)


def install(app, service):
    resource = Resource.create({"service.name": service})
    tp = TracerProvider(resource=resource, sampler=ALWAYS_ON)
    trace.set_tracer_provider(tp)
    if os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
        tp.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(), schedule_delay_millis=500)
        )
        lp = LoggerProvider(resource=resource)
        lp.add_log_record_processor(
            BatchLogRecordProcessor(OTLPLogExporter(), schedule_delay_millis=500)
        )
        logger.addHandler(LoggingHandler(logger_provider=lp))
    app.add_middleware(Observe)

    @app.get("/metrics", include_in_schema=False)
    def metrics():
        return Response(
            generate_latest(registry), headers={"Content-Type": CONTENT_TYPE_LATEST}
        )

    @event.listens_for(Engine, "before_cursor_execute")
    def before(conn, cursor, sql, params, ctx, many):
        verb = (sql.strip().split() or ["SQL"])[0].upper()
        if verb not in ("INSERT", "SELECT", "UPDATE", "DELETE", "CREATE", "SHOW"):
            verb = "SQL"
        db = conn.dialect.name
        ctx.rail_span = tracer.start_span(
            db + " " + verb,
            kind=SpanKind.CLIENT,
            attributes={"db.system": db, "db.operation.name": verb},
        )

    @event.listens_for(Engine, "after_cursor_execute")
    def after(conn, cursor, sql, params, ctx, many):
        ctx.rail_span.end()

    @event.listens_for(Engine, "handle_error")
    def failed(err):
        s = getattr(err.execution_context, "rail_span", None)
        if s:
            s.set_status(StatusCode.ERROR)
            s.end()

    for label in (
        "REPLAY",
        "REFUND_REQUIRED",
        "PENDING_CONFIRMATION",
        "EXPIRED_SEATS",
        "APPROVED",
        "GATEWAY_FAILURE",
    ):
        events.labels(label)
    if service == "mock-gateway":
        requests.labels("/charge", 503)
        requests.labels("/charge", 200)
        for label in ("good", "bad"):
            gateway.labels(label)
    if service == "booking-service":
        for code in (409, 422):
            requests.labels("/api/v1/bookings/{booking_id}/pay", code)
        requests.labels("/api/v1/bookings", 409)
