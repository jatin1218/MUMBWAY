# Verification record • 19 December 2026

These are isolated synthetic runs. The local stack ran from native executables with loopback addresses, separate gRPC ports, MySQL 8.4, Grafana 11.4, Prometheus 2.55.1, Collector 0.114, Loki 3.3.2, Tempo 2.6.1 and Grafana MCP 2.10.0. Docker was unavailable. Container builds, Docker networking, Windows launcher and browser navigation remain unverified. Both web builds succeeded and the planner backend started.

The service suites passed 61 booking, 80 seat, 8 payment, 11 notification and 5 gateway tests, 165 total. The payment and notification suites were rerun against live dependencies. The rush run used 3 attempts/s for 20 seconds with 30-second holds. See rush.txt for the simulator breakdown.

## Controlled failure

The three drills used six-second holds and two-second expiry sweeps to shorten the demonstration. Each added one outstanding ₹35 charge to the same MySQL dataset. The totals were ₹35, ₹70 and ₹105. The archive contains no database or saved customer state.

For the third drill, the simulator started payment about 1.7 seconds before expiry. The gateway delayed approval for 3.5 seconds. The seat service rejected confirmation, Booking returned 409 and emitted REFUND_REQUIRED. The expiry sweep linked to the original hold. See third-drill.txt for the origin, payment and expiry trace IDs. The corresponding Loki record and MCP trace lookups are in mcp.txt. The gateway 503 burst was a separate fault injected earlier in that drill.

The final Collector counters recorded 196 inbound spans with 11 healthy probes filtered, leaving 185. The 86 inbound log records lost 11 matching probes, leaving 75. The test also looked up the payment exemplar, checked the matching trace for all five service names and MySQL, queried Loki for the trace and checked for a synthetic test email in exported telemetry. The canary test covers this flow only.

All three business rules fired and delivered to the local webhook. The paid notification recorded ₹70 before the third payment became outstanding. A brief startup no-data notification also appears in alerts.json. MCP subsequently queried the current ₹105. Trace IDs in this folder are historical. Run the verification script on the judging machine for fresh links.
