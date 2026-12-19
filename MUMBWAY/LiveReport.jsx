import { useOnboard } from "./Onboard";
import reportStyles from "./reportStyles";
import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  TrainFront,
  RefreshCw,
  MapPin,
  Clock,
  AlertTriangle,
  Maximize2,
  Tag,
} from "lucide-react";
import L from "leaflet";
import { api } from "./api";
import { addStreetMap, stationVisibility } from "./mapLayers";
import {
  byCode,
  ref,
  resolveStation,
  resolveStationCode,
  stationDisplayName,
} from "./transit";
import { services, coords } from "./atlas";

const TRAIN_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="4" y="3" width="16" height="15" rx="3"/>' +
  '<path d="M4 11h16M12 3v8M8 15h.01M16 15h.01M8 18l-2 3M16 18l2 3"/>' +
  "</svg>";

const text = (...xs) =>
  String(
    xs.find(
      (x) =>
        (typeof x === "number" || typeof x === "string") &&
        String(x).trim() &&
        x !== "--",
    ) ?? "",
  );

const human = (x) =>
  text(x)
    .replace(/[-_]/g, " ")
    .replace(/^./, (s) => s.toUpperCase());

const isValidCoord = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat > 17 &&
  lat < 21 &&
  lng > 71 &&
  lng < 75;

function parseNumber(...xs) {
  for (const x of xs) {
    if (x === null || x === undefined || x === "" || x === "--") continue;
    const n = Number(x);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function name(x) {
  return stationDisplayName(x) || text(x?.stationCode, x?.code, x);
}

function codeOf(x) {
  return (
    resolveStationCode(x) ||
    text(x?.stationCode, x?.station?.code, x?.code).toUpperCase()
  );
}

function routeStationName(x, explicitCode = "") {
  const c = (explicitCode || codeOf(x)).toUpperCase();
  if (c === "DDR") return "Dadar Western";
  if (c === "DR") return "Dadar Central";
  return name(x);
}

function clock(value, date = false) {
  const v = text(value);
  if (!v) return "";
  if (/^\d{1,2}:\d\d/.test(v)) return v.split(":").slice(0, 2).join(":");
  if (!/^\d{4}-\d\d-\d\d/.test(v) && !/^\d{10,13}$/.test(v)) return "";
  const d = new Date(
    /^\d+$/.test(v) ? Number(v) * (v.length === 10 ? 1000 : 1) : v,
  );
  if (isNaN(+d)) return "";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(date ? { day: "numeric", month: "short" } : {}),
  });
}

function parseTimestampMs(value) {
  const v = text(value);
  if (!v) return null;
  if (!/^\d{4}-\d\d-\d\d/.test(v) && !/^\d{10,13}$/.test(v)) return null;
  const d = new Date(
    /^\d+$/.test(v) ? Number(v) * (v.length === 10 ? 1000 : 1) : v,
  );
  return isNaN(+d) ? null : +d;
}

