// NYC_SubwayBuddy app: screens, search, trip tracking and alerts.
// Everything here runs on the phone with the offline dataset; no network calls.
import { Router, fmtTime, secondsOfDay, lineSort, FARE, haversineM } from "./router.js";
import { LANDMARKS } from "./places.js";

export const APP_VERSION = "0.3.0";

const $view = document.getElementById("view");
const $title = document.getElementById("title");
const $back = document.getElementById("back");
const $toast = document.getElementById("toast");
document.getElementById("settings-btn").addEventListener("click", () => { if (state.screen !== "settings") go("settings"); });

let R = null;          // Router
let DATA = null;
const state = {
  tab: "plan",          // "plan" | "train"
  from: null, to: null, // places: {station, label} or {lat, lon, name}
  when: null,           // null = now, else Date
  options: [],
  chosen: null,
  trip: null,           // active trip being tracked
  train: { route: null, pi: null, pos: null },
  history: [],
};

// ---------- small helpers -------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mins = (s) => Math.max(1, Math.round(s / 60));
const money = (n) => `$${n.toFixed(2)}`;

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("sb:" + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sb:" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

function toast(msg, ms = 2800) {
  $toast.textContent = msg; $toast.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => ($toast.hidden = true), ms);
}

function bullet(route, big = false) {
  const r = R.routes[route] || { n: route, c: "#808183", tc: "#FFFFFF" };
  const name = r.n.replace(/X$/, "");
  const diamond = route.endsWith("X") ? ";border-radius:6px;transform:rotate(45deg)" : "";
  const inner = diamond ? `<span style="transform:rotate(-45deg)">${esc(name)}</span>` : esc(name);
  return `<span class="bullet${big ? " big" : ""}" style="background:${r.c};color:${r.tc}${diamond}" aria-label="${esc(name)} train">${inner}</span>`;
}
const bullets = (routes) => `<span class="bullets">${routes.map((x) => bullet(x)).join("")}</span>`;
const stName = (sid) => R.stations[sid]?.n ?? sid;
const placeName = (p) => (p.station ? stName(p.station) : p.label || p.name);

// Rough outline of Manhattan, so we only say "uptown/downtown" where New Yorkers use those words.
const MANHATTAN = [[-74.0194, 40.7006], [-73.9712, 40.7101], [-73.9718, 40.7280], [-73.9442, 40.7759],
  [-73.9291, 40.7955], [-73.9332, 40.8350], [-73.9097, 40.8743], [-73.9327, 40.8794], [-74.0101, 40.7570], [-74.0192, 40.7064]];
