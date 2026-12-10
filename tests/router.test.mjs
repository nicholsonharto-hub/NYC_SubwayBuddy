// Run: node tests/router.test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Router, fmtTime } from "../app/js/router.js";

const data = JSON.parse(readFileSync(new URL("../app/data/subway.json", import.meta.url)));
const r = new Router(data);

const name = (sid) => r.stations[sid]?.n ?? sid;
function show(title, opts) {
  console.log(`\n=== ${title}`);
  for (const o of opts) {
    console.log(`- ${o.title}${o.fastest ? " (FASTEST)" : ""}: arrive ${fmtTime(o.arrive)}, ${o.minutes} min, ` +
      `${o.transfers} transfer(s), extra $${o.extraCost.toFixed(2)}`);
    for (const l of o.legs) {
      if (l.type === "ride") console.log(`    ride ${l.route} (${l.bound}, toward ${l.toward}) ${name(l.from)} ${fmtTime(l.depart)} -> ${name(l.to)} ${fmtTime(l.arrive)}, ${l.stops} stops`);
      else if (l.type === "transfer") console.log(`    change at ${name(l.from)} -> ${name(l.to)} (${Math.round(l.secs / 60)} min, free)`);
      else if (l.type === "walk") console.log(`    exit ${name(l.from)}, walk to ${name(l.to)} (${Math.round(l.secs / 60)} min)`);
      else console.log(`    ${l.type} ${Math.round(l.secs / 60)} min${l.meters ? ` (${l.meters} m)` : ""}`);
    }
  }
}

// A Sunday morning (feed valid Nov 2026 – May 2027)
const sunday = new Date(2026, 11, 13, 9, 30); // Sun 13 Dec 2026, 9:30 AM
const weekday = new Date(2026, 11, 14, 8, 15); // Mon 14 Dec 2026, 8:15 AM

// 1. Sunday church: 125 St (4/5/6) -> Elmhurst Av
const church = r.plan({ station: "621" }, { station: "G13" }, sunday);
show("Sunday 9:30 AM, 125 St (4/5/6) -> Elmhurst Av", church);
assert.ok(church.length > 0, "should find a route");
assert.ok(church[0].minutes > 20 && church[0].minutes < 90, "plausible travel time");
const lastRide = church[0].legs.filter((l) => l.type === "ride").at(-1);
assert.equal(lastRide.to, "G13", "ends at Elmhurst Av");

// 2. Same trip on a weekday
show("Weekday 8:15 AM, 125 St (4/5/6) -> Elmhurst Av", r.plan({ station: "621" }, { station: "G13" }, weekday));

// 3. Rockefeller Center -> Times Square (places, not stations): walking should win or be close
const rock = { name: "Rockefeller Center", lat: 40.7587, lon: -73.9787 };
const times = { name: "Times Square", lat: 40.7580, lon: -73.9855 };
const short = r.plan(rock, times, weekday);
show("Rockefeller Center -> Times Square", short);
assert.ok(short.some((o) => o.kind === "walk"), "offers walking");

// 4. Mid-ride change: on a downtown 6 from 125 St, just passed 125 St, now want Elmhurst Av
const p6 = r.patterns.findIndex((p) => p.r === "6" && p.b === "S" && p.s[0] === "601" && p.s.includes("621"));
assert.ok(p6 >= 0, "found a downtown 6 pattern");
const pos = r.patterns[p6].s.indexOf("621");
const ts = r.earliestTrip(p6, pos, 9 * 3600 + 30 * 60, sunday);
const mid = r.replan({ pi: p6, tripStart: ts, pos }, { station: "G13" }, sunday);
show("On a downtown 6 leaving 125 St, change to Elmhurst Av", mid);
assert.ok(mid.length > 0);
assert.ok(mid.every((o) => o.kind !== "inside" || o.extraCost === 0), "staying inside costs nothing extra");

// 5. Mid-ride: on the 6, actually want Grand Central area -> should offer getting off and walking options
const gct = { name: "Bryant Park", lat: 40.7536, lon: -73.9832 };
show("On a downtown 6, change to Bryant Park", r.replan({ pi: p6, tripStart: ts, pos: r.patterns[p6].s.indexOf("629") }, gct, sunday));

console.log("\nAll checks passed.");
