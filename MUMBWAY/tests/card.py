import subprocess, sys, tempfile, os, time, httpx
from playwright.sync_api import sync_playwright

url = "http://127.0.0.1:8144"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as driver:
    server = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--port",
            "8144",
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
        for width in (1100,390):
            p.set_viewport_size({"width":width,"height":844})
            p.locator(".seat").click()
            p.locator(".seatName").first.wait_for()
            xs=p.locator(".seatName").evaluate_all("els=>els.map(e=>e.getBoundingClientRect().left)")
            assert len(xs)==3 and max(xs)-min(xs)<1,xs
            p.wait_for_timeout(300)
            p.screenshot(path=f"/tmp/classes{width}.png")
            p.locator(".travelOption").nth(1 if width==1100 else 2).click()
        p.get_by_text("Continue to payment",exact=False).first.click()
        p.get_by_role("button",name="Card",exact=False).click()
        p.locator(".cardMock").wait_for()
        assert p.locator(".qr").count()==0
        p.get_by_text("with Card").click()
        p.locator(".cardResult").wait_for()
        assert p.locator(".qr").count()==0
        assert "₹70" in p.locator(".cardResult").inner_text()
        print("PASS aligned options, AC fare, QR-free card payment")
        p.get_by_text("View my tickets").click()
        print("Wallet opened")
        p.wait_for_function("!!navigator.serviceWorker.controller")
        ctx.set_offline(True)
        p.reload()
        print("Offline reload")
        p.get_by_role("button", name="My tickets", exact=True).click()
        p.locator(".ticketCard").first.click()
        p.locator(".receipt").get_by_text("Signature verified").wait_for()
        assert "AC Local" in p.locator(".receipt").inner_text() and p.locator(".qr svg").count()==1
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
