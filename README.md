# Mumbway • Track 3

This bundle combines the [Mumbai Local Ticketing starter](https://github.com/grafanamumbai/mumbai-local-ticketing) with the supplied Mumbway planner. Use synthetic data only. The services simulate payments and issue no valid railway tickets.

## Wallet, Smart Routes and revenue split

**Upgrading on Windows** — keep the existing folder, project name, .env, and data volumes. Stop the old stack with `docker compose down` in that folder. Copy the contents of Mumbway-Track3 over it. Run `docker compose up -d --build --force-recreate` there and hard-refresh the browser. Avoid `down -v`. The new frontend is prebuilt.

### Spend demo credits

Use My tickets → Mumbway wallet, or select Wallet at regular checkout. Add ₹1–₹5,000 per top-up. Credits are scoped to the current passenger. Switching guest identities changes wallets. A server connection is required. The wallet uses integer paise, a serialized write transaction and a retry key for every credit, payment and refund. Activity shows the 30 most recent entries. Demo credits have no cash value. The separate ₹35 corridor service retains its own anonymous mock gateway.

For a quick check, add ₹100 and complete one ₹10 journey. Expect a balance of ₹90, user revenue up ₹10, simulator revenue unchanged and combined revenue up ₹10 after issuance and the next scrapes. A completed wallet refund returns ₹10 and reverses the revenue. An unresolved payment is tracked separately. Run `python scripts/check_sales.py` for live totals.

### Read the dashboard

Both Ticket sales and Passenger impact show exact INR across retained sales. Combined revenue equals user plus simulator revenue. User includes all regular Mumbway checkouts and unmarked corridor purchases across all users. Simulator includes successful corridor payments marked with the reserved sim- key prefix by the supplied rush, verification and demo scripts. The observer recognizes older script key patterns where possible. Historical and custom API attribution is approximate. The marker is a demo convention and can be supplied by API clients. There is no change to historical booking records. A red risk panel shows unresolved exposure. The totals stay blank if the expected source feeds are missing.

### Compare connections

Open Trains → Smart Routes. Try Virar to Thane at 08:00 IST tomorrow. Compare the Dadar option with the Andheri–Ghatkopar Line 1 connection and try the reverse. Expand the schematic, review halts, select a departure for Train Status or use Recheck. The English, Hindi and Marathi steps are generated locally. No ticket can be purchased from this screen.

The local Compose profile enables SMART_ROUTES_ENABLED. Set it to false to disable the API. Rail times project sample and archived stop records onto the chosen date. This bounded search compares up to three candidates and does not prove a globally fastest journey or current train operation. The Metro reference is from the supplied handoff. Transfer walks assume 10 minutes each. Verified coordinates, accessible transfer paths, open hours, licensed Metro schedules and fares are missing. No Metro arrival, operating status, map position or through fare is inferred. The schematic is not a geographic map. The booking fare engine is unchanged.

The optional RailRadar check uses RAILRADAR_API_KEY and accepts dated delay or cancellation reports fetched within two minutes for near-now trips. A manual recheck can inspect up to two rail legs. Unusable reports leave reference options available. The default local request ceilings are 30 per minute and 400 per month. Google suggestions are disabled by default. Leave SMART_ROUTES_GOOGLE_ENABLED=false unless a permitted demo key, provider terms and coverage are verified. Google requires server-side GOOGLE_MAPS_API_KEY and separate consent each time. The cap is three attempts per passenger per minute and up to 80 globally per UTC day, configurable downward via GOOGLE_ROUTES_DAILY_LIMIT. No Google results are stored or merged into the independent planner. No credentials are included.

Grafana at http://localhost:3000/d/mw-routes shows searches, latency, confidence, rechecks, provider outcomes, the local Google budget and wallet payments. Provider series require activity. Open evidence/upgrade.txt for test coverage and limitations.

## Monitor regular fares and corridor sales

Open http://localhost:3000/d/mumbway-sales for ticket sales or http://localhost:3000/d/mumbai-sre for combined passenger impact. Both read the existing planner and corridor databases. The top totals show the current state of all retained records across users. The time selector controls the visible history of samples and logs. Changing it does not turn these totals into period sales.

- Two issued ₹10 tickets contribute ₹20 net and zero exposure. A separate unconfirmed ₹35 payment contributes ₹35 at risk and zero revenue. Expiry of ticket validity does not reverse a sale. Refunds remove the fare from current revenue.
- Journey, platform, monthly and quarterly sales are grouped by product. The Mumbway fare chart recognizes ₹5, ₹10, ₹35 and ₹500 and groups remaining amounts under Other. Each booking counts once at its full checkout amount. Each new state change records the exact amount in Loki. No booking ID, email or unbounded fare becomes a Prometheus label.
- The original planner exposes a read-only OpenMetrics snapshot on its internal port 8081. Prometheus scrapes it every three seconds. The separate MySQL observer tracks corridor payments. OTLP traces, logs and app metrics go to the Collector. Only new requests generate traces and log events. Stored bookings appear after the first scrape, without reconstructing old trace history.
- In Grafana Explore use Loki with `{service_name="mumbway-backend"} |= "booking_state" | json | state="COMPLETED"`. Expand a row to follow the trace. Issuance jobs link to the scheduling trace. Check the planner and risk targets on http://localhost:9090/targets if totals are missing.
- From the project root run `python scripts/check_sales.py` to print live amounts without creating bookings. The existing chaos drill deliberately creates outstanding payments and is unnecessary for checking regular fares.

### Update an existing installation

From your current project root run `docker compose down` without -v. Copy the contents of the extracted Mumbway-Track3 folder over that same project root, keeping your .env. Rebuild with `docker compose up -d --build --force-recreate`. Keep the same directory and Compose project name to reuse the existing planner_data and mysql_data volumes. Do not delete volumes. The full booking history remains in those volumes, independent of the Grafana history. This update retains the image-based config fix for Windows.

## Start on Windows

Extract the ZIP completely. Start Docker Desktop with Linux containers. Double-click **Start-Track3.bat** at the top level. Use a recent Compose v2 with BuildKit and additional build contexts. The first build needs internet access to download images and dependencies. Close any earlier app using 8080 first.

Or open PowerShell in the extracted folder and run

    if (!(Test-Path .env)) { Copy-Item .env.example .env }
    docker compose up --build -d --wait --wait-timeout 240
    docker compose ps

On macOS or Linux use `cp -n .env.example .env` followed by the same Compose commands. Run `docker compose down` to stop. Named volumes retain MySQL and planner data. Avoid deleting volumes to fix a startup error.

| URL | What to do |
| --- | --- |
| http://localhost:8080 | In Mumbway Home choose Book corridor seats. Pick Western, Central or Harbour. Hold a seat at ₹35 and pay. Open Request inspector and follow Tempo. |
| http://localhost:3000/d/mumbai-sre | Review passenger impact and the booking funnel. |
| http://localhost:3000/d/rail-red | Review latency exemplars, error rates, retries and filtering. |
| http://localhost:3000/alerting/list | Inspect alert evaluations and follow log and trace annotations. |
| http://localhost:8010/alerts | View the last 50 local webhook notifications since risk service startup. |
| http://127.0.0.1:8000/mcp | Read-only Grafana MCP endpoint for a Streamable HTTP client. |

The route planner suggests a line. Confirm it before booking. Corridor checkout runs inside Mumbway on port 8080. My tickets lists up to 100 corridor bookings saved for this browser profile. Open a record to refresh from the service. The existing distance-based checkout still creates signed offline tickets. Track 3 covers the ₹35 corridor flow. Its records are online demo bookings and cannot be used for travel. Grafana opens in its own tab.

## Upgrade from the two-port build

In the old project folder run docker compose down without -v. Copy the contents of this archive's Mumbway-Track3 folder into the existing project folder, overwriting source files and keeping .env. Run docker compose up --build -d --force-recreate. Use http://localhost:8080 and refresh with Ctrl+F5. A guest wallet saved under port 8081 uses a different browser origin and will not automatically appear on 8080. The server volumes remain intact. Keep the same folder and project name to reuse them. Rebuild after editing any configuration because files are copied into images.

The APIs expose /docs on 8001 through 8005 in booking, seat, payment, notification and mock-gateway order. Prometheus runs on 9090, Loki on 3100, Tempo on 3200 and OTLP on 4317/4318. Host ports bind to loopback. Grafana grants anonymous admin, some demo routes change service behaviour and the local passwords are public. Keep this stack on a private demo machine.

## Prove it before judging

Python 3.11+ and HTTPX are needed for the host scripts. Run these commands in the project root. On Windows replace python with py if needed.

    python -m pip install "httpx>=0.27,<1"
    python scripts/verify.py --chaos
    python scripts/mcp_check.py
    python scripts/rush_hour_sim.py --mode rush --rps 3 --duration 20

Run verification alone with the gateway initially in ok mode. Allow about two minutes after startup for all targets and alert evaluations. Without --chaos verification still creates one real simulated booking, confirms it and checks idempotency. The full drill also sends 12 synthetic 503 charges, abandons nine seats and starts a payment just before expiry. It restores the gateway in a finally block. The resulting unresolved charge remains in the database by design. Each successful drill adds ₹35 at default fare. Wait for the drill to finish before generating concurrent traffic. A busy route can replace an exemplar before a scrape. The rush simulator waits for outstanding bookings after the traffic interval. Pass --hold-seconds if HOLD_SECONDS differs from 30.

See [the judging guide](docs/JUDGING.md) for queries and evidence. The source repo's original instructions are preserved in STARTER-README.md for reference.

## Troubleshooting

- For a failed startup run `docker compose logs --tail 80` and `docker compose ps`. An error pulling an image needs working DNS and registry access in Docker Desktop. A bind error means another process has that port.
- Build from this root with Compose. Each service Dockerfile copies railobs.py from the named telemetry build context. For direct Python development, install that service's requirements and add the absolute telemetry directory to PYTHONPATH. Each service has its own app package. Run tests in each service directory separately.
- If reusing the upstream MySQL volume, initialization scripts only run on first creation. Add the observer grants safely in PowerShell with the following command after MySQL starts. The SQL creates missing users and grants without dropping data.

      Get-Content -Raw scripts/db/init.sql | docker compose exec -T mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"'

- Check `up{job="risk"}` before treating an empty panel as zero exposure. If notification delivery fails, check the local receiver with `docker compose logs risk grafana`. The in-memory history resets when risk restarts.
- A real incident at the judging table must be diagnosed on the running machine. The example trace IDs in evidence belong to earlier isolated tests.
## Live map update

The live report and Map & GPS now share a street layer. The browser requests visible tiles from CARTO when configured, otherwise from OpenStreetMap for local interactive demo use. Check https://operations.osmfoundation.org/policies/tiles/ before deployment. The browser shares the visible map area with the tile provider. No bulk download or offline tile pack is included. If the connection fails, the Rail network only view uses station coordinates already loaded by the planner. Zoom for more stops. An archived train has no current position.

For an existing Smart Routes Wallet installation, copy the MUMBWAY folder contents over the existing MUMBWAY folder. From the Compose root run `docker compose up -d --build --force-recreate`. Reload localhost:8080 with Ctrl+F5.

Chromium component checks on the Central_Kasara dataset at 320, 390 and 550 px covered blocked tiles, simulated recovery, zoom, route fit, labels and a fixture train marker. Live provider connectivity and Docker deployment remain unverified.
