# NYC_SubwayBuddy

An offline-first NYC subway helper, built by someone who just moved to New York and kept getting lost underground.

> **Status:** v0.3. Plan a trip, see the fastest option, start a trip with a stop countdown, and change destination mid-ride – all offline. This README is updated as the project moves forward.

## Try it

Once GitHub Pages is on, open **https://nicholsonharto-hub.github.io/NYC_SubwayBuddy/app/** on your phone, then:

- **iPhone (Safari):** Share button → **Add to Home Screen**
- **Android (Chrome):** menu ⋮ → **Install app** / **Add to Home screen**

Open it once with internet. After that it works with no signal at all.

### What works now (v0.1)

- **Start from where you are:** 📍 *My current location* uses GPS, which works without internet above ground
- **Go to any restaurant, shop or address:** e.g. "Joe's Pizza" or "350 5th Ave". Searching a new place needs signal; once used, it's saved on your phone and searchable offline (★ to keep it as a favorite)
- **Google Maps search (optional):** add your own Google API key in Settings ⚙ and searches use the same place data as Google Maps, e.g. "Battery Park" lists The Battery, Battery Park City, the Statue of Liberty ferry… so you pick the exact spot
- **Paste a Google Maps link** or coordinates to pin a location
- **Stations and landmarks** ("Times Square", "Rockefeller Center") always searchable offline
- **Walking directions to and from the station:** "Walk 7 min (387 m) west to 125 St station", "Exit and walk 2 min southeast to Joe's Pizza"
- **Fastest route with real schedule times:** "Train at 9:37 AM, arrive 10:14 AM"
- **Options side by side,** fastest first: stay inside (no extra fare), fewer transfers, exit & pay again, just walk
- **Step-by-step directions:** uptown/downtown platform, which train toward where, how many stops, where to change (free, don't exit)
- **Start trip:** countdown of stops, "Next stop is yours" and "Get off here!" alerts (vibration + notification where the phone allows), "I'm here" button to correct the timing
- **I'm on a train:** pick your line, direction and last stop, then a new destination – works underground with no signal
- **Saved & recent destinations** (e.g. Home, Work, Church), stored only on your phone

### Known limits (v0.1)

- Times come from the MTA's regular timetable; live delays and weekend service changes are not included yet.
- Holiday schedules (calendar exceptions) are not applied yet.
- Searching a *new* restaurant or address needs internet (uses the free OpenStreetMap-based Photon search; only the search text is sent). Walking directions are a straight-line direction (e.g. "heading northwest"), not street-by-street yet.
- **iPhone:** web apps can't vibrate, and alerts only fire while the app is open on screen. Reliable lock-screen alerts need the native app version (planned).
- Fare labels assume a $3.00 base fare and that leaving the station means paying again; to be verified against current MTA/OMNY rules.

---

## The problem

New to NYC, I kept running into the same problems on the subway:

- **Uptown vs. downtown is confusing.** The two directions often have separate entrances on different sides of the street, and it's easy to walk into the wrong one.
- **No signal underground.** If plans change while I'm on the train, Google Maps can't re-route until I reach a station with signal.
- **Not knowing where to get off.** It's stressful to count stops and worry about missing mine.
- **Paying twice.** Leaving the station by mistake means paying the $3 fare again. Sometimes it's worth it to exit and walk; sometimes it's better to stay inside and transfer. I want to see the choice clearly.

Existing apps (Google Maps, Citymapper, the MTA app) are good at routing, but they rely on a connection and don't focus on these problems.

## What the app does

1. **Works fully offline.** The whole subway network (stations, lines, directions, transfers, entrances) is stored on the phone. No signal needed to plan or re-plan.
2. **Point A to point B.** Search a station or a landmark (e.g. "Rockefeller Center" to "Times Square") and get: which station, which entrance, which train, which direction, and where to get off.
3. **Uptown/downtown entrance guidance.** Shows which street corner or stairway leads to the platform for your direction, where the data supports it.
4. **Change destination anytime.** Mid-ride, tap a new destination and get options right away, even with no signal:
   - **Stay inside** – transfer without leaving the system ($0 extra)
   - **Exit and walk** – get off, walk to another station (may cost another fare)
   - **Just walk** – when the destination is close
   Each option shows estimated time, extra cost, and the next step.
5. **Knows where you are without GPS.** You tell it which train you boarded; it counts stops and lets you correct it with one tap.
6. **Stop alerts.** Friendly countdown and vibrations: "2 more stops," "Next stop is yours," "Get off here!" Plus a missed-stop rescue.

## Design principles

- **Offline first.** If it needs the internet, it's a bonus, not a requirement.
- **Fast decisions.** One tap to change destination; one-line answers.
- **Honest.** Show when service info was last updated. Never claim a transfer is free unless confirmed.
- **Human tone.** Talk like a friend riding along, not a robot.
- **Built for me first.** Test on my own commutes before anything else.

## Roadmap

Everything below works **offline**. Anything that changes day to day (service changes, elevator outages) is downloaded whenever there is signal, kept on the phone, and shown with a "last updated" label.

### Core (my daily problem)
- [x] **Step 1 – Foundation:** MTA subway data (GTFS) converted to one 260 KB offline file with full weekday/Saturday/Sunday timetables.
  - [x] Test case: 125 St (4/5/6) → Elmhurst Av, Sunday 9:30 AM → 5 to 59 St, free change to R, arrive 10:14 AM
- [x] **Step 2 – Routing:** Fastest route using real schedule times (RAPTOR algorithm, runs on the phone).
- [x] **Step 3 – Change destination:** Mid-ride re-routing with "stay inside / exit and pay / get off and walk" options, fastest first.
- [ ] **Step 4 – Fare-aware logic:** Basic version done (exit = pay again). Still to verify MTA/OMNY transfer rules and fare amount.
- [x] **Step 5 – Location without GPS (basic):** "I'm on a train" + schedule-based position + "I'm here" correction. Motion-sensor stop counting still to come.
- [ ] **Step 6 – Alerts:** Basic version done (countdown, in-app alert, vibration/notification where supported). Missed-stop rescue and lock-screen alerts still to come.
- [ ] **Step 6b – Native phone app:** wrap the same code (e.g. Capacitor) for reliable vibrations and lock-screen alerts on iPhone.

### Finding your way inside and out of the station
- [ ] **Step 7 – Platform guidance:** Which platform serves which line and direction (uptown vs. downtown).
- [ ] **Step 8 – Exit guidance:** Which exit/stairs gets you closest to your destination, using MTA's entrance & exit data.
- [ ] **Step 9 – Best car to ride in:** Which car stops nearest the exit or transfer stairs. No official dataset, so this is collected by hand, starting with my own stations.

### Who's traveling (accessibility mode)
- [ ] **Step 10 – Traveler profiles** that change the route:
  - Just me – fastest, stairs fine
  - With family / kids / stroller – prefer elevators, avoid long stairs
  - With older people – fewer transfers, less walking, elevators/escalators
  - Wheelchair – step-free only (elevators, ramps)
  - Big luggage (e.g. from the airport) – elevators and ramps
- [ ] **Step 11 – Elevator outages:** Download MTA's outage list when online, avoid broken elevators.

### Staying up to date
- [ ] **Step 12 – Plain-language service changes:** e.g. "This Sunday the R skips Elmhurst Av – take the M." English first.
- [ ] **Step 13 – Saved trips:** Home, Work, Church – one tap.

### Later (when sharing with others)
- [ ] Indonesian language (then others)
- [ ] "First week in NYC" guide (OMNY, uptown/downtown, express vs. local)
- [ ] Weekly fare-cap tracker (verify current OMNY rules first)
- [ ] Design and interface (not decided yet)
- [ ] Phone app version for lock-screen countdown and reliable vibrations

## Planned tech (subject to change)

- **Data:** MTA public GTFS feeds (stations, routes, schedules, transfers, entrances)
- **Routing:** RAPTOR algorithm in plain JavaScript, no server
- **Place search:** Photon (OpenStreetMap) when online; GPS and saved places offline
- **Prototype:** Installable web app (PWA) that works offline, hosted free on GitHub Pages
- **Later:** Native iPhone/Android app for reliable background alerts and lock-screen countdown

## Setting up Google Maps search (optional, about 10 minutes)

The app works without this (it uses free OpenStreetMap search). With a Google key, place search matches Google Maps.

1. Go to https://console.cloud.google.com and sign in with your Google account.
2. Create a project (e.g. "Subway Buddy").
3. Set up billing for the project. Google requires a card on file, but personal use should stay inside the free monthly allowance (Autocomplete: 10,000 requests/month free; session usage free). Set a **budget alert** (Billing → Budgets & alerts, e.g. $1) so you're warned if anything is ever charged.
4. **APIs & Services → Library →** enable **Places API (New)**.
5. **APIs & Services → Credentials → Create credentials → API key.**
6. Restrict the key (important, because it's used from a web page):
   - *Application restrictions:* **Websites** → add `https://nicholsonharto-hub.github.io/*`
   - *API restrictions:* **Restrict key** → only **Places API (New)**
7. Copy the key, open the app → **⚙ Settings** → paste → **Save & test**.

The key is stored only on your phone. It is never written into the code or this repository.

## Project structure

```
app/                    The app (installable web app, works offline)
  index.html            Single page
  css/app.css           Styles (dark/light)
  js/app.js             Screens, search, trip mode, alerts
  js/router.js          Routing engine (RAPTOR) – runs on the phone
  js/places.js          Landmarks you can search by name
  data/subway.json      Offline subway data (generated)
  sw.js                 Service worker: saves everything for offline use
  manifest.webmanifest  Lets the phone install it like an app
scripts/build_data.py   Converts MTA's GTFS feed into app/data/subway.json
tests/router.test.mjs   Routing tests on real data (node tests/router.test.mjs)
tests/e2e_browser.py    Browser test incl. offline (Playwright)
tests/e2e_places.py     Browser test: GPS start, place search, offline reuse
```

### Updating the subway data

The MTA publishes a new timetable a few times a year (current one: Nov 1, 2026 – May 15, 2027).

1. Download: https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip
2. Run: `python scripts/build_data.py gtfs_subway.zip app/data/subway.json`
3. Bump `VERSION` in `app/sw.js` (and `APP_VERSION` in `app/js/app.js`) so phones pick up the new data.

Phones update automatically: the next time the app is opened with signal, it downloads the new version and reloads once (never in the middle of a trip). The version number is shown at the bottom of the home screen.

### Running it on a computer

```
cd app && python3 -m http.server 8765
# open http://localhost:8765
```

## Test trips

- **Sunday church:** 125 St (4/5/6) → Elmhurst Av (M/R, Queens)
- **Short hop:** Rockefeller Center → Times Square (should suggest walking)

## Open questions

- How complete is MTA's entrance data for telling uptown from downtown entrances?
- Exact OMNY transfer rules between nearby stations
- How reliable stop counting is using the phone's motion sensor
- Does MTA's entrance data say which entrance serves uptown vs. downtown?
- Best-car data: no official source found yet – collect by hand, starting with my stations
- Which MTA accessibility and elevator-outage feeds to use, and how often they update

## Changelog

- **2026-12-10** – Project idea and plan written.
- **2026-12-10** – Added the offline data builder (`scripts/build_data.py`) and test trips.
- **2026-12-10** – Expanded roadmap: platform, exit and best-car guidance; traveler profiles (family, older people, wheelchair, luggage); elevator outages; service changes; saved trips.
- **2026-12-10** – **v0.1:** first working app. Offline data with full timetables, routing engine with tests, trip planning, options (fastest first), step-by-step directions, trip countdown with alerts, mid-ride change of destination, saved places. Tested in a phone-sized browser, including fully offline.
- **2026-12-10** – **v0.2:** plan from/to real places, not just stations. My current location (GPS), online search for restaurants/shops/addresses, map-link pasting, searched places reusable offline, walking directions to and from stations.
- **2026-12-10** – **v0.2.1:** the app now updates itself on the next open with signal and shows its version number on the home screen.
- **2026-12-10** – **v0.3:** optional Google Maps place search (your own key, stored only on the phone) with a Settings screen; "Direct, no change" option shown first when it's just as fast; wording fixes.
