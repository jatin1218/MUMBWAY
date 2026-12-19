import csv, json, hashlib, math, heapq, os
from pathlib import Path
from collections import defaultdict
from fastapi import HTTPException
from dotenv import load_dotenv

load_dotenv()
root = Path(os.getenv("DATASET_PATH") or "MUMBWAY_FINAL_DATASETS")
AC_SUPPLEMENT = 10  # Demo INR per passenger per direction, outside the supplied tariff.
slabs = [
    [10, 5, 50],
    [20, 10, 70],
    [40, 10, 105],
    [60, 15, 140],
    [80, 20, 175],
    [100, 25, 210],
    [150, 30, 250],
    [250, 40, 300],
]
validity = {"SINGLE": 180, "RETURN": 1440}
stations = {}
aliases = {}
links = []
edges = []
trains = defaultdict(list)
incidents = []
fixtures = {}
tracks = None
return_multiplier = 2
rule_version = "demo-v1"
atlas_codes = []
additional = set()
archive = {}
legacy = {}
stats = {}
fixture_rows = {}


def km(a, b):
    x, y = [math.radians(i["latitude"]) for i in (a, b)]
    return 12742 * math.asin(
        math.hypot(
            math.sin((x - y) / 2),
            math.sqrt(math.cos(x) * math.cos(y))
            * math.sin(math.radians(a["longitude"] - b["longitude"]) / 2),
        )
    )


def add(code, name, x, y, mr="", status="demo"):
    if (
        not code
        or code in stations
        or not name
        or not (-90 <= float(x) <= 90 and -180 <= float(y) <= 180)
    ):
        raise ValueError("Invalid station " + code)
    stations[code] = dict(
        code=code,
        name=name,
        latitude=float(x),
        longitude=float(y),
        name_marathi=mr,
        routes=[],
        status=status,
    )


def yes(s):
    return str(s).strip().lower() in ("true", "yes", "1", "y")


digest = hashlib.sha256()


def read(p):
    raw = (root / p).read_bytes()
    digest.update(raw)
    return raw.decode("utf-8-sig")


def rows(p):
    return list(csv.DictReader(read(p + ".csv").splitlines()))


