# Mumbai Local • judging guide

## Follow one transaction

1. Visit http://localhost:8080 and choose Book corridor seats in the journey planner. Create and pay for a hold. Copy the pay request's correlation ID in the inspector. The create and pay actions have different traces. The booking ID joins both.
2. Open http://localhost:3000/d/rail-red. On a latency panel, enable exemplars and select a trace point. Alternatively use the Request inspector's Tempo link. Allow two scrape intervals for results. A successful payment should include Booking → Payment → Gateway, Booking → Seat and Booking → Notification, with MySQL child spans. A best-effort notification failure can coexist with a confirmed ticket.
3. In Explore select Loki. Run the query below, replacing CID. Expand a matching log and choose Open waterfall. The Tempo datasource also links back to logs by service and trace ID.

       {service_name=~".+-service|mock-gateway"} |= "CID"

4. In the passenger dashboard inspect INR and count by corridor. To show a separate background trace, search Tempo for the following and expand a link to the original hold.

       { name = "expiry_job" && span.released > 0 }

## Use MCP during mystery chaos

The official MCP server runs locally in read-only mode. For VS Code, open the extracted project root and start mumbai-grafana from .vscode/mcp.json after Compose is ready. A .mcp.json is included for compatible clients. Other clients can use Streamable HTTP at http://127.0.0.1:8000/mcp. The server talks to Grafana inside Compose. Use python scripts/mcp_check.py for an independent handshake and live query. The MCP server does not bundle a model.

Ask the connected assistant the following.

> Investigate the last 10 minutes on Grafana. List firing rules. Query Prometheus for current rail_risk_inr and rail_limbo by corridor, request errors and p95 by service. Query Loki for REFUND_REQUIRED, PENDING_CONFIRMATION, GATEWAY_FAILURE and HOLD_EXPIRED. For each relevant booking, fetch the exact trace_id from Tempo. Compare timing, status and expiry links. Report the first failing or slow hop, one booking ID, its charge, current total exposure, evidence IDs and confidence. Distinguish an alert symptom from the cause. Do not change the system or infer a refund from a 409 alone.

| Evidence | Query |
| --- | --- |
| Current INR | `sum by(corridor) (rail_risk_inr)` |
| Current count | `sum by(corridor) (rail_limbo)` |
| Gateway failures | `sum by(status) (rate(rail_requests_total{service="mock-gateway",status=~"5.."}[1m]))` |
| Retry pressure | `sum by(service) (rate(rail_events_total{event="REPLAY"}[1m]))` |
| Conflict rate | `sum by(status) (rate(rail_requests_total{service="booking-service",status=~"409|422"}[1m]))` |
| Loki payment events | `{service_name="booking-service"} |~ "REFUND_REQUIRED|PENDING_CONFIRMATION|GATEWAY_FAILURE"` |
| Tempo delay | `{ resource.service.name = "mock-gateway" && duration > 2s }` |
| Tempo booking | `{ span.bookingId = "REPLACE_WITH_UUID" }` |

If Tempo search is still indexing, fetch the trace directly by ID. Use the booking status before suggesting reconciliation. A settled payment and a failed seat confirmation require investigation. A failed gateway call without settlement is a different outcome. Never count retries as additional money. No automatic refund is implemented.

## What the numbers mean

- The read-only observer joins confirmed payments to matching unconfirmed bookings. A live payment lock gets a ten-second grace period. A released lock exposes unresolved payment immediately. Direct payment API test rows without a matching booking are excluded. Confirmation clears exposure. There is no refunded state in the starter.
- A hold past its deadline without a pay lock counts as expired even before a read updates the booking. Completion is the confirmed share of stored bookings. Payment approval is the share of successful gateway attempts. The expiry counter measures seats, not orders.
- The paid alert requires positive exposure for 10 seconds. The gateway objective is 99% of completed charge requests without a 5xx and within two seconds. Burn must exceed 14.4× in one minute and 6× in five minutes, with at least ten estimated one-minute attempts. The expiry alert triggers above seven estimated releases in one minute. Both wait ten seconds. Prometheus increase extrapolates across scrape boundaries. Dashboard rates can differ from exact event counts.
- The service dashboard compares Collector ingress with counts after filtering. Healthy probes drop at the Collector. Failed probes remain. HTTP metric routes are templates. OTLP log bodies and spans receive allowlisted fields only. No request body, SQL parameter, email, raw exception message or payment key is exported. Trace IDs appear in exemplars and log metadata, outside metric labels.
- A fresh startup may briefly show DatasourceNoData until the first scrapes. Check the up panel. The alert feed records notifications at send time. Use the current gauges for current INR.
