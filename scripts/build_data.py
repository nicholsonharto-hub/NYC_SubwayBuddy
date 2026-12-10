"""
Build the offline subway dataset for NYC_SubwayBuddy.

Reads MTA's public subway GTFS feed (gtfs_subway.zip) and writes one compact
JSON file (data/subway.json) that the app stores on the phone, so routing
works with no internet.

Usage:
    python scripts/build_data.py path/to/gtfs_subway.zip [data/subway.json]

Source feed (public, free): https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip
"""

import csv
import io
import json
import math
import statistics
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import date

# A pattern (stop sequence) is kept if at least this share of a line's trips
# in that direction use it. This keeps express/local and weekend variants
# while dropping rare one-off trips.
MIN_PATTERN_SHARE = 0.05

# Stations closer than this (metres, straight line) get a "walk" link, used
# for the "exit and walk to another station" option.
WALK_RADIUS_M = 500
WALK_SPEED_M_PER_S = 1.2  # about 4.3 km/h, a relaxed city pace
WALK_DETOUR = 1.3  # streets aren't straight lines


def read_csv(zf, name):
    with zf.open(name) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))


def to_seconds(hms):
    h, m, s = (int(x) for x in hms.split(":"))
    return h * 3600 + m * 60 + s  # GTFS hours can exceed 24; that's fine


def haversine_m(lat1, lon1, lat2, lon2):
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def build(zip_path):
    zf = zipfile.ZipFile(zip_path)

    # --- Stations -----------------------------------------------------------
    # Parent stations (location_type=1) are the station; child stops are its
    # platforms, with ids ending in N (northbound) or S (southbound).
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
        parent = s.get("parent_station")
        if parent:
            platform_to_station[s["stop_id"]] = parent

    # --- Lines --------------------------------------------------------------
    routes = {
        r["route_id"]: {
            "name": r["route_short_name"] or r["route_id"],
            "long": r.get("route_long_name", ""),
            "color": "#" + (r.get("route_color") or "808183"),
        }
        for r in read_csv(zf, "routes.txt")
    }

    trips = {t["trip_id"]: t for t in read_csv(zf, "trips.txt")}

    # --- Stop sequences and travel times ------------------------------------
    trip_stops = defaultdict(list)
    for st in read_csv(zf, "stop_times.txt"):
        trip_stops[st["trip_id"]].append(
            (int(st["stop_sequence"]), st["stop_id"], st["arrival_time"], st["departure_time"])
        )

    # (route, direction) -> pattern(tuple of station ids) -> list of hop-time lists
    patterns = defaultdict(lambda: defaultdict(list))
    headsigns = defaultdict(Counter)
    for trip_id, rows in trip_stops.items():
        trip = trips.get(trip_id)
        if not trip:
            continue
        rows.sort()
        seq = [platform_to_station.get(r[1], r[1]) for r in rows]
        times = [to_seconds(r[2] or r[3]) for r in rows]
        hops = [max(0, b - a) for a, b in zip(times, times[1:])]
        key = (trip["route_id"], trip.get("direction_id", "0"))
        patterns[key][tuple(seq)].append(hops)
        if trip.get("trip_headsign"):
            headsigns[(key, tuple(seq))][trip["trip_headsign"]] += 1

    lines = {}
    for (route_id, direction), pats in patterns.items():
        total = sum(len(v) for v in pats.values())
        for seq, hop_lists in sorted(pats.items(), key=lambda kv: -len(kv[1])):
            share = len(hop_lists) / total
            if share < MIN_PATTERN_SHARE:
                continue
            median_hops = [int(statistics.median(col)) for col in zip(*hop_lists)]
            hs = headsigns[((route_id, direction), seq)].most_common(1)
            line = lines.setdefault(route_id, {**routes.get(route_id, {"name": route_id}), "patterns": []})
            line["patterns"].append({
                "dir": direction,
                "toward": hs[0][0] if hs else stations.get(seq[-1], {}).get("n", ""),
                "share": round(share, 2),
                "stops": list(seq),
                "hop_s": median_hops,
            })
            for sid in seq:
                if sid in stations:
                    stations[sid]["lines"].add(route_id)

    # --- In-system transfers (no extra fare) --------------------------------
    transfers = []
    if "transfers.txt" in zf.namelist():
        for t in read_csv(zf, "transfers.txt"):
            a = platform_to_station.get(t["from_stop_id"], t["from_stop_id"])
            b = platform_to_station.get(t["to_stop_id"], t["to_stop_id"])
            if a != b:
                transfers.append([a, b, int(t.get("min_transfer_time") or 180)])

    # --- Street walks between nearby stations (fare status unverified) ------
    ids = list(stations)
    walks = []
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            sa, sb = stations[a], stations[b]
            d = haversine_m(sa["lat"], sa["lon"], sb["lat"], sb["lon"])
            if d <= WALK_RADIUS_M:
                walks.append([a, b, int(d * WALK_DETOUR / WALK_SPEED_M_PER_S)])

    for s in stations.values():
        s["lines"] = sorted(s["lines"])

    return {
        "generated": date.today().isoformat(),
        "source": "MTA NYC Transit subway GTFS",
        "stations": stations,
        "lines": lines,
        "transfers": transfers,
        "walks": walks,
    }


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    out = sys.argv[2] if len(sys.argv) > 2 else "data/subway.json"
    data = build(sys.argv[1])
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    print(
        f"Wrote {out}: {len(data['stations'])} stations, {len(data['lines'])} lines, "
        f"{len(data['transfers'])} transfers, {len(data['walks'])} walk links"
    )


if __name__ == "__main__":
    main()
