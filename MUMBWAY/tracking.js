import { ref, byCode, resolveStation, resolveStationCode } from "./transit";
import { coords, services } from "./atlas.js";

const names = Object.keys(coords);

const LINE_LABELS = {
  Western: "Western",
  Central_Kasara: "Central",
  Central_Khopoli: "Central",
  Harbour_Panvel: "Harbour",
  Harbour_Goregaon: "Harbour",
  TransHarbour: "Trans-Harbour",
  TransHarbour_Panvel: "Trans-Harbour",
  Uran: "Uran",
  Uran_Belapur: "Uran",
  Connecting_Corridor: "Vasai–Diva–Panvel",
  Connecting_Corridor_Panvel: "Vasai–Diva–Panvel",
};

export function friendlyLine(rawLine) {
  if (!rawLine) return "Mumbai Suburban";
  return LINE_LABELS[rawLine] || String(rawLine).replaceAll("_", " ");
}

export function displayStationName(code) {
  const c = String(code || "").toUpperCase();
  if (c === "DDR") return "Dadar Western";
  if (c === "DR") return "Dadar Central";
  return byCode[c] || c;
}

export function formatDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes < 0) return "—";
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} hr` : `${h}h ${rem}m`;
}

function parseClockMins(value) {
  const match = String(value || "").match(/(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function formatMins(total) {
  if (!Number.isFinite(total)) return "";
  const m = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function hhmm(value) {
  const m = String(value || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return "";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

let cachedEdgeRef = null;
let cachedEdges = new Map();

function getEdgeDistances() {
  if (cachedEdgeRef === ref && cachedEdges.size) return cachedEdges;
  cachedEdges = new Map();
  cachedEdgeRef = ref;
  for (const [a, b, _line, d, both] of ref?.edges || []) {
    const dist = Number(d);
    if (!Number.isFinite(dist)) continue;
    cachedEdges.set(`${a}|${b}`, dist);
    if (both) cachedEdges.set(`${b}|${a}`, dist);
  }
  return cachedEdges;
}

function inferLineForCodes(codes) {
  if (!ref?.lines || !codes.length) return { rawLine: "", path: [] };
  const unique = [...new Set(codes)];
  const candidates = [];
  for (const [rawLine, path] of Object.entries(ref.lines)) {
    const set = new Set(path);
    const hits = unique.filter((c) => set.has(c)).length;
    if (!hits) continue;
    candidates.push({
      rawLine,
      path,
      hits,
      complete: hits === unique.length,
      len: path.length,
    });
  }
  candidates.sort(
    (a, b) =>
      Number(b.complete) - Number(a.complete) ||
      b.hits - a.hits ||
      a.len - b.len,
  );
  return candidates[0] || { rawLine: "", path: [] };
}

function classifyService(skippedCount, lineLabel, totalHalts, explicit = "") {
  const exp = String(explicit || "").toLowerCase();
  if (exp.includes("double fast")) {
    return { label: "Double Fast", key: "double-fast", verified: true };
  }
  if (exp.includes("fast") && !exp.includes("slow")) {
    return { label: "Fast", key: "fast", verified: true };
  }
  if (exp.includes("slow")) {
    return { label: "Slow", key: "slow", verified: true };
  }
  if (exp.includes("limited")) {
    return { label: "Limited Stop", key: "limited", verified: true };
  }
  if (skippedCount === 0) {
    return { label: "Slow", key: "slow", verified: true };
  }
  const majorCorridor = ["Western", "Central"].includes(lineLabel);
  if (majorCorridor && skippedCount >= 5) {
    return { label: "Fast", key: "fast", verified: true };
  }
  if (skippedCount >= 1 && totalHalts > 0) {
    return { label: "Limited Stop", key: "limited", verified: true };
  }
  return { label: "Slow", key: "slow", verified: false };
}

function expandAtlasService(number) {
  const row = services.find((s) => String(s[0]) === String(number));
  if (!row) return null;
  const [_num, ids, times] = row;
  if (!ids?.length) return null;

  const isCentralDadar = ids.some((x) => x >= 37 && x <= 86);
  const haltEntries = ids
    .map((id, i) => {
      let code = ref?.atlas_codes?.[id] || "";
      if (id === 8 && isCentralDadar) code = "DR";
      else if (id === 8) code = "DDR";
      if (!code) return null;
      const mins = Number(times[i]);
      return {
        code,
        mins,
        time: formatMins(mins),
      };
    })
    .filter(Boolean);

  if (haltEntries.length < 2) return null;
  const { rawLine, path } = inferLineForCodes(haltEntries.map((h) => h.code));
  const edgeMap = getEdgeDistances();
  const stops = [];
  let runningDist = 0;

  for (let i = 0; i < haltEntries.length; i++) {
    const curr = haltEntries[i];
    if (i > 0) {
      const prev = haltEntries[i - 1];
      const pi = path.indexOf(prev.code);
      const ci = path.indexOf(curr.code);
      if (pi >= 0 && ci >= 0 && pi !== ci) {
        const step = ci > pi ? 1 : -1;
        let lastCode = prev.code;
        for (let k = pi + step; k !== ci; k += step) {
          const mid = path[k];
          runningDist += edgeMap.get(`${lastCode}|${mid}`) || 0;
          stops.push({
            code: mid,
            name: displayStationName(mid),
            halt: false,
            skipped: true,
            arrival: "",
            departure: "",
            distance: +runningDist.toFixed(1),
          });
          lastCode = mid;
        }
        runningDist += edgeMap.get(`${lastCode}|${curr.code}`) || 0;
      } else {
        const direct = edgeMap.get(`${prev.code}|${curr.code}`);
        if (direct) runningDist += direct;
      }
    }
    stops.push({
      code: curr.code,
      name: displayStationName(curr.code),
      halt: true,
      skipped: false,
      arrival: i === 0 ? "" : curr.time,
      departure: i === haltEntries.length - 1 ? "" : curr.time,
      mins: curr.mins,
      distance: +runningDist.toFixed(1),
    });
  }

  return {
    number: String(number),
    rawLine,
    line: friendlyLine(rawLine),
    source: "archive",
    isSample: false,
    stops,
  };
}

function expandSampleService(number) {
  const sampleStops = ref?.samples?.[String(number)];
  if (!sampleStops?.length) return null;
  const edgeMap = getEdgeDistances();
  let runningDist = 0;
  let rawLine = "";

  const stops = sampleStops.map((s, i) => {
    const code =
      resolveStationCode(s.code) || String(s.code || "").toUpperCase();
    if (!rawLine && s.route) rawLine = s.route;
    let dist = Number(s.distance);
    if (!Number.isFinite(dist)) {
      if (i > 0) {
        const prevCode =
          resolveStationCode(sampleStops[i - 1].code) ||
          String(sampleStops[i - 1].code || "").toUpperCase();
        runningDist += edgeMap.get(`${prevCode}|${code}`) || 0;
      }
      dist = +runningDist.toFixed(1);
    } else {
      runningDist = dist;
    }
    const arrStr = hhmm(s.arrival);
    const depStr = hhmm(s.departure);
    const mins = parseClockMins(depStr || arrStr);
    return {
      code,
      name: displayStationName(code),
      halt: Boolean(s.halt),
      skipped: !s.halt,
      arrival: arrStr,
      departure: depStr,
      mins,
      distance: +dist.toFixed(1),
    };
  });

  if (!rawLine) {
    rawLine = inferLineForCodes(stops.map((s) => s.code)).rawLine;
  }

  return {
    number: String(number),
    rawLine,
    line: friendlyLine(rawLine),
    source: "sample",
    isSample: true,
    stops,
  };
}

function buildJourneySummary(full, from = null, to = null) {
  if (!full?.stops?.length) return null;
  const fromCode = from ? resolveStationCode(from) : "";
  const toCode = to ? resolveStationCode(to) : "";

  let startIdx = fromCode
    ? full.stops.findIndex((s) => s.halt && s.code === fromCode)
    : full.stops.findIndex((s) => s.halt);
  let endIdx = toCode
    ? full.stops.findIndex((s) => s.halt && s.code === toCode)
    : -1;
  if (endIdx < 0 && !toCode) {
    for (let i = full.stops.length - 1; i >= 0; i--) {
      if (full.stops[i].halt) {
        endIdx = i;
        break;
      }
    }
  }
  if (startIdx < 0 || endIdx <= startIdx) return null;

  const segStops = full.stops.slice(startIdx, endIdx + 1);
  const startStop = segStops[0];
  const endStop = segStops.at(-1);
  const startMins = Number.isFinite(startStop.mins)
    ? startStop.mins
    : parseClockMins(startStop.departure || startStop.arrival);
  const endMins = Number.isFinite(endStop.mins)
    ? endStop.mins
    : parseClockMins(endStop.arrival || endStop.departure);
  const duration =
    Number.isFinite(startMins) && Number.isFinite(endMins)
      ? (endMins - startMins + 1440) % 1440
      : null;

  const halts = segStops.filter((s) => s.halt).length;
  const skipped = segStops.filter((s) => !s.halt).length;
  const startDist = Number(startStop.distance);
  const endDist = Number(endStop.distance);
  const distance =
    Number.isFinite(startDist) &&
    Number.isFinite(endDist) &&
    endDist >= startDist
      ? +(endDist - startDist).toFixed(1)
      : null;

  const fullOrigin = full.stops.find((s) => s.halt) || full.stops[0];
  const fullDest =
    [...full.stops].reverse().find((s) => s.halt) || full.stops.at(-1);
  const classification = classifyService(skipped, full.line, halts);

  return {
    number: full.number,
    serviceName: `${fullOrigin.name} → ${fullDest.name}`,
    rawLine: full.rawLine,
    line: full.line,
    classification,
    source: full.source,
    isSample: full.isSample,
    fromCode: startStop.code,
    fromName: startStop.name,
    toCode: endStop.code,
    toName: endStop.name,
    departureTime: startStop.departure || startStop.arrival || "",
    arrivalTime: endStop.arrival || endStop.departure || "",
    startMins,
    endMins,
    duration,
    dayCrossed:
      Number.isFinite(startMins) &&
      Number.isFinite(endMins) &&
      endMins < startMins,
    halts,
    skipped,
    distance,
    stops: segStops,
    fullStops: full.stops,
    segmentStartIdx: startIdx,
    segmentEndIdx: endIdx,
  };
}

export function getTrainJourney(number, from = null, to = null) {
  const n = String(number || "").trim();
  if (!n) return null;
  const full = ref?.samples?.[n]
    ? expandSampleService(n)
    : expandAtlasService(n);
  if (!full) return null;
  return buildJourneySummary(full, from, to);
}

export function nearby(stops, { latitude, longitude }) {
  return stops
    .map((name) => {
      const station = resolveStation(name);
      if (!station) return null;
      const { latitude: lat, longitude: lon } = station;
      const metres =
        111195 *
        Math.hypot(
          lat - latitude,
          (lon - longitude) * Math.cos((latitude * Math.PI) / 180),
        );
      return { name, code: station.code, metres: Math.round(metres) };
    })
    .filter(Boolean)
    .sort((a, b) => a.metres - b.metres)[0];
}

export function timetable([from, to], now, future = false, unlimited = false) {
  const fromCode = resolveStationCode(from) || "";
  const toCode = resolveStationCode(to) || "";
  if (!fromCode || !toCode || fromCode === toCode) return [];

  const ist = (Math.floor(now / 60000) + 330) % 1440;
  const baseMs = Math.floor(now / 60000) * 60000;
  const results = [];

  function consider(summary) {
    if (
      !summary ||
      !Number.isFinite(summary.startMins) ||
      !Number.isFinite(summary.duration)
    ) {
      return;
    }
    const delta = (summary.startMins - ist + 1440) % 1440;
    const offset = !future && delta > 1410 ? delta - 1440 : delta;
    if (future && offset < 2) return;
    const departure = baseMs + offset * 60000;
    const fullDest =
      [...summary.fullStops].reverse().find((s) => s.halt) ||
      summary.fullStops.at(-1);
    results.push({
      ...summary,
      end: fullDest?.name || summary.toName,
      offset,
      departure,
    });
  }

  if (ref?.samples) {
    for (const number of Object.keys(ref.samples)) {
      const s = getTrainJourney(number, fromCode, toCode);
      if (s) consider(s);
    }
  }

  const a = ref?.atlas_codes?.length
    ? ref.atlas_codes.indexOf(fromCode === "DR" ? "DDR" : fromCode)
    : names.indexOf(String(from).replace(/^Dadar Central$/, "Dadar"));
  const b = ref?.atlas_codes?.length
    ? ref.atlas_codes.indexOf(toCode === "DR" ? "DDR" : toCode)
    : names.indexOf(String(to).replace(/^Dadar Central$/, "Dadar"));

  if (a >= 0 && b >= 0) {
    for (const [number, ids] of services) {
      if (ref?.samples?.[number]) continue;
      const i = ids.indexOf(a);
      const j = ids.indexOf(b);
      if (i < 0 || j <= i) continue;
      if (
        (a === 8 || b === 8) &&
        [fromCode, toCode].includes("DR") !==
          ids.some((x) => x >= 37 && x <= 86)
      ) {
        continue;
      }
      const s = getTrainJourney(number, fromCode, toCode);
      if (s) consider(s);
    }
  }

  return results
    .sort((x, y) => Math.abs(x.offset) - Math.abs(y.offset))
    .slice(0, unlimited ? results.length : 5)
    .sort((x, y) => x.offset - y.offset);
}
