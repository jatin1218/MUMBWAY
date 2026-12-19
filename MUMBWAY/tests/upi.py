import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8146"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8146",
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
        for action in ("Cancel payment","Simulate decline"):
            p.get_by_text("Continue to payment",exact=False).first.click()
            p.get_by_text("with UPI").click()
            p.locator(".upiCode svg").wait_for()
            if action=="Cancel payment":
                p.wait_for_timeout(500)
                p.screenshot(path="/tmp/UPI-demo.png")
                p.reload()
                p.get_by_text("Check pending payment").click()
                p.get_by_text("Check demo payment status").click()
                p.locator(".upiCode svg").wait_for()
            p.get_by_text(action,exact=True).click()
            p.get_by_text("Return to planner").click()
            print("PASS",action)
        p.get_by_role("button",name="My tickets",exact=True).click()
        p.get_by_text("No active tickets").wait_for()
        browser.close()
    finally:
        server.terminate()
        server.wait()
