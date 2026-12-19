# Mumbway Hotspots • connected demo

The supplied React UI is built into web/. FastAPI serves the app, the versioned REST API and the offline service worker on a single origin. All payments, fares and tickets are simulated. Nothing here permits railway travel.

## Start on Windows

1. Install 64-bit Python 3.12 with the Python launcher and extract the entire ZIP to a writable directory.
2. Double-click start-windows.bat. The first run downloads Python dependencies. Keep the window open.
3. When Uvicorn reports startup complete, visit http://127.0.0.1:8080 in Chrome or Edge. Use the same address for offline access. Close with Ctrl+C.

From a terminal in the project root on Linux or macOS run

    python3.12 -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python -m uvicorn backend.main:app --port 8080 --no-access-log

In GitHub Codespaces use python -m uvicorn backend.main:app --host 0.0.0.0 --port 8080 --no-access-log and open forwarded port 8080 in the Ports tab.

Open /docs for interactive endpoints, /openapi.json for the contract and /health/ready for actual reference coverage. Opening the HTML directly bypasses the server. To edit React source use Node 22+, npm ci and npm run build. Refresh online after rebuilding. Bump the service worker cache version when shipping changed shell files.

The default development run creates a guest identity, a local SQLite file, signing key and session secret in .state/, plus an embedded worker. Preserve that directory privately. Guest accounts belong to one browser. Signing out or clearing browser storage loses access to that guest account. Use Supabase for reusable identities. The guest endpoint is for localhost.

## Try a booking

Choose Andheri to Churchgate, compare classes, optionally add a return, then select a mock UPI or card payment. The browser requests a five-minute server quote, submits a unique booking and order, confirms the simulator and polls for issuance. For a network interruption use Check pending payment. Repeated attempts use the same stored identifiers. On a confirmed failure start a fresh booking. There is no real payment gateway.

The documented second and first class slabs cover up to 250 km, inclusive. A return costs twice a single. The prototype counts each passenger at full fare because the documents define no child discount. AC Local uses the historical estimate described below. The dataset has no AC tariff or confirmed AC service list. Card checkout uses a simulated card and shows the ticket QR only in My tickets. Validity starts at issuance and lasts 180 minutes or 1,440 for a return. A selected departure is a sample, never a reservation. Transfer plans do not imply a direct train.

Open My tickets once online. On this same browser, disconnect and reload. The service worker serves the app shell and IndexedDB supplies the versioned graph and owned signed records. The wallet checks the ES256 signature with a cached public JWK and displays signed claims only. Expired records remain in History. Offline checks depend on the local clock and previously trusted keys. They cannot detect later server revocation until sync. Status changes are applied on reconnect and on startup. Profile and favourite changes need connectivity to persist remotely.

## Data sources and limits

All 13 original files from MUMBWAY_FINAL_DATASETS_files(1).zip are included unchanged. The release has 132 stations, 11 corridors, 205 segments, 69 interchange candidates, a separate eight-minute Dadar walk and 216 timetable entries. There are 7,516 GeoJSON features. The map overlay filters these to 3,798 rail lines. Shared-station changes use configured demo junctions. Routes and walking times are provisional.

The 11 RailRadar sample trains have priority. To preserve broader train searches and departure suggestions the bundled Mumbai Data Atlas supplies supplementary archived services. The sample schedules project historical times onto the current IST day. Only RailRadar provider requests can supply current reports. Check real services independently. See NOTICE.md for attribution.

To upgrade, stop the server and copy the contents into the existing project root, keeping .env and .state. Set DATASET_PATH=./MUMBWAY_FINAL_DATASETS and REQUIRE_DATASETS=true in .env. Restart the API and any separate worker. Reload online to refresh the offline reference cache. Verify /health/ready shows source MUMBWAY_FINAL_DATASETS and version 9080e61a4c1aa252. The database automatically receives the release graph and separate synthetic snapshots. No new schema migration is needed for an existing migrated database.

    MUMBWAY_FINAL_DATASETS/
      railway/
        station_master.csv
        railway_lines.json
        route_segments.csv
        interchange_candidates.csv
        interchange_links.csv
        station_code_aliases.csv
        tracks.geojson
      timetables/sample_timetables.csv
      booking_rules/
        fare_rules.csv
        ticket_validity_rules.json
        synthetic/
          bookings.csv
          payments.csv
          disruptions.csv

The loader reads both class prices, return multiplier and ticket validity from the supplied files. Synthetic records remain isolated from passenger history, receipts and issuance. Check /health/ready for counts and status breakdowns. /api/v1/disruptions lists active synthetic records only. These are simulated events and do not affect live routes. Keep the dataset directory available to the API and worker.

