// NYC_SubwayBuddy routing engine.
// Runs entirely on the phone using the offline dataset (data/subway.json).
// Algorithm: RAPTOR (round-based public transit routing). Each round adds one
// more train, so results come out naturally as "fastest with N transfers".

export const FARE = 3.0; // MTA base fare in USD. Verify against MTA before relying on it.

const DAY = 86400;
const CHANGE_S = 60;          // minimum time to change trains on the same platform/station
const ENTRY_S = 120;          // street -> platform
const WALK_SPEED = 1.25;      // m/s
const WALK_DETOUR = 1.3;      // street walk vs straight line
const ACCESS_RADIUS_M = 900;  // how far we'll walk to/from a station for a place search
const DIRECT_WALK_MAX_M = 2000;
const FAR_ACCESS_M = 2500;      // max walk to a station when none are close
const MAX_ROUNDS = 5;         // up to 4 transfers

export function haversineM(lat1, lon1, lat2, lon2) {
  const r = 6371000, toR = Math.PI / 180;
  const dp = (lat2 - lat1) * toR, dl = (lon2 - lon1) * toR;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export const walkSeconds = (m) => Math.round((m * WALK_DETOUR) / WALK_SPEED);

export class Router {
  constructor(data) {
    this.d = data;
    this.stations = data.stations;
    this.routes = data.routes;
    this.patterns = data.patterns;

    // station -> [[patternIndex, position], ...]
    this.servedBy = {};
    this.patterns.forEach((p, pi) => p.s.forEach((sid, pos) => {
      (this.servedBy[sid] ||= []).push([pi, pos]);
    }));

    // station -> footpaths
    this.foot = {};
    const add = (a, b, secs, kind) => (this.foot[a] ||= []).push({ to: b, secs, kind });
    for (const [a, b, s] of data.transfers) add(a, b, s, "transfer");
    for (const [a, b, s] of data.walks) { add(a, b, s, "walk"); add(b, a, s, "walk"); }

    // complex -> stations
    this.complex = {};
    for (const [sid, s] of Object.entries(this.stations)) (this.complex[s.cx] ||= []).push(sid);
  }

  // ---- calendar ----------------------------------------------------------
  servicesFor(date) {
    const dow = (date.getDay() + 6) % 7; // Monday = 0
    return Object.entries(this.d.services).filter(([, days]) => days[dow]).map(([id]) => id);
  }

  // Trips to consider at "date": today's service, plus last night's trips still running after midnight.
  tripLists(pattern, date) {
    const today = this.servicesFor(date);
    const prev = this.servicesFor(new Date(date.getTime() - DAY * 1000));
    const lists = [];
    for (const s of today) if (pattern.t[s]) lists.push({ starts: pattern.t[s], shift: 0 });
    for (const s of prev) if (pattern.t[s]) lists.push({ starts: pattern.t[s], shift: -DAY });
    return lists;
  }

  // Earliest trip of a pattern that leaves position `pos` at or after time t. Returns its start time or null.
  earliestTrip(pi, pos, t, date) {
    const p = this.patterns[pi];
    const off = p.c[pos];
    let best = null;
    for (const { starts, shift } of this.tripLists(p, date)) {
      const target = t - off - shift;
      let lo = 0, hi = starts.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid] < target) lo = mid + 1; else hi = mid; }
      if (lo < starts.length) {
        const start = starts[lo] + shift;
        if (best === null || start < best) best = start;
      }
    }
    return best;
  }

  // ---- places ------------------------------------------------------------
  // A place is {station} or {lat, lon, name}. Returns [[stationId, seconds], ...]
  accessFor(place) {
    if (place.station) {
      const cx = this.stations[place.station].cx;
      return this.complex[cx].map((sid) => [sid, 0]);
    }
    const all = [];
    for (const [sid, s] of Object.entries(this.stations)) {
      all.push([sid, haversineM(place.lat, place.lon, s.lat, s.lon)]);
    }
    all.sort((a, b) => a[1] - b[1]);
    // Every station within a comfortable walk; if the place is far from the subway,
    // fall back to the few nearest stations (up to a ~30 min walk).
    let pick = all.filter(([, m]) => m <= ACCESS_RADIUS_M);
    if (pick.length < 3) pick = all.slice(0, 4).filter(([, m]) => m <= FAR_ACCESS_M);
    return pick.map(([sid, m]) => [sid, walkSeconds(m)]);
  }

  placeLatLon(place) {
    if (place.station) { const s = this.stations[place.station]; return [s.lat, s.lon]; }
    return [place.lat, place.lon];
  }

  // ---- RAPTOR ------------------------------------------------------------
  // seeds: [{station, time, label}] labels are placed in round `seedRound`.
  // allowWalks: may leave the system and walk to another station (costs a new fare).
  raptor({ seeds, seedRound, egress, date, allowWalks }) {
    const R = MAX_ROUNDS + 1;
    const tau = Array.from({ length: R }, () => ({}));
    const parent = Array.from({ length: R }, () => ({}));
    const best = {};
    const egressMap = Object.fromEntries(egress);
    let targetBest = Infinity;
    const updTarget = (sid, t) => { if (sid in egressMap) targetBest = Math.min(targetBest, t + egressMap[sid]); };

    let marked = new Set();
    for (const sd of seeds) {
      if ((tau[seedRound][sd.station] ?? Infinity) > sd.time) {
        tau[seedRound][sd.station] = sd.time;
        parent[seedRound][sd.station] = sd.label;
        best[sd.station] = Math.min(best[sd.station] ?? Infinity, sd.time);
        marked.add(sd.station);
        updTarget(sd.station, sd.time);
      }
    }

    const relaxFoot = (k, fromSet) => {
      const newly = [];
      for (const a of fromSet) {
        const lab = parent[k][a];
        if (lab && lab.type === "foot") continue; // no chaining footpaths
        for (const f of this.foot[a] || []) {
          if (f.kind === "walk" && !allowWalks) continue;
          const t = tau[k][a] + f.secs;
          if (t < (best[f.to] ?? Infinity) && t < targetBest) {
            tau[k][f.to] = t; best[f.to] = t;
            parent[k][f.to] = { type: "foot", from: a, secs: f.secs, kind: f.kind };
            newly.push(f.to); updTarget(f.to, t);
          }
        }
      }
      newly.forEach((s) => marked.add(s));
    };
    relaxFoot(seedRound, [...marked]);

    for (let k = seedRound + 1; k < R; k++) {
      // patterns touching marked stations, with the earliest marked position
      const q = new Map();
      for (const sid of marked) for (const [pi, pos] of this.servedBy[sid] || []) {
        if (!q.has(pi) || q.get(pi) > pos) q.set(pi, pos);
      }
      marked = new Set();
      for (const [pi, startPos] of q) {
        const p = this.patterns[pi];
        let tripStart = null, boardPos = -1;
        for (let pos = startPos; pos < p.s.length; pos++) {
          const sid = p.s[pos];
          if (tripStart !== null) {
            const arr = tripStart + p.c[pos];
            if (arr < (best[sid] ?? Infinity) && arr < targetBest) {
              tau[k][sid] = arr; best[sid] = arr;
              parent[k][sid] = { type: "ride", pi, tripStart, boardPos, alightPos: pos };
              marked.add(sid); updTarget(sid, arr);
            }
          }
          const prev = tau[k - 1][sid];
          if (prev !== undefined) {
            const prevLab = parent[k - 1][sid];
            const ready = prev + (prevLab && prevLab.type === "ride" ? CHANGE_S : 0);
            if (tripStart === null || ready <= tripStart + p.c[pos]) {
              const ts = this.earliestTrip(pi, pos, ready, date);
              if (ts !== null && (tripStart === null || ts < tripStart)) { tripStart = ts; boardPos = pos; }
            }
          }
        }
      }
      if (!marked.size) break;
      relaxFoot(k, [...marked]);
    }

    // Collect the best journey for each number of rounds (fastest vs. fewer transfers)
    const results = [];
    let bestSoFar = Infinity;
    for (let k = seedRound; k < R; k++) {
      let bestT = Infinity, bestS = null;
      for (const [sid, eg] of egress) {
        const t = tau[k][sid];
        // Don't end a trip on a free in-station transfer: you'd just leave from where you are.
        if (parent[k][sid]?.kind === "transfer") continue;
        if (t !== undefined && t + eg < bestT) { bestT = t + eg; bestS = sid; }
      }
      if (bestS && bestT < bestSoFar) {
        bestSoFar = bestT;
        results.push({ arrive: bestT, legs: this.rebuild(tau, parent, k, bestS, egressMap[bestS]) });
      }
    }
    return results;
  }

  rebuild(tau, parent, k, sid, egressSecs) {
    const legs = [];
    let s = sid;
    while (k >= 0) {
      const lab = parent[k][s];
      if (!lab) break;
      if (lab.type === "foot") {
        legs.unshift({ type: lab.kind, from: lab.from, to: s, secs: lab.secs, arrive: tau[k][s] });
        s = lab.from;
        continue;
      }
      if (lab.type === "ride") {
        const p = this.patterns[lab.pi];
        legs.unshift({
          type: "ride", route: p.r, bound: p.b, toward: p.to,
          from: p.s[lab.boardPos], to: p.s[lab.alightPos],
          depart: lab.tripStart + p.c[lab.boardPos], arrive: lab.tripStart + p.c[lab.alightPos],
          stops: lab.alightPos - lab.boardPos,
          stopList: p.s.slice(lab.boardPos, lab.alightPos + 1),
          pi: lab.pi, boardPos: lab.boardPos, alightPos: lab.alightPos, tripStart: lab.tripStart,
        });
        s = p.s[lab.boardPos];
        k -= 1;
        continue;
      }
      if (lab.type === "onboard") {
        // already on this train: the ride leg is the one right after; nothing to add
        break;
      }
      if (lab.type === "access") {
        if (lab.secs > 0) legs.unshift({ type: "access", to: s, secs: lab.secs });
        break;
      }
      break;
    }
    if (egressSecs > 0) legs.push({ type: "egress", from: sid, secs: egressSecs });
    return legs;
  }

  // ---- public API --------------------------------------------------------

  // Plan a new trip. `when` is a Date. Returns options sorted fastest first.
  plan(from, to, when = new Date()) {
    const t0 = secondsOfDay(when);
    const access = this.accessFor(from);
    const egress = this.accessFor(to);
    const seeds = access.map(([sid, secs]) => ({
      station: sid, time: t0 + secs + ENTRY_S, label: { type: "access", secs: secs + ENTRY_S },
    }));
    const base = { seeds, seedRound: 0, egress, date: when };
    const inside = this.raptor({ ...base, allowWalks: false });
    const exit = this.raptor({ ...base, allowWalks: true });
    return this.buildOptions({ t0, inside, exit, from, to, onboard: false });
  }

  // Already on a train: pattern index, trip start, and position of the last station passed.
  // Returns options for a new destination, including "get off and walk".
  replan({ pi, tripStart, pos }, to, when = new Date()) {
    const p = this.patterns[pi];
    const t0 = secondsOfDay(when);
    const egress = this.accessFor(to);
    // The train is an implicit ride from `pos`; every later stop is reachable without a transfer.
    const seeds = [];
    for (let i = pos + 1; i < p.s.length; i++) {
      seeds.push({
        station: p.s[i], time: tripStart + p.c[i],
        label: { type: "ride", pi, tripStart, boardPos: pos, alightPos: i },
      });
    }
    const base = { seeds, seedRound: 1, egress, date: when };
    const inside = this.raptor({ ...base, allowWalks: false });
    const exit = this.raptor({ ...base, allowWalks: true });
    // "Get off at the next stop and walk" — street walk straight to the destination
    const [dlat, dlon] = this.placeLatLon(to);
    const walkOpts = [];
    for (let i = pos + 1; i < Math.min(p.s.length, pos + 4); i++) {
      const s = this.stations[p.s[i]];
      const m = haversineM(s.lat, s.lon, dlat, dlon);
      if (m <= DIRECT_WALK_MAX_M) {
        const arrStation = tripStart + p.c[i];
        walkOpts.push({
          arrive: arrStation + ENTRY_S + walkSeconds(m),
          legs: [
            { type: "ride", route: p.r, bound: p.b, toward: p.to, from: p.s[pos], to: p.s[i],
              depart: tripStart + p.c[pos], arrive: arrStation, stops: i - pos, stopList: p.s.slice(pos, i + 1),
              pi, boardPos: pos, alightPos: i, tripStart },
            { type: "street", from: p.s[i], secs: ENTRY_S + walkSeconds(m), meters: Math.round(m) },
          ],
        });
      }
    }
    walkOpts.sort((a, b) => a.arrive - b.arrive);
    return this.buildOptions({ t0, inside, exit, from: null, to, onboard: true, walkOpt: walkOpts[0] });
  }

  buildOptions({ t0, inside, exit, from, to, onboard, walkOpt }) {
    const options = [];
    // A street walk between stations costs a new fare only if you'd already paid (a ride
    // before it, or you were already on a train) and you ride again after it.
    const extraFares = (legs) => legs.filter((l, i) => l.type === "walk" &&
      (onboard || legs.slice(0, i).some((x) => x.type === "ride")) &&
      legs.slice(i + 1).some((x) => x.type === "ride")).length;
    const transfers = (legs) => Math.max(0, legs.filter((l) => l.type === "ride").length - 1);

    // A subway option must include at least one train
    const hasRide = (r) => r.legs.some((l) => l.type === "ride");
    inside = inside.filter(hasRide);
    exit = exit.filter(hasRide);
    const fastestInside = inside[inside.length - 1];
    if (fastestInside) {
      options.push({ kind: "inside", title: "Stay inside the system", ...fastestInside });
      // A slower option with fewer transfers, if it's not much slower
      const simpler = inside.find((r) => transfers(r.legs) < transfers(fastestInside.legs));
      if (simpler && simpler.arrive - fastestInside.arrive <= 10 * 60) {
        options.push({ kind: "simple", title: transfers(simpler.legs) === 0 ? "Direct, no change" : "Fewer transfers", ...simpler });
      }
    }
    const fastestExit = exit[exit.length - 1];
    if (fastestExit && extraFares(fastestExit.legs) > 0 &&
        (!fastestInside || fastestExit.arrive < fastestInside.arrive - 60)) {
      options.push({ kind: "exit", title: "Exit, walk, pay again", ...fastestExit });
    }
    if (walkOpt) options.push({ kind: "walkoff", title: "Get off and walk", ...walkOpt });
    if (!onboard && from) {
      const [a1, o1] = this.placeLatLon(from), [a2, o2] = this.placeLatLon(to);
      const m = haversineM(a1, o1, a2, o2);
      if (m <= DIRECT_WALK_MAX_M) {
        options.push({ kind: "walk", title: "Just walk", arrive: t0 + walkSeconds(m),
          legs: [{ type: "street", secs: walkSeconds(m), meters: Math.round(m) }] });
      }
    }

    for (const o of options) {
      o.minutes = Math.round((o.arrive - t0) / 60);
      o.transfers = transfers(o.legs);
      const rides = o.legs.some((l) => l.type === "ride");
      o.fares = (onboard ? 0 : rides ? 1 : 0) + extraFares(o.legs);
      o.extraCost = (onboard ? o.fares : Math.max(0, o.fares - (rides ? 1 : 0))) * FARE;
      o.cost = o.fares * FARE;
    }
    // Fastest first; if two arrive at the same minute, the one with fewer changes wins
    options.sort((a, b) => Math.round(a.arrive / 60) - Math.round(b.arrive / 60) || a.transfers - b.transfers || a.extraCost - b.extraCost);
    // Drop duplicates: same trains to the same stations (keep the earliest)
    const seen = new Set();
    const unique = options.filter((o) => {
      const sig = o.legs.filter((l) => l.type === "ride").map((l) => `${l.route}:${l.from}>${l.to}`).join("|") || o.kind;
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
    if (unique.length) unique[0].fastest = true;
    return unique;
  }

  // ---- search -------------------------------------------------------------
  stationLabel(sid) {
    const s = this.stations[sid];
    return `${s.n}`;
  }

  linesAt(sid) {
    const cx = this.stations[sid].cx;
    const set = new Set();
    for (const id of this.complex[cx]) for (const r of this.stations[id].lines) set.add(r);
    return [...set].filter((r) => !r.endsWith("X")).sort(lineSort);
  }
}

export function secondsOfDay(d) {
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

export function fmtTime(secs) {
  secs = ((secs % DAY) + DAY) % DAY;
  let h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")} ${ap}`;
}

export function lineSort(a, b) {
  const na = /^\d/.test(a), nb = /^\d/.test(b);
  if (na !== nb) return na ? -1 : 1;
  return a.localeCompare(b, "en", { numeric: true });
}
