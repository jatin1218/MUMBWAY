import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8152"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8152",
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
        p.locator(".hackModes").wait_for()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.locator(".hackModes select").select_option("hi")
        click("मासिक पास")
        click("Close")
        p.locator(".hackModes select").select_option("mr")
        click("त्रैमासिक पास")
        click("Close")
        p.locator(".hackModes select").select_option("en")
        click("Timetable")
        p.locator(".schedule").first.wait_for()
        for name in ("Fast","Slow","AC"):
            click(name)
        click("Close")
        click("Monthly")
        p.locator('.payMethods button').last.click()
        p.locator('.cardPicker').select_option("5555")
        p.get_by_text("with Card").click()
        p.locator(".cardResult").wait_for()
        assert "5555" in p.locator(".cardResult").inner_text()
        click("View my tickets")
        p.locator(".ticketCard").first.click()
        assert "Monthly" in p.locator(".receipt").inner_text()
        p.on("dialog",lambda d:d.accept())
        p.get_by_text("Demo refund",exact=False).first.click()
        p.locator(".ticketCard").first.wait_for(state="hidden")
        click("History")
        p.get_by_text("Refunded",exact=True).first.wait_for()
        click("Home")
        click("Platform")
        assert "Platform" in p.locator(".summary").inner_text()
        click("Close")
        click("Trains")
        print("PASS integrated checkout, card, passes, languages, timetable, refund and Trains")
        browser.close()
    except Exception:
        if "p" in locals():
            print(p.locator("body").inner_text()[:1200])
        raise
    finally:
        server.terminate()
        server.wait()