function inManhattan(lat, lon) {
  let inside = false;
  for (let i = 0, j = MANHATTAN.length - 1; i < MANHATTAN.length; j = i++) {
    const [xi, yi] = MANHATTAN[i], [xj, yj] = MANHATTAN[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function compass(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
  const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
    Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(deg / 45) % 8];
}
function walkTo(fromPlace, sid) {
  const st = R.stations[sid];
  const [a, b] = fromPlace.station ? [R.stations[fromPlace.station].lat, R.stations[fromPlace.station].lon] : [fromPlace.lat, fromPlace.lon];
  return { m: Math.round(haversineM(a, b, st.lat, st.lon)), dir: compass(a, b, st.lat, st.lon) };
}
function directionWords(leg) {
  const s = R.stations[leg.from];
  if (s && inManhattan(s.lat, s.lon) && leg.route !== "GS") {
    return leg.bound === "N" ? "Uptown platform" : "Downtown platform";
  }
  return leg.bound === "N" ? "Northbound platform" : "Southbound platform";
}

// ---------- search index ---------------------------------------------------
let INDEX = [];
function norm(s) {
  return s.toLowerCase()
    .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
    .replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "av").replace(/\bave\b/g, "av")
    .replace(/\bsquare\b/g, "sq").replace(/\bboulevard\b/g, "blvd").replace(/\bparkway\b/g, "pkwy")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}
function buildIndex() {
  const seen = new Set();
  INDEX = [];
  for (const [sid, s] of Object.entries(R.stations)) {
    const key = s.n + "|" + s.cx;
    if (seen.has(key)) continue;
    seen.add(key);
    INDEX.push({ kind: "station", label: s.n, lines: R.linesAt(sid), place: { station: sid }, key: norm(s.n) });
  }
  for (const l of LANDMARKS) INDEX.push({ kind: "place", label: l.name, place: { ...l }, key: norm(l.name) });
  for (const sp of store.get("saved", [])) INDEX.push({ kind: "saved", label: sp.label, place: sp.place, key: norm(sp.label) });
  for (const rp of store.get("recent", [])) {
    if (!rp.place.station) INDEX.push({ kind: "recent", label: rp.label, sub: rp.sub, place: rp.place, key: norm(rp.label) });
  }
}
function search(q) {
  const nq = norm(q);
  if (!nq) return [];
  const words = nq.split(" ");
  const scored = [];
  for (const it of INDEX) {
    const k = it.key;
    let score = 0;
    if (k === nq) score = 100;
    else if (k.startsWith(nq)) score = 80;
    else if (words.every((w) => k.split(" ").some((kw) => kw.startsWith(w)))) score = 60;
    else if (k.includes(nq)) score = 40;
    if (!score) continue;
    if (it.kind === "saved") score += 15;
    if (it.kind === "recent") score += 10;
    if (it.kind === "place") score += 5;
    scored.push([score, it]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].label.localeCompare(b[1].label)).slice(0, 12).map((x) => x[1]);
}

// ---------- navigation -------------------------------------------------------
function go(screen, push = true) {
  if (push && state.screen) state.history.push(state.screen);
  state.screen = screen;
  $back.hidden = state.history.length === 0;
  render();
  window.scrollTo(0, 0);
}
$back.addEventListener("click", () => {
  const prev = state.history.pop();
  if (prev) { state.screen = prev; $back.hidden = state.history.length === 0; render(); }
});

function render() {
  const s = state.screen;
  if (s === "home") return renderHome();
  if (s === "results") return renderResults();
  if (s === "detail") return renderDetail();
  if (s === "trip") return renderTrip();
  if (s === "settings") return renderSettings();
}

// ---------- SETTINGS ------------------------------------------------------------
function renderSettings() {
  $title.textContent = "Settings";
  const key = store.get("gkey", "");
  $view.innerHTML = `<div class="card">
      <h2 style="margin-top:0">Google Maps search</h2>
      <p class="muted" style="font-size:15px">Add your own Google API key to search places exactly like Google Maps
      (restaurants, shops, addresses). The key is saved only on this phone.
      Without a key, the app uses a free OpenStreetMap search.</p>
      <div class="field"><label for="gkey">Google API key</label>
        <input id="gkey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…" value="${esc(key)}"></div>
      <div class="row"><button class="btn" id="gsave" type="button">Save & test</button>
        ${key ? `<button class="btn secondary" id="gdel" type="button">Remove</button>` : ""}</div>
      <p id="gstatus" class="note" ${key ? "" : "hidden"}>${key ? "A key is saved. Searches use Google Maps." : ""}</p>
    </div>
    <div class="card"><h2 style="margin-top:0">About</h2>
      <p class="muted" style="font-size:15px">Version ${APP_VERSION}. Subway data from the MTA, valid ${fmtDate(DATA.valid_from)} – ${fmtDate(DATA.valid_to)}.
      Trip planning, the "I'm on a train" screen, saved places and stop alerts all work without signal.</p></div>`;
  const status = document.getElementById("gstatus");
  document.getElementById("gsave").addEventListener("click", async () => {
    const k = document.getElementById("gkey").value.trim();
    if (!k) return toast("Paste your key first.");
    status.hidden = false; status.textContent = "Testing with a search for \"Battery Park\"…";
    try {
      const r = await searchGoogle("Battery Park", undefined, k);
      googleSession = null;
      store.set("gkey", k);
      status.textContent = `Works! Google found ${r.length} places, e.g. "${r[0]?.label || "—"}". Searches now use Google Maps.`;
    } catch (e) {
      status.textContent = e.google
        ? `Google said no (error ${e.status}). Check the key, that "Places API (New)" is enabled, and that the key allows this website.`
        : "Couldn't reach Google. Are you online?";
    }
  });
  document.getElementById("gdel")?.addEventListener("click", () => { store.set("gkey", ""); renderSettings(); toast("Key removed."); });
}

// ---------- place field (autocomplete) ---------------------------------------
// Sources, in order: my current location (GPS works without internet), a pasted
// map link or coordinates, saved/recent places, stations and landmarks (all offline),
// then any restaurant, shop or address via online search when there's signal.
const NYC_BBOX = "-74.26,40.49,-73.70,40.92";

function parseCoords(text) {
  const t = decodeURIComponent(text);
  const pats = [/@(-?\d+\.\d+),(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/];
  for (const re of pats) {
    const m = t.match(re);
    if (m) {
      const lat = +m[1], lon = +m[2];
      if (lat > 40.4 && lat < 41 && lon > -74.4 && lon < -73.6) return { lat, lon, name: "Pinned location" };
    }
  }
  return null;
}

// Google Places (New): same place data as Google Maps. Needs your own API key, which is
// stored only on this phone (Settings), never in the code or on GitHub.
const NYC_RECT = { low: { latitude: 40.49, longitude: -74.26 }, high: { latitude: 40.92, longitude: -73.70 } };
let googleSession = null;
const newSession = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

async function searchGoogle(q, signal, key) {
  googleSession ||= newSession();
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({ input: q, sessionToken: googleSession, locationRestriction: { rectangle: NYC_RECT }, includedRegionCodes: ["us"] }),
  });
  if (!res.ok) throw Object.assign(new Error("google " + res.status), { google: true, status: res.status });
  const js = await res.json();
  return (js.suggestions || []).filter((x) => x.placePrediction).map(({ placePrediction: p }) => ({
    kind: "google",
    label: p.structuredFormat?.mainText?.text || p.text?.text || "Place",
    sub: (p.structuredFormat?.secondaryText?.text || "").replace(/, USA$/, ""),
    placeId: p.placeId,
  }));
}

