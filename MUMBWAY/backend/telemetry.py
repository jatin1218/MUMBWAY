import logging, os
from opentelemetry import trace, metrics
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.sdk._logs import LoggerProvider
from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
from opentelemetry.exporter.otlp.proto.http.log_exporter import OTLPLogExporter

logger = logging.getLogger("mumbway")
logger.setLevel(logging.INFO)
logger.addHandler(logging.StreamHandler())
res = Resource.create(
    {"service.name": os.getenv("OTEL_SERVICE_NAME") or "mumbway-backend"}
)
provider = TracerProvider(resource=res)
readers = []
if os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    readers.append(
        PeriodicExportingMetricReader(
            OTLPMetricExporter(), export_interval_millis=15000
        )
    )
    logs = LoggerProvider(resource=res)
    logs.add_log_record_processor(BatchLogRecordProcessor(OTLPLogExporter()))

    class Bridge(logging.Handler):
        def emit(self, record):
            import json

            message = json.loads(record.getMessage())
            ctx = trace.get_current_span().get_span_context()
            if ctx.is_valid:
                message["trace_id"] = format(ctx.trace_id, "032x")
            logs.get_logger("mumbway").emit(
                body=json.dumps(message, separators=(",", ":")),
                severity_text=record.levelname,
            )

    logger.addHandler(Bridge())
trace.set_tracer_provider(provider)
metrics.set_meter_provider(MeterProvider(resource=res, metric_readers=readers))
tracer = trace.get_tracer("mumbway")
meter = metrics.get_meter("mumbway")
bounds = [
    0.001,
    0.0025,
    0.005,
    0.01,
    0.025,
    0.05,
    0.1,
    0.2,
    0.3,
    0.5,
    0.75,
    1,
    1.5,
    2,
    3,
    5,
    8,
    10,
    15,
    30,
]


def histogram(name):
    return meter.create_histogram(
        "mumbway_" + name + "_seconds", explicit_bucket_boundaries_advisory=bounds
    )


duration = histogram("api_request_duration")
transaction = histogram("db_transaction")
provider_time = histogram("provider_request")
provider_results = meter.create_counter("mumbway_provider_results_total")
provider_last = meter.create_gauge("mumbway_provider_last_ok")
provider_when = meter.create_gauge("mumbway_provider_checked_seconds")
import httpx, time


def outcome(service, result, start=None, error=None):
    labels = {"provider": service}
    provider_results.add(1, dict(labels, outcome=result))
    if start is None:
        return
    provider_time.record(time.monotonic() - start, labels)
    provider_last.set(int(error is None), labels)
    provider_when.set(time.time(), labels)
    if error is not None:
        reason = (
            "HTTP_" + str(error.response.status_code)
            if isinstance(error, httpx.HTTPStatusError)
            else (
                "timeout"
                if isinstance(error, httpx.TimeoutException)
                else (
                    "network"
                    if isinstance(error, httpx.RequestError)
                    else "invalid_response"
                )
            )
        )
        logger.warning(
            '{"event":"provider_error","provider":"%s","reason":"%s","trace":"%032x"}',
            service,
            reason,
            trace.get_current_span().get_span_context().trace_id,
        )


counters = {}


def count(name):
    if name not in counters:
        counters[name] = meter.create_counter("mumbway_" + name + "_total")
    counters[name].add(1)
    logger.info('{"event":"%s"}', name)


for event in (
    "bookings",
    "payment_success",
    "payment_failure",
    "ticket_issued",
    "ticket_recovery",
    "recovery_retry",
    "railradar_errors",
    "assistant_errors",
    "offline_sync_failures",
    "database_errors",
):
    counters[event] = meter.create_counter("mumbway_" + event + "_total")
    counters[event].add(0)
