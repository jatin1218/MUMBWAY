import React, { useEffect, useState, useRef, useMemo } from "react";
import { api } from "./api";
import { ref, byCode, byName, routeInfo } from "./transit";
import { nearby } from "./tracking";
import { dailyRows } from "./Essential";
import {
  Bell,
  Users,
  TrainFront,
  Signpost,
  MapPin,
  Clock,
  Info,
} from "lucide-react";
const stamp = (t) =>
  new Date(t).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
    hour12: false,
  });
const clock = (m) =>
  String(Math.floor(m / 60)).padStart(2, "0") +
  ":" +
  String(m % 60).padStart(2, "0");
function permit() {
  if (window.Notification?.permission === "default")
    Notification.requestPermission().catch(() => {});
}
export function useCommute(r, via, pref) {
  const key = [...r, via, pref].join("|");
  const [route, setRoute] = useState(null),
    [watch, arm] = useState(null),
    [train, setTrain] = useState(null),
    [gps, position] = useState(null),
    [alarm, setAlarm] = useState(null),
    [last, remind] = useState(null),
    [msg, say] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const seen = useRef(new Set()),
    seq = useRef(0);
  function notify(message) {
    say(message);
    try {
      navigator.vibrate?.([300, 150, 300]);
      if (window.Notification?.permission === "granted") {
        try {
          new Notification("Mumbway", { body: message });
        } catch {}
      }
      if (window.speechSynthesis)
        speechSynthesis.speak(new SpeechSynthesisUtterance(message));
    } catch {}
  }
  async function refresh(level) {
    const id = ++seq.current;
    try {
      if (level)
        await api("/commute/crowd", {
          source: byName[r[0]],
          destination: byName[r[1]],
          level,
        });
      const data = await api(
        "/commute/route?" +
          new URLSearchParams({
            via: byName[via] || "",
            preference: pref,
            source: byName[r[0]],
            destination: byName[r[1]],
          }),
      );
      if (id !== seq.current) return;
      setRoute(data);
      fail("");
      for (const x of data.notices) {
        if (seen.current.has(x.id + x.message)) continue;
        seen.current.add(x.id + x.message);
        say(x.kind + " · " + byCode[x.station] + " · " + x.message);
        if (window.Notification?.permission === "granted")
          try {
            new Notification(x.kind, { body: x.message });
          } catch {}
      }
    } catch (e) {
      if (id === seq.current) {
        fail("Route updates unavailable. Reconnect and refresh.");
        setRoute(null);
      }
    }
  }
  useEffect(() => {
    setRoute(null);
    setTrain(null);
    arm(null);
    say("");
    wait(false);
    seen.current.clear();
    refresh();
    const id = setInterval(() => refresh(), 90000);
    return () => {
      seq.current++;
      clearInterval(id);
    };
  }, [key]);
  useEffect(() => {
    if (!watch) return;
    let active = true;
    async function poll() {
      if (Date.now() >= watch.end) {
        arm(null);
        say("Train watch ended.");
        return;
      }
      wait(true);
      try {
        const data = await api(
          "/commute/train?number=" + watch.number + "&station=" + byName[r[0]],
        );
        if (!active) return;
        setTrain(data);
        if (data.cancelled) {
          notify(
            "Train " +
              watch.number +
              " reported cancelled. Check station announcements.",
          );
          arm(null);
        } else if (
          watch.once ||
          !["reported", "cached"].includes(data.freshness)
        )
          arm(null);
      } catch (e) {
        if (active) {
          setTrain({ number: watch.number, error: e.message });
          arm(null);
        }
      } finally {
        if (active) wait(false);
      }
    }
    poll();
    const id = setInterval(poll, 180000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watch]);
  useEffect(() => {
    if (!last) return;
    const id = setTimeout(
      () => {
        notify(
          "Archived last direct train " +
            last.number +
            " from " +
            last.from +
            " at " +
            last.time +
            " IST. Verify service.",
        );
        remind(null);
      },
      Math.max(0, last.at - Date.now()),
    );
    return () => clearTimeout(id);
  }, [last]);
  useEffect(() => {
    if (!alarm) return;
    let alive = true,
      id;
    function stop() {
      if (alive) {
        say("Location unavailable. Allow GPS and retry.");
        setAlarm(null);
      }
    }
    try {
      id = navigator.geolocation.watchPosition(
        ({ coords }) => {
          if (!alive) return;
          const { metres } = nearby([alarm.to], coords);
          position({ metres, accuracy: Math.ceil(coords.accuracy) });
          if (coords.accuracy <= 250 && metres <= alarm.radius) {
            alive = false;
            notify("Approaching " + alarm.to + ". Check the next station.");
            setAlarm(null);
          }
        },
        stop,
        { enableHighAccuracy: true, timeout: 30000, maximumAge: 5000 },
      );
    } catch {
      stop();
    }
    return () => {
      alive = false;
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, [alarm]);
  const banner = msg ? (
    <div className="commuteBanner" role="alert">
      {msg}
      <button onClick={() => say("")}>Dismiss</button>
    </div>
  ) : null;
  return {
    route,
    refresh,
    watch,
    arm,
    train,
    alarm,
    gps,
    setAlarm,
    position,
    last,
    remind,
    banner,
    error,
    busy,
    wait,
  };
}
export function Commute({ r, c, now, info, via }) {
  const {
    route,
    refresh,
    watch,
    arm,
    train,
    alarm,
    gps,
    setAlarm,
    position,
    last,
    remind,
    error,
    busy,
  } = c;
  const rows = useMemo(
    () => dailyRows(r, now, "All", via),
    [r.join("|"), via, Math.floor(now / 60000)],
  );
  const [number, pick] = useState(
    () =>
      watch?.number ||
      train?.number ||
      rows.find((x) => x.minutes >= (Math.floor(now / 60000) + 330) % 1440)
        ?.number ||
      rows[0]?.number ||
      "",
  );
  const [radius, choose] = useState(1000),
    [lead, setLead] = useState(15);
  const end = rows.at(-1),
    day = Math.floor((now + 19800000) / 86400000) * 86400000 - 19800000;
  const at = day + (end?.minutes - lead) * 60000;
  const legs = info.legs || [];
  const line = (s) => s?.replaceAll("_", " ");
  const monitored = train?.number === String(number) ? train : null;
  function check(once) {
    if (!once) permit();
    arm({ number: String(number), once, end: Date.now() + 1800000 });
  }
  return (
    <div className="commute">
      <div className="journeyLabel">
        {r.join(" → ")}
        <small>
          {info.stops.length} stations · Approx. {info.duration} min
        </small>
      </div>
      <article>
        <h3>
          <Users />
          Crowd outlook
        </h3>
        {route && (
          <>
            <strong>{route.level}</strong>
            <p>
              {route.reports
                ? route.reports +
                  (route.reports === 1
                    ? " passenger report"
                    : " passenger reports") +
                  " in the past 15 minutes"
                : "Time-of-day estimate for IST. No recent passenger reports."}{" "}
              · Updated {stamp(route.at * 1000)}
            </p>
          </>
        )}
        <small>
          How crowded is your route? Your latest report replaces your previous
          one.
        </small>
        <div className="modes">
          {["Light", "Moderate", "Busy"].map((x) => (
            <button key={x} onClick={() => refresh(x)}>
              {x}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
      </article>
      <article>
        <h3>
          <TrainFront />
          Platform & cancellation
        </h3>
        {rows.length > 0 ? (
          <select
            aria-label="Select train"
            disabled={!!watch}
            value={number}
            onChange={(e) => pick(e.target.value)}
          >
            {rows.map((x) => (
              <option key={x.number} value={x.number}>
                {clock(x.minutes)} · {x.number} · {x.kind}
              </option>
            ))}
          </select>
        ) : (
          <p>No archived direct service for this route.</p>
        )}
        {number && (
          <div className="modes">
            <button disabled={!!watch || busy} onClick={() => check(true)}>
              Check now
            </button>
            <button
              onClick={() => {
                if (watch) {
                  arm(null);
                  c.wait(false);
                } else check(false);
              }}
            >
              {watch ? "Stop watching" : "Watch 30 min"}
            </button>
          </div>
        )}
        {busy && <p>Checking…</p>}
        {monitored &&
          (train.error ? (
            <p>{train.error}</p>
          ) : (
            <>
              <b>
                {train.cancelled
                  ? "Reported cancelled"
                  : train.status === "Unknown"
                    ? "Live status unavailable"
                    : train.status}
              </b>
              <p>
                {train.platform
                  ? "Reported platform " + train.platform
                  : train.prediction && !train.cancelled
                    ? "Likely platform " +
                      train.prediction +
                      " · majority across " +
                      train.days +
                      " previous days"
                    : "No confirmed platform"}
              </p>
              <small>
                {train.freshness}{" "}
                {train.retrieved && stamp(Date.parse(train.retrieved))} ·
                Confirm with station indicators.
              </small>
            </>
          ))}
        <small>
          Watch checks RailRadar every 3 minutes while open. Each check can use
          API credits. Stops if reports are unavailable. Changing route ends the
          watch.
        </small>
      </article>
      <article>
        <h3>
          <Bell />
          Mega blocks & cancellations
        </h3>
        {route &&
          (!route.notices.length ? (
            <p>
              No operator notices for this route in the next 24 hours. Coverage
              is incomplete.
            </p>
          ) : (
            route.notices.map((x) => (
              <div className="commuteItem" key={x.id}>
                <b>
                  {x.kind} {x.train} · {byCode[x.station]}
                </b>
                <p>{x.message}</p>
                <small>
                  {stamp(x.starts * 1000)} – {stamp(x.ends * 1000)} IST
                </small>
              </div>
            ))
          ))}
        <small>
          Mumbway operator updates every 90 seconds. Check official
          announcements.
        </small>
        <div className="modes">
          <button onClick={() => refresh()}>Refresh notices</button>
          <a
            href="https://wr.indianrailways.gov.in/"
            target="_blank"
            rel="noreferrer"
          >
            Western
          </a>
          <a
            href="https://cr.indianrailways.gov.in/"
            target="_blank"
            rel="noreferrer"
          >
            Central
          </a>
        </div>
      </article>
      <article>
        <h3>
          <Signpost />
          Interchange guide
        </h3>
        {legs.map((l, i) =>
          l.line === "Walk" ? (
            <p key={i}>
              Walk from {byCode[l.start]} to {byCode[l.end]} · Allow about{" "}
              {l.minutes} min
            </p>
          ) : i === 0 || legs[i - 1].line !== l.line ? (
            <p key={i}>
              <b>{byCode[l.start]}</b> · {i === 0 ? "Board" : "Change to"}{" "}
              {line(l.line)} toward {byCode[l.end]}
              {l.transfer ? " · Allow 6 min" : ""}
            </p>
          ) : null,
        )}
        <b>Get off at {r[1]}</b>
        <p>
          {info.changes.length
            ? "Follow interchange signs and check the connecting train."
            : "No change on the planned route."}
        </p>
      </article>
      <article>
        <h3>
          <MapPin />
          Destination alarm
        </h3>
        {alarm ? (
          <p>
            {alarm.to} · {alarm.radius} m ·{" "}
            {gps
              ? gps.metres + " m away (±" + gps.accuracy + " m)"
              : "Waiting for GPS"}
          </p>
        ) : (
          <select
            aria-label="Alarm radius"
            value={radius}
            onChange={(e) => choose(+e.target.value)}
          >
            {[500, 1000, 2000].map((x) => (
              <option value={x} key={x}>
                {x} m before {r[1]}
              </option>
            ))}
          </select>
        )}
        <div className="modes">
          <button
            onClick={() => {
              position(null);
              if (alarm) setAlarm(null);
              else {
                permit();
                setAlarm({ to: r[1], radius });
              }
            }}
          >
            {alarm ? "Stop alarm" : "Start GPS alarm"}
          </button>
        </div>
        <small>
          Location stays on this device. Uses straight-line distance and
          requires GPS accuracy within 250 m.
        </small>
      </article>
      <article>
        <h3>
          <Clock />
          Last train reminder
        </h3>
        {last ? (
          <>
            <p>
              {last.number} · {last.from} → {last.to} · {last.time} IST
            </p>
            <button className="text" onClick={() => remind(null)}>
              Cancel reminder
            </button>
          </>
        ) : end ? (
          <>
            <p>
              Last archived direct departure before midnight ·{" "}
              {clock(end.minutes)} IST · {end.number}
            </p>
            <select
              aria-label="Reminder lead"
              value={lead}
              onChange={(e) => setLead(+e.target.value)}
            >
              {[5, 15, 30, 60].map((x) => (
                <option key={x} value={x}>
                  {x} minutes before
                </option>
              ))}
            </select>
            <div className="modes">
              <button
                onClick={() => {
                  permit();
                  remind({
                    number: end.number,
                    from: r[0],
                    to: r[1],
                    time: clock(end.minutes),
                    at: at > Date.now() ? at : at + 86400000,
                  });
                }}
              >
                Remind me · {stamp(at > Date.now() ? at : at + 86400000)}
              </button>
            </div>
          </>
        ) : (
          <p>No direct departure in the archive.</p>
        )}
        <small>
          Sample schedule. Verify the last service before travelling.
        </small>
      </article>
      <article>
        <h3>
          <Info />
          Ladies’ compartments
        </h3>
        <p>
          At {r[0]}, look for the ladies’ coach boarding marker. Match the class
          and hours on the coach sign with your ticket. Ask station staff if the
          formation changes.
        </p>
        <small>
          Coach positions and Ladies Special status are unverified for this
          train.
        </small>
      </article>
      <p>
        Keep Mumbway open and active for alerts. Reloading clears alarms.
        Browser permissions, sleep and signal loss can interrupt reminders.
      </p>
    </div>
  );
}