async function googleDetails(placeId, key) {
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(googleSession || "")}`;
  const res = await fetch(url, { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "id,displayName,formattedAddress,location" } });
  googleSession = null; // a session ends when a place is picked
  if (!res.ok) throw new Error("google details " + res.status);
  const d = await res.json();
  return { lat: d.location.latitude, lon: d.location.longitude, name: d.displayName?.text || "Place",
    sub: (d.formattedAddress || "").replace(/, USA$/, ""), gid: d.id };
}

async function searchOnline(q, signal) {
  const key = store.get("gkey", "");
  if (key) return searchGoogle(q, signal, key);
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en&lat=40.75&lon=-73.98&bbox=${NYC_BBOX}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("search failed");
  const js = await res.json();
  return (js.features || []).map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry.coordinates;
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const name = p.name || street || "Unnamed place";
    const sub = [p.name ? street : "", p.district || p.locality || p.city].filter(Boolean).join(", ");
    return { kind: "online", label: name, sub, place: { lat, lon, name, sub } };
  });
}

function getMyLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no gps"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: "My location", gps: true }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}

function placeField(id, label, value, onPick, placeholder, { allowGps = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "field";
  wrap.innerHTML = `<label for="${id}">${label}</label>
    <input id="${id}" autocomplete="off" enterkeyhint="search" placeholder="${esc(placeholder)}" value="${value ? esc(placeName(value)) : ""}">
    <div class="suggest" hidden></div>`;
  const input = wrap.querySelector("input");
  const box = wrap.querySelector(".suggest");
  let items = [], ctrl = null, timer = null;

  const pick = (it) => {
    input.value = it.label; box.hidden = true;
    onPick({ ...it.place, label: it.label, ...(it.sub ? { sub: it.sub } : {}) });
  };
  const draw = (status = "") => {
    const rows = items.map((it, i) => {
      const icon = { saved: "★ ", recent: "↺ ", place: "📍 ", online: "📍 ", google: "📍 ", gps: "🧭 ", pin: "📌 " }[it.kind] || "";
      const right = it.lines ? bullets(it.lines) : `<small>${esc(it.sub || { saved: "Saved", recent: "Recent", place: "Place", gps: "Uses GPS, works offline", pin: "From link" }[it.kind] || "")}</small>`;
      return `<button type="button" data-i="${i}"><span>${icon}${esc(it.label)}</span>${right}</button>`;
    }).join("");
    box.innerHTML = rows + (status ? `<div class="muted" style="padding:10px 14px;font-size:14px">${status}</div>` : "");
    box.hidden = !rows && !status;
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", async () => {
      const it = items[+b.dataset.i];
      if (it.kind === "google") {
        input.value = "Getting location…";
        try { const pl = await googleDetails(it.placeId, store.get("gkey", "")); pick({ kind: "google", label: it.label, sub: pl.sub, place: pl }); }
        catch { input.value = ""; toast("Couldn't get that place from Google. Check your signal."); }
        return;
      }
      if (it.kind === "gps") {
        input.value = "Finding you…";
        try { pick({ kind: "gps", label: "My location", place: await getMyLocation() }); }
        catch { input.value = ""; toast("Couldn't get your location. Check that location is allowed for this app."); }
        return;
      }
      pick(it);
    }));
  };
  const update = () => {
    const q = input.value.trim();
    items = [];
    if (allowGps) items.push({ kind: "gps", label: "My current location" });
    const pin = parseCoords(q);
    if (pin) items.push({ kind: "pin", label: "Pinned location", place: pin });
    items.push(...search(q));
    draw();
    clearTimeout(timer); if (ctrl) ctrl.abort();
    if (q.length < 3 || pin) return;
    if (!navigator.onLine) { draw("No signal: showing stations, landmarks and places you've used before."); return; }
    timer = setTimeout(async () => {
      ctrl = new AbortController();
      draw(store.get("gkey", "") ? "Searching Google Maps…" : "Searching restaurants, shops & addresses…");
      try {
        const online = await searchOnline(q, ctrl.signal);
        const have = new Set(items.map((i) => i.label.toLowerCase()));
        items.push(...online.filter((o) => !have.has(o.label.toLowerCase())));
        draw(online.length ? "" : "No more matches.");
      } catch (e) {
        if (e.name === "AbortError") return;
        if (e.google) draw(`Google search didn't work (error ${e.status}). Check your key in Settings ⚙.`);
        else draw("Couldn't search online right now. Stations and saved places still work.");
      }
    }, 350);
  };
  input.addEventListener("input", update);
  input.addEventListener("focus", () => { input.select(); update(); });
  input.addEventListener("blur", () => setTimeout(() => (box.hidden = true), 250));
  return wrap;
}

