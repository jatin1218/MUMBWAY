# Mumbway 🚆

**Smart Mumbai Local Railway Journey Planner, Train Tracking & Voice-Based Ticket Booking**

![React](https://img.shields.io/badge/Frontend-React-61DAFB) ![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688) ![Docker](https://img.shields.io/badge/Deployment-Docker-2496ED) ![Grafana](https://img.shields.io/badge/Monitoring-Grafana-F46800)

Mumbway lets a commuter compare routes, speak a booking request, review a fare and follow a train on a map. The same project lets developers trace a booking across services and see how delays, retries and failed payments affect passengers.

> **Demo only.** Use synthetic booking data. Payments are simulated, wallet credits have no cash value and tickets are invalid for travel. Train coverage depends on external reports and voluntary location sharing.

[Quick start](#quick-start) · [Architecture](#system-architecture) · [Working flows](#working-flows) · [Configuration](#configuration) · [Verification](#verification) · [Troubleshooting](#troubleshooting)

## Problem statement

Mumbai suburban commuters need a convenient way to compare routes, understand train status and review ticket options. Booking systems also need visibility into payment failures, delays and interrupted transactions.

## Solution

Mumbway brings journey planning, voice-assisted booking, reported train halts, voluntary passenger GPS sharing and simulated payments into one interface. Its observability stack connects technical service failures to passenger and booking outcomes.

## Unique features

| Feature | What a commuter or operator can do |
| --- | --- |
| Voice booking with review | Say “Two first class return tickets from Andheri to Churchgate”, edit the transcript and check the fare before authorizing a demo payment. |
| Last reported halt | See a train icon at the latest reported stop, with observed arrival and departure times in IST when available. Passing stations are excluded. |
| Passenger GPS sharing | A rider can share a rounded phone location with other viewers of the same train. A green marker distinguishes that position from the reported halt. |
| Explicit estimates | Switch on estimated movement when speed or arrival data supports it. The estimate stops at the next halt or when its report expires. |
| Smart Routes | Compare up to three options, including a rail and Metro Line 1 connection, with instructions in English, Hindi or Marathi. |
| Recovery after interrupted checkout | Recheck a pending order and retrieve ticket status before attempting another payment. |
| Two booking models | Compare a distance-based unreserved journey with a timed seat reservation across separate services. |
| Passenger impact dashboards | Separate user sales from simulator traffic, identify unresolved charges and connect failures to request traces. |

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, PWA, Leaflet, IndexedDB |
| Backend | FastAPI, Python, REST APIs, WebSockets |
| Databases and cache | SQLite, MySQL, Redis |
| AI and external integrations | Optional Gemini, RailRadar, Google Routes |
| Infrastructure | Docker Compose, Nginx |
| Observability | Grafana, Prometheus, Loki, Tempo, OpenTelemetry |

## Quick start

### Windows

1. Install Docker Desktop with Linux containers and a recent Docker Compose v2. Start Docker Desktop.
2. Extract the project completely. Open the folder containing `docker-compose.yml` and `Start-Track3.bat`.
3. Double-click **Start-Track3.bat**. On first run it creates `.env` from the example, builds the images and waits up to 240 seconds for readiness. Internet access is needed for the first build.
4. Open [Mumbway](http://localhost:8080) and select **Continue in Demo Mode**. The launcher also opens [Grafana](http://localhost:3000/d/mumbai-sre).
5. On Home, choose **Book by voice**. Say or type “Virar to Dadar”, select **Review journey** and check the route, passenger count, class and fare.

The prebuilt interface is included. Basic voice request parsing, manual booking and local timetable exploration work without paid API credentials. Browser speech recognition may require an internet connection.

### PowerShell alternative

Run these commands from the project root. Adjust the example directory to match your installation.

```powershell
Set-Location "C:\MUMBWAY UP"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 240
docker compose ps
```

On macOS or Linux, use `cp -n .env.example .env` in the extracted project root, then run the same Docker commands.

### Upgrade or stop

Keep the original project folder, Compose project name, browser profile and root `.env`. Run `docker compose down` before copying the new project contents into that folder. Run `docker compose up -d --build --force-recreate` and refresh with **Ctrl + F5**. Use `docker compose down` to stop. Avoid `down -v` because it removes named volumes, including booking data.

## System architecture

The default Docker Compose deployment contains 16 services. Nginx provides a single browser origin. The planner serves the prebuilt React app and handles regular journeys. Paths under `/track3/` reach the corridor services.

```mermaid
flowchart TD
    UI["React PWA · Leaflet · IndexedDB"] --> G["Nginx · localhost:8080"]
    G -->|Web app and /api/v1| P["FastAPI planner · 8081"]
    G -->|WebSocket upgrade| P
    G -->|/track3/api/v1/bookings| B["Booking service · 8001"]
    G -->|Events and seats| S["Seat service · 8002"]
    G -->|Notifications| N["Notification service · 8004"]
    P --> DB["SQLite · planner_data"]
    P --> R["Redis · latest passenger fix"]
    P --> X["Optional RailRadar, Gemini and Google Routes"]
    B --> S
    B --> M["Payment service · 8003"]
    B --> N
    M --> K["Mock gateway · 8005"]
    B --> SQL["MySQL · separate service databases"]
    S --> SQL
    M --> SQL
    N --> SQL
```

The browser also contacts the configured map tile provider and may contact its speech recognition service. These requests occur outside the planner. When street tiles fail, the map can draw the local rail network from the station dataset.

### Data ownership

| Layer | Responsibility | Storage and lifetime |
| --- | --- | --- |
| Browser | Session, cached app assets, saved journey state and ticket access | IndexedDB and service worker caches, scoped to the browser origin |
| Planner | Routes, fares, regular bookings, tickets, wallet and provider cache | SQLite in the default Compose profile, stored in `planner_data` |
| Corridor services | Seat inventory, reservations, mock payments and notifications | MySQL databases `seat_db`, `booking_db`, `payment_db` and `notification_db` |
| Onboard cache | Latest accepted passenger fix per train | Redis with a 30-second expiry and disk persistence disabled |
| Reference data | Station codes, routes, tracks, timetables and fare rules | Bundled files under `MUMBWAY/MUMBWAY_FINAL_DATASETS/`, plus the local atlas |

### Monitoring architecture

```mermaid
flowchart TD
    A["Instrumented services"] --> O["OpenTelemetry Collector"]
    O --> T["Tempo · traces"]
    O --> L["Loki · logs"]
    O --> P["Prometheus · metrics"]
    W["Planner metrics and MySQL observer"] --> P
    P --> G["Grafana dashboards and alerts"]
    T --> G
    L --> G
    G --> H["Risk webhook receiver"]
    C["Read-only MCP client"] --> D["Grafana MCP server"]
    D --> G
```

Use the request inspector to follow an individual corridor booking. Use the sales dashboard to assess the overall impact. A captured charge awaiting confirmation is counted separately from issued-ticket revenue. Retained sales totals reflect current record state across users. The dashboard time selector changes the history displayed.

## Working flows

### 1. Voice request to regular ticket

```mermaid
flowchart TD
    A["Home · Book by voice"] --> B{"Speech available?"}
    B -->|Yes| C["Speak and edit transcript"]
    B -->|No| D["Type or use Windows dictation"]
    C --> E{"Review method"}
    D --> E
    E -->|Standard| F["Parse locally"]
    E -->|Optional AI| G["Gemini normalizes request text"]
    G --> F
    F --> H{"Connected stations and valid party?"}
    H -->|No| I["Correct request"]
    I --> E
    H -->|Yes| J["Review journey and fare"]
    J --> K["Confirm simulated payment separately"]
    K --> L{"Ticket issued?"}
    L -->|Yes| M["My tickets"]
    L -->|Pending| N["Check payment and booking status"]
```

The local parser defaults to one adult, second class and a single journey. It supports first class, AC, return trips and up to six passengers including at least one adult. Use the manual planner for passes, platform tickets and via stations. Check ambiguous station names such as Dadar before paying.

**Review journey** uses the local parser. **Review with Gemini** sends the request text to the configured model, then passes its response through the same local validation. Speech recognition and Gemini interpretation are separate steps. Neither authorizes payment.

For ordinary checkout the planner quotes the fare, creates a booking and payment order, then verifies the result. UPI has a separate approval screen. The demo wallet supports top-ups from ₹1 to ₹5,000. Wallet changes use integer paise and retry keys. A guest wallet belongs to its browser identity.

### 2. Train status, last halt and passenger GPS

Open **Trains → Train Status**, enter a five-digit local train number such as **95401**, and choose **Check train status**. Alternatively, select **Live Tracking** on a service card.

```mermaid
flowchart TD
    A["Select train"] --> B{"Report cached under 120 seconds?"}
    B -->|Yes| C["Use cached report"]
    B -->|No| D{"Provider available within quota?"}
    D -->|Yes| E["Fetch and cache RailRadar report"]
    D -->|No| F["Label stale, sample or unavailable"]
    C --> G["Inspect halt flags, statuses and actual times"]
    E --> G
    G --> H{"Reported halt identified?"}
    H -->|Yes| I["Pin train to halt and display observed times"]
    H -->|No| J["Show route and position availability"]
    I --> K["Refresh eligible reports while visible"]
    K --> B
```

| Map signal | Meaning |
| --- | --- |
| Red train at a reported halt | The most recent qualifying stop in the report. Missing observed times display **Halt time unavailable**. |
| Green train | A recent, rounded passenger phone position. Proximity checks cannot prove the sender boarded the selected service. |
| Estimated movement | Optional interpolation based on speed or arrival timing. It ends at the next halt or 150 seconds after the report anchor. |
| Blue arrival marker | The report indicates a completed journey. |
| Sample or stale label | Archived schedules cannot establish a live position. A stale report describes an earlier observation. |

Automatic checks respect the two-minute provider cache. Pause, offline mode and a hidden tab suspend checks. Completed, cancelled, sample and stale reports require no further automatic polling. Use **Refresh** to retry. A manual refresh may still return a cached report.

#### How passenger GPS reaches another viewer

```mermaid
sequenceDiagram
    participant Rider as Rider phone
    participant API as Planner WebSocket
    participant Cache as Redis
    participant Viewer as Train viewer
    Viewer->>API: Connect for train number and authenticate
    Rider->>API: Connect and authenticate
    Rider->>Rider: Choose Share GPS and grant permission
    Rider->>API: Send rounded fix, accuracy and time
    API->>API: Validate freshness and route proximity
    API->>Cache: Store latest accepted fix for 30 seconds
    API->>Cache: Read latest fix
    API->>Viewer: Show green marker
    Rider->>API: Stop sharing
    API->>Cache: Remove fix if still owned by this sender
    API->>Viewer: Clear expired or withdrawn marker
```

The phone sends updates at most once every four seconds as fixes arrive. Coordinates are rounded to three decimal places. The server rejects fixes older than 15 seconds, accuracy worse than 150 metres and points farther than 750 metres from the mapped corridor. The newest accepted point wins. Sharing ends when the map closes, the page is hidden, the user stops or the session expires after 30 minutes.

**Privacy and deployment:** Use trusted participants. Any authenticated viewer of the train, including a demo guest, can see the shared location. The default frontend binds to the host loopback address. A separate phone needs a secure deployment reachable from that phone, with HTTPS, WebSocket upgrades and the original Host header preserved. Keep the demo private. The separate **Onboard GPS** panel measures the user's device locally. Publishing requires the explicit **I’m onboard · Share GPS** action.

### 3. Corridor seat reservation

1. Select **Book corridor seats** and choose a Western, Central or Harbour service.
2. Select an available seat. The booking service coordinates a temporary hold with the seat service. The default hold is 30 seconds.
3. Confirm the simulated ₹35 payment before expiry. The payment service contacts the mock gateway.
4. The booking service coordinates confirmation and notification. Cancellation or expiry releases the hold. Check the booking status after an interrupted request.
5. Open the request inspector and follow the trace into Grafana.

This flow uses separate service databases and a mock gateway. The planner wallet and distance-based ticket fares belong to regular checkout.

### 4. Smart Routes

Try **Virar → Thane** at **08:00 IST tomorrow**. Compare the Dadar transfer with the Andheri–Ghatkopar Metro Line 1 option. Expand the stops and select a rail departure for a status check. The search projects archived or sample rail schedules onto the selected date and assumes ten-minute transfer walks. Metro timings, operating status and through fares are unverified. Book separately from the route comparison screen.

## Configuration

Edit the root `.env` created from `.env.example`. Keep credentials out of commits and screenshots. Recreate affected containers after changes.

| Setting | Purpose |
| --- | --- |
| `RAILRADAR_API_KEY` | Enables external train and station reports when coverage is available. |
| `RAILRADAR_MONTHLY_LIMIT` | Local monthly request ceiling, default 400. The provider integration also limits requests to 30 per minute. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Enable optional AI interpretation and assistant responses. Set both to values available to your account. |
| `CARTO_API_KEY` | Enables the optional CARTO street layer. Browser tile requests expose the requested map area and client key. |
| `SMART_ROUTES_ENABLED` | Enables the route comparison API by default. |
| `SMART_ROUTES_GOOGLE_ENABLED`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_ROUTES_DAILY_LIMIT` | Optional external route suggestions. Disabled by default and subject to consent and quotas. |
| `HOLD_SECONDS`, `SEAT_PRICE` | Corridor hold duration and simulated seat price. |
| `ONBOARD_REDIS_URL` | Compose supplies `redis://onboard-cache:6379/0` to the planner. Standalone development defaults to local Redis. |

## API reference

Open [FastAPI interactive documentation](http://localhost:8080/docs) after startup. Protected planner endpoints use the passenger session. Paths below are relative to the frontend origin.

| Method | Path | Responsibility |
| --- | --- | --- |
| POST | `/api/v1/auth/guest` | Create a local demo session when enabled |
| GET | `/api/v1/routes/plan` | Plan a route from station codes |
| GET | `/api/v1/trains/{number}/live` | Return train status and freshness |
| GET | `/api/v1/stations/{code}/live` | Return station departures |
| WebSocket | `/api/v1/onboard/{number}` | Authenticate in the first message and exchange passenger fixes |
| POST | `/api/v1/assistant/voice` | Normalize booking text with Gemini |
| POST | `/api/v1/fares/quote` | Calculate a regular journey fare |
| POST | `/api/v1/bookings` | Create a regular booking from a quote |
| POST | `/api/v1/payments/orders` | Create a simulated payment order |
| POST | `/api/v1/payments/verify` | Reconcile a payment |
| GET | `/api/v1/tickets` | Retrieve issued tickets |
| GET | `/api/v1/wallet` | Read the current passenger's wallet |
| GET / POST | `/track3/api/v1/bookings` | Corridor booking service namespace |

## Repository guide

| Path | Start here for |
| --- | --- |
| `MUMBWAY/app.jsx`, `VoiceBooking.jsx`, `Checkout.jsx` | Home, voice recognition, request parsing and payment review |
| `MUMBWAY/LiveReport.jsx`, `Onboard.jsx`, `Tracker.jsx` | Halt selection, map markers, shared GPS and local GPS |
| `MUMBWAY/backend/` | FastAPI routes, provider clients, Redis connections, fare logic and wallet operations |
| `MUMBWAY/web/` | Prebuilt app, styles and service worker |
| `services/frontend/` | Nginx routing and WebSocket proxy |
| `services/` | Booking, seat, payment, notification and mock gateway implementations |
| `observability/`, `telemetry/` | Dashboard provisioning, collection and risk monitoring |
| `scripts/`, `evidence/` | Verification, synthetic load tools and prior test evidence |

### Rebuild after editing React

Run from the project root with Node.js and npm installed. The planner image copies the prebuilt web directory, so rebuild the JavaScript first.

```powershell
Set-Location MUMBWAY
npm ci
npm run build
Set-Location ..
docker compose up -d --build planner frontend
```

Review the asset version in `MUMBWAY/web/index.html` and the cache key and asset URLs in `MUMBWAY/web/sw.js` when releasing a new bundle.

## Verification

| Test | Expected outcome |
| --- | --- |
| Type “Two first class return tickets from Andheri to Churchgate” | Payment review shows two adults, first class and return. Close without paying to cancel. |
| Deny microphone permission | The voice sheet shows recovery guidance and accepts typed input. |
| Open a sample timetable without live credentials | Sample status is visible and the timetable does not create a confirmed live halt. |
| Open a running train with observed halt times | The card and red marker identify the same halt. A later qualifying report moves the marker. |
| Share from a consenting phone and view the same train in another session | A green marker appears after a valid fix and disappears on withdrawal or expiry. |
| Complete a corridor booking | The confirmed booking and related service trace can be inspected. |

For automated checks, wait about two minutes after startup and run from the project root with Python installed.

```powershell
py -m pip install "httpx>=0.27,<1"
py scripts/verify.py
py scripts/mcp_check.py
py scripts/check_sales.py
```

**Verification changes demo data.** The standard verification creates a simulated booking. The optional `py scripts/verify.py --chaos` drill deliberately creates failures, expired holds and an unresolved charge. Run it only in an isolated demo stack. See [operations notes](OPERATIONS.md) for prerequisites and recovery.

### Dashboards

| Local link | What to inspect |
| --- | --- |
| [Passenger impact](http://localhost:3000/d/mumbai-sre) | Booking funnel and passenger impact |
| [Ticket sales](http://localhost:3000/d/mumbway-sales) | User revenue, simulated traffic and unresolved exposure |
| [Smart Routes](http://localhost:3000/d/mw-routes) | Route searches, provider outcomes and latency |
| [Service performance](http://localhost:3000/d/rail-red) | Request rates, errors, retries and trace exemplars |
| [Grafana alerts](http://localhost:3000/alerting/list) | Alert evaluations |
| [Risk notifications](http://localhost:8010/alerts) | Recent local webhook deliveries |

### Key findings and insights supported by Grafana

The dashboards are designed to help operators identify the following patterns. These are analytical capabilities, not measured findings from a specific dashboard run.

- **Booking reliability:** Identify where passengers encounter failures or interruptions in the booking funnel.
- **Payment reconciliation:** Distinguish issued-ticket revenue from captured charges awaiting confirmation.
- **Service performance:** Inspect request latency, error rates and retries to locate bottlenecks.
- **Route performance:** Compare route search latency and external provider outcomes.
- **Root-cause analysis:** Correlate metrics, logs and distributed traces to investigate individual booking failures.
- **Revenue accuracy:** Separate synthetic simulator traffic from user sales.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Connection refused | Run `docker compose ps` and `docker compose logs --tail 80 planner frontend`. Check port 8080 and container health. |
| Old interface after upgrading | Confirm the files are in the original project root, rebuild images and press **Ctrl + F5**. |
| Microphone unavailable | Allow the microphone in site settings and Windows privacy settings. Use **Test microphone locally** after an error. The three-second test checks audio input on the device. |
| Speech service fails despite audio input | Click **Your request**, press **Windows + H** and dictate, or type directly. Gemini receives text only when explicitly selected for AI review. |
| No reported halt | Check the report source, freshness, key and quota. A missing actual time stays unavailable. |
| No green marker | Check consent, HTTPS, train number, foreground tab, device time and route proximity. Inspect `docker compose logs --tail 80 onboard-cache planner frontend`. |
| Payment pending | Recheck the existing booking from History before retrying. |
| Missing wallet or history | Confirm the same browser profile, origin, guest identity, Compose project and volumes are in use. |

## Further reading and credits

- [Tracking and voice setup](LIVE-TRACKING.md)
- [Operations and upgrade notes](OPERATIONS.md)
- [Judging guide](docs/JUDGING.md)
- [Business rules](docs/business-rules.md) and [service contracts](docs/shared-contracts.md)
- [Starter documentation](STARTER-README.md), [acknowledgments](ACKNOWLEDGMENTS.md) and [data notices](MUMBWAY/NOTICE.md)

Mumbway combines the Mumbai Local Ticketing starter with the Mumbway planner. Review the included attribution and data terms before redistribution. Use only authorized provider credentials and synthetic passenger records.
