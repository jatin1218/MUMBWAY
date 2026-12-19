"""Run separately with python tests/upgrade_check.py."""

import os, sys, tempfile, uuid
from pathlib import Path
from datetime import datetime, timedelta
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
tmp = tempfile.TemporaryDirectory()
os.environ.update(
    STATE_DIR=tmp.name,
    DATABASE_URL="",
    SUPABASE_URL="",
    APP_ENV="development",
    EMBED_WORKER="false",
    DEMO_MODE="true",
    SMART_ROUTES_ENABLED="true",
    SMART_ROUTES_GOOGLE_ENABLED="false",
    RAILRADAR_API_KEY="",
    OTEL_EXPORTER_OTLP_ENDPOINT="",
)
from fastapi.testclient import TestClient
from backend.main import app
from backend.money import tick
from backend.multimodal import IST, plan, services, metro
import httpx
from prometheus_client.parser import text_string_to_metric_families

with TestClient(app) as c:

    def call(path, body=None, status=200):
        url = "/api/v1/" + path
        r = c.get(url) if body is None else c.post(url, json=body)
        assert r.status_code == status or status == 200 and r.is_success, (
            r.status_code,
            r.text,
        )
        return r.json()

    def revenue():
        return sum(
            s.value
            for f in text_string_to_metric_families(c.get("/metrics").text)
            for s in f.samples
            if s.name == "rail_sales_inr" and s.labels == {"origin": "user"}
        )

    token = call("auth/guest", {})["token"]
    c.headers["Authorization"] = "Bearer " + token

    def key():
        c.headers["Idempotency-Key"] = uuid.uuid4().hex

    key()
    q = call("fares/quote", dict(source="VR", destination="NSP", journey_type="RETURN"))
    b = call("bookings", dict(quote_id=q["quote_id"]))["booking_id"]
    p = call("payments/orders", dict(booking_id=b, method="Wallet"))["order_ref"]
    confirm = "payments/orders/" + p + "/confirm"
    call(confirm, {}, 409)
    assert call("wallet")["balance"] == 0
    key()
    for _ in range(2):
        call("wallet/top-up", dict(rupees=100))
    call("wallet/top-up", dict(rupees=200), 409)
    call("wallet/top-up", dict(rupees=-1), 422)
    assert call("wallet")["balance"] == 10000 and revenue() == 0
    for _ in range(2):
        call(confirm, {})
    assert call("wallet")["balance"] == 9000 and revenue() == 0
    tick()
    assert revenue() == 10
    for _ in range(2):
        call("bookings/" + b + "/refund", {})
    w = call("wallet")
    assert w["balance"] == 10000 and len(w["entries"]) == 3 and revenue() == 0, w
    del c.headers["Authorization"]
    c.headers["Authorization"] = "Bearer " + call("auth/guest", {})["token"]
    assert call("wallet")["balance"] == 0
    print(
        "PASS wallet isolation, invalid amounts, retries, insufficient funds, ₹100 → ₹90 → ₹100 and ₹0 → ₹10 → ₹0 revenue"
    )
    t = (datetime.now(IST) + timedelta(days=1)).replace(
        hour=8, minute=0, second=0, microsecond=0
    )
    stations = call("smart-routes/stations")
    print([x for x in stations if x["id"] in ["RAIL:VR", "RAIL:TNA"]])

    def search(a, b, **kw):
        return call(
            "smart-routes/search",
            dict(
                source="RAIL:" + a,
                destination="RAIL:" + b,
                departure_at=t.isoformat(),
                **kw
            ),
        )["options"]

    for a, b in [("VR", "TNA"), ("TNA", "VR")]:
        routes = search(a, b)
        assert any(
            r["minutes"] and any("Dadar" in x["stops"] for x in r["legs"])
            for r in routes
        ), routes[0]["legs"][0]["stops"]
        assert any(
            r["minutes"] == None and any(x["mode"] == "metro" for x in r["legs"])
            for r in routes
        )
        assert all(r["fare"] is None for r in routes)
    assert all(l["mode"] == "rail" for r in search("VR", "ADH") for l in r["legs"])
    for a, b in [("BSR", "TNA"), ("TNA", "PNVL"), ("ADH", "GC")]:
        assert search(a, b)
    assert all(
        l["mode"] != "metro"
        for r in search("VR", "TNA", allowed_modes=["rail", "walk"])
        for l in r["legs"]
    )
    trip = dict(source="RAIL:VR", destination="RAIL:TNA")
    call("smart-routes/search", dict(trip, destination="RAIL:VR"), 422)
    call("smart-routes/search", dict(trip, destination="unknown"), 422)
    assert call("smart-routes/recheck", trip)["review"] == "unavailable"
    google = "smart-routes/provider-suggestions"
    assert call(google, dict(trip, consent=True))["status"] == "disabled"
    with patch.dict(
        os.environ, SMART_ROUTES_GOOGLE_ENABLED="true", GOOGLE_MAPS_API_KEY="fixture"
    ):
        for err, expected in [
            (httpx.TimeoutException("timeout"), "unavailable"),
            (
                httpx.HTTPStatusError(
                    "quota",
                    request=httpx.Request("POST", "https://example.invalid"),
                    response=httpx.Response(429),
                ),
                "quota",
            ),
        ]:
            with patch("backend.smart_routes.httpx.post", side_effect=err):
                assert call(google, dict(trip, consent=True))["status"] == expected
    assert search("VR", "TNA")
    print(
        "PASS rail and Metro, reverse, direct, rail-only, invalid trips, provider disabled, simulated timeout and 429"
    )

    from backend import multimodal as mm, smart_routes as sr
    import time, statistics

    timings = []
    for _ in range(20):
        start = time.perf_counter()
        search("VR", "TNA")
        timings.append(time.perf_counter() - start)
    print(
        "20 warm local Virar-Thane API searches p95 %.1f ms"
        % (sorted(timings)[18] * 1000)
    )
    route = next(
        r
        for r in plan("RAIL:VR", "RAIL:TNA", t, "fastest", True)
        if r["minutes"] and any("Dadar" in l["stops"] for l in r["legs"])
    )
    first = route["legs"][0]["train"]
    updated = plan("RAIL:VR", "RAIL:TNA", t, "fastest", True, {first: 120})
    assert updated and all(r["legs"][0].get("train") != first for r in updated)
    with patch.object(
        sr.providers, "live", return_value=dict(freshness="stale", age_seconds=121)
    ):
        assert not sr.observation(first, {})
    with patch.object(
        sr.providers,
        "live",
        return_value=dict(
            freshness="reported",
            age_seconds=0,
            report=dict(
                startDate=datetime.now(IST).date().isoformat(), delayMinutes=12
            ),
        ),
    ):
        assert sr.observation(first, {}) == {first: 12}
    assert mm.stamp(t.replace(hour=0), 1450).startswith(
        (t + timedelta(days=1)).date().isoformat() + "T00:10"
    )
    assert all(
        s["halt"]
        for a, b in [("VR", "ADH"), ("GC", "TNA")]
        for n, d, e, i, j in services(a, b)
        for s in [
            (mm.rail.trains.get(n) or mm.rail.archive[n])[i],
            (mm.rail.trains.get(n) or mm.rail.archive[n])[j],
        ]
    )
    print(
        "PASS simulated delay, stale rejection, midnight rollover and actual halt selection"
    )