// ---------- HOME --------------------------------------------------------------
function renderHome() {
  $title.textContent = "Subway Buddy";
  $view.innerHTML = `
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="plan" aria-selected="${state.tab === "plan"}">Plan a trip</button>
      <button role="tab" data-tab="train" aria-selected="${state.tab === "train"}">I'm on a train</button>
    </div>
    <div id="pane"></div>
    <p class="footer">Version ${APP_VERSION} · Timetable valid ${fmtDate(DATA.valid_from)} – ${fmtDate(DATA.valid_to)} · Works without signal</p>`;
  $view.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { state.tab = b.dataset.tab; renderHome(); }));
  const pane = $view.querySelector("#pane");
  if (state.tab === "plan") renderPlanPane(pane); else renderTrainPane(pane);
}

function savedChips(onPick) {
  const saved = store.get("saved", []);
  const recent = store.get("recent", []);
  const items = [...saved.map((s) => ({ ...s, star: true })), ...recent.filter((r) => !saved.some((s) => s.label === r.label)).slice(0, 4)];
  if (!items.length) return "";
  const div = document.createElement("div");
  div.className = "chips";
  items.forEach((it) => {
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button";
    b.textContent = (it.star ? "★ " : "↺ ") + it.label;
    b.addEventListener("click", () => onPick(it.place, it.label));
    div.appendChild(b);
  });
  return div;
}

function renderPlanPane(pane) {
  const card = document.createElement("div");
  card.className = "card";
  card.appendChild(placeField("from", "From", state.from, (p) => (state.from = p), "My location, a place, address or station", { allowGps: true }));
  const swap = document.createElement("div");
  swap.innerHTML = `<button class="btn small secondary" type="button" style="margin:0 0 10px">⇅ Swap</button>`;
  swap.querySelector("button").addEventListener("click", () => { [state.from, state.to] = [state.to, state.from]; renderHome(); });
  card.appendChild(swap);
  card.appendChild(placeField("to", "To", state.to, (p) => (state.to = p), "Restaurant, address, place or station"));

  const whenWrap = document.createElement("div");
  whenWrap.className = "field";
  const val = state.when ? toLocalInput(state.when) : "";
  whenWrap.innerHTML = `<label for="when">When</label>
    <div class="row"><select id="when-mode"><option value="now"${state.when ? "" : " selected"}>Leave now</option><option value="later"${state.when ? " selected" : ""}>Leave at…</option></select>
    <input id="when" type="datetime-local" value="${val}" ${state.when ? "" : "hidden"}></div>`;
  const sel = whenWrap.querySelector("select"), inp = whenWrap.querySelector("input");
  sel.addEventListener("change", () => {
    if (sel.value === "now") { state.when = null; inp.hidden = true; }
    else { inp.hidden = false; if (!inp.value) inp.value = toLocalInput(new Date()); state.when = new Date(inp.value); }
  });
  inp.addEventListener("change", () => { if (inp.value) state.when = new Date(inp.value); });
  card.appendChild(whenWrap);

  const go_ = document.createElement("button");
  go_.className = "btn"; go_.textContent = "Show routes";
  go_.addEventListener("click", () => {
    if (!state.from || !state.to) return toast("Pick where you're starting and where you're going.");
    planTrip();
  });
  card.appendChild(go_);
  pane.appendChild(card);

  const chips = savedChips((place, label) => { state.to = { ...place, label }; renderHome(); });
  if (chips) {
    const h = document.createElement("h2"); h.textContent = "Saved & recent destinations";
    pane.append(h, chips);
  }
}

function planTrip() {
  const when = state.when || new Date();
  state.options = R.plan(state.from, state.to, when);
  state.mode = "plan";
  remember(state.to);
  go("results");
}

function remember(place) {
  if (place.gps) return;
  const label = place.label || placeName(place);
  const recent = store.get("recent", []).filter((r) => r.label !== label);
  recent.unshift({ label, sub: place.sub, place: stripLabel(place) });
  store.set("recent", recent.slice(0, 20));
  buildIndex();
}
const stripLabel = ({ label, sub, gps, ...p }) => p;

