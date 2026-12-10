# Browser test (Playwright): plans the Sunday trip, starts it, changes destination,
# then checks that it still works offline.
import os
os.makedirs("/tmp/sb-shots", exist_ok=True)
import asyncio, datetime
from playwright.async_api import async_playwright

URL = "http://localhost:8765/"  # first run: cd app && python3 -m http.server 8765
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        errs = []
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.clock.install(time=datetime.datetime(2026, 12, 13, 9, 30))
        await page.goto(URL); await page.wait_for_selector(".tabs")
        # Plan: 125 St (4/5/6) -> Elmhurst Av
        await page.fill("#from", "125"); await page.wait_for_selector(".suggest button")
        btns = page.locator(".field:has(#from) .suggest button")
        n = await btns.count()
        for i in range(n):
            if "4" in (await btns.nth(i).inner_text()) and "6" in (await btns.nth(i).inner_text()):
                await btns.nth(i).click(); break
        await page.fill("#to", "elmhurst"); await page.wait_for_selector(".field:has(#to) .suggest button")
        await page.locator(".field:has(#to) .suggest button", has_text="Elmhurst Av").first.click()
        await page.screenshot(path="/tmp/sb-shots/1-home.png")
        await page.click("text=Show routes"); await page.wait_for_selector(".option")
        await page.screenshot(path="/tmp/sb-shots/2-results.png", full_page=True)
        print("RESULTS:", (await page.inner_text("#view"))[:600])
        await page.click(".option >> nth=0"); await page.wait_for_selector(".steps")
        await page.screenshot(path="/tmp/sb-shots/3-detail.png", full_page=True)
        await page.click("#start"); await page.wait_for_selector(".countdown")
        await page.screenshot(path="/tmp/sb-shots/4-trip-waiting.png", full_page=True)
        # jump ahead in time: ride in progress, 1 stop before 59 St
        await page.clock.fast_forward("00:14:00"); await page.wait_for_timeout(5500)
        await page.screenshot(path="/tmp/sb-shots/5-trip-riding.png", full_page=True)
        print("TRIP:", (await page.inner_text("#view"))[:300])
        # Change destination mid-ride
        await page.click("#change"); await page.wait_for_selector("#to2")
        await page.fill("#to2", "times square"); await page.locator(".field:has(#to2) .suggest button").first.click()
        await page.click("text=Show my options"); await page.wait_for_selector(".option")
        await page.screenshot(path="/tmp/sb-shots/6-change-dest.png", full_page=True)
        print("CHANGE:", (await page.inner_text("#view"))[:500])
        # Offline test: SW registered? go offline and reload
        await page.wait_for_function("navigator.serviceWorker.controller !== null || true")
        await page.reload(); await page.wait_for_timeout(1500)
        ctrl = await page.evaluate("!!navigator.serviceWorker.controller")
        await ctx.set_offline(True)
        await page.reload(); await page.wait_for_selector(".tabs", timeout=8000)
        await page.fill("#from", "Times Sq"); await page.locator(".field:has(#from) .suggest button").first.click()
        await page.fill("#to", "Grand Central"); await page.locator(".field:has(#to) .suggest button").first.click()
        await page.click("text=Show routes"); await page.wait_for_selector(".option")
        await page.screenshot(path="/tmp/sb-shots/7-offline.png", full_page=True)
        print("OFFLINE OK, sw controlled:", ctrl, "|", (await page.inner_text(".option >> nth=0"))[:120].replace("\n"," "))
        print("ERRORS:", errs)
        await b.close()
asyncio.run(main())