if root.exists():
    source = "MUMBWAY_FINAL_DATASETS"
    for s in rows("railway/station_master"):
        c = s["station_code"]
        add(
            c,
            s["name"],
            s["latitude"],
            s["longitude"],
            s.get("name_marathi", ""),
            s.get("validation_status", ""),
        )
        if s.get("source_station_code"):
            aliases[s["source_station_code"]] = c
    lines = json.loads(read("railway/railway_lines.json"))
    for s in rows("railway/station_code_aliases"):
        aliases[s["source_code"]] = s["canonical_code"]
    for s in rows("railway/interchange_candidates"):
        stations[s["station_code"]]["candidate"] = True
    for s in rows("railway/interchange_links"):
        links.append(
            [
                s["from_station"],
                s["to_station"],
                int(s["estimated_minutes"]),
                yes(s["bidirectional"]),
            ]
        )
    for s in rows("railway/route_segments"):
        edges.append(
            [
                s["from_station"],
                s["to_station"],
                s["route"],
                float(s["distance_km"]),
                yes(s["bidirectional"]),
            ]
        )
    tracks = json.loads(read("railway/tracks.geojson"))
    if tracks["type"] != "FeatureCollection":
        raise ValueError("Invalid tracks")
    for s in rows("timetables/sample_timetables"):
        c = s["station_code"]
        stations[c]
        trains[s["train_number"]].append(
            dict(
                code=c,
                halt=yes(s["is_halt"]),
                arrival=s["arrival"],
                departure=s["departure"],
                sequence=int(s["sequence"]),
                distance=float(s["distance_km"]) if s.get("distance_km") else None,
                route=s.get("route", ""),
            )
        )
    for t in trains.values():
        t.sort(key=lambda s: s["sequence"])
    fares = rows("booking_rules/fare_rules")

    def field(r, *names):
        for n in names:
            if n in r:
                return int(float(r[n]))
        raise ValueError("Check fare columns for " + names[0])

    slabs = sorted(
        [
            [
                field(r, "max_km", "to_km", "max_distance_km", "distance_to_km"),
                field(
                    r,
                    "second_class_single_inr",
                    "second_class",
                    "second_class_inr",
                    "second_class_fare",
                    "second_class_fare_inr",
                ),
                field(
                    r,
                    "first_class_single_inr",
                    "first_class",
                    "first_class_inr",
                    "first_class_fare",
                    "first_class_fare_inr",
                ),
            ]
            for r in fares
        ]
    )
    rules = json.loads(read("booking_rules/ticket_validity_rules.json"))
    validity = {
        k: int(rules[k.lower() + "_journey"]["validity_minutes"])
        for k in ("SINGLE", "RETURN")
    }
    return_multiplier = int(fares[0]["return_multiplier"])
    rule_version = "demo-" + rules["version"]
    if (
        not rules["demo_only"]
        or rules["official_travel_ticket"]
        or not rules["payment_required_before_issuance"]
        or not rules["qr_signature_required"]
        or min(validity.values()) <= 0
        or len(slabs) != 8
        or return_multiplier < 1
    ):
        raise ValueError("Unsupported booking policy")
    for i, row in enumerate(fares):
        if (
            int(row["min_distance_km"]) != (0 if not i else slabs[i - 1][0])
            or int(row["max_distance_km"]) != slabs[i][0]
            or int(row["return_multiplier"]) != return_multiplier
            or row["version"] != rules["version"]
            or row["currency"] != "INR"
            or min(slabs[i]) <= 0
        ):
            raise ValueError("Invalid fare slab")
    from collections import Counter

    folder = (
        "booking_rules/synthetic/"
        if (root / "booking_rules/synthetic").is_dir()
        else "synthetic/"
    )
    for f in ("bookings", "payments", "disruptions"):
        data = rows(folder + f)
        if not all(yes(row["synthetic"]) for row in data):
            raise ValueError("Expected synthetic records only")
        fixture_rows[f] = data
        stats[f] = dict(Counter(row["status"] for row in data))
        fixtures[f] = len(data)
        if f == "disruptions":
            incidents = [
                r
                for r in data
                if r.get("status", "").upper() in ("ACTIVE", "OPEN", "ONGOING")
            ]
    bookings = {x["booking_id"]: x["amount_inr"] for x in fixture_rows["bookings"]}
    payments = {x["booking_id"]: x["amount_inr"] for x in fixture_rows["payments"]}
    if (
        bookings != payments
        or len(bookings) != fixtures["bookings"]
        or len(payments) != fixtures["payments"]
    ):
        raise ValueError("Synthetic payment mismatch")
    if any(
        x[k] not in stations
        for x in fixture_rows["bookings"]
        for k in ("source_station", "destination_station")
    ):
        raise ValueError("Invalid fixture station")
    expected = {(l, a, b) for l, path in lines.items() for a, b in zip(path, path[1:])}
    if expected != {(l, a, b) for a, b, l, d, v in edges} or len(expected) != len(
        edges
    ):
        raise ValueError("Line and edge mismatch")
    lines = {"Western": lines["Western"], **lines}
    atlas_codes = [
        "CCG",
        "MEL",
        "CYR",
        "GTR",
        "MMCT",
        "MX",
        "PL",
        "PBHD",
        "DDR",
        "MRU",
        "MM",
        "BA",
        "KHAR",
        "STC",
        "VLP",
        "ADH",
        "JOS",
        "RMAR",
        "GMN",
        "MDD",
        "KILE",
        "BVI",
        "DIC",
        "MIRA",
        "BYR",
        "NIG",
        "BSR",
        "NSP",
        "VR",
        "VTN",
        "SAH",
        "KLV",
        "PLG",
        "UOI",
        "BOR",
        "VGN",
        "DRD",
        "CSMT",
        "MSD",
        "SNRD",
        "BY",
        "CHG",
        "CRD",
        "PR",
        "MTN",
        "SIN",
        "CLA",
        "VVH",
        "GC",
        "VK",
        "KJRD",
        "BND",
        "NHU",
        "MLND",
        "TNA",
        "KLVA",
        "MBQ",
        "DIVA",
        "KOPR",
        "DI",
        "THK",
        "KYN",
        "SHAD",
        "ABY",
        "TLA",
        "KDV",
        "VSD",
        "ASO",
        "ATG",
        "THS",
        "KE",
        "OMB",
        "KSRA",
        "VLDI",
        "ULNR",
        "ABH",
        "BUD",
        "VGI",
        "SHLU",
        "NRL",
        "BVS",
        "KJT",
        "PDI",
        "KLY",
        "DLV",
        "LWJ",
        "KHPI",
        "DKRD",
        "RRD",
        "CTGN",
        "SVE",
        "VDLR",
        "KCE",
        "GTBN",
        "CHF",
        "TKNG",
        "CMBR",
        "GV",
        "MNKD",
        "VSH",
        "SNCR",
        "JNJ",
        "NEU",
        "SWDV",
        "BEPR",
        "KHAG",
        "MANR",
        "KNDS",
        "PNVL",
        "DIGH",
        "AIRL",
        "RABE",
        "GNSL",
        "KPHN",
        "TUH",
        "TRGR",
        "BMDR",
        "KARP",
        "GAVN",
        "SEMK",
        "NESA",
        "DRGI",
        "URAN",
        "JCNR",
        "KARD",
        "KHBV",
        "BIRD",
        "",
        "NIIJ",
        "TPND",
        "NVRD",
        "KLMC",
    ]
    if set(atlas_codes) - {""} - set(stations):
        raise ValueError(set(atlas_codes) - {""} - set(stations))
    atlas = Path("atlas.js").read_text(encoding="utf8").splitlines()
    legacy = {
        "KH": "KHAR",
        "KHAR": "KHAG",
        "VV": "VVH",
        "KJMG": "KJRD",
        "UMBR": "OMB",
        "SMTK": "SEMK",
        "NHV": "NESA",
        "UNCT": "URAN",
        "NII": "NIIJ",
    }
    for n, ids, times in json.loads(atlas[2].split("=", 1)[1]):
        if n in trains:
            continue
        archive[n] = [
            dict(
                code="DR"
                if i == 8 and any(37 <= k <= 86 for k in ids)
                else atlas_codes[i],
                halt=True,
                departure=f"{t // 60 % 24:02}:{t % 60:02}",
            )
            for i, t in zip(ids, times)
            if atlas_codes[i]
        ]
    additional = set(archive)
    for k, stops in trains.items():
        if any(s["code"] not in stations for s in stops) or len(
            {s["sequence"] for s in stops}
        ) != len(stops):
            raise ValueError("Invalid train sequence " + k)
    aliases.update({"CST": "CSMT", "DADAR CENTRAL": "DR", "DADAR WESTERN": "DDR"})