// ---------- I'M ON A TRAIN ----------------------------------------------------
function renderTrainPane(pane) {
  const t = state.train;
  const card = document.createElement("div");
  card.className = "card";
  const routes = Object.keys(R.routes).sort(lineSort);
  card.innerHTML = `<div class="field"><label>1. Which train are you on?</label>
    <div class="grid-lines">${routes.map((r) => `<button type="button" data-r="${r}" aria-pressed="${t.route === r}">${bullet(r, true)}</button>`).join("")}</div></div>`;
  card.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => {
    state.train = { route: b.dataset.r, pi: null, pos: null }; renderHome();
  }));

  if (t.route) {
    // Directions: the most common pattern per bound
    const pats = R.patterns.map((p, pi) => ({ p, pi })).filter(({ p }) => p.r === t.route);
    const byBound = {};
    for (const x of pats) {
      const n = Object.values(x.p.t).reduce((a, v) => a + v.length, 0);
      if (!byBound[x.p.b] || n > byBound[x.p.b].n) byBound[x.p.b] = { ...x, n };
    }
    const dir = document.createElement("div");
    dir.className = "field list-buttons";
    dir.innerHTML = `<label>2. Which direction?</label>` + Object.values(byBound).map(({ p, pi }) =>
      `<button type="button" data-pi="${pi}" style="${t.pi === pi ? "outline:2px solid var(--accent)" : ""}"><span>Toward <b>${esc(p.to)}</b></span><span class="muted">${p.b === "N" ? "Northbound" : "Southbound"}</span></button>`).join("");
    dir.querySelectorAll("[data-pi]").forEach((b) => b.addEventListener("click", () => {
      state.train.pi = +b.dataset.pi; state.train.pos = null; renderHome();
    }));
    card.appendChild(dir);
  }

  if (t.pi !== null && t.pi !== undefined) {
    const p = R.patterns[t.pi];
    const st = document.createElement("div");
    st.className = "field";
    st.innerHTML = `<label for="lastStop">3. Last station you stopped at</label>
      <select id="lastStop"><option value="">Choose a station…</option>${p.s.slice(0, -1).map((sid, i) =>
        `<option value="${i}"${t.pos === i ? " selected" : ""}>${esc(stName(sid))}</option>`).join("")}</select>`;
    st.querySelector("select").addEventListener("change", (e) => { state.train.pos = e.target.value === "" ? null : +e.target.value; renderHome(); });
    card.appendChild(st);
  }

  if (t.pos !== null && t.pos !== undefined) {
    card.appendChild(placeField("to2", "4. Where do you want to go now?", state.to, (pl) => (state.to = pl), "Restaurant, address, place or station"));
    const b = document.createElement("button");
    b.className = "btn"; b.textContent = "Show my options";
    b.addEventListener("click", () => {
      if (!state.to) return toast("Pick where you want to go.");
      const now = new Date();
      const p = R.patterns[t.pi];
      // Estimate which trip you're on: the one that most recently left the station you named.
      const tripStart = guessTripStart(t.pi, t.pos, now);
      state.options = R.replan({ pi: t.pi, tripStart, pos: t.pos }, state.to, now);
      state.mode = "onboard";
      remember(state.to);
      go("results");
      if (!state.options.length) toast(`No route found from the ${p.r} train.`);
    });
    card.appendChild(b);
  }
  pane.appendChild(card);
  const note = document.createElement("p");
  note.className = "note";
  note.textContent = "Works with no signal. Tell the app which train you're on, and it will work out the rest.";
  pane.appendChild(note);
}

function guessTripStart(pi, pos, now) {
  const p = R.patterns[pi];
  const t = secondsOfDay(now);
  // Latest trip that reached `pos` at or before now (within 30 min); otherwise the next one.
  let best = null;
  for (const lookback of [0, 300, 600, 900, 1800]) {
    const ts = R.earliestTrip(pi, pos, t - lookback, now);
    if (ts !== null && ts + p.c[pos] <= t) { best = ts; break; }
    if (best === null) best = ts;
  }
  return best ?? t - p.c[pos];
}

// ---------- RESULTS ------------------------------------------------------------
function renderResults() {
  $title.textContent = "Your options";
  const opts = state.options;
  const head = state.mode === "onboard"
    ? `<p class="muted">From your ${bullet(R.patterns[state.train.pi].r)} train → <b>${esc(placeName(state.to))}</b></p>`
    : `<p class="muted"><b>${esc(placeName(state.from))}</b> → <b>${esc(placeName(state.to))}</b> · ${state.when ? "leaving " + fmtTime(secondsOfDay(state.when)) : "leaving now"}</p>`;
  if (!opts.length) {
    $view.innerHTML = head + `<div class="card">No route found at this time. Trains may not be running (late night), or try a nearby station.</div>`;
    return;
  }
  $view.innerHTML = head + opts.map((o, i) => optionCard(o, i)).join("") + saveButtonHtml();
  $view.querySelectorAll(".option").forEach((el) => el.addEventListener("click", () => {
    state.chosen = opts[+el.dataset.i]; go("detail");
  }));
  wireSave();
}

function optionCard(o, i) {
  const rides = o.legs.filter((l) => l.type === "ride");
  const first = rides[0];
  const parts = [];
  o.legs.forEach((l) => {
    if (l.type === "ride") parts.push(bullet(l.route));
    else if (l.type === "walk") parts.push(`<span class="walk">🚶 ${mins(l.secs)}m · new fare</span>`);
    else if (l.type === "street") parts.push(`<span class="walk">🚶 ${mins(l.secs)}m</span>`);
  });
  const costTag = o.extraCost > 0 ? `<span class="tag cost">+${money(o.extraCost)}</span>` : "";
  const fastTag = o.fastest ? `<span class="tag fast">Fastest</span>` : "";
  const leave = !first ? "No train needed"
    : state.mode === "onboard" ? `Get off at ${esc(stName(first.to))}`
    : `Train at ${fmtTime(first.depart)} from ${esc(stName(first.from))}`;
  return `<div class="card option${o.fastest ? " fastest" : ""}" data-i="${i}" role="button" tabindex="0">
    <div class="head"><span class="title">${esc(o.title)}${fastTag}${costTag}</span><span class="mins">${o.minutes} min</span></div>
    <div class="path">${parts.join('<span class="muted">›</span>')}</div>
    <div class="meta">Arrive ${fmtTime(o.arrive)} · ${leave}${o.transfers ? ` · ${o.transfers} change${o.transfers > 1 ? "s" : ""}` : ""}</div>
    ${o.kind === "exit" ? `<div class="meta">Leaves the station and enters another one, so you pay again (about ${money(FARE)}).</div>` : ""}
  </div>`;
}

