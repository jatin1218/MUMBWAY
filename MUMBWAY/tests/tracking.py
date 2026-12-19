import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8143"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8143",
            "--no-access-log",
        ],
        env=dict(
            os.environ,
            STATE_DIR=temp,
            RAILRADAR_API_KEY="",
            CARTO_API_KEY="",
            DATABASE_URL="",
            SUPABASE_URL="",
            APP_ENV="development",
            DEMO_MODE="true",
            EMBED_WORKER="true",
        ),
    )
    try:
        for i in range(80):
            try:
                print(httpx.get(url + "/health/ready", trust_env=False).json())
                break
            except Exception:
                time.sleep(0.25)
        browser = driver.chromium.launch(
            executable_path=os.getenv("CHROME_PATH") or None,
            args=["--no-sandbox", "--no-proxy-server"],
        )
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        p = ctx.new_page()
        p.set_default_timeout(12000)
        p.on("pageerror", lambda e: print("ERROR", e))
        print("Browser ready")
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        report = {
            "report": {
                "trainNumber": "90780",
                "trainName": "Virar - Churchgate Local",
                "status": "not-started",
                "train": {"type": "Mumbai Suburban EMU"},
                "lastUpdatedAt": "2026-12-18T17:23:56+05:30",
            },
            "source": "RailRadar",
            "freshness": "reported",
        }
        p.route("**/live", lambda route: route.fulfill(json=report))
        p.goto(url)
        p.get_by_text("Continue in Demo Mode").click()
        p.locator(".trackNow").click()
        p.get_by_placeholder("Enter 5 digits").fill("90780")
        p.get_by_text("Check train status").click()
        card = p.locator(".rr")
        card.get_by_text("Not started", exact=True).wait_for()
        print(card.inner_text())
        assert "trainNumber" not in card.inner_text()
        p.screenshot(path="/tmp/train.png")
        card.get_by_text("View route map").click()
        card.locator(".leaflet-container svg path").first.wait_for()
        report["report"].update(
            status="running",
            currentStation="Virar",
            nextStation="Nalasopara",
            delayMinutes=5,
            stations=[
                {"stationCode": "VR", "actualDeparture": "17:24", "platform": 2},
                {
                    "stationCode": "NSP",
                    "arrival": "18:00",
                    "actualDeparture": "18:01",
                    "platform": 2,
                },
            ],
        )
        report["freshness"] = "cached"
        card.get_by_text("Refresh").click()
        card.get_by_text("5 min late").wait_for()
        card.get_by_text("Station timeline", exact=False).click()
        card.get_by_text("Arr 18:00").wait_for()
        for width in (390, 1080, 320):
            p.set_viewport_size({"width": width, "height": 1000})
            card.evaluate(
                "el=>el.closest('dialog').scrollTop+=el.getBoundingClientRect().top-el.closest('dialog').getBoundingClientRect().top-82"
            )
            assert card.evaluate("el=>el.scrollWidth<=el.clientWidth")
            p.screenshot(path=f"/tmp/clean{width}.png")
        report["report"] = [
            {"trainNumber": "90780", "departure": "18:05", "platform": 3}
        ]
        p.get_by_text("Check Andheri departures").click()
        card.get_by_text("Platform 3").wait_for()
        report.update(report=[], freshness="unavailable")
        card.get_by_text("Refresh").click()
        card.get_by_text("No report", exact=False).wait_for()
        p.unroute("**/live")
        p.get_by_placeholder("Enter 5 digits").fill("93005")
        p.get_by_text("Check train status").click()
        card.get_by_text("Sample timetable", exact=True).wait_for()
        card.get_by_text("Station timeline", exact=False).click()
        card.get_by_text("20 stops", exact=True).wait_for()
        card.get_by_text("Dep 05:03", exact=True).wait_for()
        print("PASS supplied Western timetable")
        assert not errors, errors
        print("PASS tracking")
        browser.close()
    finally:
        server.terminate()
        server.wait()