else:
    if os.getenv("REQUIRE_DATASETS") == "true":
        raise RuntimeError("Dataset directory missing")
    source = "Mumbai Data Atlas · estimated distances and provisional connections"
    raw = Path("atlas.js").read_bytes()
    digest.update(raw)
    coords, services = [
        json.loads(x.split("=", 1)[1])
        for x in raw.decode().splitlines()
        if x.startswith("export const")
    ]
    codes = "CCG MEL CYR GTR MMCT MX PL PBHD DDR MRU MM BA KH STC VLP ADH JOS RMAR GMN MDD KILE BVI DIC MIRA BYR NIG BSR NSP VR VTN SAH KLV PLG UOI BOR VGN DRD CSMT MSD SNRD BY CHG CRD PR MTN SIN CLA VV GC VK KJMG BND NHU MLND TNA KLVA MBQ DIVA KOPR DI THK KYN SHAD ABY TLA KDV VSD ASO ATG THS KE UMBR KSRA VLDI ULNR ABH BUD VGI SHLU NRL BVS KJT PDI KLY DLV LWJ KHPI DKRD RRD CTGN SVE VDLR KCE GTBN CHF TKNG CMBR GV MNKD VSH SNCR JNJ NEU SWDV BEPR KHAR MANR KNDS PNVL DIGH AIRL RABE GNSL KPHN TUH TRGR BMDR KARP GAVN SMTK NHV DRGI UNCT JCNR KARD KHBV BIRD DTVL NII TPND NVRD KLMC".split()
    for c, (n, (x, y)) in zip(codes, coords.items(), strict=True):
        add(c, n, x, y)
    add("DR", "Dadar Central", *coords["Dadar"])
    aliases = {"EPR": "PBHD", "CST": "CSMT"}
    links = [["DDR", "DR", 8, True]]

    def seq(i, j):
        return codes[i : j + 1]

    central = seq(37, 43) + ["DR"] + seq(44, 61)
    harbour = seq(37, 39) + seq(87, 91)
    trans = ["TNA"] + seq(109, 114)
    corr = ["BSR"] + seq(123, 126) + ["KOPR"]
    lines = dict(
        Western=seq(0, 36),
        Central_Kasara=central + seq(62, 72),
        Central_Khopoli=central + seq(73, 86),
        Harbour_Panvel=harbour + ["GTBN", "CHF", "CLA"] + seq(95, 108),
        Harbour_Goregaon=harbour + ["KCE"] + seq(10, 18),
        TransHarbour=trans + ["SNCR", "VSH"],
        TransHarbour_Panvel=trans + seq(101, 108),
        Uran=["NEU", "SWDV"] + seq(115, 122),
        Uran_Belapur=["BEPR"] + seq(115, 122),
        Connecting_Corridor=corr + ["DIVA"],
        Connecting_Corridor_Panvel=corr + seq(127, 131) + ["PNVL"],
    )
    for l, path in lines.items():
        for a, b in zip(path, path[1:]):
            edges.append([a, b, l, round(km(stations[a], stations[b]), 3), True])
    for n, ids, times in services:

        def clock(t):
            return f"{t // 60 % 24:02}:{t % 60:02}"

        trains[n] = [
            dict(
                code="DR" if i == 8 and 44 in ids else codes[i],
                halt=True,
                departure=clock(t),
            )
            for i, t in zip(ids, times)
        ]