function saveButtonHtml() {
  const label = placeName(state.to);
  const saved = store.get("saved", []).some((s) => s.label === (state.to.label || label));
  return saved ? "" : `<button class="btn secondary" id="save-dest" type="button">★ Save "${esc(label)}" as a favorite</button>`;
}
function wireSave() {
  const b = document.getElementById("save-dest");
  if (!b) return;
  b.addEventListener("click", () => {
    const name = window.prompt("Name this place (e.g. Home, Work, Church)", state.to.label || placeName(state.to));
    if (!name) return;
    const saved = store.get("saved", []).filter((s) => s.label !== name);
    saved.push({ label: name, sub: state.to.sub, place: stripLabel(state.to) });
    store.set("saved", saved);
    buildIndex();
    toast(`Saved "${name}". It's on your home screen now.`);
    b.remove();
  });
}

// ---------- DETAIL (step by step) ---------------------------------------------
function stepsHtml(o) {
  const out = [];
  const legs = o.legs;
  legs.forEach((l, i) => {
    if (l.type === "access") {
      if (state.from && !state.from.station && state.mode !== "onboard") {
        const w = walkTo(state.from, l.to);
        out.push(step("🚶", `Walk to ${stName(l.to)}${/station/i.test(stName(l.to)) ? "" : " station"}`,
          `About ${mins(l.secs - 120)} min (${w.m} m) ${w.dir}. Look for the subway entrance with ${bullets(R.linesAt(l.to))}.`, null));
      } else {
        out.push(step("🚇", "Go into the station", `About ${mins(l.secs)} min to reach the platform.`, null));
      }
    } else if (l.type === "ride") {
      const prev = legs[i - 1];
      const boarding = !prev || prev.type === "access" || prev.type === "transfer" || prev.type === "walk";
      const onboard = state.mode === "onboard" && i === 0;
      if (boarding && !onboard) {
        out.push(step(bullet(l.route, true), `${directionWords(l)} at ${stName(l.from)}`,
          `Take the <b>${esc(R.routes[l.route]?.n || l.route)}</b> toward <b>${esc(l.toward)}</b>.`, l.depart));
      }
      const stops = l.stopList.slice(1).map((s) => `<li>${esc(stName(s))}</li>`).join("");
      out.push(step(onboard ? bullet(l.route, true) : "↓",
        `${onboard ? "Stay on" : "Ride"} ${l.stops} stop${l.stops > 1 ? "s" : ""} → get off at ${stName(l.to)}`,
        `<details><summary>Show stops</summary><ol>${stops}</ol></details>`, l.arrive));
    } else if (l.type === "transfer") {
      const next = legs[i + 1];
      const where = stName(l.from) === stName(l.to) ? `At ${stName(l.from)}` : `${stName(l.from)} → ${stName(l.to)}`;
      out.push(step("⇄", `Change trains (free)`, `${esc(where)}. Follow signs for ${next?.type === "ride" ? bullet(next.route) : "your train"}. Don't go through the exit gates. About ${mins(l.secs)} min.`, null));
    } else if (l.type === "walk") {
      const last = !legs.slice(i + 1).some((x) => x.type === "ride");
      out.push(step("🚶", `Exit and walk to ${stName(l.to)}`,
        last ? `About ${mins(l.secs)} min.` : `About ${mins(l.secs)} min. <b>You'll pay again</b> (about ${money(FARE)}) when you enter.`, null));
    } else if (l.type === "street") {
      let dir = "";
      const to = state.to;
      if (to.lat || to.station) {
        const [tl, tn] = to.station ? [R.stations[to.station].lat, R.stations[to.station].lon] : [to.lat, to.lon];
        const fromP = legs.length === 1 ? state.from : R.stations[l.from];
        if (fromP) {
          const [fl, fn] = fromP.station ? [R.stations[fromP.station].lat, R.stations[fromP.station].lon] : [fromP.lat, fromP.lon];
          if (fl) dir = compass(fl, fn, tl, tn);
        }
      }
      out.push(step("🚶", legs.length === 1 ? `Walk there` : `Exit and walk to ${esc(placeName(state.to))}`,
        `About ${mins(l.secs)} min (${l.meters} m)${dir ? `, heading ${dir}` : ""}.`, null));
    } else if (l.type === "egress") {
      const st = R.stations[l.from], to = state.to;
      const dir = to.lat ? compass(st.lat, st.lon, to.lat, to.lon) : "";
      out.push(step("🚶", `Exit and walk to ${esc(placeName(to))}`,
        `About ${mins(l.secs)} min${dir ? `, heading ${dir}` : ""}.${to.sub ? ` ${esc(to.sub)}` : ""}`, null));
    }
  });
  out.push(step("🏁", `Arrive ${esc(placeName(state.to))}`, "", o.arrive));
  return `<ol class="steps">${out.join("")}</ol>`;
}
function step(icon, what, detail, time) {
  return `<li class="step"><div class="icon">${icon}</div><div>
    <div class="what">${what}${time != null ? ` <span class="time">· ${fmtTime(time)}</span>` : ""}</div>
    ${detail ? `<div class="detail">${detail}</div>` : ""}</div></li>`;
}

