# Browser test (Playwright): Google place search with faked Google replies.
# First run: cd app && python3 -m http.server 8765
import asyncio, datetime, json
from playwright.async_api import async_playwright
URL="http://localhost:8765/"
AC={"suggestions":[
 {"placePrediction":{"placeId":"P1","text":{"text":"The Battery, New York, NY, USA"},"structuredFormat":{"mainText":{"text":"The Battery"},"secondaryText":{"text":"New York, NY, USA"}}}},
 {"placePrediction":{"placeId":"P2","text":{"text":"Battery Park City, New York, NY, USA"},"structuredFormat":{"mainText":{"text":"Battery Park City"},"secondaryText":{"text":"New York, NY, USA"}}}},
 {"placePrediction":{"placeId":"P3","text":{"text":"Battery Park Ferry Terminal"},"structuredFormat":{"mainText":{"text":"Statue of Liberty Ferry (Battery Park)"},"secondaryText":{"text":"Battery Pl, New York, NY, USA"}}}}]}
DET={"P1":{"id":"P1","displayName":{"text":"The Battery"},"formattedAddress":"New York, NY 10004, USA","location":{"latitude":40.7033,"longitude":-74.0170}}}
seen={}
async def handle(route):
    req=route.request; seen.setdefault("hdr",req.headers.get("x-goog-api-key"))
    h={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS"}
    if req.method=="OPTIONS": return await route.fulfill(status=204,headers=h)
    if "autocomplete" in req.url: seen["ac"]=json.loads(req.post_data or "{}"); return await route.fulfill(status=200,headers=h,content_type="application/json",body=json.dumps(AC))
    seen["det"]=req.url; return await route.fulfill(status=200,headers=h,content_type="application/json",body=json.dumps(DET["P1"]))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,
            geolocation={"latitude":40.7505,"longitude":-73.9934},permissions=["geolocation"])
        page=await ctx.new_page(); errs=[]
        page.on("pageerror",lambda e:errs.append(str(e)))
        await ctx.route("https://places.googleapis.com/**",handle)
        await page.clock.install(time=datetime.datetime(2026,12,12,13,0))
        await page.goto(URL); await page.wait_for_selector(".tabs")
        await page.click("#settings-btn"); await page.fill("#gkey","AIzaTESTKEY"); await page.click("#gsave")
        await page.wait_for_function("document.querySelector('#gstatus').textContent.startsWith('Works')")
        await page.screenshot(path="/tmp/g1-settings.png")
        print("SETTINGS:",await page.inner_text("#gstatus"))
        await page.click("#back"); await page.wait_for_selector(".tabs")
        await page.click("#from"); await page.locator(".field:has(#from) .suggest button",has_text="My current location").click()
        await page.wait_for_function("document.querySelector('#from').value==='My location'")
        await page.fill("#to","battery park"); await page.wait_for_selector(".field:has(#to) .suggest button:has-text('Battery Park City')")
        await page.screenshot(path="/tmp/g2-list.png")
        print("LIST:",(await page.inner_text(".field:has(#to) .suggest")).replace("\n"," | "))
        await page.locator(".field:has(#to) .suggest button",has_text="The Battery").first.click()
        await page.wait_for_function("document.querySelector('#to').value==='The Battery'")
        await page.click("text=Show routes"); await page.wait_for_selector(".option")
        print("RESULTS:",(await page.inner_text("#view"))[:300].replace("\n"," | "))
        await page.click(".option >> nth=0"); await page.wait_for_selector(".steps")
        await page.screenshot(path="/tmp/g3-steps.png",full_page=True)
        print("STEPS:",(await page.inner_text(".steps")).replace("\n"," | ")[:500])
        print("KEY HEADER:",seen.get("hdr"),"| RECT:",seen.get("ac",{}).get("locationRestriction"),"| session:",bool(seen.get("ac",{}).get("sessionToken")),"| details:",seen.get("det"))
        print("ERRORS:",errs)
        await b.close()
asyncio.run(main())