version = digest.hexdigest()[:16]
graph = defaultdict(list)
for l, path in lines.items():
    for c in path:
        stations[c]["routes"].append(l)
for a, b, l, d, both in edges:
    if (
        l not in stations[a]["routes"]
        or l not in stations[b]["routes"]
        or not 0 <= d <= 500
    ):
        raise ValueError("Invalid segment")
    graph[a].append((b, l, d, 0))
    if both:
        graph[b].append((a, l, d, 0))
for a, b, m, both in links:
    if a not in stations or b not in stations or m <= 0:
        raise ValueError("Invalid transfer")
    graph[a].append((b, "Walk", 0, m))
    if both:
        graph[b].append((a, "Walk", 0, m))
for c, s in stations.items():
    for v in [s["name"], s["name_marathi"], c]:
        if v:
            aliases[v.upper()] = c
for c in aliases.values():
    stations[c]


aliases.update({code: code for code in stations})
aliases["DADAR"] = "DDR"


def resolve(v):
    c = aliases.get(v.strip().upper())
    if not c:
        raise HTTPException(422, "Unknown station")
    return c


# Allow changes only at designated demo junctions, never every shared stop.
junctions = set(
    os.getenv(
        "TRANSFER_CODES",
        "TNA CLA NEU VSH BEPR SWDV VDLR MM ADH GMN DIVA BSR KOPR KYN PNVL CSMT TUH SNCR JNJ",
    ).split()
)


def _plan_leg(a, b, preference="shortest", avoid="", initial_line=""):
    queue = [(0, 0, a, initial_line, [a], [], 0, 0)]
    seen = set()
    serial = 0
    while queue:
        cost, _, c, last, path, legs, dist, minutes = heapq.heappop(queue)
        if (c, last) in seen:
            continue
        seen.add((c, last))
        if c == b:
            return dict(
                source=a,
                destination=b,
                stops=path,
                legs=legs,
                distance_km=round(dist, 3),
                duration=round(minutes),
                version=version,
                data_source=source,
                estimated=True,
                _last_line=last,
            )
        for end, line, d, walk in graph[c]:
            if line == avoid:
                continue
            change = last and last != line and last != "Walk" and not walk
            if change and c not in junctions:
                continue
            penalty = (1 if change or walk else 0) * (
                1000 if preference == "fewest" else 0.0001
            )
            serial += 1
            heapq.heappush(
                queue,
                (
                    cost + d + penalty,
                    serial,
                    end,
                    line,
                    path + [end],
                    legs
                    + [
                        dict(
                            line=line,
                            start=c,
                            end=end,
                            km=d,
                            minutes=walk,
                            transfer=bool(change or walk),
                        )
                    ],
                    dist + d,
                    minutes + (walk or max(2, d * 1.8 + 1)) + (6 if change else 0),
                ),
            )
    raise HTTPException(422, "No supported connection")


def plan(source_code, destination, preference="shortest", avoid="", via=""):
    a, b = resolve(source_code), resolve(destination)
    if a == b:
        raise HTTPException(422, "Select different stations")
    via_code = resolve(via) if via and via.strip() else ""
    if via_code:
        if via_code in (a, b):
            raise HTTPException(422, "Via station must differ from source and destination")
        leg1 = _plan_leg(a, via_code, preference, avoid)
        leg2 = _plan_leg(via_code, b, preference, avoid, leg1.get("_last_line", ""))
        legs = leg1["legs"] + leg2["legs"]
        stops = leg1["stops"] + leg2["stops"][1:]
        dist = round(leg1["distance_km"] + leg2["distance_km"], 3)
        duration = round(leg1["duration"] + leg2["duration"])
        return dict(
            source=a,
            destination=b,
            via=via_code,
            via_name=stations[via_code]["name"],
            preference=preference,
            stops=stops,
            legs=legs,
            distance_km=dist,
            duration=duration,
            version=version,
            data_source=source,
            estimated=True,
        )
    res = _plan_leg(a, b, preference, avoid)
    res.pop("_last_line", None)
    return res


def bundle():
    from .money import AC, radius
    return dict(
        samples=None if not tracks else trains,
        stations=stations,
        legacy=legacy,
        lines=lines,
        aliases=aliases,
        version=version,
        source=source,
        slabs=slabs,
        ac_supplement=AC_SUPPLEMENT,
        ac_chart=AC,gps_radius=radius(),
        validity=validity,
        return_multiplier=return_multiplier,
        atlas_codes=atlas_codes,
        links=links,
        edges=edges,
        fixtures=fixtures,
        has_tracks=bool(tracks),
        junctions=sorted(junctions),
    )