function renderDetail() {
  const o = state.chosen;
  $title.textContent = `${o.minutes} min · arrive ${fmtTime(o.arrive)}`;
  const hasRide = o.legs.some((l) => l.type === "ride");
  $view.innerHTML = `<div class="card">${stepsHtml(o)}</div>
    ${o.extraCost > 0 ? `<p class="note warn">This route leaves the subway and comes back in, so it costs an extra ${money(o.extraCost)}.</p>` : ""}
    ${hasRide ? `<button class="btn" id="start">▶ Start trip & alert me before my stop</button>` : ""}
    <p class="note">Times come from the MTA's regular schedule saved on your phone. Delays and weekend service changes aren't included yet.</p>`;
  const b = document.getElementById("start");
  if (b) b.addEventListener("click", startTrip);
}

// ---------- TRIP MODE (countdown + alerts) ------------------------------------
async function startTrip() {
  await askNotifications();
  state.trip = { option: state.chosen, delay: 0, alerted: {}, startedAt: Date.now() };
  store.set("trip", { option: state.chosen, to: state.to, mode: state.mode, delay: 0, day: new Date().toDateString() });
  go("trip");
}

async function askNotifications() {
  if (!("Notification" in window) || Notification.permission !== "default") return;
  try { await Notification.requestPermission(); } catch { /* ignore */ }
}

async function notify(title, body) {
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification(title, { body, tag: "subway-buddy", renotify: true, icon: "icons/icon-192.png", vibrate: [300, 150, 300] });
      else new Notification(title, { body });
    } catch { /* some browsers block notifications from pages */ }
  }
}

// Where are we on the trip? Uses schedule times + any correction the user made.
function tripPosition(o, nowS) {
  const rides = o.legs.filter((l) => l.type === "ride");
  for (const [ri, l] of rides.entries()) {
    const p = R.patterns[l.pi];
    const times = l.stopList.map((_, k) => l.tripStart + p.c[l.boardPos + k] + state.trip.delay);
    if (nowS < times[0] - 30) return { ride: l, ri, phase: "waiting", times, idx: 0 };
    if (nowS <= times[times.length - 1] + 30) {
      let idx = 0;
      while (idx + 1 < times.length && times[idx + 1] <= nowS) idx++;
      return { ride: l, ri, phase: "riding", times, idx };
    }
  }
  return { phase: "done", ride: rides.at(-1) };
}

