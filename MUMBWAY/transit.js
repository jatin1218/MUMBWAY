export let lines = [],
  names = [],
  stations = [],
  ref,
  byName = {},
  byCode = {};
let graph = {},
  byNameLower = {},
  cache = new Map();

const normalizeName = (v) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function setup(data) {
  ref = data;
  graph = {};
  cache.clear();
  byCode = {};
  byName = {};
  byNameLower = {};
  for (const s of Object.values(data.stations)) {
    let n = s.name;
    if (s.code === "DR" && data.stations.DDR?.name === n) n += " Central";
    if (byName[n]) n += " (" + s.code + ")";
    byName[n] = s.code;
    byCode[s.code] = n;
    byNameLower[normalizeName(n)] = s.code;
    if (!byNameLower[normalizeName(s.name)]) {
      byNameLower[normalizeName(s.name)] = s.code;
    }
    graph[s.code] = [];
  }
  stations = Object.keys(byName).sort();
  names = Object.keys(data.lines);
  lines = Object.values(data.lines).map((row) => row.map((c) => byCode[c]));
  function add(a, b, line, d, both, walk = 0) {
    graph[a].push([b, line, d, walk]);
    if (both) graph[b].push([a, line, d, walk]);
  }
  data.edges.forEach((row) => add(...row));
  data.links.forEach(([a, b, m, v]) => add(a, b, "Walk", 0, v, m));
}

export function resolveStationCode(value) {
  if (!ref?.stations || value == null) return "";
  const isObj = typeof value === "object";
  const codeCandidates = isObj
    ? [value.stationCode, value.station?.code, value.code]
    : [value];
  const nameCandidates = isObj
    ? [value.stationName, value.station?.name, value.name, value.station]
    : [value];

  for (const raw of codeCandidates) {
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    const trimmed = String(raw).trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (ref.stations[upper]) return upper;
    const aliased = ref.aliases?.[upper] || ref.aliases?.[trimmed];
    if (aliased && ref.stations[aliased]) return aliased;
  }

  for (const raw of nameCandidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (byName[trimmed]) return byName[trimmed];
    const upper = trimmed.toUpperCase();
    const aliased = ref.aliases?.[upper] || ref.aliases?.[trimmed];
    if (aliased && ref.stations[aliased]) return aliased;
    const norm = normalizeName(trimmed);
    if (norm && byNameLower[norm]) return byNameLower[norm];
    const compact = norm.replace(/\s+/g, "");
    if (compact) {
      for (const [k, c] of Object.entries(byNameLower)) {
        if (k.replace(/\s+/g, "") === compact) return c;
      }
    }
  }

  for (const raw of codeCandidates) {
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    const upper = String(raw).trim().toUpperCase();
    const leg = ref.legacy?.[upper];
    if (leg && ref.stations[leg]) return leg;
  }
  return "";
}

export function resolveStation(value) {
  const code = resolveStationCode(value);
  return code && ref?.stations?.[code] ? ref.stations[code] : null;
}

export function stationDisplayName(value) {
  const code = resolveStationCode(value);
  if (code && byCode[code]) return byCode[code];
  if (typeof value === "object" && value) {
    return String(
      value.stationName ||
        value.station?.name ||
        value.name ||
        value.stationCode ||
        value.station?.code ||
        value.code ||
        "",
    ).trim();
  }
  return typeof value === "string" ? value.trim() : "";
}

export function describe(p) {
  const ls = [...new Set(p.legs.map((x) => x.line))];
  const viaCode = p.via || "";
  return {
    stops: p.stops.map((c) => byCode[c] || c),
    stopCodes: p.stops,
    legs: p.legs,
    duration: p.duration,
    distance: p.distance_km,
    via: viaCode ? byCode[viaCode] || p.via_name || viaCode : "",
    viaCode,
    preference: p.preference || "shortest",
    changes: p.legs
      .filter((x) => x.transfer)
      .map((x) => byCode[x.start] || x.start),
    first: Math.max(0, names.indexOf(ls[0])),
    last: Math.max(0, names.indexOf(ls.at(-1))),
    lines: ls.map((l) => l.replaceAll("_", " ")),
    label: ls.join(" + ").replaceAll("_", " "),
  };
}

