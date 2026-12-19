import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8151"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8151",
            "--no-access-log",
        ],
        env=dict(
            os.environ,
            STATE_DIR=temp,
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
        p.goto(url)
        p.get_by_text("Continue in Demo Mode").click()
        def click(label):
            p.get_by_role("button",name=label,exact=True).first.click()
        ctx.grant_permissions(["geolocation"])
        ctx.set_geolocation(dict(latitude=18.93548,longitude=72.82717,accuracy=20))
        p.locator(".commuteLaunch").click()
        click("Busy")
        p.get_by_text("1 passenger report",exact=False).wait_for()
        assert p.locator(".commute").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        p.get_by_text("Remind me ·",exact=False).click()
        click("Cancel reminder")
        p.route("**/commute/train?*",lambda route:route.fulfill(json=dict(number=route.request.url.split("number=")[1].split("&")[0],freshness="reported",cancelled=True)))
        click("Check now")
        p.get_by_text("Reported cancelled",exact=True).wait_for()
        click("Dismiss")
        click("Start GPS alarm")
        p.get_by_text("Approaching Churchgate",exact=False).wait_for()
        click("Dismiss")
        click("Close")
        print("PASS crowd, reminder, cancellation, GPS alarm, mobile width")
        browser.close()
    except Exception:
        if "p" in locals():
            print(p.locator("body").inner_text()[:1200])
        raise
    finally:
        server.terminate()
        server.wait()