let tripTimer = null;
function renderTrip() {
  clearInterval(tripTimer);
  const draw = () => {
    if (state.screen !== "trip") return clearInterval(tripTimer);
    const o = state.trip.option;
    const nowS = secondsOfDay(new Date());
    const pos = tripPosition(o, nowS);
    $title.textContent = `To ${placeName(state.to)}`;
    let html = "";
    if (pos.phase === "done") {
      html += `<div class="alert go">You've arrived, or you're on the last part on foot. 🎉</div>` +
        `<div class="card">${stepsHtml(o).replace(/<details>.*?<\/details>/gs, "")}</div>`;
    } else {
      const l = pos.ride;
      const left = l.stopList.length - 1 - pos.idx;
      const nextSid = l.stopList[Math.min(pos.idx + 1, l.stopList.length - 1)];
      const key = `${pos.ri}`;
      if (pos.phase === "riding" && left === 1 && !state.trip.alerted[key + "a"]) {
        state.trip.alerted[key + "a"] = true;
        notify("Next stop is yours", `Get ready to get off at ${stName(l.to)}.`);
      }
      if (pos.phase === "riding" && left === 0 && !state.trip.alerted[key + "b"]) {
        state.trip.alerted[key + "b"] = true;
        notify("Get off here!", `${stName(l.to)}${o.legs.filter((x) => x.type === "ride")[pos.ri + 1] ? " — then change trains" : ""}`);
      }
      if (pos.phase === "riding" && left === 1) html += `<div class="alert">Next stop is yours: ${esc(stName(l.to))}. Move toward the doors.</div>`;
      if (pos.phase === "riding" && left === 0) html += `<div class="alert go">Get off here! ${esc(stName(l.to))}</div>`;

      if (pos.phase === "waiting") {
        const wait = Math.max(0, Math.round((pos.times[0] - nowS) / 60));
        html += `<div class="card"><div class="muted">${directionWords(l)} · ${esc(stName(l.from))}</div>
          <div class="big-instr">${bullet(l.route, true)} toward ${esc(l.toward)}</div>
          <div class="countdown"><span class="n">${wait}</span><span>min until your train<br><span class="muted">${fmtTime(pos.times[0])} scheduled</span></span></div></div>`;
      } else {
        html += `<div class="card"><div class="muted">On the ${bullet(l.route)} toward ${esc(l.toward)}</div>
          <div class="countdown"><span class="n">${left}</span><span>stop${left === 1 ? "" : "s"} to <b>${esc(stName(l.to))}</b><br>
          <span class="muted">Next: ${esc(stName(nextSid))} · arrive ${fmtTime(pos.times.at(-1))}</span></span></div></div>`;
      }
      html += `<div class="card"><ul class="stoplist">${l.stopList.map((sid, k) => {
        const cls = k < pos.idx ? "passed" : k === pos.idx && pos.phase === "riding" ? "here" : k === l.stopList.length - 1 ? "target" : "";
        const fix = pos.phase === "riding" && k > 0 && k < l.stopList.length ? `<button class="btn small secondary" data-fix="${k}" type="button">I'm here</button>` : "";
        return `<li class="${cls}"><span>${esc(stName(sid))}</span><span class="muted" style="font-size:13px">${fmtTime(pos.times[k])}</span>${k === pos.idx ? "" : fix}</li>`;
      }).join("")}</ul>
      <p class="muted" style="font-size:13px;margin:8px 0 0">Times are estimates. If the train is early or late, tap <b>I'm here</b> at the station you're at and the app will adjust.</p></div>`;
    }
    html += `<button class="btn secondary" id="change" type="button">↪ Change destination</button>
      <div style="height:8px"></div><button class="btn secondary" id="end" type="button">End trip</button>`;
    $view.innerHTML = html;
    $view.querySelectorAll("[data-fix]").forEach((b) => b.addEventListener("click", () => {
      const k = +b.dataset.fix;
      state.trip.delay += nowS - pos.times[k];
      draw(); toast("Got it, times adjusted.");
    }));
    document.getElementById("end").addEventListener("click", () => { state.trip = null; store.set("trip", null); state.history = []; go("home", false); });
    document.getElementById("change").addEventListener("click", () => changeDestination(pos));
  };
  draw();
  tripTimer = setInterval(draw, 5000);
}

function changeDestination(pos) {
  // Pre-fill the "I'm on a train" form with where we are right now, then pick a new destination.
  if (pos.phase === "riding" && pos.idx < pos.ride.stopList.length - 1) {
    const l = pos.ride;
    state.train = { route: l.route, pi: l.pi, pos: l.boardPos + pos.idx };
    state.tab = "train";
  } else {
    const l = pos.ride;
    state.from = { station: pos.phase === "waiting" ? l.from : l.to };
    state.tab = "plan";
  }
  state.to = null;
  state.trip = null;
  store.set("trip", null);
  state.history = [];
  go("home", false);
  toast("Pick your new destination.");
  setTimeout(() => document.getElementById(state.tab === "train" ? "to2" : "to")?.focus(), 100);
}

// ---------- utils -------------------------------------------------------------
function toLocalInput(d) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
function fmtDate(yyyymmdd) {
  if (!yyyymmdd) return "";
  const d = new Date(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// ---------- start --------------------------------------------------------------
async function boot() {
  $view.innerHTML = `<p class="muted">Loading the subway map…</p>`;
  try {
    const res = await fetch("data/subway.json");
    DATA = await res.json();
  } catch (e) {
    $view.innerHTML = `<div class="card">Couldn't load the subway data. Open the app once with internet so it can save everything for offline use.</div>`;
    return;
  }
  R = new Router(DATA);
  buildIndex();
  const today = new Date();
  const end = DATA.valid_to && new Date(+DATA.valid_to.slice(0, 4), +DATA.valid_to.slice(4, 6) - 1, +DATA.valid_to.slice(6, 8));
  if (end && today > end) toast("The saved timetable has expired. Update the app data when you can.", 6000);

  // Resume a trip from today if the app was closed
  const saved = store.get("trip", null);
  if (saved && saved.day === today.toDateString()) {
    state.to = saved.to; state.mode = saved.mode;
    state.trip = { option: saved.option, delay: saved.delay || 0, alerted: {} };
    state.screen = "home";
    go("trip");
  } else {
    go("home", false);
  }

  if ("serviceWorker" in navigator) {
    // When a new version is installed, reload once so you see it right away
    // (never in the middle of a trip).
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloaded || state.screen === "trip") return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      document.getElementById("offline-badge").textContent = "Offline ready";
      reg.update().catch(() => {});
      // Check for updates whenever the app comes back to the screen
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {
      document.getElementById("offline-badge").textContent = "Online only";
    });
  }
}

// Expose for testing in the browser console
window.__sb = { state, get router() { return R; } };
boot();
