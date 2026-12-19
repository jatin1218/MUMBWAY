# Local checks

All 14 API tests passed on SQLite and on a disposable PostgreSQL 16.2 database after the Alembic migration. Tests cover release counts, fares, timetable halts, supplemental train lookups, connectivity, station aliases, request validation, expiry, owner isolation, repeat bookings, duplicate callbacks, the mock ledger, delayed and missing callbacks, payment failure and issuance recovery.

Headless Chromium at 390 × 844 passed station selection for Dahanu Road, Leaflet path rendering, mock UPI checkout, opening the wallet offline after a reload, expiry with a simulated browser clock advance, and rejection of a corrupted token. This was a browser simulation on Linux. The Windows launcher and physical phones were not tested.

Before this dataset upgrade, a local 15-second Locust run against the FastAPI server with PostgreSQL used five users, spawn rate two per second, with 0.25–0.65 seconds between requests. All 141 requests succeeded. Median was 20 ms, p95 was 91 ms. Only public station search and routing were measured, both using the in-memory graph. This is a smoke test, not a capacity estimate. Raw results are in ops/local-load-results.csv.

The 13-file release was loaded in SQLite and PostgreSQL. Chromium exercised the route map, ticket wallet and live status components. Live provider responses were simulated. The SQL tests used a disposable local server, not a hosted Supabase account.
