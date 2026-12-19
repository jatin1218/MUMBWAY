# Mumbway operations

For the final dataset build on port 8080. Back up your project, stop Uvicorn and any separate worker, then merge the update directly into C:\MUMBWAY. Replace matching files. Leave .env, .state and your dataset in place. No migration or new dependency is needed. Restart your usual processes with the same OTLP configuration. Run only one API process per monitored database for this demo.

In Grafana use Dashboards → New → Import, upload ops/dashboard.json, select grafanacloud-gallantkiwi1252-prom and import. The new dashboard has a separate UID from the earlier demo. The external Mumbway-Operations.json is identical. A second import with the same UID replaces the new dashboard if you confirm overwrite.

Keep the API running. Try a demo booking, ask the route guide a question and request an uncached train report. Wait 30–60 seconds. Refresh is every 15 seconds. The top cards show the latest database counts across passenger accounts, excluding imported synthetic records. For one fresh demo booking, bookings and issued tickets should each rise by one after checkout. These counts survive restarts. Pending includes abandoned orders. The selected time range changes graphs, not the lifetime scope of the latest record counts.

No recent call means the provider has no observed live attempt in the last 15 minutes. Local samples, cache hits, missing credentials and rate limits do not prove connectivity. Last result is a passive observation. No decisions and no retries indicate a zero denominator. No snapshot may mean the backend is stopped, telemetry is missing or the database query failed. The dashboard uses a single Mumbway installation per Prometheus data source.

The older histogram had coarse boundaries. Compare percentiles only after five minutes of new requests and use a time range after the upgrade. A p95 is an estimate. Transaction duration includes lock wait, worker transactions and commit. Failure counters cover new runtime events. The new instrumentation cannot recover the reason for a previous provider error.

For recent provider failures open Explore with Loki and run

    {service_name="mumbway-backend"} |= "provider_error"

Check the provider, HTTP status or error category. The log omits credentials and provider response bodies. Use an emitted trace ID to look up sampled traces in Tempo. A local test confirmed all three signal types with sampling enabled. Grafana Cloud log and trace ingestion remain unverified.

Optional operations-alerts.yml contains Prometheus rules. Dashboard import does not activate them or create notification channels. Configure rules and routing separately if needed. The heartbeat alert will fire when a local demo is stopped. The thresholds are starting values for a demo.