## PostgreSQL and optional providers

Copy .env.example to .env. Do not put provider tokens in the React source or commit the file.

- Set DATABASE_URL to a postgresql:// connection string for a dedicated database or Supabase direct connection. Use TLS for a remote host. Run python -m alembic upgrade head before starting the API. Use the migration owner for this isolated demo. The server-only mw_records table has RLS with no passenger policies and no direct grants for anon or authenticated. The API scopes private reads and writes by the signed subject. It stores separate JSON aggregates under composite primary keys and serializes short writes with a PostgreSQL advisory lock or SQLite immediate transaction. This simplifies the normalized schema in the handoff and limits throughput.
- Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for email/password registration, login and refresh at startup. ES256 and RS256 are verified locally. HS256 uses the project Auth service. Set SUPABASE_JWT_JWKS_URL only if overriding the project default. Public config exposes the publishable key, CARTO browser key and project URL only. No service-role key is needed.
- For a hosted demo use APP_ENV=hosted, DEMO_MODE=true, a persistent TICKET_SIGNING_PRIVATE_KEY in P-256 PEM format, PostgreSQL and Supabase. Generate a key locally with openssl ecparam -name prime256v1 -genkey -noout and keep it secret. Supply previous public JWKs through PREVIOUS_PUBLIC_KEYS for rotation. Use HTTPS, same-origin routing, gateway rate limits and request-size caps. Keep OPERATOR_KEY and MOCK_PAYMENT_WEBHOOK_SECRET separate and random. Leaving these blank disables those operations. Setting DEMO_MODE=false disables checkout confirmation.
- For a standalone worker set EMBED_WORKER=false and run python -m backend.worker in a second terminal with the same configuration, data and signing key. Jobs have a 30-second lease and bounded retries. MANUAL_REVIEW needs operator investigation. Do not create replacement charges for unknown outcomes.
- RAILRADAR_API_KEY enables manual server-side /v1/trains/{number}/live and /v1/stations/{code}/live calls. A shared two-minute cache and configured monthly request budget limit usage. Adjust RAILRADAR_MONTHLY_LIMIT to available credits. Reports are estimated, with cached, stale, sample and unavailable states. Provider payload mapping needs verification with the real account.
- GEMINI_API_KEY plus GEMINI_MODEL enable the Help route guide. Without them, the guide returns local route facts. Avoid personal data in questions. Restrict CARTO_API_KEY to the site origin. Leaflet renders local lines without a key and never precaches tiles.
- Set OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_EXPORTER_OTLP_HEADERS via private configuration. Use a distinct OTEL_SERVICE_NAME for a separate worker. Import ops/dashboard.json and adapt ops/alerts.yml to your Grafana Prometheus labels. Cloud export, provider responses and dashboard queries require verification against your accounts.

## Tests and operations

Run python -m unittest discover -s tests. This uses isolated SQLite unless TEST_DATABASE_URL points at a disposable, migrated PostgreSQL database. Run python -m pip install playwright and python -m playwright install chromium, then python tests/browser.py. The browser test starts a temporary local service on port 8142. Use a clean development environment.

To reproduce the load test locally with Locust installed, run

    python -m locust -f ops/locustfile.py --headless -u 5 -r 2 -t 15s --host http://127.0.0.1:8080

For recovery testing use the authenticated booking workflow in tests/test_api.py. Before confirming an order, POST {"scenario":"issue_failure"} to /api/v1/demo/orders/{ref}/scenario with X-Operator-Key. Other options include delayed, lost_callback, failure and unknown. The webhook checks X-Signature as hexadecimal HMAC-SHA256 of the raw body and matches event_id, order_ref, amount_paise, currency and status against the ledger. The browser cannot assert success.

This is a development prototype. There is no hosted deployment, official train feed guarantee, full refund or revocation workflow, incident-driven rerouting or production capacity certification. Android and iPhone device validation, credentialed integrations remain open.

## Simulated UPI checkout

Pay with UPI creates a pending order. Select Demo QR, Google Pay, PhonePe or Paytm and approve the simulation in Mumbway within 120 seconds of order creation. No banking application opens. The QR contains plain text, a demo reference and an amount. It cannot send funds. Never enter a real UPI PIN. The existing Card simulation is separate.

Only approval requests the mock ledger outcome. The backend checks order ownership, expiry, amount, currency and captured state before ticket issuance. Closing the dialog leaves the request pending. Check pending payment resumes that same request without approving it. Cancel, decline or expiry ends the order without a ticket. Return to the planner for a fresh attempt. The QR on the issued ticket is a separate signed demo credential. No real payment gateway or railway authorization is involved.

