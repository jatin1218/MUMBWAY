import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8142"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8142",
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
        p.locator(".endpoints button").nth(1).click()
        p.get_by_placeholder("Find a station").fill("Dahanu Road")
        p.locator(".stationList .stop").first.locator("button").first.click()
        p.get_by_role("button", name="Rail map", exact=True).click()
        p.locator(".leaflet-container svg path").first.wait_for()
        p.keyboard.press("Escape")
        p.get_by_text("Continue to payment", exact=False).first.click()
        p.get_by_text("with UPI").click()
        p.get_by_text("Approve demo payment",exact=False).wait_for()
        assert p.locator(".upiCode svg").count()==1
        p.get_by_text("Google Pay",exact=True).click()
        p.get_by_text("Approve demo payment",exact=False).click()
        p.get_by_text("View my tickets").click()
        print("Wallet opened")
        p.wait_for_function("!!navigator.serviceWorker.controller")
        ctx.set_offline(True)
        p.reload()
        print("Offline reload")
        p.get_by_role("button", name="My tickets", exact=True).click()
        p.locator(".ticketCard").first.click()
        p.locator(".receipt").get_by_text("Signature verified").wait_for()
        print("PASS checkout and offline reload")
        p.keyboard.press("Escape")
        p.evaluate(
            'window.originalNow=Date.now;Date.now=()=>originalNow()+10860000;window.dispatchEvent(new Event("offline"))'
        )
        p.get_by_text("No active tickets").wait_for()
        print("PASS expired ticket hidden")
        print(p.evaluate("indexedDB.databases()"))
        p.evaluate(
            """async()=>{let db=await new Promise(r=>{let q=indexedDB.open('keyval-store');q.onsuccess=()=>r(q.result)});await new Promise(r=>{let t=db.transaction('keyval','readwrite'),s=t.objectStore('keyval'),q=s.openCursor();q.onsuccess=()=>{let c=q.result;if(!c)return;if(c.key.startsWith('mw-server:')){let d=c.value;d.tickets[0].signed='broken';c.update(d)}c.continue()};t.onabort=r;t.oncomplete=r})}"""
        )
        p.reload()
        p.get_by_role("button", name="My tickets", exact=True).click()
        p.get_by_text("No active tickets").wait_for()
        print("PASS tampered ticket hidden")
        browser.close()
    except Exception:
        if "p" in locals():
            print(p.locator("body").inner_text()[:1200])
        raise
    finally:
        server.terminate()
        server.wait()
