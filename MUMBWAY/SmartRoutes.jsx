import React, { useState, useEffect } from "react";
import { api } from "./api";
import {
  ArrowLeftRight,
  TrainFront,
  Footprints,
  TramFront,
} from "lucide-react";
const get = (path) => api("/smart-routes/" + path);
const clock = (t) => t?.slice(11, 16);
const words = {
  English: [
    "Take the local",
    "Take Metro Line 1",
    "Walk",
    "Separate tickets required. Times are illustrative.",
  ],
  हिन्दी: ["लोकल लें", "मेट्रो लाइन 1 लें", "पैदल चलें", "अलग टिकट लें। समय अनुमानित है।"],
  मराठी: [
    "लोकल घ्या",
    "मेट्रो लाइन १ घ्या",
    "पायी जा",
    "वेगळी तिकिटे घ्या. वेळ अंदाजे आहे.",
  ],
};
function Stop({ label, value, update, stations }) {
  const [open, toggle] = useState(false);
  const normalize = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const matches = stations
    .filter((s) => normalize(s.label + s.id).includes(normalize(value)))
    .slice(0, 8);
  return (
    <div className="smStop">
      <label>
        {label}
        <input
          autoComplete="off"
          value={value}
          onFocus={(e) => {
            toggle(true);
            e.target.select();
          }}
          onChange={(e) => {
            update(e.target.value);
            toggle(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") toggle(false);
            if (e.key === "Enter" && matches.length) {
              update(matches[0].label);
              toggle(false);
            }
          }}
        />
      </label>
      {open && (
        <div className="smList">
          {matches.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                update(s.label);
                toggle(false);
              }}
            >
              {s.label}
            </button>
          ))}
          <button onClick={() => toggle(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
export default function SmartRoutes({ live }) {
  const [stations, list] = useState([]),
    [from, A] = useState("Virar · Rail"),
    [to, B] = useState("Thane · Rail"),
    [date, D] = useState(""),
    [pref, P] = useState("fastest"),
    [only, O] = useState(false),
    [data, set] = useState(null),
    [active, S] = useState(0),
    [err, E] = useState(""),
    [busy, W] = useState(false),
    [lang, L] = useState("English"),
    [caps, C] = useState({}),
    [provider, G] = useState(null),
    [map, M] = useState(false);
  useEffect(() => {
    get("capabilities")
      .then((x) => {
        C(x);
        if (!x.enabled) throw Error("Smart Routes disabled");
        return get("stations");
      })
      .then((rows) =>
        list(rows.map((s) => ({ ...s, label: s.name + " · " + s.mode }))),
      )
      .catch((e) => E(e.message));
  }, []);
  useEffect(() => {
    set(null);
    G(null);
    S(0);
  }, [from, to, date, pref, only]);
  const route = data?.options[active];
  async function run(action) {
    const id = (v) => stations.find((s) => s.label === v)?.id;
    if (!id(from) || !id(to)) return E("Select both stations from the list.");
    W(true);
    E("");
    try {
      const result = await api("/smart-routes/" + action, {
        source: id(from),
        destination: id(to),
        departure_at: date ? date + ":00+05:30" : "now",
        preference: pref,
        allowed_modes: only ? ["rail", "walk"] : ["rail", "walk", "metro"],
        selected_id: route?.id || "",
        consent: action === "provider-suggestions",
      });
      if (action === "provider-suggestions") {
        G(result);
        return;
      }
      set(result);
      S(
        action === "recheck" && result.review !== "rerouted"
          ? Math.max(
              0,
              result.options.findIndex((x) => x.id === route?.id),
            )
          : 0,
      );
      if (!result.options.length)
        E("No supported connection. Try another departure or allow Metro.");
    } catch (e) {
      E(navigator.onLine ? e.message : "Offline · reconnect to update routes.");
    } finally {
      W(false);
    }
  }
  const say = words[lang];
  return (
    <section className="smart">
      <div>
        <div className="card">
          <h2>Smart Routes</h2>
          <p>Compare local trains, walking links and Metro Line 1.</p>
          <fieldset disabled={busy}>
            <Stop label="From" value={from} update={A} stations={stations} />
            <button
              className="smSwap"
              aria-label="Swap stations"
              onClick={() => {
                A(to);
                B(from);
              }}
            >
              <ArrowLeftRight size={18} /> Swap
            </button>
            <Stop label="To" value={to} update={B} stations={stations} />
            <label>
              Depart in IST · blank for now
              <input
                type="datetime-local"
                value={date}
                onChange={(e) => D(e.target.value)}
              />
            </label>
            <label>
              Compare by
              <select value={pref} onChange={(e) => P(e.target.value)}>
                {Object.entries({
                  fastest: "Earliest sample arrival",
                  transfers: "Fewer changes",
                  walk: "Less walking",
                  fare: "Lowest verified fare",
                }).map(([v, n]) => (
                  <option value={v} key={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {pref === "fare" && (
              <p>
                No complete verified fares. Showing alternatives without fare
                ranking.
              </p>
            )}
            <label>
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => O(e.target.checked)}
              />{" "}
              Local rail only
            </label>
            <button
              className="primary full"
              disabled={!stations.length}
              onClick={() => run("search")}
            >
              {busy ? "Checking…" : "Find routes"}
            </button>
          </fieldset>
          {err && <p role="alert">{err}</p>}
          {caps.google && (
            <details>
              <summary>Optional Google Maps suggestions</summary>
              <p>
                Share the selected stations and departure with Google for this
                query?
              </p>
              <button
                disabled={busy}
                onClick={() => run("provider-suggestions")}
              >
                Allow once and request
              </button>
              {provider && (
                <aside>
                  Google Maps · {provider.status}
                  {provider.options.map((x, i) => (
                    <p key={i}>
                      {x.lines.filter(Boolean).join(" → ")} {x.duration}
                    </p>
                  ))}
                </aside>
              )}
            </details>
          )}
        </div>
        {data?.options.map((x, i) => (
          <button
            className="smOption"
            key={x.id}
            aria-pressed={active === i}
            onClick={() => {
              S(i);
              M(false);
            }}
          >
            <b>
              {x.legs
                .map((l) => (l.mode === "walk" ? "Walk" : l.line))
                .join(" → ")}
            </b>
            <small>
              {x.transfers} changes · ~{x.walk} min walking
            </small>
            <strong>
              {x.minutes != null ? "~" + x.minutes + " min · " : ""}
              {x.confidence}
            </strong>
          </button>
        ))}
      </div>
      <div className="card smDetail">
        {!route ? (
          <>
            <h2>Plan a connection</h2>
            <p>
              Choose a route to see each stop, interchange and departure. Line 1
              is shown as a network connection only. Rail times use sample and
              archived services.
            </p>
            <p>
              This tool is for planning only. Check current services with the
              operator before travel.
            </p>
          </>
        ) : (
          <>
            <div className="railRow">
              <h2>Journey plan</h2>
              <button disabled={busy} onClick={() => run("recheck")}>
                Recheck
              </button>
            </div>
            <p>{data.note}</p>
            {data.review && (
              <p role="status">
                {data.review === "unavailable"
                  ? "Fresh delay unavailable. Showing reference data."
                  : data.review === "rerouted"
                    ? "Connection changed. Review the suggested alternative."
                    : "No change from available reports."}
              </p>
            )}
            {Object.entries(data.reported_delays || {}).map(
              ([train, delay]) => (
                <small key={train}>
                  RailRadar · {train} ·{" "}
                  {delay === null ? "cancelled" : delay + " min delay"} ·{" "}
                  {data.reports[train].freshness} · fetched{" "}
                  {data.reports[train].age}s before review
                </small>
              ),
            )}
            <button aria-expanded={map} onClick={() => M(!map)}>
              {map ? "Hide" : "View"} route map · schematic
            </button>
            {map && (
              <div className="smMap">
                {route.legs.map((l, i) => (
                  <div key={i} className={l.mode}>
                    <b>{l.line}</b>
                    {l.stops.map((s, j) => (
                      <span key={j}>○ {s}</span>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {route.legs.map((l, i) => {
              const Icon =
                l.mode === "walk"
                  ? Footprints
                  : l.mode === "metro"
                    ? TramFront
                    : TrainFront;
              return (
                <article key={i} className={l.mode}>
                  <b>
                    <Icon size={17} /> {l.line} {l.train ? "· " + l.train : ""}
                  </b>
                  <h3>
                    {l.stops[0]} → {l.stops.at(-1)}
                  </h3>
                  <small>
                    {l.operator} · {l.source}
                    {l.halts?.length > 1 ? " · Next halt " + l.halts[1] : ""}
                  </small>
                  <p>
                    {l.mode === "walk"
                      ? "Allow ~" +
                        l.minutes +
                        " min. Check exits, gates and platform signs."
                      : l.mode === "metro"
                        ? "Towards " +
                          l.direction +
                          " · Check service hours at the station."
                        : l.departure
                          ? clock(l.departure) +
                            " → " +
                            clock(l.arrival) +
                            (l.departure.slice(0, 10) !== l.arrival.slice(0, 10)
                              ? " (+1 day)"
                              : "") +
                            " IST · " +
                            l.minutes +
                            " min ride · " +
                            l.wait +
                            " min wait"
                          : "Departure unavailable"}
                  </p>
                  <details>
                    <summary>
                      {l.halts ? "Halts and departures" : "Network stations"}
                    </summary>
                    <p>{(l.halts || l.stops).join(" → ")}</p>
                    {l.halts && (
                      <p>
                        {l.pattern} · Passing without halt:{" "}
                        {l.passing.join(", ") || "No confirmed skips"}
                      </p>
                    )}
                    {l.upcoming?.map((y) => (
                      <button
                        key={y.train + y.departure}
                        onClick={() => live(y.train)}
                      >
                        {clock(y.departure)} · {y.train} · Check status
                      </button>
                    ))}
                  </details>
                </article>
              );
            })}
            <h3>Journey assistant</h3>
            <select
              aria-label="Explanation language"
              value={lang}
              onChange={(e) => L(e.target.value)}
            >
              {Object.keys(words).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <ol>
              {route.legs.map((l, i) => (
                <li key={i}>
                  {say[["rail", "metro", "walk"].indexOf(l.mode)]} ·{" "}
                  {l.stops[0]} → {l.stops.at(-1)}
                </li>
              ))}
            </ol>
            <p>{say[3]}</p>
            <small>
              Reference {data.version} ·{" "}
              {data.departure.slice(0, 16).replace("T", " ")} IST · Fare
              unavailable
            </small>
          </>
        )}
      </div>
    </section>
  );
}