Install both backend and frontend files together. Stop the API and worker first. Restart both after the upgrade and refresh online. Older unconfirmed UPI requests without a deadline expire safely when checked.

Run python tests/upi.py for cancellation, reload and decline. Run python tests/browser.py for approval and offline ticket checks.

## Hackathon integration
The main planner keeps the original Trains view, via selection, route comparison and payment recovery. Choose the origin and destination first, then select a class and Monthly or Quarterly. Platform uses the origin only. These products open the payment review immediately. The standard Continue to payment button books a regular journey. Card checkout offers three simulated cards. For an existing installation extract the update into MUMBWAY next to app.jsx and start-windows.bat, keep .env and .state, then restart the server and refresh online. For a clean installation the compiled frontend is included. Run start-windows.bat and choose Continue in Demo Mode when Supabase is unset. Use npm ci only if rebuilding the frontend.

## Essential commuter tools
Monthly and quarterly demo passes last 30 and 90 days from issue. Prices are 20 and 55 one-way fares, respectively. Platform entry lasts 120 minutes for ₹10. These are invented demo rules. No product permits real travel or station access.

Set GPS_RADIUS_M=500 in .env and restart to require a browser location within 500 metres of the starting station at quote time, including reported accuracy. Default 0 disables location checks. Use localhost or HTTPS. Coordinates are discarded after checking. Browser locations can be spoofed. This is a demonstration, not an official railway geofence.

Check pending payment resumes the original order. In My tickets choose an active demo ticket and confirm Demo refund. The full simulated charge is reversed once. Other offline devices must reconnect to learn about refunds.

Timetable lists all matching direct services in the bundled archive. Fast/slow reflect estimated skipped stops on the selected section. wr-ac.json adds selected down trains from Western Railway's May 2026 AC timetable. No day-specific cancellations, weekend equipment changes or complete regional coverage. Verify current services with the railway.
https://wr.indianrailways.gov.in/offerings/custom/Mumbai%20Suburban/preview/523
https://cr.indianrailways.gov.in/offerings/schemes-and-services/preview/1122
AC fare reference from May 2022, without CIDCO surcharge, based on estimated route distance. Not a current official quote.
https://www.trainhelp.in/wp-content/uploads/2022/05/Mumbai-Local-AC-Fare-.pdf
The planner language menu translates core controls into Hindi and Marathi. Help, errors, detailed instructions and some payment and ticket text remain English.

## Commute assistant
Choose your route on the journey planner, then open Commute assistant below Timetable. The route guide uses the planned line changes and walking links. Transfer times are estimates. The ladies’ compartment guide uses sign-based instructions only. Check coach markings and announcements locally.

Crowd outlook aggregates one latest report per account for the same direction over 15 minutes. With no reports, the level is a simple weekday and IST time heuristic, not measured occupancy. Reports are stored under a hashed passenger identifier.

Choose an archived train and Check now or Watch 30 min. The latter polls RailRadar every three minutes while the application is open. Each uncached request may use provider quota. Requires RAILRADAR_API_KEY for real reports. The train watch ends on a route change or missing coverage. Only explicit cancellations from fresh or recently cached reports trigger a provider alert. When no platform is available, the app needs at least three earlier observation dates and a majority for the same train and station to suggest a platform. Always confirm at the station.

Operator notices are separate from RailRadar. There is no automatic official mega-block feed. For a local demo set DEMO_MODE=true and a private, random OPERATOR_KEY in .env. Restart the server. From the project folder, run one of the following commands. These create notices visible to all users on matching routes on this server. Use only for authorized notices and clearly mark tests.

    python publish_notice.py ADH "Demo only - maintenance at Andheri" --minutes 30
    python publish_notice.py ADH "Demo only - sample cancellation" --cancel 90730 --minutes 15

An optional --start "YYYY-MM-DD HH:MM" uses IST. The planner checks notices every 90 seconds for stations on the chosen route and shows active notices and those starting within 24 hours. Notices expire automatically.

Keep the browser tab active. Destination alarms use local GPS, a straight-line radius and fixes within 250 m accuracy. Last-train reminders use the last direct departure before midnight in the archived IST day, without checking weekend or special timetables. The selected reminder time is shown before setting it. Timers and watches reset on reload. Alerts use an in-app banner, with speech, vibration or notifications where supported and allowed. A sleeping phone or closed tab can miss alerts. Verify service independently.

Run python -m unittest discover -s tests -p test_api.py and python tests/commute.py with Playwright and CHROME_PATH configured.
