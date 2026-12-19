import React, { useState, useRef, useEffect } from "react";
import L from "leaflet";
import { Sparkles, Send, Mic, MapPin, Navigation } from "lucide-react";
import { api } from "./api";
import { addStreetMap, stationVisibility } from "./mapLayers";
import { ref, byName, lines, nearestStations } from "./transit";

export function RailMap({ rail, routeStops = [], height = 320, onSelectStation }) {
  const el = useRef();
  useEffect(() => {
    if (!el.current || !lines[rail]) return;
    const map = L.map(el.current, { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 19 }).setView(
      [19.1, 72.9],
      10,
    );
    const dots=[];
    const linePoints = lines[rail]
      .map((n,i) => {
        const s = ref.stations[byName[n]];
        if (!s) return null;
        const pt = [s.latitude, s.longitude];
        const label = document.createElement("span");
        label.textContent = n;
        const marker = L.circleMarker(pt, {
          radius: routeStops.includes(n) ? 6.5 : 4.5,
          color: routeStops.includes(n) ? "#e93221" : "#1d3557",
          fillColor: routeStops.includes(n) ? "#ffe5e2" : "#ffffff",
          fillOpacity: 1,
          weight: routeStops.includes(n) ? 2.5 : 1.75,
        }).bindTooltip(label);
        dots.push({id:i,marker,priority:i===0 || i===lines[rail].length-1 ? 3 : routeStops.includes(n)?2:1});
        if (onSelectStation) {
          marker.on("click", () => onSelectStation(n));
        }
        return pt;
      })
      .filter(Boolean);

    if (linePoints.length > 1) {
      L.polyline(linePoints, { color: "#264653", weight: 3.5, opacity: 0.85 })
        .addTo(map)
        .bringToBack();
    }

    const activePoints = routeStops
      .map((n) => ref.stations[byName[n]])
      .filter(Boolean)
      .map((s) => [s.latitude, s.longitude]);
    if (activePoints.length > 1) {
      L.polyline(activePoints, { color: "#e93221", weight: 4.5 }).addTo(map);
    }

    stationVisibility(map,dots);
    const fitPts = activePoints.length > 1 ? activePoints : linePoints;
    const frame = requestAnimationFrame(() => {
      map.invalidateSize();
      if (fitPts.length > 1) {
        map.fitBounds(fitPts, { padding: [24, 24], animate: false });
      }
      addStreetMap(map);
    });

    let active = true;
    if (ref.has_tracks && navigator.onLine) {
      api("/tracks?lines_only=true")
        .then((x) => {
          if (active) {
            L.geoJSON(x, {
              interactive: false,
              renderer: L.canvas(),
              style: { weight: 1, color: "#94a3b8" },
            })
              .addTo(map)
              .bringToBack();
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      map.remove();
    };
  }, [rail, routeStops.join("|")]);

  return (
    <div className="mapWrap">
      <div className="railMapCanvas" style={{ height }} ref={el} />
      <small className="mapCaption">
        Indicative route · Zoom in for more stations · {ref?.source}
      </small>
    </div>
  );
}

export function NearestStations({ onPick }) {
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");

  function locate() {
    setError("");
    if (!navigator.geolocation) {
      setError("Geolocation is unavailable on this browser.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          if (navigator.onLine) {
            const remote = await api(
              `/stations/nearest?latitude=${coords.latitude}&longitude=${coords.longitude}&limit=5`,
            );
            setItems(
              remote.map((s) => ({
                code: s.code,
                name: s.name,
                km: +Number(s.km).toFixed(2),
                routes: s.routes || [],
              })),
            );
          } else {
            setItems(nearestStations(coords, 5));
          }
        } catch {
          setItems(nearestStations(coords, 5));
        } finally {
          setBusy(false);
        }
      },
      (err) => {
        setBusy(false);
        setError(
          err.code === 1
            ? "Location permission denied. Enable it in browser settings."
            : "Could not get your GPS location.",
        );
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <div className="nearestBox">
      <div className="row">
        <div>
          <strong>Nearest stations</strong>
          <small>Uses your device GPS locally to find nearby stops.</small>
        </div>
        <button className="secondary" disabled={busy} onClick={locate}>
          <Navigation aria-hidden="true" />
          {busy ? "Locating…" : "Find nearby"}
        </button>
      </div>
      {error && (
        <p className="fieldError" role="alert">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <div className="nearestList">
          {items.map((s) => (
            <button
              key={s.code}
              className="nearestItem"
              onClick={() => onPick?.(s.name)}
            >
              <MapPin aria-hidden="true" />
              <span>
                <strong>{s.name}</strong>
                <small>
                  {s.code}
                  {s.routes?.length
                    ? " · " + s.routes[0].replaceAll("_", " ")
                    : ""}
                </small>
              </span>
              <b className="distBadge">{s.km} km</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const PROMPTS = [
  "How long is this trip?",
  "What are the fare rules?",
  "Ticket validity period?",
  "Is AC Local available?",
];

export function Guide({ r, via = "", preference = "shortest" }) {
  const [question, setQuestion] = useState("");
  const [lang, setLang] = useState("English");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(null);

  async function submitQuestion(qText) {
    const clean = (qText ?? question).trim();
    if (!clean) return;
    setQuestion(clean);
    setBusy(true);
    setAnswer({ text: "Checking route facts…", source: "", pending: true });
    try {
      const payload = {
        source: byName[r[0]] || r[0],
        destination: byName[r[1]] || r[1],
        question: clean,
        language: lang,
        preference,
      };
      if (via) payload.via = byName[via] || via;
      const x = await api("/assistant/query", payload);
      setAnswer({ text: x.answer, source: x.source, pending: false });
    } catch (e) {
      setAnswer({ text: e.message, source: "Unavailable", error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="guideCard"
      onSubmit={(e) => {
        e.preventDefault();
        submitQuestion(question);
      }}
    >
      <div className="guideHead">
        <span className="iconCircle red">
          <Sparkles aria-hidden="true" />
        </span>
        <div>
          <h3>Journey assistant</h3>
          <small>
            {r[0]}
            {via ? " via " + via : ""} → {r[1]} · {preference === "fewest" ? "Fewest changes" : "Shortest distance"}
          </small>
        </div>
      </div>

      <div className="chipRow" role="group" aria-label="Quick questions">
        {PROMPTS.map((p) => (
          <button
            type="button"
            key={p}
            className="chip"
            onClick={() => submitQuestion(p)}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="guideFormRow">
        <input
          name="question"
          required
          maxLength={500}
          className="inputControl"
          placeholder="Ask about stops, fares, or validity…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <select
          aria-label="Response language"
          className="selectControl"
          value={lang}
          onChange={(e) => setLang(e.target.value)}
        >
          <option>English</option>
          <option>Hindi</option>
          <option>Marathi</option>
        </select>
        <button type="submit" className="primary sm" disabled={busy || !question.trim()}>
          <Send aria-hidden="true" />
          Ask
        </button>
      </div>

      {answer && (
        <div
          className={"guideReply" + (answer.error ? " err" : "")}
          role="status"
          aria-live="polite"
        >
          <p>{answer.text}</p>
          {answer.source && <small>{answer.source}</small>}
        </div>
      )}
    </form>
  );
}

export function Voice({ onText }) {
  const [hint, show] = useState("");
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return null;
  function listen() {
    const s = new Speech();
    s.lang = "en-IN";
    s.onresult = (e) => {
      onText(e.results[0][0].transcript.replace(/ station$/i, ""));
      show("");
    };
    s.onerror = () => show("Voice unavailable. Type a station name.");
    s.start();
    show("Listening…");
  }
  return (
    <button type="button" className="secondary sm" onClick={listen}>
      <Mic aria-hidden="true" />
      {hint || "Voice search"}
    </button>
  );
}

export { Report } from "./LiveReport";
