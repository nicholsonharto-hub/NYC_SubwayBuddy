"""
Build the offline subway dataset for NYC_SubwayBuddy.

Reads MTA's public subway GTFS feed (gtfs_subway.zip) and writes one compact
JSON file that the app stores on the phone, so searching, routing and arrival
times all work with no internet.

Usage:
    python scripts/build_data.py path/to/gtfs_subway.zip [app/data/subway.json]

Source feed (public, free): https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip

Output shape (keys kept short to keep the file small):
    stations  {id: {n: name, lat, lon, lines: [route ids], cx: complex id}}
    routes    {id: {n: short name, long, c: colour, tc: text colour}}
    patterns  [{r: route, b: "N"|"S", to: headsign, s: [station ids],
                c: [seconds from first stop], t: {service: [start seconds]}}]
    transfers [[from station, to station, seconds]]   free, inside the system
    walks     [[station a, station b, seconds]]       street walk, new fare
    services  {service id: [mon..sun as 0/1]}
"""

import csv
import io
import json
import math
import statistics
import sys
import zipfile
from collections import defaultdict

WALK_RADIUS_M = 600            # stations this close get a street-walk link
WALK_SPEED_M_PER_S = 1.25      # about 4.5 km/h
WALK_DETOUR = 1.3              # streets aren't straight lines
ENTRY_EXIT_S = 120             # time to get from street to platform, or back


def read_csv(zf, name):
    with zf.open(name) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))


def to_seconds(hms):
    h, m, s = (int(x) for x in hms.split(":"))
    return h * 3600 + m * 60 + s  # GTFS hours can pass 24 (after midnight)


def haversine_m(lat1, lon1, lat2, lon2):
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def build(zip_path):
    zf = zipfile.ZipFile(zip_path)

    # --- Feed validity ----------------------------------------------------
    feed = read_csv(zf, "feed_info.txt")[0] if "feed_info.txt" in zf.namelist() else {}

    # --- Stations -----------------------------------------------------------
    stops = read_csv(zf, "stops.txt")
    stations, platform_to_station = {}, {}
    for s in stops:
        if s.get("location_type") == "1":
            stations[s["stop_id"]] = {
                "n": s["stop_name"],
                "lat": round(float(s["stop_lat"]), 6),
                "lon": round(float(s["stop_lon"]), 6),
                "lines": set(),
            }
    for s in stops:
        if s.get("parent_station"):
            platform_to_station[s["stop_id"]] = s["parent_station"]

    routes = {
        r["route_id"]: {
            "n": r["route_short_name"] or r["route_id"],
            "long": r.get("route_long_name", ""),
            "c": "#" + (r.get("route_color") or "808183"),
            "tc": "#" + (r.get("route_text_color") or "FFFFFF"),
        }
        for r in read_csv(zf, "routes.txt")
    }

    services = {
        c["service_id"]: [int(c[d]) for d in
                          ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")]
        for c in read_csv(zf, "calendar.txt")
    }

    trips = {t["trip_id"]: t for t in read_csv(zf, "trips.txt")}

    # --- Trips -> patterns with timetables ---------------------------------
    trip_rows = defaultdict(list)
    for st in read_csv(zf, "stop_times.txt"):
        trip_rows[st["trip_id"]].append(
            (int(st["stop_sequence"]), st["stop_id"], st["arrival_time"] or st["departure_time"])
        )

    # key: (route, bound, station sequence) -> {"offsets": [[...]], "starts": {svc: [...]}, "heads": {...}}
    groups = {}
    for trip_id, rows in trip_rows.items():
        trip = trips.get(trip_id)
        if not trip or len(rows) < 2:
            continue
        rows.sort()
        platform_ids = [r[1] for r in rows]
        seq = tuple(platform_to_station.get(p, p) for p in platform_ids)
        bound = platform_ids[0][-1] if platform_ids[0][-1] in "NS" else "N"
        times = [to_seconds(r[2]) for r in rows]
        start = times[0]
        key = (trip["route_id"], bound, seq)
        g = groups.setdefault(key, {"offsets": [], "starts": defaultdict(list), "heads": defaultdict(int)})
        g["offsets"].append([t - start for t in times])
        g["starts"][trip["service_id"]].append(start)
        g["heads"][trip.get("trip_headsign") or stations.get(seq[-1], {}).get("n", "")] += 1

    patterns = []
    for (route_id, bound, seq), g in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1], -len(kv[1]["offsets"]))):
        cum = [int(statistics.median(col)) for col in zip(*g["offsets"])]
        # keep the timeline strictly increasing so the router never goes back in time
        for i in range(1, len(cum)):
            cum[i] = max(cum[i], cum[i - 1] + 30)
        patterns.append({
            "r": route_id,
            "b": bound,
            "to": max(g["heads"].items(), key=lambda kv: kv[1])[0],
            "s": list(seq),
            "c": cum,
            "t": {svc: sorted(v) for svc, v in g["starts"].items()},
        })
        for sid in seq:
            if sid in stations:
                stations[sid]["lines"].add(route_id)

    # --- Free in-system transfers (station complexes) -----------------------
    transfers, seen = [], set()
    if "transfers.txt" in zf.namelist():
        for t in read_csv(zf, "transfers.txt"):
            a = platform_to_station.get(t["from_stop_id"], t["from_stop_id"])
            b = platform_to_station.get(t["to_stop_id"], t["to_stop_id"])
            if a != b and (a, b) not in seen and a in stations and b in stations:
                seen.add((a, b))
                transfers.append([a, b, int(t.get("min_transfer_time") or 180)])

    # Station complexes: stations joined by free transfers count as one place
    parent = {s: s for s in stations}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b, _ in transfers:
        parent[find(a)] = find(b)
    for sid in stations:
        stations[sid]["cx"] = find(sid)

    # --- Street walks between nearby stations (leaving means a new fare) ---
    ids = sorted(stations)
    walks = []
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            if stations[a]["cx"] == stations[b]["cx"]:
                continue
            sa, sb = stations[a], stations[b]
            d = haversine_m(sa["lat"], sa["lon"], sb["lat"], sb["lon"])
            if d <= WALK_RADIUS_M:
                walks.append([a, b, int(d * WALK_DETOUR / WALK_SPEED_M_PER_S) + 2 * ENTRY_EXIT_S])

    # Drop stations that no train serves (closed or out of service)
    stations = {k: v for k, v in stations.items() if v["lines"]}
    for s in stations.values():
        s["lines"] = sorted(s["lines"])
    walks = [w for w in walks if w[0] in stations and w[1] in stations]

    return {
        "version": 2,
        "source": "MTA NYC Transit subway GTFS",
        "feed_version": feed.get("feed_version", ""),
        "valid_from": feed.get("feed_start_date", ""),
        "valid_to": feed.get("feed_end_date", ""),
        "services": services,
        "routes": routes,
        "stations": stations,
        "patterns": patterns,
        "transfers": transfers,
        "walks": walks,
    }


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    out = sys.argv[2] if len(sys.argv) > 2 else "app/data/subway.json"
    data = build(sys.argv[1])
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    n_trips = sum(len(v) for p in data["patterns"] for v in p["t"].values())
    print(
        f"Wrote {out}: {len(data['stations'])} stations, {len(data['routes'])} routes, "
        f"{len(data['patterns'])} patterns, {n_trips} trips, {len(data['transfers'])} transfers, "
        f"{len(data['walks'])} walk links (valid {data['valid_from']}–{data['valid_to']})"
    )


if __name__ == "__main__":
    main()