function planLeg(a, b, preference = "shortest", avoid = "", initialLine = "") {
  const queue = [[0, a, initialLine, [a], [], 0, 0]];
  const seen = new Set();
  while (queue.length) {
    queue.sort((x, y) => x[0] - y[0]);
    const [cost, c, last, path, legs, dist, minutes] = queue.shift();
    if (seen.has(c + ":" + last)) continue;
    seen.add(c + ":" + last);
    if (c === b && c) {
      return {
        stops: path,
        legs,
        duration: Math.round(minutes),
        distance_km: +dist.toFixed(3),
        lastLine: last,
      };
    }
    for (const [end, line, d, walk] of graph[c] || []) {
      if (avoid && line === avoid) continue;
      const change = last && line !== last && last !== "Walk" && !walk;
      if (change && !ref.junctions.includes(c)) continue;
      const penalty =
        (change || walk ? 1 : 0) * (preference === "fewest" ? 1000 : 0.0001);
      queue.push([
        cost + d + penalty,
        end,
        line,
        [...path, end],
        [
          ...legs,
          {
            line,
            start: c,
            end,
            km: d,
            minutes: walk,
            transfer: Boolean(change || walk),
          },
        ],
        dist + d,
        minutes + (walk || Math.max(2, d * 1.8 + 1)) + (change ? 6 : 0),
      ]);
    }
  }
  return null;
}

export function routeInfo(r, via = "", preference = "shortest") {
  if (!ref || !r || r.length < 2) {
    return {
      stops: r || [],
      stopCodes: [],
      legs: [],
      changes: [],
      lines: [],
      via: "",
      viaCode: "",
      preference,
      first: 0,
      last: 0,
      label: "No supported connection",
      duration: 0,
      distance: 0,
    };
  }
  const viaClean = via && via !== r[0] && via !== r[1] ? via : "";
  const k = [r[0], r[1], viaClean, preference].join("|");
  if (cache.has(k)) return cache.get(k);
  const a = byName[r[0]] || r[0];
  const b = byName[r[1]] || r[1];
  const v = viaClean ? byName[viaClean] || viaClean : "";
  let combined = null;
  if (v && v !== a && v !== b) {
    const leg1 = planLeg(a, v, preference);
    const leg2 = leg1 ? planLeg(v, b, preference, "", leg1.lastLine) : null;
    if (leg1 && leg2) {
      combined = {
        stops: [...leg1.stops, ...leg2.stops.slice(1)],
        legs: [...leg1.legs, ...leg2.legs],
        duration: Math.round(leg1.duration + leg2.duration),
        distance_km: +(leg1.distance_km + leg2.distance_km).toFixed(3),
        via: v,
        via_name: byCode[v] || viaClean,
        preference,
      };
    }
  } else {
    const leg = planLeg(a, b, preference);
    if (leg) combined = { ...leg, preference };
  }
  if (combined) {
    const result = describe(combined);
    cache.set(k, result);
    return result;
  }
  return {
    stops: viaClean ? [r[0], viaClean, r[1]] : r,
    stopCodes: [],
    legs: [],
    changes: [],
    lines: [],
    via: viaClean,
    viaCode: v,
    preference,
    first: 0,
    last: 0,
    label: "No supported connection",
    duration: 0,
    distance: 0,
  };
}

export function nearestStations({ latitude, longitude }, limit = 5) {
  if (!ref?.stations) return [];
  return Object.values(ref.stations)
    .filter(
      (s) =>
        !String(s.name + s.status)
          .toLowerCase()
          .includes("cabin"),
    )
    .map((s) => {
      const metres =
        111195 *
        Math.hypot(
          s.latitude - latitude,
          (s.longitude - longitude) * Math.cos((latitude * Math.PI) / 180),
        );
      return {
        code: s.code,
        name: byCode[s.code] || s.name,
        km: +(metres / 1000).toFixed(2),
        metres: Math.round(metres),
        routes: s.routes || [],
      };
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, limit);
}

export function fareForDistance(distance, cls, a, k, ret) {
  if (!ref?.slabs || !distance) return 0;
  const slab = ref.slabs.find((row) => distance <= row[0]);
  if (!slab) return 0;
  const base =
    cls === 2
      ? (ref.ac_chart?.find((x) => distance <= x[0])?.[1] ?? slab[2] + 10)
      : slab[1 + cls];
  return base * (a + k) * (ret ? ref.return_multiplier || 2 : 1);
}
