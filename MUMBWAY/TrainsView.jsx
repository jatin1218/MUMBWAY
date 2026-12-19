import React, { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  Clock,
  Map as MapIcon,
  Radio,
  Route,
  Search,
  TrainFront,
  LocateFixed,
  Volume2,
  X,
} from "lucide-react";
import SmartRoutes from "./SmartRoutes";
import { api } from "./api";
import { RailMap, NearestStations, Report } from "./Tools";
import { timetable, getTrainJourney } from "./tracking";
import TrainJourneyCard from "./TrainJourneyCard";
import {
  byName,
  describe,
  lines,
  names,
  ref,
  routeInfo,
  fareForDistance,
} from "./transit";

export default function TrainsView({
  r,
  via,
  pref,
  cls,
  a,
  k,
  ret,
  now,
  online,
  time,
  date,
  rail,
  setRail,
  openPicker,
  swap,
  clearVia,
  setPref,
  onBookRoute,
  onSelectStation,
  openLiveModal,
  initialSubTab = "routes",
}) {
  const [sub, setSub] = useState(initialSubTab);
  const [alts, setAlts] = useState([]);
  const [altsLoading, setAltsLoading] = useState(false);
  const [selectedAlt, setSelectedAlt] = useState(0);

  const [request, startTracking] = useState(null);
  function trackTrain(n) {
    const id = String(n);
    setTrainNumber(id);
    startTracking({ number: id });
  }
  const [trainQuery, setTrainQuery] = useState("");
  const [trainResults, setTrainResults] = useState([]);
  const [trainNumber, setTrainNumber] = useState("");

  useEffect(() => {
    setSub(initialSubTab);
  }, [initialSubTab]);

  // Load alternative routes from backend when online
  useEffect(() => {
    let active = true;
    const localPrimary = routeInfo(r, via, pref);
    setSelectedAlt(0);
    if (!navigator.onLine || !byName[r[0]] || !byName[r[1]]) {
      setAlts([localPrimary]);
      return;
    }
    setAltsLoading(true);
    const params = new URLSearchParams({
      source: byName[r[0]],
      destination: byName[r[1]],
    });
    if (via && byName[via]) params.set("via", byName[via]);
    api("/routes/alternatives?" + params.toString())
      .then((rows) => {
        if (!active) return;
        const mapped = rows.map(describe);
        if (pref === "fewest") {
          mapped.sort((x, y) => x.changes.length - y.changes.length || x.distance - y.distance);
        } else {
          mapped.sort((x, y) => x.distance - y.distance || x.changes.length - y.changes.length);
        }
        setAlts(mapped.length ? mapped : [localPrimary]);
      })
      .catch(() => {
        if (active) setAlts([localPrimary]);
      })
      .finally(() => {
        if (active) setAltsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [r[0], r[1], via, pref, online]);

  // Search trains catalogue
  useEffect(() => {
    let active = true;
    if (!online) return;
    const timer = setTimeout(() => {
      api("/trains?q=" + encodeURIComponent(trainQuery.trim()))
        .then((rows) => {
          if (active) setTrainResults(rows.slice(0, 12));
        })
        .catch(() => {
          if (active) setTrainResults([]);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [trainQuery, online]);

  const upcoming =
    cls === 2 ? [] : timetable(r, now, true);
  const activeRoute = alts[selectedAlt] || routeInfo(r, via, pref);
  const estFare = fareForDistance(activeRoute.distance, cls, a, k, ret);

  return (
    <section className="pageSection">
      <div className="pageHeader">
        <div>
          <h1>Trains &amp; Routes</h1>
          <p>
            Search routes, compare interchanges, check train numbers and live
            tracking.
          </p>
        </div>
        <div className="subTabs" role="tablist" aria-label="Train tools">
          {[
            ["routes", "Routes", Route],
            ["smart","Smart Routes",Route],
            ["status", "Train Status", Radio],
            ["map", "Map & GPS", MapIcon],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={sub === id}
              className={sub === id ? "active" : ""}
              onClick={() => setSub(id)}
            >
              <Icon aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {sub==="smart" && <SmartRoutes live={n=>{trackTrain(n);setTrainQuery(n);setSub("status")}}/>}
      {sub === "routes" && (
        <div className="twoColDesktop">
          <div className="stackCol">
            <div className="card">
              <div className="routePickerGrid">
                <button className="pickerTile" onClick={() => openPicker("From")}>
                  <small>From</small>
                  <strong>{r[0]}</strong>
                </button>
                <button
                  className="swapCircle"
                  aria-label="Swap stations"
                  onClick={swap}
                >
                  <ArrowLeftRight aria-hidden="true" />
                </button>
                <button className="pickerTile" onClick={() => openPicker("To")}>
                  <small>To</small>
                  <strong>{r[1]}</strong>
                </button>
              </div>

              <div className="viaRow">
                <button
                  className={"viaPill" + (via ? " set" : "")}
                  onClick={() => openPicker("Via")}
                >
                  <Route aria-hidden="true" />
                  <span>{via ? `Via ${via}` : "Add optional Via station"}</span>
                </button>
                {via && (
                  <button
                    className="iconBtn"
                    aria-label="Clear via station"
                    onClick={clearVia}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="prefToggle" role="group" aria-label="Route preference">
                <button
                  aria-pressed={pref === "shortest"}
                  onClick={() => setPref("shortest")}
                >
                  Shortest distance
                </button>
                <button
                  aria-pressed={pref === "fewest"}
                  onClick={() => setPref("fewest")}
                >
                  Fewest interchanges
                </button>
              </div>
            </div>

            <div className="card">
              <div className="cardHead">
                <h2>Route alternatives</h2>
                <span className="metaBadge est">Estimated · Graph</span>
              </div>
              {altsLoading && <p className="mutedText">Comparing routes…</p>}
              <div className="altList">
                {alts.map((alt, i) => {
                  const altFare = fareForDistance(alt.distance, cls, a, k, ret);
                  return (
                    <button
                      key={i + alt.label + alt.distance}
                      className={"altCard" + (selectedAlt === i ? " selected" : "")}
                      aria-pressed={selectedAlt === i}
                      onClick={() => setSelectedAlt(i)}
                    >
                      <div className="row">
                        <span className="linePill">
                          <i /> {alt.label}
                        </span>
                        <strong>₹{altFare}</strong>
                      </div>
                      <div className="altMeta">
                        <span>{alt.distance} km</span>
                        <span>·</span>
                        <span>{alt.duration} min</span>
                        <span>·</span>
                        <span>{alt.stops.length - 1} stops</span>
                        <span>·</span>
                        <span>
                          {alt.changes.length
                            ? `${alt.changes.length} change${alt.changes.length > 1 ? "s" : ""}`
                            : "Direct connection"}
                        </span>
                      </div>
                      {alt.via && (
                        <div className="viaTag">Via {alt.via}</div>
                      )}
                    </button>
                  );
                })}
              </div>
              <small className="disclaimer">
                Physical rail connections do not guarantee a direct train service.
                Verify changes before boarding.
              </small>
            </div>

            <div className="card">
              <div className="cardHead">
                <h2>Upcoming departures</h2>
                <button className="text" onClick={()=>openPicker("Timetable")}>Full timetable</button>
                <span className="metaBadge arch">Archived · IST</span>
              </div>
              <div className="tjcList">
                {upcoming.map((j, i) => {
                  const arrive = j.departure + j.duration * 60000;
                  return (
                    <TrainJourneyCard
                      key={j.number + "-" + i}
                      journey={j}
                      active={trainNumber === j.number}
                      departureLabel={date(j.departure) === date(now) ? "Today" : date(j.departure)}
                      arrivalLabel={date(arrive) === date(now) ? "Today" : "Tomorrow"}
                      onLiveTrack={(item) => {
                        trackTrain(item.number);
                        setSub("status");
                        requestAnimationFrame(() => {
                          document
                            .getElementById("mw-live-panel")
                            ?.scrollIntoView({ behavior: "smooth", block: "start" });
                        });
                      }}
                    />
                  );
                })}
                {!upcoming.length && (
                  <p className="mutedText padSm">
                    {cls === 2
                      ? "See the timetable for selected AC services. Demo tickets are untimed."
                      : "No direct sample departure found for this pair. Check each leg separately."}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="stackCol">
            <div className="card">
              <div className="cardHead">
                <div>
                  <h2>Station schedule</h2>
                  <small>
                    {activeRoute.label} · {activeRoute.distance} km ·{" "}
                    {activeRoute.duration} min
                  </small>
                </div>
                {window.speechSynthesis && (
                  <button
                    className="secondary sm"
                    onClick={() =>
                      speechSynthesis.speak(
                        new SpeechSynthesisUtterance(activeRoute.stops.join(", ")),
                      )
                    }
                  >
                    <Volume2 aria-hidden="true" /> Read stops
                  </button>
                )}
              </div>

              <div className="routeTimeline">
                {activeRoute.stops.map((s, idx) => {
                  const isEnd = idx === 0 || idx === activeRoute.stops.length - 1;
                  const isVia = activeRoute.via && s === activeRoute.via;
                  const isChange = activeRoute.changes.includes(s);
                  return (
                    <div
                      key={s + idx}
                      className={
                        "tlStop" +
                        (isEnd ? " endpoint" : "") +
                        (isVia ? " via" : "") +
                        (isChange ? " change" : "")
                      }
                    >
                      <span className="tlDot" aria-hidden="true" />
                      <div className="tlLabel">
                        <strong>{s}</strong>
                        <div className="tlBadges">
                          {idx === 0 && <span className="miniBadge">Origin</span>}
                          {idx === activeRoute.stops.length - 1 && (
                            <span className="miniBadge">Destination</span>
                          )}
                          {isVia && <span className="miniBadge red">Via</span>}
                          {isChange && (
                            <span className="miniBadge amber">Change here</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                className="primary full"
                disabled={!estFare || !activeRoute.distance}
                onClick={() => onBookRoute(activeRoute.via || via, pref)}
              >
                Book this route · ₹{estFare}
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {sub === "status" && (
        <div className="twoColDesktop">
          <div className="stackCol">
            <div className="card">
              <div className="cardHead">
                <h2>Search by train number</h2>
                <span className="metaBadge sample">Sample / RailRadar</span>
              </div>
              <label className="search">
                <Search aria-hidden="true" />
                <input
                  placeholder="Enter train number or station (e.g. 93005)"
                  value={trainQuery}
                  onChange={(e) => setTrainQuery(e.target.value)}
                />
              </label>

              <div className="chipRow" style={{ marginTop: 12 }}>
                {["93005", "90780", "90730", "90976"].map((n) => (
                  <button
                    key={n}
                    className="chip"
                    onClick={() => {
                      setTrainNumber(n);
                      setTrainQuery(n);
                    }}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div className="trainCatalog tjcList">
                {trainResults.map((t) => {
                  const j = getTrainJourney(t.number);
                  if (j) {
                    return (
                      <TrainJourneyCard
                        key={t.number}
                        journey={j}
                        active={trainNumber === t.number}
                        onLiveTrack={(item) => {
                          trackTrain(item.number);
                          requestAnimationFrame(() => {
                            document
                              .getElementById("mw-live-panel")
                              ?.scrollIntoView({ behavior: "smooth", block: "start" });
                          });
                        }}
                      />
                    );
                  }
                  return (
                    <button
                      key={t.number}
                      className={
                        "service" + (trainNumber === t.number ? " active" : "")
                      }
                      aria-pressed={trainNumber === t.number}
                      onClick={() => setTrainNumber(t.number)}
                    >
                      <TrainFront aria-hidden="true" />
                      <span>
                        <strong>{t.number}</strong>
                        <small>
                          {t.from_name || t.from_code} → {t.to_name || t.to_code}
                        </small>
                      </span>
                      <span className={"metaBadge " + (t.source === "sample" ? "sample" : "arch")}>
                        {t.source === "sample" ? "Sample" : "Archived"}
                      </span>
                    </button>
                  );
                })}
                {online && trainQuery && !trainResults.length && (
                  <p className="mutedText padSm">
                    No matching trains in the local catalogue.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="stackCol">
            <div className="card" id="mw-live-panel">
              <div className="cardHead">
                <h2>Live train tracking</h2>
                <button className="secondary sm" onClick={() => openLiveModal(r)}>
                  <LocateFixed aria-hidden="true" /> Onboard GPS
                </button>
              </div>
              <div className="statusControls">
                <label className="inputLabel">
                  Train number (5 digits)
                  <input
                    className="inputControl"
                    inputMode="numeric"
                    placeholder="e.g. 93005"
                    value={trainNumber}
                    onChange={(e) => { startTracking(null); setTrainNumber(e.target.value.replace(/\D/g, "").slice(0, 5)); }}
                  />
                </label>
              </div>
              <Report request={request} number={trainNumber} online={online} />
            </div>
          </div>
        </div>
      )}

      {sub === "map" && (
        <div className="stackCol">
          <div className="card">
            <div className="cardHead">
              <h2>Mumbai suburban network map</h2>
              <button className="secondary sm" onClick={() => openLiveModal(r)}>
                <LocateFixed aria-hidden="true" /> Open GPS tracker
              </button>
            </div>
            <div className="lineTabs" role="tablist" aria-label="Railway corridors">
              {names.map((l, i) => (
                <button
                  key={l}
                  role="tab"
                  aria-selected={rail === i}
                  className={rail === i ? "active" : ""}
                  onClick={() => setRail(i)}
                >
                  {l.replaceAll("_", " ")}
                </button>
              ))}
            </div>
            <RailMap
              rail={rail}
              routeStops={activeRoute.stops}
              height={380}
              onSelectStation={(name) => onSelectStation(name)}
            />
            <div className="stationChipGrid">
              {(lines[rail] || []).map((s) => (
                <button
                  key={s}
                  className={
                    "stationChip" +
                    (r.includes(s) ? " endpoint" : "") +
                    (via === s ? " via" : "")
                  }
                  onClick={() => onSelectStation(s)}
                >
                  {s}
                  {lines.filter((l) => l.includes(s)).length > 1 && (
                    <span className="interchangeDot" title="Shared station" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <NearestStations onPick={(name) => onSelectStation(name)} />
          </div>
        </div>
      )}
    </section>
  );
}
