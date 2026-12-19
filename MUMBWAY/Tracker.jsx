import { Report } from "./Tools";
import TrainJourneyCard from "./TrainJourneyCard";
import React, { useState, useMemo, useEffect } from "react";
import { Radio, LocateFixed } from "lucide-react";
import { nearby, timetable } from "./tracking";
import { routeInfo } from "./transit";
function GPS({ route, now, time }) {
  const [on, start] = useState(false),
    [fix, setFix] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (!on) return;
    let disposed = false,
      id;
    const fail = (e) => {
      if (disposed) return;
      setError(
        e.code === 1
          ? "Location permission denied. Allow location in your browser to retry."
          : "Location unavailable. Try again with GPS enabled in a secure browser.",
      );
      start(false);
      setFix(null);
    };
    try {
      id = navigator.geolocation.watchPosition(
        ({ coords, timestamp }) => {
          if (disposed) return;
          const stop = nearby(routeInfo(route).stops, coords);
          setFix({
            stop,
            timestamp,
            accuracy: Math.ceil(coords.accuracy),
            speed: coords.speed == null ? null : Math.round(coords.speed * 3.6),
          });
        },
        fail,
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 },
      );
    } catch (e) {
      fail(e);
    }
    return () => {
      disposed = true;
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, [on, route]);
  const stale = fix && now - fix.timestamp > 45000;
  return (
    <>
      <p>
        Use this when you’re on board. Your phone’s location stays on this
        device. Tracking stops when you close this panel.
      </p>
      <div className="gpsBox" role="status">
        <LocateFixed />
        {!on ? (
          "Phone location off"
        ) : !fix ? (
          "Locating your phone…"
        ) : stale ? (
          "Signal lost · Last fix at " + time(fix.timestamp)
        ) : (
          <>
            <strong>
              {fix.accuracy > 500
                ? "Low GPS accuracy"
                : fix.stop.metres > 3500
                  ? "Away from this route"
                  : "Nearest route stop · " + fix.stop.name}
            </strong>
            <small>
              {(fix.stop.metres / 1000).toFixed(2)} km from {fix.stop.name} · ±
              {fix.accuracy} m
            </small>
            <small>
              {fix.speed != null ? fix.speed + " km/h · " : ""}Updated{" "}
              {time(fix.timestamp)} IST
            </small>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        onClick={() => {
          setFix(null);
          setError("");
          start(!on);
        }}
      >
        {on ? "Stop tracking" : "Start GPS tracking"}
      </button>
      <p>
        GPS measures your phone’s position. It cannot confirm a train’s delay or
        cancellation.
      </p>
    </>
  );
}
export default function Tracker({ route, online, now, time, date }) {
  const [request, startTracking] = useState(null);
  function trackTrain(n) {
    const id = String(n);
    edit(id);
    startTracking({ number: id });
  }
  const [gps, mode] = useState(false),
    [number, edit] = useState("");
  const rows = useMemo(
    () => timetable(route, now),
    [route, Math.floor(now / 60000)],
  );
  return (
    <div className="tracking">
      <div className="trackHeading">
        <Radio />
        {route.join(" → ")}
      </div>
      <div className="tabs">
        <button aria-pressed={!gps} onClick={() => mode(false)}>
          Train status
        </button>
        <button aria-pressed={gps} onClick={() => mode(true)}>
          Onboard GPS
        </button>
      </div>
      {gps ? (
        <GPS {...{ route, now, time }} />
      ) : (
        <>
          <p>
            Check reported station, route map, delays, and estimated or
            predicted timings using RailRadar. Live coverage varies by train.
          </p>
          <label>
            Train number
            <input
              className="search"
              inputMode="numeric"
              placeholder="Enter 5 digits"
              value={number}
              onChange={(e) => { startTracking(null); edit(e.target.value.replace(/\D/g, "").slice(0, 5)); }}
            />
          </label>
          <Report request={request} number={number} station={route[0]} online={online} />
          <h3>Scheduled at {route[0]}</h3>
          <small>
            Use View Route for stopping pattern or Live Tracking to check
            RailRadar status. Archived timetable in IST.
          </small>
          <div className="tjcList">
            {rows.map((j, i) => {
              const arrive = j.departure + j.duration * 60000;
              return (
                <TrainJourneyCard
                  key={j.number + "-" + i}
                  journey={j}
                  active={j.number === number}
                  departureLabel={date(j.departure) === date(now) ? "Today" : date(j.departure)}
                  arrivalLabel={date(arrive) === date(now) ? "Today" : date(arrive)}
                  onLiveTrack={(item) => {
                    trackTrain(item.number);
                    const dlg = document.querySelector("dialog[open]");
                    if (dlg) dlg.scrollTop = 0;
                  }}
                />
              );
            })}
          </div>
          {!rows.length && (
            <p>
              No direct service in this timetable. Enter the train number for
              each leg separately.
            </p>
          )}
        </>
      )}
      <small className="source">
        Adapted from{" "}
        <a
          href="https://github.com/naijilnj/mumbai-data-atlas"
          target="_blank"
          rel="noreferrer"
        >
          Mumbai Data Atlas
        </a>{" "}
        by Naijil Aji / Urbionic ·{" "}
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA 4.0
        </a>{" "}
        · © OpenStreetMap contributors
      </small>
    </div>
  );
}