function formatAge(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

function timingInfo(s, k, opts = {}) {
  if (!s) return null;
  const K = k[0].toUpperCase() + k.slice(1);
  const prov = text(s.provenance).toLowerCase();
  const stopStatus = text(s.status).toLowerCase();
  const isFuture =
    Boolean(opts.waiting) ||
    stopStatus === "upcoming" ||
    stopStatus === "scheduled" ||
    stopStatus === "not-started";

  const actual = clock(
    text(
      s["actual" + K],
      s["actual" + K + "Time"],
      s[k]?.actual,
      s.actual?.[k],
    ),
  );
  const estimated = clock(
    text(
      s["estimated" + K],
      s["estimated" + K + "Time"],
      s["expected" + K],
      s["expected" + K + "Time"],
      s[k]?.estimated,
      s[k]?.expected,
      s.estimated?.[k],
      s.expected?.[k],
    ),
  );
  const scheduled = clock(
    text(
      s["scheduled" + K],
      s["scheduled" + K + "Time"],
      s[k]?.scheduled,
      s.scheduled?.[k],
    ),
  );
  const bare = clock(text(s[k], s[k + "Time"], s[k]?.time));

  const pack = (time, tag, kind) =>
    time
      ? { time, tag, kind, text: tag ? `${time} ${tag}` : time, scheduled }
      : null;

  if (["observed", "actual", "reported"].includes(prov)) {
    if (actual && !isFuture) return pack(actual, "obs.", "observed");
    if (actual && isFuture) return pack(actual, "pred.", "predicted");
  }

  if (prov === "predicted") {
    if (actual) return pack(actual, "pred.", "predicted");
    if (estimated) return pack(estimated, "pred.", "predicted");
    if (scheduled) return pack(scheduled, "sched.", "scheduled");
    if (bare) return pack(bare, "pred.", "predicted");
    return null;
  }

  if (["estimated", "expected", "projected"].includes(prov)) {
    if (estimated) return pack(estimated, "est.", "estimated");
    if (actual) return pack(actual, "est.", "estimated");
    if (scheduled) return pack(scheduled, "sched.", "scheduled");
    if (bare) return pack(bare, "est.", "estimated");
    return null;
  }

  // No explicit provenance field: never label future times as actual observations.
  if (actual && !isFuture) return pack(actual, "actual", "observed");
  if (estimated) return pack(estimated, "est.", "estimated");
  if (actual && isFuture) return pack(actual, "pred.", "predicted");
  if (scheduled) return pack(scheduled, "sched.", "scheduled");
  if (bare) return pack(bare, "", "unknown");
  return null;
}

function timing(s, k, opts = {}) {
  return timingInfo(s, k, opts)?.text || "";
}

function delay(x) {
  if (!x) return "";
  const v = parseNumber(
    x.delayMinutes,
    x.delayInMinutes,
    x.delay,
    x.delay?.minutes,
    x.departureDelay,
    x.arrivalDelay,
    x.delayDeparture,
    x.delayArrival,
  );
  if (v === null) return "";
  return v === 0 ? "On time" : `${Math.abs(v)} min ${v > 0 ? "late" : "early"}`;
}

function delayValue(x) {
  if (!x) return null;
  return parseNumber(
    x.delayMinutes,
    x.delayInMinutes,
    x.delay,
    x.delay?.minutes,
    x.departureDelay,
    x.arrivalDelay,
  );
}

function resolveCoords(obj) {
  if (!obj) return null;
  const pLat = parseNumber(
    obj.latitude,
    obj.lat,
    obj.station?.latitude,
    obj.station?.lat,
  );
  const pLng = parseNumber(
    obj.longitude,
    obj.lng,
    obj.lon,
    obj.station?.longitude,
    obj.station?.lng,
    obj.station?.lon,
  );
  if (isValidCoord(pLat, pLng)) {
    return { pt: [pLat, pLng], source: "provider", code: codeOf(obj) };
  }
  const st = resolveStation(obj);
  if (st && isValidCoord(Number(st.latitude), Number(st.longitude))) {
    return {
      pt: [Number(st.latitude), Number(st.longitude)],
      source: "station",
      code: st.code,
    };
  }
  return null;
}

function archive(n) {
  if (ref?.samples?.[n]) return ref.samples[n];
  const row = services.find((s) => String(s[0]) === n);
  const ns = Object.keys(coords);
  return row
    ? row[1].map((id, i) => {
        const c = ref?.atlas_codes?.[id];
        return {
          code: c || "",
          name: byCode[c] || ns[id],
          halt: true,
          time:
            (Math.floor(row[2][i] / 60) % 24) +
            ":" +
            String(row[2][i] % 60).padStart(2, "0"),
        };
      })
    : [];
}

function isHaltStop(s) {
  return s?.isHalt !== false && s?.halt !== false;
}

function interpolate(a, b, t) {
  const f = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

function normalizeProgress(value) {
  const n = parseNumber(value);
  if (n === null || n < 0) return null;
  if (n > 1 && n <= 100) return n / 100;
  return Math.max(0, Math.min(1, n));
}

function deriveJourneyState(data, number, sample) {
  const t = data.train || {};
  const live = data.currentLocation || data.liveStatus || data.live || {};
  const stateRaw = text(data.status, live.status, data.runningStatus);
  const stateLower = human(stateRaw).toLowerCase();
  const waiting = ["not started", "yet to start", "scheduled"].includes(
    stateLower,
  );
  const done = [
    "completed",
    "arrived at destination",
    "arrived",
    "terminated",
    "finished",
  ].includes(stateLower);
  const cancelled = ["cancelled", "canceled"].includes(stateLower);
  const trackingModeRaw = text(
    data.trackingMode,
    live.trackingMode,
  ).toLowerCase();
  const isGpsMode = ["gps", "real-time", "realtime", "live"].includes(
    trackingModeRaw,
  );

  const rawRoute = [
    data.route,
    data.route?.stations,
    data.route?.stops,
    data.stations,
    data.stops,
    data.schedule,
    data.schedule?.stations,
    t.route,
    t.stations,
    t.schedule,
    data.trainRoute,
    data.trainRoute?.stations,
  ].find((v) => Array.isArray(v) && v.length);

  const allStops = (rawRoute || archive(number)).filter(Boolean);
  const archived = sample || !rawRoute;
  const haltStops = allStops.filter(isHaltStop);

  // Build resolved route points (including non-halts for accurate geometry)
  const routePoints = allStops
    .map((s, idx) => {
      const resolved = resolveCoords(s);
      if (!resolved) return null;
      const c = resolved.code || codeOf(s);
      return {
        idx,
        stop: s,
        pt: resolved.pt,
        coordSource: resolved.source,
        code: c,
        label: routeStationName(s, c),
        halt: isHaltStop(s),
        distance: parseNumber(s.distance, s.distanceFromOriginKm),
      };
    })
    .filter(Boolean);
  const unmappedCount = allStops.length - routePoints.length;

  // Determine current stop index in allStops
  const liveRef =
    live.stationCode || live.stationName || live.station
      ? live
      : data.currentStation ||
        data.lastReportedStation ||
        data.currentStationCode ||
        null;
  const liveCode = liveRef ? resolveStationCode(liveRef) : "";
  const liveSeq = parseNumber(live.sequence);

  let currentIdx = -1;
  if (waiting && allStops.length) {
    if (liveSeq !== null) {
      currentIdx = allStops.findIndex(
        (s) => parseNumber(s.sequence) === liveSeq,
      );
    }
    if (currentIdx < 0 && liveCode) {
      currentIdx = allStops.findIndex((s) => codeOf(s) === liveCode);
    }
    if (currentIdx < 0) currentIdx = 0;
  } else if (done && allStops.length) {
    if (liveSeq !== null) {
      currentIdx = allStops.findIndex(
        (s) => parseNumber(s.sequence) === liveSeq,
      );
    }
    if (currentIdx < 0 && liveCode) {
      currentIdx = allStops.findIndex((s) => codeOf(s) === liveCode);
    }
    if (currentIdx < 0) currentIdx = allStops.length - 1;
  } else if (!sample && allStops.length) {
    if (liveSeq !== null) {
      currentIdx = allStops.findIndex(
        (s) => parseNumber(s.sequence) === liveSeq,
      );
    }
    if (currentIdx < 0 && liveCode) {
      currentIdx = allStops.findIndex((s) => codeOf(s) === liveCode);
    }
    if (currentIdx < 0 && liveRef) {
      const targetName = name(liveRef).toLowerCase();
      if (targetName) {
        currentIdx = allStops.findIndex(
          (s) => name(s).toLowerCase() === targetName,
        );
      }
    }
  }

  // Determine next halt
  const nextRef =
    data.nextHalt ||
    data.nextStation ||
    live.nextStation ||
    data.nextStationCode;
  const nextSeq = parseNumber(data.nextHalt?.sequence);
  const nextCode = nextRef ? resolveStationCode(nextRef) : "";
  let nextIdx = -1;
  if (!done && !cancelled && allStops.length) {
    if (nextSeq !== null) {
      nextIdx = allStops.findIndex((s) => parseNumber(s.sequence) === nextSeq);
    }
    if (nextIdx < 0 && nextCode) {
      nextIdx = allStops.findIndex((s) => codeOf(s) === nextCode);
    }
    if (nextIdx < 0 && nextRef) {
      const nextLower = name(nextRef).toLowerCase();
      if (nextLower) {
        nextIdx = allStops.findIndex(
          (s) => name(s).toLowerCase() === nextLower,
        );
      }
    }
    if (nextIdx < 0 && currentIdx >= 0 && !archived) {
      nextIdx = allStops.findIndex((s, i) => i > currentIdx && isHaltStop(s));
    }
  }

  // Assign progression phase to every stop in allStops
  const phases = allStops.map((s, i) => {
    if (archived) return "scheduled";
    if (waiting) {
      if (i === currentIdx) return "current";
      if (i === nextIdx) return "next";
      return "upcoming";
    }
    if (done) {
      return i === currentIdx ? "current" : "passed";
    }
    const st = text(s.status).toLowerCase();
    if (i === currentIdx) return "current";
    if (i === nextIdx) return "next";
    if (["departed", "passed", "completed"].includes(st)) return "passed";
    if (["at-station", "arrived"].includes(st)) {
      return currentIdx >= 0 && i < currentIdx ? "passed" : "current";
    }
    if (["upcoming", "scheduled", "not-started"].includes(st))
      return "upcoming";
    if (currentIdx >= 0) return i < currentIdx ? "passed" : "upcoming";
    return "upcoming";
  });

  // Compute train marker position (NO simulation or fake movement)
  const segProgress = normalizeProgress(live.segmentProgress);
  const distFromOrigin = parseNumber(live.distanceFromOriginKm);
  const directLiveCoords = resolveCoords(live);
  const hasProviderLivePt = directLiveCoords?.source === "provider";

  let trainMarker = null;
  if (!archived && !cancelled) {
    if (waiting) {
      const originPt =
        routePoints.find((p) => p.idx === currentIdx)?.pt ||
        routePoints[0]?.pt ||
        resolveCoords(t.source)?.pt ||
        directLiveCoords?.pt ||
        null;
      const originLabel =
        routeStationName(allStops[currentIdx]) ||
        routeStationName(liveRef) ||
        routeStationName(t.source) ||
        "scheduled origin";
      if (originPt) {
        trainMarker = {
          pt: originPt,
          kind: "awaiting",
          label: "Awaiting departure",
          detail: `Scheduled origin: ${originLabel}`,
          splitIdx: 0,
        };
      }
    } else if (done) {
      const destPt =
        (hasProviderLivePt ? directLiveCoords.pt : null) ||
        routePoints.find((p) => p.idx === currentIdx)?.pt ||
        routePoints.at(-1)?.pt ||
        resolveCoords(t.destination)?.pt ||
        null;
      const destLabel =
        routeStationName(allStops[currentIdx]) ||
        routeStationName(liveRef) ||
        routeStationName(t.destination) ||
        "destination";
      if (destPt) {
        trainMarker = {
          pt: destPt,
          kind: "completed",
          label: "Arrived at destination",
          detail: destLabel,
          splitIdx: currentIdx >= 0 ? currentIdx : allStops.length - 1,
        };
      }
    } else if (hasProviderLivePt) {
      trainMarker = {
        pt: directLiveCoords.pt,
        kind: "gps",
        label: isGpsMode
          ? "GPS-reported position"
          : "Provider-reported coordinates",
        detail: `${directLiveCoords.pt[0].toFixed(4)}, ${directLiveCoords.pt[1].toFixed(4)}`,
        splitIdx: currentIdx,
      };
    } else {
      // Estimate position along railway segment using segmentProgress or distanceFromOriginKm
      const fromRp =
        currentIdx >= 0
          ? routePoints.find((p) => p.idx === currentIdx) || null
          : null;
      const toRp =
        fromRp != null
          ? routePoints.find((p) => p.idx > fromRp.idx) || null
          : null;

      if (fromRp && toRp && segProgress !== null && segProgress > 0) {
        const pt = interpolate(fromRp.pt, toRp.pt, segProgress);
        const pct = Math.round(segProgress * 100);
        trainMarker = {
          pt,
          kind: "estimated",
          label: "Estimated position",
          detail: `${pct}% from ${fromRp.label} toward ${toRp.label}`,
          splitIdx: fromRp.idx,
          progress: segProgress,
        };
      } else if (distFromOrigin !== null && distFromOrigin > 0) {
        let segA = null;
        let segB = null;
        for (let i = 0; i < routePoints.length - 1; i++) {
          const a = routePoints[i];
          const b = routePoints[i + 1];
          if (
            a.distance !== null &&
            b.distance !== null &&
            b.distance > a.distance &&
            distFromOrigin >= a.distance &&
            distFromOrigin <= b.distance
          ) {
            segA = a;
            segB = b;
            break;
          }
        }
        if (segA && segB) {
          const ratio =
            (distFromOrigin - segA.distance) / (segB.distance - segA.distance);
          trainMarker = {
            pt: interpolate(segA.pt, segB.pt, ratio),
            kind: "estimated",
            label: "Estimated position",
            detail: `${distFromOrigin.toFixed(1)} km from origin · between ${segA.label} and ${segB.label}`,
            splitIdx: segA.idx,
            progress: ratio,
          };
        }
      }

      if (!trainMarker && fromRp) {
        const modeNone = trackingModeRaw === "none";
        trainMarker = {
          pt: fromRp.pt,
          kind: modeNone ? "estimated" : "reported",
          label: modeNone
            ? "Estimated stop (no live feed)"
            : "Last reported station",
          detail: fromRp.label,
          splitIdx: fromRp.idx,
        };
      }
    }
  }

  const speedKmh = parseNumber(live.speedKmh, live.speed, data.speedKmh);
  const currentDelay = delayValue(live) ?? delayValue(data);
  const currentLabel = waiting
    ? routeStationName(allStops[currentIdx]) ||
      routeStationName(liveRef) ||
      routeStationName(t.source)
    : done
      ? routeStationName(allStops[currentIdx]) ||
        routeStationName(liveRef) ||
        routeStationName(t.destination)
      : routeStationName(liveRef) ||
        (currentIdx >= 0 ? routeStationName(allStops[currentIdx]) : "");
  const nextLabel =
    waiting || !done
      ? routeStationName(nextRef) ||
        (nextIdx >= 0 ? routeStationName(allStops[nextIdx]) : "")
      : "";

  // Route-specific upcoming halts for the station board (canonical codes only, halts only)
  const upcomingHalts = [];
  if (!done && !cancelled) {
    allStops.forEach((s, idx) => {
      if (!isHaltStop(s)) return;
      const code = codeOf(s);
      if (!code) return;
      const phase = phases[idx];
      const stLower = text(s.status).toLowerCase();
      if (
        phase === "passed" ||
        ["departed", "passed", "completed"].includes(stLower)
      ) {
        return;
      }
      if (!archived && !waiting && phase === "current") {
        const liveSt = text(live.status, s.status).toLowerCase();
        if (liveSt !== "at-station" && liveSt !== "arrived") return;
      }
      const depInfo = timingInfo(s, "departure", { waiting });
      const arrInfo = timingInfo(s, "arrival", { waiting });
      upcomingHalts.push({
        code,
        name: routeStationName(s, code),
        idx,
        phase,
        isOrigin: idx === 0,
        isDest: idx === allStops.length - 1,
        isNext: phase === "next",
        time: depInfo?.text || arrInfo?.text || "",
      });
    });
  }
  const defaultBoardCode =
    nextCode && upcomingHalts.some((h) => h.code === nextCode)
      ? nextCode
      : upcomingHalts.find((h) => h.isNext)?.code ||
        upcomingHalts[0]?.code ||
        "";

  // Expected arrival at next halt (running), origin->dest (waiting), or dest (done)
  const expectedStop = done
    ? allStops[currentIdx] || allStops.at(-1)
    : nextIdx >= 0
      ? allStops[nextIdx]
      : allStops.at(-1);
  const expectedArr = expectedStop
    ? timingInfo(expectedStop, "arrival", { waiting })
    : null;
  const originDep = allStops[0]
    ? timingInfo(allStops[0], "departure", { waiting })
    : null;

  return {
    t,
    live,
    stateRaw,
    stateLower,
    waiting,
    done,
    cancelled,
    trackingModeRaw,
    isGpsMode,
    allStops,
    haltStops,
    archived,
    routePoints,
    unmappedCount,
    currentIdx,
    nextIdx,
    phases,
    trainMarker,
    segProgress,
    distFromOrigin,
    speedKmh,
    currentDelay,
    currentLabel,
    nextLabel,
    expectedStop,
    expectedArr,
    originDep,
    upcomingHalts,
    defaultBoardCode,
  };
}

const escapeHtml = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function lastHalt(j, data) {
  if (j.waiting || j.cancelled) return null;
  const previous = data.previousHalt || data.lastHalt || j.live.previousHalt;
  const previousCode = previous && codeOf(previous);
  if (j.archived && !previousCode) return null;
  const limit = j.done
    ? j.allStops.length - 1
    : j.currentIdx >= 0
      ? j.currentIdx
      : j.allStops.length - 1;
  for (let i = limit; i >= 0; i--) {
    const s = j.allStops[i];
    if (!isHaltStop(s)) continue;
    const current = i === j.currentIdx;
    const prior = previousCode && previousCode === codeOf(s);
    if (j.archived && !prior) continue;
    const status = human(
      text(current ? j.live.status : "", s.status),
    ).toLowerCase();
    const actual = (k) => {
      const key = k[0].toUpperCase() + k.slice(1);
      return clock(
        text(
          s["actual" + key],
          s["actual" + key + "Time"],
          s[k]?.actual,
          s.actual?.[k],
          current ? j.live["actual" + key] : null,
          prior ? previous["actual" + key] : null,
          prior ? previous["actual" + key + "Time"] : null,
          ["observed", "actual", "reported"].includes(s.provenance)
            ? s[k]
            : null,
        ),
      );
    };
    const arr = actual("arrival"),
      dep = actual("departure");
    if (["skipped", "cancelled"].includes(status)) continue;
    if (
      ["upcoming", "scheduled", "not started"].includes(status) &&
      !j.done &&
      !prior &&
      !arr &&
      !dep
    )
      continue;
    const known =
      prior ||
      arr ||
      dep ||
      [
        "arrived",
        "at station",
        "departed",
        "halted",
        "completed",
        "stopped",
      ].includes(status) ||
      (current && j.live.isActualPosition === true) ||
      (j.done && i === limit);
    if (!known) continue;
    const name = routeStationName(s);
    const time = [arr && "Arrived " + arr, dep && "Departed " + dep]
      .filter(Boolean)
      .join(" · ");
    const detail = time ? time + " IST" : "Halt time unavailable";
    const point = j.routePoints.find((p) => p.idx === i);
    return {
      name,
      detail,
      idx: i,
      marker: point
        ? {
            kind: j.done ? "completed" : "halt",
            pt: point.pt,
            splitIdx: i,
            label: j.done ? "Arrived at destination" : "Last reported halt",
            detail: name + " · " + detail,
          }
        : null,
    };
  }
  return null;
}

// Predict only as far as the next halt, using the current report as the anchor.
function motionPlan(j, anchor) {
  const marker = j.trainMarker;
  if (
    !anchor ||
    Date.now() - anchor > 150000 ||
    !marker ||
    j.archived ||
    j.waiting ||
    j.done ||
    j.cancelled ||
    marker.splitIdx < 0 ||
    j.speedKmh === 0 ||
    j.trackingModeRaw === "none"
  )
    return null;
  const state = human(j.stateRaw).toLowerCase();
  if (
    !/running|in transit|departed|on route|en route|moving|started/.test(
      state,
    ) ||
    /stopped|halted|at station|not started/.test(state)
  )
    return null;
  const start = marker.splitIdx;
  const stop = j.allStops[start];
  const atStop = human(text(j.live.status, stop?.status)).toLowerCase();
  if (/arrived|halted|at station|stopped/.test(atStop) && !marker.progress)
    return null;
  const end = j.allStops.findIndex((s, i) => i > start && isHaltStop(s));
  const path = j.routePoints.filter((p) => p.idx > start && p.idx <= end);
  if (!path.length || path.at(-1).idx !== end) return null;
  let from = marker.pt,
    meters = 0;
  const legs = [];
  for (const point of path) {
    const length = L.latLng(from).distanceTo(point.pt);
    if (length > 0) {
      legs.push({ from, to: point.pt, offset: meters, length });
      meters += length;
    }
    from = point.pt;
  }
  if (!meters) return null;
  const target = path.at(-1);
  const kmLeft =
    target.distance != null && j.distFromOrigin != null
      ? target.distance - j.distFromOrigin
      : null;
  let seconds =
    j.speedKmh > 0
      ? ((kmLeft > 0 ? kmLeft * 1000 : meters) * 3.6) / j.speedKmh
      : 0;
  if (!seconds) {
    const eta = timingInfo(target.stop, "arrival");
    if (!eta || eta.kind === "observed") return null;
    const [h, m] = eta.time.split(":").map(Number);
    const ist = new Date(anchor + 19800000);
    const delay = eta.kind === "scheduled" ? j.currentDelay || 0 : 0;
    seconds =
      ((h * 60 + m + delay) * 60 -
        ist.getUTCHours() * 3600 -
        ist.getUTCMinutes() * 60 -
        ist.getUTCSeconds() +
        86400) %
      86400;
    if (seconds > 3600 || (meters * 3.6) / seconds > 150) return null;
  }
  if (!(seconds > 0)) return null;
  return { anchor, legs, meters, seconds, destination: target.label };
}

function animateTrain(map, pin, plan) {
  const trail = L.polyline([], {
    color: "#c82517",
    weight: 4,
    interactive: false,
  }).addTo(map);
  let timer;
  function draw() {
    const elapsed = Math.max(0, (Date.now() - plan.anchor) / 1000);
    const distance =
      plan.meters * Math.min(1, Math.min(elapsed, 150) / plan.seconds);
    const points = [];
    let pt;
    for (const leg of plan.legs) {
      points.push(leg.from);
      const ratio = Math.min(1, (distance - leg.offset) / leg.length);
      pt = interpolate(leg.from, leg.to, ratio);
      if (ratio < 1) break;
    }
    pin.setLatLng(pt);
    // Leaflet rounds marker coordinates. Restore fractional pixels at city zoom.
    const pixel = map.project(pt);
    const offset = pixel.subtract(pixel.round());
    pin.getElement().firstElementChild.style.transform = `translate3d(${offset.x}px,${offset.y}px,0)`;
    trail.setLatLngs([...points, pt]);
    if (elapsed < Math.min(150, plan.seconds))
      timer = requestAnimationFrame(draw);
  }
  draw();
  return () => cancelAnimationFrame(timer);
}

function MapView({
  passengerFix,
  motion,
  routePoints,
  phases,
  trainMarker,
  archived,
  totalStops,
}) {
  const el = useRef();
  const mapRef = useRef();
  const phonePin = useRef(null);
  const boundsRef = useRef(null);
  const savedView = useRef(null);
  const userMovedRef = useRef(false);
  const labelsLayerRef = useRef(null);
  const updateLabelsRef = useRef(() => {});
  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(true);

  useEffect(() => {
    showLabelsRef.current = showLabels;
    updateLabelsRef.current();
  }, [showLabels]);

  const fitAll = () => {
    const map = mapRef.current;
    const bounds = boundsRef.current;
    if (!map || !bounds) return;
    map.invalidateSize({ animate: false });
    if (bounds.length === 1) {
      map.setView(bounds[0], 14, { animate: false });
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, {
        paddingTopLeft: [30, 62],
        paddingBottomRight: [30, 40],
        maxZoom: 15,
        animate: false,
      });
    }
    userMovedRef.current = false;
    updateLabelsRef.current();
  };

  useEffect(() => {
    if (!el.current) return;
    userMovedRef.current = Boolean(savedView.current);
    const map = L.map(el.current, {
      zoomSnap: 0.25,
      maxZoom: 19,
      zoomAnimation: false,
      fadeAnimation: false,
      scrollWheelZoom: false,
      attributionControl: true,
    }).setView([19.1, 72.9], 10);
    mapRef.current = map;

    map.on("dragstart", () => {
      userMovedRef.current = true;
    });
    map.on("zoomstart", () => {
      userMovedRef.current = true;
    });

    // Complete route polyline including non-halt geometry points
    const allLatLngs = routePoints.map((p) => p.pt);
    if (allLatLngs.length > 1) {
      L.polyline(allLatLngs, {
        color: "#cbd5e1",
        weight: 5,
        opacity: 0.7,
      }).addTo(map);

      if (!archived && trainMarker && Number.isInteger(trainMarker.splitIdx)) {
        const passed = [];
        const remaining = [];
        for (const p of routePoints) {
          if (p.idx <= trainMarker.splitIdx) passed.push(p.pt);
          if (p.idx > trainMarker.splitIdx) remaining.push(p.pt);
        }
        if (trainMarker.kind === "estimated" && trainMarker.progress > 0) {
          passed.push(trainMarker.pt);
          remaining.unshift(trainMarker.pt);
        } else if (passed.length) {
          remaining.unshift(passed.at(-1));
        }
        if (passed.length > 1) {
          L.polyline(passed, {
            color: "#c82517",
            weight: 4,
            opacity: 0.95,
          }).addTo(map);
        }
        if (remaining.length > 1) {
          L.polyline(remaining, {
            color: "#475569",
            weight: 3,
            dashArray: "6 6",
            opacity: 0.9,
          }).addTo(map);
        }
      } else {
        L.polyline(allLatLngs, {
          color: "#c82517",
          weight: 3.5,
          opacity: 0.85,
        }).addTo(map);
      }
    }

    // Station markers (distinguishing halts, non-halts, passed, next, upcoming)
    const lastStopIdx =
      totalStops > 0 ? totalStops - 1 : (routePoints.at(-1)?.idx ?? 0);
    const dots = [];
    routePoints.forEach((p, pos) => {
      const phase = phases[p.idx] || "upcoming";
      const isEndpoint =
        p.idx === 0 ||
        p.idx === lastStopIdx ||
        pos === 0 ||
        pos === routePoints.length - 1;
      const tip = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = p.label + (p.code ? ` (${p.code})` : "");
      tip.appendChild(title);
      const sub = document.createElement("div");
      const statusText = !p.halt
        ? "Pass-through"
        : phase === "passed"
          ? "Passed"
          : phase === "next"
            ? "Next halt"
            : phase === "current"
              ? trainMarker?.kind === "awaiting"
                ? "Origin · Awaiting departure"
                : trainMarker?.kind === "completed"
                  ? "Destination · Arrived"
                  : trainMarker?.kind === "halt"
                    ? "Last reported halt"
                    : "Current station"
              : archived
                ? "Scheduled stop"
                : "Upcoming";
      sub.textContent = statusText;
      tip.appendChild(sub);

      if (!p.halt) {
        const marker = L.circleMarker(p.pt, {
          radius: 2.5,
          weight: 1,
          color: phase === "passed" ? "#b42318" : "#64748b",
          fillColor: phase === "passed" ? "#fca5a5" : "#e2e8f0",
          fillOpacity: 0.95,
        }).bindTooltip(tip);
        dots.push({ marker, id: p.idx, priority: 0 });
        return;
      }

      const style =
        phase === "passed"
          ? {
              radius: isEndpoint ? 6 : 4.5,
              weight: 2,
              color: "#991b1b",
              fillColor: "#fecaca",
              fillOpacity: 1,
            }
          : phase === "next"
            ? {
                radius: 6.5,
                weight: 2.5,
                color: "#b45309",
                fillColor: "#fef3c7",
                fillOpacity: 1,
              }
            : phase === "current"
              ? {
                  radius: 6.5,
                  weight: 2.5,
                  color: "#c82517",
                  fillColor: "#fff2f0",
                  fillOpacity: 1,
                }
              : {
                  radius: isEndpoint ? 6 : 4.5,
                  weight: 1.8,
                  color: "#475569",
                  fillColor: "#ffffff",
                  fillOpacity: 1,
                };
      const priority =
        phase === "current"
          ? 6
          : phase === "next"
            ? 5
            : isEndpoint
              ? 4
              : [
                    "DR",
                    "TNA",
                    "KYN",
                    "KSRA",
                    "ADH",
                    "BSR",
                    "BVI",
                    "GC",
                    "CLA",
                    "PNVL",
                    "VR",
                    "KJT",
                  ].includes(p.code)
                ? 3
                : 1;
      dots.push({
        marker: L.circleMarker(p.pt, style).bindTooltip(tip),
        id: p.idx,
        priority,
      });
    });

    const visible = stationVisibility(map, dots);
    // Dedicated station label layer with zoom tiers & collision avoidance
    const labelsLayer = L.layerGroup().addTo(map);
    labelsLayerRef.current = labelsLayer;

    const updateLabels = () => {
      if (!mapRef.current || !labelsLayerRef.current) return;
      const layer = labelsLayerRef.current;
      layer.clearLayers();
      if (!showLabelsRef.current) return;

      const zoom = map.getZoom();
      const size = map.getSize();
      if (!size || size.x < 40 || size.y < 40) return;

      const pad = 4;
      const placed = [
        // Avoid top-left zoom buttons
        { x1: 0, y1: 0, x2: 46, y2: 86 },
        // Avoid top-right Fit route + Labels buttons
        { x1: Math.max(0, size.x - 205), y1: 0, x2: size.x, y2: 46 },
        // Avoid bottom-right attribution strip
        {
          x1: Math.max(0, size.x - 210),
          y1: Math.max(0, size.y - 26),
          x2: size.x,
          y2: size.y,
        },
      ];

      // Keep labels clear of the other visible stations as well as map controls.
      for (const point of routePoints) {
        if (!visible.has(point.idx)) continue;
        const { x, y } = map.latLngToContainerPoint(point.pt);
        placed.push({ x1: x - 6, y1: y - 6, x2: x + 6, y2: y + 6 });
      }
      if (trainMarker?.pt) {
        const tp = map.latLngToContainerPoint(trainMarker.pt);
        placed.push({
          x1: tp.x - 19,
          y1: tp.y - 19,
          x2: tp.x + 19,
          y2: tp.y + 19,
        });
      }

      const intersects = (a, b) =>
        !(
          a.x2 + pad < b.x1 ||
          a.x1 - pad > b.x2 ||
          a.y2 + pad < b.y1 ||
          a.y1 - pad > b.y2
        );

      const candidates = routePoints
        .map((p, pos) => {
          const phase = phases[p.idx] || "upcoming";
          const isOrigin = p.idx === 0 || pos === 0;
          const isDest =
            p.idx === lastStopIdx || pos === routePoints.length - 1;
          const isCurrent = phase === "current" && !archived;
          const isNext = phase === "next" && !archived;
          const isKey = isOrigin || isDest || isCurrent || isNext;

          if (!isKey) {
            if (!visible.has(p.idx)) return null;
            if (!p.halt && zoom < 13.5) return null;
          }

          let priority = 10;
          if (isCurrent) priority = 100;
          else if (isNext) priority = 90;
          else if (isOrigin) priority = 80;
          else if (isDest) priority = 75;
          else if (
            ["DR", "TNA", "KYN", "ADH", "BVI", "BSR", "PNVL"].includes(p.code)
          )
            priority = 60;
          else if (p.halt && phase === "upcoming") priority = 45;
          else if (p.halt) priority = 35;

          const shortTag = isCurrent
            ? trainMarker?.kind === "awaiting"
              ? "Origin"
              : trainMarker?.kind === "completed"
                ? "Arrived"
                : trainMarker?.kind === "halt"
                  ? "Last halt"
                  : "Now"
            : isNext
              ? "Next"
              : isOrigin
                ? "Origin"
                : isDest
                  ? "Dest"
                  : "";

          const cls = isCurrent
            ? "is-current"
            : isNext
              ? "is-next"
              : isOrigin
                ? "is-origin"
                : isDest
                  ? "is-dest"
                  : !p.halt
                    ? "is-pass"
                    : phase === "passed"
                      ? "is-halt is-passed"
                      : "is-halt";

          return { p, phase, isKey, priority, shortTag, cls };
        })
        .filter(Boolean)
        .sort((a, b) => b.priority - a.priority);

      const maxLabelWidth = size.x < 380 ? 128 : 168;
      for (const item of candidates) {
        const { p, isKey, shortTag, cls } = item;
        const ptPx = map.latLngToContainerPoint(p.pt);
        // Skip points far outside viewport
        if (
          ptPx.x < -20 ||
          ptPx.x > size.x + 20 ||
          ptPx.y < -20 ||
          ptPx.y > size.y + 20
        ) {
          continue;
        }
        const display = p.label || p.code || "";
        if (!display) continue;
        const showTag = shortTag && size.x >= 420;
        const fullText = showTag ? `${display} ${shortTag}` : display;
        const estW = Math.min(
          maxLabelWidth,
          Math.max(48, Math.ceil(fullText.length * 7.1 + (showTag ? 26 : 18))),
        );
        const estH = isKey ? 25 : p.halt ? 21 : 18;
        const gap = cls === "is-current" ? 26 : isKey ? 17 : 12;

        const baseSlots = [
          { side: "right", x1: ptPx.x + gap, y1: ptPx.y - estH / 2 },
          { side: "left", x1: ptPx.x - gap - estW, y1: ptPx.y - estH / 2 },
          { side: "bottom", x1: ptPx.x - estW / 2, y1: ptPx.y + gap },
          { side: "top", x1: ptPx.x - estW / 2, y1: ptPx.y - gap - estH },
        ];
        const extraSlots = isKey
          ? [
              { side: "right", x1: ptPx.x + gap, y1: ptPx.y - estH - 4 },
              { side: "left", x1: ptPx.x - gap - estW, y1: ptPx.y - estH - 4 },
              { side: "right", x1: ptPx.x + gap, y1: ptPx.y + 6 },
              { side: "left", x1: ptPx.x - gap - estW, y1: ptPx.y + 6 },
              { side: "bottom", x1: ptPx.x - estW / 2, y1: ptPx.y + gap + 18 },
              {
                side: "top",
                x1: ptPx.x - estW / 2,
                y1: ptPx.y - gap - estH - 18,
              },
            ]
          : [];
        const slots = [...baseSlots, ...extraSlots].map((s) => ({
          ...s,
          x2: s.x1 + estW,
          y2: s.y1 + estH,
        }));

        const fitsViewport = (r) =>
          r.x1 >= 3 && r.y1 >= 3 && r.x2 <= size.x - 3 && r.y2 <= size.y - 3;

        const overlapArea = (a) =>
          placed.reduce((sum, b) => {
            const ox = Math.max(
              0,
              Math.min(a.x2 + pad, b.x2) - Math.max(a.x1 - pad, b.x1),
            );
            const oy = Math.max(
              0,
              Math.min(a.y2 + pad, b.y2) - Math.max(a.y1 - pad, b.y1),
            );
            return sum + ox * oy;
          }, 0);

        let chosen = slots.find(
          (r) =>
            fitsViewport(r) && !placed.some((other) => intersects(r, other)),
        );
        if (
          !chosen &&
          isKey &&
          ptPx.x >= 0 &&
          ptPx.x <= size.x &&
          ptPx.y >= 0 &&
          ptPx.y <= size.y
        ) {
          // Key stations always stay visible — pick in-viewport slot with minimal overlap
          const inView = slots.filter(fitsViewport);
          const pool = inView.length ? inView : slots;
          chosen = pool.reduce((best, r) =>
            overlapArea(r) < overlapArea(best) ? r : best,
          );
        }
        if (!chosen) continue;

        placed.push(chosen);
        const anchorX = ptPx.x - chosen.x1;
        const anchorY = ptPx.y - chosen.y1;
        const badgeHtml = showTag ? `<em>${escapeHtml(shortTag)}</em>` : "";
        const icon = L.divIcon({
          className: "rr-st-label-wrap",
          html: `<div class="rr-st-label ${cls}" style="max-width:${maxLabelWidth}px" data-code="${escapeHtml(p.code)}"><span>${escapeHtml(display)}</span>${badgeHtml}</div>`,
          iconSize: [estW, estH],
          iconAnchor: [anchorX, anchorY],
        });
        L.marker(p.pt, {
          icon,
          interactive: false,
          keyboard: false,
          zIndexOffset: isKey ? 450 : p.halt ? 200 : 50,
        }).addTo(layer);
      }
    };

    updateLabelsRef.current = updateLabels;
    map.on("zoomend", updateLabels);
    map.on("moveend", updateLabels);

    let stopMotion;
    if (trainMarker?.pt) {
      const iconClass =
        "rr-train-pin" +
        (trainMarker.kind === "estimated" ? " is-est" : "") +
        (trainMarker.kind === "awaiting" ? " is-wait" : "") +
        (trainMarker.kind === "gps" ? " is-gps" : "") +
        (trainMarker.kind === "completed" ? " is-done" : "");
      const icon = L.divIcon({
        className: "rr-train-icon-wrap",
        html: `<div class="${iconClass}">${TRAIN_ICON_SVG}</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      const tip = document.createElement("div");
      const head = document.createElement("strong");
      head.textContent = trainMarker.label;
      tip.appendChild(head);
      if (trainMarker.detail) {
        const d = document.createElement("div");
        d.textContent = trainMarker.detail;
        tip.appendChild(d);
      }
      const pin = L.marker(trainMarker.pt, { icon, zIndexOffset: 1000 })
        .bindTooltip(tip, { direction: "top", offset: [0, -16] })
        .addTo(map);
      if (motion) stopMotion = animateTrain(map, pin, motion);
    }

    const boundsPts = [...allLatLngs];
    if (trainMarker?.pt) boundsPts.push(trainMarker.pt);
    boundsRef.current = boundsPts;

    if (savedView.current)
      map.setView(savedView.current.center, savedView.current.zoom);
    else fitAll();
    const fitIfNeeded = () => {
      if (!userMovedRef.current) fitAll();
    };
    addStreetMap(map);
    const raf = requestAnimationFrame(fitIfNeeded);
    const t1 = setTimeout(fitIfNeeded, 80);
    const t2 = setTimeout(fitIfNeeded, 280);

    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (!mapRef.current) return;
        mapRef.current.invalidateSize({ animate: false });
        if (!userMovedRef.current) fitAll();
        else updateLabels();
      });
      ro.observe(el.current);
    }

    return () => {
      stopMotion?.();
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
      ro?.disconnect();
      updateLabelsRef.current = () => {};
      labelsLayerRef.current = null;
      mapRef.current = null;
      savedView.current = userMovedRef.current
        ? { center: map.getCenter(), zoom: map.getZoom() }
        : null;
      map.remove();
    };
  }, [routePoints, phases, trainMarker, archived, totalStops, motion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!passengerFix) {
      phonePin.current?.remove();
      phonePin.current = null;
      return;
    }
    const pt = [passengerFix.lat, passengerFix.lon];
    if (phonePin.current && map.hasLayer(phonePin.current))
      phonePin.current.setLatLng(pt);
    else
      phonePin.current = L.marker(pt, {
        zIndexOffset: 1200,
        icon: L.divIcon({
          className: "rr-train-icon-wrap",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html:
            '<div class="rr-train-pin is-phone">' + TRAIN_ICON_SVG + "</div>",
        }),
      })
        .bindTooltip("Passenger GPS · rounded phone location")
        .addTo(map);
  }, [
    passengerFix,
    routePoints,
    phases,
    trainMarker,
    archived,
    totalStops,
    motion,
  ]);

  return (
    <div className="rr-map-wrap">
      <div className="rr-map" ref={el} aria-label="Train route map" />
      <div className="rr-map-controls">
        <button
          type="button"
          className={"rr-map-btn" + (showLabels ? " active" : "")}
          aria-pressed={showLabels}
          onClick={() => setShowLabels((v) => !v)}
          title="Toggle station name labels"
        >
          <Tag aria-hidden="true" />
          <span>{showLabels ? "Hide names" : "Show names"}</span>
        </button>
        <button
          type="button"
          className="rr-map-btn rr-fit-btn"
          onClick={() => {
            userMovedRef.current = false;
            fitAll();
          }}
          title="Fit full route"
        >
          <Maximize2 aria-hidden="true" />
          <span>Fit route</span>
        </button>
      </div>
    </div>
  );
}

function Journey({ data, number, sample, anchor }) {
  const [showAllStops, setShowAllStops] = useState(false);
  const j = useMemo(
    () => deriveJourneyState(data, number, sample),
    [data, number, sample],
  );
  const {
    t,
    waiting,
    done,
    cancelled,
    trackingModeRaw,
    allStops,
    haltStops,
    archived,
    routePoints,
    unmappedCount,
    currentIdx,
    phases,
    trainMarker,
    distFromOrigin,
    speedKmh,
    currentLabel,
    nextLabel,
    expectedStop,
    expectedArr,
    originDep,
  } = j;

  const halt = useMemo(
    () => (sample ? null : lastHalt(j, data)),
    [j, data, sample],
  );
  const [expandedMap, expandMap] = useState(true);
  const { fix, controls } = useOnboard(
    number,
    expandedMap && !done && !cancelled && !waiting && routePoints.length > 1,
  );
  const [estimate, setEstimate] = useState(false);
  const plan = useMemo(() => motionPlan(j, anchor), [j, anchor]);
  const motion = estimate && !fix ? plan : null;
  const markerPhases = useMemo(
    () =>
      halt && !motion
        ? phases.map((phase, i) =>
            i === halt.idx ? "current" : phase === "current" ? "passed" : phase,
          )
        : phases,
    [halt, phases, motion],
  );
  const mapMarker = useMemo(
    () =>
      motion
        ? {
            ...trainMarker,
            kind: "estimated",
            label: "Estimated movement",
            detail: "Toward " + motion.destination,
          }
        : halt
          ? halt.marker
          : waiting || done
            ? trainMarker
            : null,
    [motion, trainMarker, halt, waiting, done],
  );
  const late = waiting || sample ? "" : delay(j.live) || delay(data);
  const title =
    text(data.trainName, t.name) ||
    [name(allStops[0]), name(allStops.at(-1))].filter(Boolean).join(" → ") ||
    "Local train";

  const hasNonHalts = allStops.length > haltStops.length;
  const visibleStops = showAllStops
    ? allStops.map((s, idx) => ({ s, idx }))
    : allStops.map((s, idx) => ({ s, idx })).filter(({ s }) => isHaltStop(s));

  const statusBadgeText = sample
    ? "Sample timetable"
    : human(j.stateRaw) || "Status unavailable";

  const trackingLabel = fix
    ? "Passenger GPS"
    : motion
      ? "Estimated"
      : halt
        ? "Reported halt"
        : trackingModeRaw
          ? trackingModeRaw === "none"
            ? "None (schedule)"
            : human(trackingModeRaw)
          : sample
            ? "Archived sample"
            : "Unavailable";

  const totalDistance = parseNumber(t.distance, allStops.at(-1)?.distance);

  const progressIdx = waiting
    ? 0
    : done
      ? Math.max(0, allStops.length - 1)
      : currentIdx;

  const progress =
    !waiting && !done && totalDistance > 0 && distFromOrigin !== null
      ? Math.min(1, Math.max(0, distFromOrigin / totalDistance))
      : Math.min(
          1,
          (progressIdx + (trainMarker?.progress || 0)) /
            Math.max(1, allStops.length - 1),
        );

  const trainPosBadge = mapMarker
    ? {
        halt: { cls: "prov-done", text: "Last halt" },
        gps: { cls: "prov-gps", text: "GPS-reported" },
        reported: { cls: "prov-est", text: "Reported stop" },
        estimated: { cls: "prov-est", text: "Estimated position" },
        awaiting: { cls: "prov-wait", text: "Awaiting departure" },
        completed: { cls: "prov-done", text: "Arrived" },
      }[mapMarker.kind]
    : null;

  return (
    <>
      <div className="rr-title">
        <span className="rr-title-icon">
          <TrainFront aria-hidden="true" />
        </span>
        <div>
          <small>
            Train {text(data.trainNumber, number)}
            {text(t.type, data.trainType)
              ? " · " + text(t.type, data.trainType)
              : ""}
          </small>
          <strong>{title}</strong>
        </div>
      </div>

      <div className="rr-tags">
        <b
          className={waiting ? "wait" : done ? "done" : cancelled ? "err" : ""}
        >
          {statusBadgeText}
        </b>
        {late && <b className={late.includes("late") ? "wait" : ""}>{late}</b>}
        {trainPosBadge && (
          <b className={trainPosBadge.cls}>{trainPosBadge.text}</b>
        )}
      </div>

      {waiting && (
        <div className="rr-notice wait">
          <Clock aria-hidden="true" />
          <span>
            Awaiting departure from <strong>{currentLabel || "origin"}</strong>
            {originDep ? ` · ${originDep.text.replace(/\.$/, "")}` : ""}.
            {trainMarker?.kind === "awaiting"
              ? " Red train icon marks the scheduled origin."
              : ""}
          </span>
        </div>
      )}

      {!sample && !waiting && !done && trackingModeRaw === "none" && (
        <div className="rr-notice warn">
          <AlertTriangle aria-hidden="true" />
          <span>
            Live GPS tracking is not active for this train. Position and times
            may be estimated or schedule-based.
          </span>
        </div>
      )}

      {!halt && !waiting && !cancelled && !sample && !done && (
        <div className="halt-strip">Waiting for a reported halt</div>
      )}
      {halt && (
        <div className="halt-strip">
          <TrainFront />
          <div>
            <strong>Last halt · {halt.name}</strong>
            <small>{halt.detail}</small>
          </div>
        </div>
      )}
      <div className="rr-metrics">
        <div className="rr-metric">
          <span>
            {waiting ? "Origin" : done ? "Arrived at" : "Reported station"}
          </span>
          <strong>{currentLabel || "Unavailable"}</strong>
        </div>
        <div className="rr-metric">
          <span>Next halt</span>
          <strong>
            {done ? "Journey complete" : nextLabel || "Unavailable"}
          </strong>
        </div>
        <div className="rr-metric">
          <span>Speed</span>
          <strong>
            {waiting
              ? "0 km/h"
              : speedKmh !== null
                ? `${Math.round(speedKmh)} km/h`
                : "Unavailable"}
          </strong>
        </div>
        <div className="rr-metric">
          <span>Delay</span>
          <strong>{late || (waiting ? "Awaiting" : "Unavailable")}</strong>
        </div>
        <div className="rr-metric">
          <span>
            {done
              ? "Arrival"
              : waiting
                ? "Est. dest. arrival"
                : "Expected arrival"}
          </span>
          <strong>
            {expectedArr ? (
              <>
                {expectedArr.time}
                {expectedArr.tag && (
                  <em className={"rr-prov-tag " + expectedArr.kind}>
                    {expectedArr.tag}
                  </em>
                )}
              </>
            ) : (
              "Unavailable"
            )}
          </strong>
          {expectedStop && !done && (
            <small>{routeStationName(expectedStop)}</small>
          )}
        </div>
        <div className="rr-metric">
          <span>Tracking mode</span>
          <strong>{trackingLabel}</strong>
          {distFromOrigin !== null && (
            <small>
              {distFromOrigin.toFixed(1)}
              {totalDistance !== null
                ? ` / ${totalDistance.toFixed(1)}`
                : ""}{" "}
              km
            </small>
          )}
        </div>
      </div>

      {progress >= 0 && !cancelled && !archived && allStops.length > 1 && (
        <div className="rr-progress">
          <div className="rr-progress-meta">
            <small>
              {waiting
                ? "Awaiting departure"
                : done
                  ? "Completed"
                  : trainMarker?.detail
                    ? trainMarker.detail
                    : `Stop ${progressIdx + 1} of ${allStops.length}`}
            </small>
            <small>{Math.round(progress * 100)}%</small>
          </div>
          <progress value={progress} max={1} />
        </div>
      )}

      {allStops.length > 0 && (
        <div className="rr-path">
          <small>
            {archived
              ? "Archived route · sample times"
              : `Reported route (${haltStops.length} halts${
                  hasNonHalts
                    ? `, ${allStops.length - haltStops.length} passing`
                    : ""
                })`}{" "}
            · IST
          </small>

          {routePoints.length > 0 && (
            <details open onToggle={(e) => expandMap(e.currentTarget.open)}>
              <summary>
                <MapPin aria-hidden="true" />
                View route map
                {mapMarker?.kind === "estimated" && (
                  <span className="rr-count est">Estimated</span>
                )}
                {mapMarker?.kind === "gps" && (
                  <span className="rr-count gps">GPS</span>
                )}
                {trainMarker?.kind === "awaiting" && (
                  <span className="rr-count wait">Origin</span>
                )}
              </summary>
              {controls}
              {plan && !fix && (
                <label className="rr-choice">
                  <input
                    type="checkbox"
                    checked={estimate}
                    onChange={(e) => setEstimate(e.target.checked)}
                  />{" "}
                  Show estimated movement instead
                </label>
              )}
              <OpenMap
                passengerFix={fix}
                routePoints={routePoints}
                phases={markerPhases}
                trainMarker={mapMarker}
                motion={motion}
                archived={archived}
                totalStops={allStops.length}
                unmappedCount={unmappedCount}
              />
            </details>
          )}

          <details>
            <summary>
              <Clock aria-hidden="true" />
              Station timeline{" "}
              <span className="rr-count">{haltStops.length} stops</span>
            </summary>
            {hasNonHalts && (
              <div className="rr-filter-row">
                <button
                  type="button"
                  className={!showAllStops ? "active" : ""}
                  onClick={() => setShowAllStops(false)}
                >
                  Halts only ({haltStops.length})
                </button>
                <button
                  type="button"
                  className={showAllStops ? "active" : ""}
                  onClick={() => setShowAllStops(true)}
                >
                  All route ({allStops.length})
                </button>
              </div>
            )}
            <div className="rr-timeline">
              {visibleStops.map(({ s, idx }) => {
                const phase = phases[idx] || "upcoming";
                const halt = isHaltStop(s);
                const a = timingInfo(s, "arrival", { waiting });
                const d = timingInfo(s, "departure", { waiting });
                const code = codeOf(s);
                const stopDelay = delay(s);
                const showSchedDiffA =
                  a?.scheduled &&
                  a.time !== a.scheduled &&
                  a.kind !== "scheduled";
                const showSchedDiffD =
                  d?.scheduled &&
                  d.time !== d.scheduled &&
                  d.kind !== "scheduled";
                return (
                  <div
                    key={code ? `${code}-${idx}` : idx}
                    className={
                      "rr-stop " +
                      (phase === "current"
                        ? "here"
                        : phase === "passed"
                          ? "passed"
                          : phase === "next"
                            ? "next"
                            : "upcoming") +
                      (!halt ? " nonhalt" : "")
                    }
                  >
                    <div className="rr-name">
                      <div>
                        <strong>{routeStationName(s, code)}</strong>
                        {code && <em className="rr-code">{code}</em>}
                      </div>
                      <div className="rr-stop-badges">
                        {!halt && <span className="rr-pill muted">Pass</span>}
                        {phase === "current" && waiting && (
                          <span className="rr-pill wait">Awaiting</span>
                        )}
                        {phase === "current" && done && (
                          <span className="rr-pill done">Arrived</span>
                        )}
                        {phase === "current" && !waiting && !done && (
                          <span className="rr-pill here">Current</span>
                        )}
                        {phase === "next" && (
                          <span className="rr-pill next">Next halt</span>
                        )}
                        {text(s.platform, s.platformNumber) && (
                          <span>
                            Platform {text(s.platform, s.platformNumber)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="rr-times">
                      {a && (
                        <span>
                          Arr <b>{a.time}</b>
                          {a.tag && (
                            <em className={"rr-prov-tag " + a.kind}>{a.tag}</em>
                          )}
                          {showSchedDiffA && (
                            <i className="rr-sched-ref">({a.scheduled})</i>
                          )}
                        </span>
                      )}
                      {d && (
                        <span>
                          Dep <b>{d.time}</b>
                          {d.tag && (
                            <em className={"rr-prov-tag " + d.kind}>{d.tag}</em>
                          )}
                          {showSchedDiffD && (
                            <i className="rr-sched-ref">({d.scheduled})</i>
                          )}
                        </span>
                      )}
                      {!a && !d && clock(s.time) && (
                        <span>{clock(s.time)}</span>
                      )}
                      {stopDelay && !waiting && (
                        <span
                          className={
                            stopDelay.includes("late") ? "rr-late-text" : ""
                          }
                        >
                          {stopDelay}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      )}
    </>
  );
}

function OpenMap(props) {
  const node = useRef();
  const [open, set] = useState(false);

  useEffect(() => {
    const d = node.current?.parentNode;
    if (!d) return;
    set(Boolean(d.open));
    const toggle = () => set(Boolean(d.open));
    d.addEventListener("toggle", toggle);
    return () => d.removeEventListener("toggle", toggle);
  }, []);

  const marker = props.trainMarker;
  return (
    <div ref={node}>
      {open && (
        <>
          <MapView {...props} />
          <div className="rr-legend" aria-label="Map legend">
            {props.passengerFix && (
              <span>
                <i className="dot phone" />
                Passenger GPS
              </span>
            )}
            {marker?.pt && (
              <span>
                <i className="dot train" />
                {marker.label}
              </span>
            )}
            <span>
              <i className="dot passed" />
              Passed
            </span>
            <span>
              <i className="dot next" />
              Next halt
            </span>
            <span>
              <i className="dot upcoming" />
              Upcoming
            </span>
            <span>
              <i className="dot pass" />
              Pass-through
            </span>
          </div>
          <small className="rr-map-note">
            {marker?.kind === "halt"
              ? marker.detail +
                " · Pin stays here until a later halt is reported."
              : props.motion
                ? `Estimated movement toward ${props.motion.destination}. Figures above show the last report. The pin waits at the next halt or when the report expires.`
                : marker?.kind === "gps"
                  ? "Showing provider-reported coordinates along the full route (including non-halt geometry)."
                  : marker?.kind === "estimated"
                    ? `Estimated position interpolated along the route segment${marker.detail ? " — " + marker.detail : ""}. Not live GPS.`
                    : marker?.kind === "awaiting"
                      ? "Scheduled origin shown. Train has not departed yet."
                      : marker?.kind === "completed"
                        ? "Train has completed its journey."
                        : props.archived
                          ? "Archived timetable · No live position."
                          : "Route only · No current train position available."}
            {props.unmappedCount > 0
              ? ` ${props.unmappedCount} station${props.unmappedCount === 1 ? "" : "s"} without mapped coordinates omitted from map.`
              : ""}
            {" Zoom in for more station names."}
          </small>
        </>
      )}
    </div>
  );
}

function Board({ rows, station, code }) {
  const displayName = code ? routeStationName(station, code) : station;
  return (
    <>
      <div className="rr-title">
        <span className="rr-title-icon">
          <TrainFront aria-hidden="true" />
        </span>
        <div>
          <small>Departures · IST{code ? ` · ${code}` : ""}</small>
          <strong>{displayName}</strong>
        </div>
      </div>
      {!rows.length && <p>No departures available.</p>}
      {rows.map((x, i) => {
        const time = timing(x, "departure"),
          arr = timing(x, "arrival");
        return (
          <div className="rr-row" key={i}>
            <div>
              <strong>
                {text(x.trainNumber, x.train_number, x.number, x.train?.number)}
              </strong>
              <small>
                {text(x.trainName, x.train?.name, name(x.destination))}
              </small>
            </div>
            <div>
              <strong>
                {time || (arr ? "Arr " + arr : "Time unavailable")}
              </strong>
              <small>
                {[
                  text(x.platform, x.platformNumber) &&
                    "Platform " + text(x.platform, x.platformNumber),
                  delay(x) || human(x.status),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
          </div>
        );
      })}
    </>
  );
}

function ReportAge({ seconds, received }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="rr-age" aria-live="off" title="Time since retrieval">
      {formatAge(seconds + Math.max(0, Math.floor((now - received) / 1000)))}
    </span>
  );
}

export function Report({ number, online, request }) {
  const [automatic, setAutomatic] = useState(true);
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  const [result, set] = useState(null);
  const [trainSnapshot, setTrainSnapshot] = useState(null);
  const [selectedBoardCode, setSelectedBoardCode] = useState("");
  const [busy, wait] = useState(false);
  const seq = useRef(0);

  // Reset route-specific state whenever the selected train number changes
  useEffect(() => {
    seq.current++;
    setAutomatic(true);
    set(null);
    setTrainSnapshot(null);
    setSelectedBoardCode("");
    wait(false);
  }, [number]);

  useEffect(() => {
    if (request?.number !== number || !online) return;
    const timer = setTimeout(() => check(false), 0);
    return () => clearTimeout(timer);
  }, [request, number]);

  const routeBoard = useMemo(() => {
    if (!trainSnapshot || trainSnapshot.number !== number) return null;
    const raw = trainSnapshot.report;
    const data = Array.isArray(raw) ? { stations: raw } : raw || {};
    return deriveJourneyState(data, number, trainSnapshot.sample);
  }, [trainSnapshot, number]);

  // Keep selectedBoardCode strictly valid against the active train's upcoming halts
  useEffect(() => {
    if (!routeBoard) {
      if (selectedBoardCode) setSelectedBoardCode("");
      return;
    }
    const validCodes = routeBoard.upcomingHalts.map((h) => h.code);
    if (!validCodes.length) {
      setSelectedBoardCode("");
      return;
    }
    if (!validCodes.includes(selectedBoardCode)) {
      setSelectedBoardCode(routeBoard.defaultBoardCode || validCodes[0]);
    }
  }, [routeBoard]);

  const selectedHalt = useMemo(
    () =>
      routeBoard?.upcomingHalts.find((h) => h.code === selectedBoardCode) ||
      null,
    [routeBoard, selectedBoardCode],
  );

  async function check(board, explicitTarget = null) {
    let targetCode = "";
    let targetLabel = "";

    if (board) {
      if (!routeBoard) return;
      if (explicitTarget?.code) {
        const match = routeBoard.upcomingHalts.find(
          (h) => h.code === explicitTarget.code,
        );
        if (!match) return;
        targetCode = match.code;
        targetLabel = match.name;
      } else {
        if (!selectedHalt) return;
        targetCode = selectedHalt.code;
        targetLabel = selectedHalt.name;
      }
    } else if (number.length !== 5) {
      return;
    }

    const id = ++seq.current;
    wait(true);
    try {
      const r = await api(
        (board ? "/stations/" + targetCode : "/trains/" + number) + "/live",
      );
      if (id !== seq.current) return;

      if (!board) {
        set({ ...r, received: Date.now(), board: false });
        if (r.freshness !== "unavailable" && r.report) {
          const sample = r.freshness === "sample";
          const data = Array.isArray(r.report)
            ? { stations: r.report }
            : r.report;
          const nextState = deriveJourneyState(data, number, sample);
          setTrainSnapshot({ number, report: r.report, sample });
          setSelectedBoardCode(nextState.defaultBoardCode || "");
        } else {
          setTrainSnapshot(null);
          setSelectedBoardCode("");
        }
      } else {
        set({
          ...r,
          received: Date.now(),
          board: true,
          boardCode: targetCode,
          boardLabel: targetLabel,
        });
      }
    } catch (e) {
      if (id === seq.current) {
        if (
          !board &&
          !result?.board &&
          result?.report &&
          result.freshness !== "sample"
        ) {
          set({ ...result, freshness: "stale" });
          return;
        }
        set({
          error: e.message,
          board,
          boardCode: targetCode,
          boardLabel: targetLabel,
        });
      }
    } finally {
      if (id === seq.current) wait(false);
    }
  }

  const r = result;
  const raw = r?.report;
  const sample = r?.freshness === "sample";
  const data = useMemo(
    () => (Array.isArray(raw) ? { stations: raw } : raw || {}),
    [raw],
  );
  const updated = clock(data.lastUpdatedAt, true);
  const retrieved = clock(r?.retrieved, true);
  const updatedMs = parseTimestampMs(data.lastUpdatedAt);
  const statusLower = human(text(data.status)).toLowerCase();
  const isRunning =
    !sample &&
    !r?.error &&
    !r?.board &&
    statusLower &&
    ![
      "not started",
      "yet to start",
      "scheduled",
      "completed",
      "arrived at destination",
      "arrived",
      "terminated",
      "cancelled",
      "canceled",
    ].includes(statusLower);
  const reportAgeSec =
    updatedMs !== null ? Math.floor((Date.now() - updatedMs) / 1000) : null;
  const staleByAge = isRunning && reportAgeSec !== null && reportAgeSec > 600;
  const cacheAge = formatAge(
    r?.age_seconds + Math.floor((Date.now() - r?.received) / 1000),
  );
  const remaining =
    r?.remaining !== undefined && r?.remaining !== null && r?.remaining !== ""
      ? String(r.remaining)
      : "";

  const freshnessLabel = r?.error
    ? "Request failed"
    : {
        reported: "Reported",
        cached: "Cached",
        stale: "Outdated",
        sample: "Sample",
        unavailable: "Unavailable",
      }[r?.freshness] || "Report";

  const hasRouteContext = Boolean(routeBoard && routeBoard.allStops.length > 0);
  const canUpdate =
    routeBoard &&
    !routeBoard.done &&
    !routeBoard.cancelled &&
    !r?.board &&
    ["reported", "cached"].includes(r?.freshness) &&
    remaining !== "0";

  // Match the shared provider cache and never overlap manual or board requests.
  useEffect(() => {
    if (!automatic || !visible || !online || !canUpdate || busy) return;
    const due = r.received + Math.max(5, 121 - (r.age_seconds || 0)) * 1000;
    const timer = setTimeout(() => check(false), Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [automatic, visible, online, canUpdate, busy, r, number]);

  const retrievedAt = r?.received - (r?.age_seconds || 0) * 1000;
  const anchor =
    canUpdate && online && automatic
      ? Math.min(retrievedAt, updatedMs ?? retrievedAt)
      : null;
  const activeUpcoming = routeBoard?.upcomingHalts || [];

  return (
    <>
      <button
        className="primary full"
        disabled={!online || busy || number.length !== 5}
        onClick={() => check(false)}
      >
        Check train status
      </button>

      <style>{reportStyles}</style>
      <div aria-live="polite">
        {busy && !r ? (
          <p className="rr-loading">Checking railway reports…</p>
        ) : (
          r && (
            <div className="rr">
              <div
                className={
                  "rr-top" +
                  (r.freshness === "stale" || r.error ? " is-warn" : "")
                }
              >
                <div className="rr-top-meta">
                  <b>
                    {freshnessLabel}
                    {r.source === "RailRadar" ? " · RailRadar" : ""}
                  </b>
                  {cacheAge && (
                    <ReportAge seconds={r.age_seconds} received={r.received} />
                  )}
                </div>
                <button
                  type="button"
                  disabled={!online || busy}
                  onClick={() =>
                    check(
                      r.board,
                      r.board && r.boardCode
                        ? { code: r.boardCode, label: r.boardLabel }
                        : null,
                    )
                  }
                >
                  <RefreshCw className={busy ? "rr-spin" : ""} />{" "}
                  {busy ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              <div className="rr-body">
                {r.error ? (
                  <p>{r.error}</p>
                ) : r.freshness === "unavailable" ? (
                  <p>No report or sample timetable is available.</p>
                ) : (
                  <>
                    {(r.freshness === "stale" || staleByAge) && (
                      <div className="rr-stale" role="alert">
                        <AlertTriangle aria-hidden="true" />
                        <span>
                          {r.freshness === "stale"
                            ? `Live updates unavailable. Showing outdated cached report${
                                cacheAge ? " (" + cacheAge + ")" : ""
                              }.`
                            : `Report may be out of date — last updated ${formatAge(
                                reportAgeSec,
                              )}.`}
                        </span>
                      </div>
                    )}
                    {r.freshness === "cached" && (
                      <div className="rr-cache-note">
                        Serving shared cached report
                        {cacheAge ? ` (${cacheAge})` : ""} to preserve monthly
                        API quota.
                      </div>
                    )}
                    {r.board ? (
                      <>
                        <Board
                          rows={Array.isArray(raw) ? raw : []}
                          station={r.boardLabel || ""}
                          code={r.boardCode || ""}
                        />
                        {hasRouteContext && (
                          <button
                            type="button"
                            className="rr-back-train"
                            disabled={!online || busy}
                            onClick={() => check(false)}
                          >
                            Back to train {number} status
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {canUpdate && (
                          <div className="rr-auto">
                            <span>
                              {!online
                                ? "Offline · updates paused"
                                : automatic
                                  ? "Auto-refresh every 2 min"
                                  : "Auto-refresh paused"}
                            </span>
                            <button
                              type="button"
                              onClick={() => setAutomatic((v) => !v)}
                            >
                              {automatic ? "Pause" : "Resume"}
                            </button>
                          </div>
                        )}
                        <Journey
                          anchor={anchor}
                          key={number}
                          data={data}
                          number={number}
                          sample={sample}
                        />
                      </>
                    )}
                  </>
                )}

                {sample && <small>Sample only · {r.source}</small>}
                <div className="rr-foot">
                  {(updated || retrieved) && (
                    <small>
                      {updated
                        ? "Last updated " + updated
                        : "Retrieved " + retrieved}{" "}
                      IST
                      {r.estimated && !sample
                        ? " · May include predicted/estimated fields"
                        : ""}
                    </small>
                  )}
                  {remaining && (
                    <small className="rr-quota">
                      Monthly API quota: {remaining} left
                    </small>
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </div>
      {hasRouteContext && (
        <div className="rr-board-panel">
          {activeUpcoming.length > 0 ? (
            <div className="rr-board-route-ctrl">
              <label className="rr-board-label">
                Upcoming halts on Train {number}
                <select
                  aria-label="Select upcoming halt for station board"
                  className="rr-board-select"
                  value={selectedBoardCode}
                  onChange={(e) => setSelectedBoardCode(e.target.value)}
                >
                  {activeUpcoming.map((h) => (
                    <option key={h.code} value={h.code}>
                      {h.name} ({h.code})
                      {h.isNext
                        ? " · Next halt"
                        : h.isOrigin && routeBoard.waiting
                          ? " · Origin"
                          : h.phase === "current"
                            ? " · Current"
                            : ""}
                      {h.time ? ` · ${h.time}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="text rr-board"
                disabled={!online || busy || !selectedHalt}
                onClick={() =>
                  check(true, {
                    code: selectedHalt.code,
                    label: selectedHalt.name,
                  })
                }
              >
                Check {selectedHalt?.name} ({selectedHalt?.code}) departures
              </button>
            </div>
          ) : (
            <p className="rr-board-empty">
              {routeBoard.done
                ? "Journey completed — no upcoming halts on this train."
                : routeBoard.cancelled
                  ? "Train cancelled — no upcoming halts available."
                  : "No upcoming scheduled halts available for this train."}
            </p>
          )}
        </div>
      )}
    </>
  );
}
