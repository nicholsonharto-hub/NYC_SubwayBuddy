# NYC_SubwayBuddy

An offline-first NYC subway helper, built by someone who just moved to New York and kept getting lost underground.

> **Status:** Step 1 in progress. The offline data builder is written; waiting on the MTA data file to run it on real data. This README is updated as the project moves forward.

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

- [ ] **Step 1 – Foundation:** Load MTA's public subway data (GTFS) and store it for offline use.
  - [x] Data builder script (`scripts/build_data.py`)
  - [ ] Run on the real MTA feed and check it
  - [ ] Test case: 125 St (4/5/6) → Elmhurst Av (M/R), Sunday
- [ ] **Step 2 – Simple routing:** Pick two stations and get train, direction, and stops.
- [ ] **Step 3 – Entrances & direction:** Add uptown/downtown entrance guidance.
- [ ] **Step 4 – Change destination:** Mid-ride re-routing with "stay inside / exit and walk / just walk" options.
- [ ] **Step 5 – Fare-aware logic:** Verify MTA/OMNY transfer rules, then label extra costs.
- [ ] **Step 6 – Location without GPS:** "I'm on this train" + stop counting + one-tap correction.
- [ ] **Step 7 – Alerts:** Stop countdown, vibrations, lock-screen display (native app).
- [ ] **Step 8 – Polish & real-world testing** on my own commutes.

## Planned tech (subject to change)

- **Data:** MTA public GTFS feeds (stations, routes, schedules, transfers, entrances)
- **Prototype:** Installable web app (PWA) that works offline
- **Later:** Native iPhone/Android app for reliable background alerts and lock-screen countdown

## Project structure

```
scripts/build_data.py   Converts MTA's GTFS feed into data/subway.json
data/subway.json        The offline subway dataset the app loads (generated)
```

### Building the offline data

1. Download MTA's subway feed: https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip
2. Run: `python scripts/build_data.py gtfs_subway.zip data/subway.json`

The output contains every station, each line's stop order per direction (including express/local variants), typical travel time between stops, free in-system transfers, and walking links between nearby stations (for the "exit and walk" option).

## Test trips

- **Sunday church:** 125 St (4/5/6) → Elmhurst Av (M/R, Queens)
- **Short hop:** Rockefeller Center → Times Square (should suggest walking)

## Open questions

- How complete is MTA's entrance data for telling uptown from downtown entrances?
- Exact OMNY transfer rules between nearby stations
- How reliable stop counting is using the phone's motion sensor

## Changelog

- **2026-12-10** – Project idea and plan written.
- **2026-12-10** – Added the offline data builder (`scripts/build_data.py`) and test trips.
