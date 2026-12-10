# Browser test (Playwright): GPS start, restaurant search (faked reply), offline reuse of a searched place.
# First run: cd app && python3 -m http.server 8765
import asyncio, datetime, json
from playwright.async_api import async_playwright
URL="http://localhost:8765/"
FAKE={"features":[
 {"geometry":{"coordinates":[-73.9867,40.7546]},"properties":{"name":"Joe's Pizza","housenumber":"1435","street":"Broadway","district":"Manhattan"}},
 {"geometry":{"coordinates":[-73.8795,40.7447]},"properties":{"name":"Elmhurst Restaurant","street":"Broadway","district":"Queens"}}]}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,
            geolocation={"latitude":40.8085,"longitude":-73.9410},permissions=["geolocation"])
        page=await ctx.new_page(); errs=[]
        page.on("pageerror",lambda e:errs.append(str(e)))
        page.on("console",lambda m:errs.append(m.text) if m.type=="error" else None)
        await ctx.route("https://photon.komoot.io/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"*"},body=json.dumps(FAKE)))
        await page.clock.install(time=datetime.datetime(2026,12,14,18,30))
        await page.goto(URL); await page.wait_for_selector(".tabs")
        await page.click("#from"); await page.locator(".field:has(#from) .suggest button",has_text="My current location").click()
        await page.wait_for_function("document.querySelector('#from').value==='My location'")
        await page.fill("#to","joe's pizza"); await page.wait_for_selector(".field:has(#to) .suggest button:has-text(\"1435 Broadway\")")
        await page.screenshot(path="/tmp/p1-search.png")
        await page.locator(".field:has(#to) .suggest button",has_text="Joe's Pizza").first.click()
        await page.click("text=Show routes"); await page.wait_for_selector(".option")
        print("RESULTS:",(await page.inner_text("#view"))[:400].replace("\n"," | "))
        await page.click(".option >> nth=0"); await page.wait_for_selector(".steps")
        await page.screenshot(path="/tmp/p2-detail.png",full_page=True)
        print("STEPS:",(await page.inner_text(".steps")).replace("\n"," | ")[:700])
        # offline: recent place should be searchable
        await page.goto(URL); await page.wait_for_timeout(1500)
        await ctx.set_offline(True); await page.reload(); await page.wait_for_selector(".tabs")
        await page.fill("#to","joe"); await page.wait_for_timeout(500)
        print("OFFLINE SUGGEST:",(await page.inner_text(".field:has(#to) .suggest")).replace("\n"," | "))
        await page.fill("#from","40.7580, -73.9855"); await page.wait_for_timeout(300)
        print("PIN:",(await page.inner_text(".field:has(#from) .suggest")).replace("\n"," | ")[:120])
        print("ERRORS:",errs)
        await b.close()
asyncio.run(main())
