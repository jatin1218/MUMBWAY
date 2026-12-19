"""Bounded rail paths plus a bidirectional Metro spine. No fare-engine changes."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
from itertools import groupby, product
import json, hashlib, re
from fastapi import HTTPException
from . import rail
from .telemetry import tracer

IST = timezone(timedelta(hours=5, minutes=30))
M = json.loads((rail.root / "multimodal/line1.json").read_text())


def mid(name):
    return "METRO:M1:" + re.sub("[^A-Z0-9]+", "_", name.upper())


metro = [mid(x) for x in M["stations"]]
names = {"RAIL:" + k: v["name"] for k, v in rail.stations.items()}
names.update(dict(zip(metro, M["stations"])))
links = {"RAIL:" + k: mid(v) for k, v in M["transfer"].items()}
assert len(set(metro)) == 12 and all(
    x in names and y in metro for x, y in links.items()
)


def leg(mode, path, line, minutes=None):
    return dict(
        mode=mode,
        path=path,
        line=line,
        minutes=minutes,
        source="Network only",
        operator={
            "rail": "Mumbai suburban rail",
            "metro": M["operator"],
            "walk": "On foot",
        }[mode],
        direction=names[path[-1]],
        stops=[names[x] for x in path],
        fare=None,
    )


def walk(a, b, minutes=6):
    return leg(
        "walk",
        [a, b],
        (
            "Change platforms"
            if a == b
            else "Walk to " + names[b] + " · " + b.split(":")[0]
        ),
        minutes,
    )


def railway(a, b, avoid=""):
    if a == b:
        return []
    p = rail.plan(a[5:], b[5:], avoid=avoid)
    out = []
    for line, edges in groupby(p["legs"], key=lambda x: x["line"]):
        edges = list(edges)
        path = ["RAIL:" + edges[0]["start"]] + ["RAIL:" + x["end"] for x in edges]
        if line == "Walk":
            out.append(walk(path[0], path[-1], edges[0]["minutes"] or 8))
        else:
            if out and out[-1]["mode"] == "rail":
                out.append(walk(path[0], path[0]))
            out.append(leg("rail", path, line.replace("_", " ")))
    return out


def options(a, b, only):
    railpair = a not in metro and b not in metro
    if railpair:
        for avoid in ("Connecting_Corridor", ""):
            try:
                yield railway(a, b, avoid)
            except HTTPException:
                pass
    if only:
        return
    for x, y in product([a] if a in metro else links, [b] if b in metro else links):
        m, n = links.get(x, x), links.get(y, y)
        try:
            first = [] if a in metro else railway(a, x, "Connecting_Corridor")
            last = [] if b in metro else railway(y, b, "Connecting_Corridor")
        except HTTPException:
            continue
        if any(item["mode"] == "walk" for item in first + last):
            continue
        if m == n and railpair:
            continue
        part = []
        if m != n:
            i, j = metro.index(m), metro.index(n)
            step = 1 if j > i else -1
            z = leg(
                "metro", [metro[k] for k in range(i, j + step, step)], "Metro Line 1"
            )
            z["direction"] = names[metro[-1 if step == 1 else 0]]
            part = [z]
        if x in links:
            part.insert(0, walk(x, m, M["walk_assumption_minutes"]))
        if y in links:
            part.append(walk(n, y, M["walk_assumption_minutes"]))
        yield first + part + last


def minute(t):
    if "T" in t:
        t = t.split("T")[1]
    return int(t[:2]) * 60 + int(t[3:5])


@lru_cache(512)
def services(a, b):
    rows = []
    for number, stops in (rail.archive | rail.trains).items():
        start = None
        for i, s in enumerate(stops):
            if not s["halt"]:
                continue
            if s["code"] == a and s.get("departure"):
                start = i
            if s["code"] == b and start is not None and i > start:
                t = s.get("arrival") or s.get("departure")
                if not t:
                    continue
                d = minute(stops[start]["departure"])
                e = minute(t)
                if e < d:
                    e += 1440
                if not 0 < e - d <= 300:
                    continue
                rows.append((str(number), d, e, start, i))
                break
    return rows


def timetable(l, ready, delays):
    a, b = l["path"][0][5:], l["path"][-1][5:]
    choices = []
    for num, d, e, i, j in services(a, b):
        change = delays.get(num, 0)
        if change is None:
            continue
        for offset in (ready // 1440 * 1440 - 1440, ready // 1440 * 1440):
            dep = d + change + offset
            if ready <= dep <= ready + 180:
                choices.append((e + change + offset, dep, num, i, j))
    choices.sort()
    return choices


def stamp(day, t):
    return (day + timedelta(minutes=t)).isoformat(timespec="minutes")


def evaluate(legs, when, delays):
    day = when.replace(hour=0, minute=0, second=0, microsecond=0)
    start = int(((when - day).total_seconds() + 59) // 60)
    at = start
    rides = walking = 0
    for l in legs:
        if l["mode"] == "walk":
            walking += l["minutes"]
            if at is not None:
                at += l["minutes"]
            continue
        rides += 1
        if l["mode"] == "metro" or at is None:
            at = None
            continue
        choices = timetable(l, at, delays)
        if not choices:
            at = None
            continue
        end, dep, num, i, j = choices[0]
        stops = (rail.trains.get(num) or rail.archive[num])[i : j + 1]
        l.update(
            source="Sample" if num in rail.trains else "Archived",
            train=num,
            departure=stamp(day, dep),
            arrival=stamp(day, end),
            minutes=end - dep,
            wait=dep - at,
            upcoming=[
                dict(train=k, departure=stamp(day, d))
                for _, d, k, _, _ in sorted(choices, key=lambda r: r[1])[:4]
            ],
            halts=[
                names.get("RAIL:" + s["code"], s["code"]) for s in stops if s["halt"]
            ],
            passing=[
                names.get("RAIL:" + s["code"], s["code"])
                for s in stops
                if not s["halt"]
            ],
            pattern=(
                "Skips stops" if any(not s["halt"] for s in stops) else "Unclassified"
            ),
        )
        at = end
    signature = json.dumps([l["path"] for l in legs])
    return dict(
        bookable=False,
        id=hashlib.sha256(signature.encode()).hexdigest()[:16],
        legs=legs,
        transfers=max(0, rides - 1),
        walk=walking,
        minutes=at - start if at is not None else None,
        confidence="Archived/sample estimate" if at is not None else "Network only",
        fare=None,
    )


def plan(a, b, when, pref, only, delays=None):
    routes = {}
    with tracer.start_as_current_span("smart candidates", record_exception=False):
        candidates = list(options(a, b, only))
    with tracer.start_as_current_span("check connections", record_exception=False):
        for legs in candidates:
            r = evaluate(legs, when, delays or {})
            if (
                any(l["line"] == "Connecting Corridor" for l in legs)
                and r["minutes"] is None
            ):
                continue
            routes[r["id"]] = r
    with tracer.start_as_current_span("rank alternatives", record_exception=False):

        def rank(r):
            return (
                r.get(pref, 0) if pref in ("transfers", "walk") else 0,
                r["minutes"] is None,
                r["minutes"] or 0,
                r["transfers"],
                r["walk"],
            )

        return sorted(routes.values(), key=rank)[:3]
