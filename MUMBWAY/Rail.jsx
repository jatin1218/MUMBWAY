import React, { useState as state, useEffect, useRef } from "react";
import { Ticket, ArrowRight, RefreshCw, X, Activity } from "lucide-react";
import * as api from "./railApi";
const names = ["Western", "Central", "Harbour"];
const ends = ["Churchgate – Virar", "CSMT – Kalyan", "CSMT – Panvel"];
const graf = "http://" + location.hostname + ":3000";
function saved(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}
function link(t) {
  return (
    graf +
    "/explore?left=" +
    encodeURIComponent(
      JSON.stringify({
        datasource: "tempo",
        queries: [{ refId: "A", queryType: "traceql", query: t }],
        range: { from: "now-1h", to: "now" },
      }),
    )
  );
}
export function RailWallet({ store, open }) {
  const list = saved(store);
  return (
    <section className="railBox">
      <div className="railRow">
        <b>Corridor tickets · {list.length}</b>
        <button onClick={() => open("")}>Book seats</button>
      </div>
      <small>Online demo · Open a record to refresh its status.</small>
      {list.map((x) => (
        <button className="railSaved" key={x.id} onClick={() => open(x.id)}>
          <span>
            {names[x.line - 1]} · {x.seats.join(", ")}
            <small>
              {x.id.slice(0, 8)} · ₹{x.amount}
            </small>
          </span>
          {x.risk ? "Check payment" : x.status} →
        </button>
      ))}
    </section>
  );
}
export default function Rail({ store, initial, line, close }) {
  const dialog = useRef(),
    lock = useRef(false);
  const [event, setEvent] = state(line),
    [slots, setSlots] = state([]),
    [choice, select] = state([]),
    [email, setEmail] = state("commuter@example.com"),
    [book, set] = state(null),
    [pending, busy] = state(false),
    [msg, say] = state(""),
    [health, check] = state([]),
    [traces, record] = state([]),
    [lookup, query] = state(initial),
    [notes, notify] = state(null),
    [now, tick] = state(Date.now()),
    [page, jump] = state(0),
    [filter, find] = state(""),
    [risk, flag] = state(false),
    [key, change] = state("");
  const trace = (t) => record((old) => [t, ...old].slice(0, 40));
  const seconds = book?.holdExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(book.holdExpiresAt) - now) / 1000))
    : 0;
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    busy(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(
        e.message ||
          "Connection unavailable. Check your booking before retrying.",
      );
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  async function save(b, warning = false) {
    const id = b.bookingId,
      old = saved(store),
      item = old.find((x) => x.id === id);
    const problem =
      b.status !== "CONFIRMED" && (warning || item?.risk || false);
    const k = (book?.bookingId === id && key) || item?.key || "mw-" + id;
    set(b);
    flag(problem);
    change(k);
    query(id);
    setEvent(b.eventId);
    notify(null);
    try {
      localStorage.setItem(
        store,
        JSON.stringify(
          [
            {
              id,
              line: b.eventId,
              seats: b.seats,
              status: b.status,
              amount: b.amount,
              risk: problem,
              key: k,
            },
            ...old.filter((x) => x.id !== id),
          ].slice(0, 100),
        ),
      );
    } catch {
      say("Storage unavailable. Copy the booking ID before leaving.");
    }
    try {
      notify(await api.fetchNotifications(id, trace));
    } catch {
      notify(false);
    }
  }
  async function load(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw Error("Enter a booking UUID.");
    await save(await api.getBooking(id, trace));
  }
  async function seats(n) {
    set(null);
    flag(false);
    setEvent(n);
    setSlots([]);
    select([]);
    jump(0);
    find("");
    setSlots(await api.fetchSeats(n, trace));
  }
  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    const refresh = () => api.checkAllServicesHealth().then(check);
    refresh();
    const h = setInterval(refresh, 15000),
      timer = setInterval(() => tick(Date.now()), 1000);
    run(() => (initial ? load(initial) : seats(line)));
    return () => {
      clearInterval(h);
      clearInterval(timer);
      d.close();
    };
  }, []);
  async function pay() {
    try {
      if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(key))
        throw Error("Enter a valid payment key.");
      const rows = saved(store);
      if (rows.some((x) => x.id === book.bookingId))
        localStorage.setItem(
          store,
          JSON.stringify(
            rows.map((x) => (x.id === book.bookingId ? { ...x, key } : x)),
          ),
        );
      const r = await api.payBooking(book.bookingId, key, trace);
      await save(r.booking);
      say(
        r.replayed
          ? "Replayed the saved payment response."
          : "Payment approved. Your demo ticket is confirmed.",
      );
    } catch (e) {
      const warning = /refund/i.test(e.message);
      const message = warning
        ? "Payment taken but ticket not issued. Refund required. Do not pay again."
        : e.message + " Check status before retrying with the same key.";
      say(message);
      if (warning) flag(true);
      try {
        await save(await api.getBooking(book.bookingId, trace), warning);
      } catch {
        if (warning) await save(book, true);
      }
    }
  }
  const visible = slots.filter((s) =>
    s.seatNo.includes(filter.trim().toUpperCase()),
  );
  return (
    <dialog
      ref={dialog}
      className="railDialog"
      aria-label="Corridor booking"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) close();
      }}
    >
      <header className="railRow">
        <div>
          <small>MUMBWAY / TRACK 3</small>
          <h2>Corridor tickets</h2>
        </div>
        <button disabled={pending} aria-label="Close booking" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="railBody">
        <div className="railRow">
          {health.map((s) => (
            <small
              key={s.key}
              style={{ color: s.up ? "var(--ok)" : "var(--err)" }}
            >
              ● {s.label} {s.up ? s.latencyMs + " ms" : "down"}
            </small>
          ))}
        </div>
        {msg && (
          <p role="status" className="railMsg">
            {msg}
          </p>
        )}
        {!book ? (
          <>
            <div className="railLines">
              {names.map((s, i) => (
                <button
                  key={s}
                  disabled={pending}
                  aria-pressed={event === i + 1}
                  onClick={() => run(() => seats(i + 1))}
                >
                  {s}
                  <small>{ends[i]}</small>
                </button>
              ))}
            </div>
            <div className="railRow">
              <strong>
                {slots.filter((s) => s.status === "AVAILABLE").length} available
                · ₹35 each
              </strong>
              <button
                disabled={pending}
                onClick={() => run(() => seats(event))}
              >
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
            <input
              placeholder="Find a seat"
              aria-label="Find a seat"
              value={filter}
              onChange={(e) => {
                find(e.target.value);
                jump(0);
              }}
            />
            <div className="railGrid">
              {visible
                .slice(page * 30, page * 30 + 30)
                .map(({ seatNo: n, status }) => (
                  <button
                    key={n}
                    title={status}
                    aria-pressed={choice.includes(n)}
                    disabled={
                      pending ||
                      status !== "AVAILABLE" ||
                      (choice.length === 6 && !choice.includes(n))
                    }
                    onClick={() =>
                      select(
                        choice.includes(n)
                          ? choice.filter((x) => x !== n)
                          : [...choice, n],
                      )
                    }
                  >
                    {n}
                  </button>
                ))}
            </div>
            <div className="railRow">
              <button disabled={!page} onClick={() => jump(page - 1)}>
                Previous
              </button>
              <small>
                {visible.length ? page + 1 : 0} /{" "}
                {Math.ceil(visible.length / 30)} · Up to 6
              </small>
              <button
                disabled={(page + 1) * 30 >= visible.length}
                onClick={() => jump(page + 1)}
              >
                Next
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () =>
                  save(
                    await api.createBooking(
                      { eventId: event, seats: choice, customerEmail: email },
                      trace,
                    ),
                  ),
                );
              }}
            >
              <label>
                Demo email
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <button className="railMain" disabled={!choice.length || pending}>
                Hold {choice.join(", ") || "seats"} · ₹{choice.length * 35}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="railTicket">
              <strong>{risk ? "Refund required" : book.status}</strong>
              <h2>
                {names[book.eventId - 1]} · ₹{book.amount}
              </h2>
              <p>
                {ends[book.eventId - 1]} · {book.seats.join(", ")}
              </p>
              <code>{book.bookingId}</code>
              {book.status === "HELD" && (
                <p>
                  {seconds
                    ? "Hold expires in " + seconds + "s"
                    : "Hold time elapsed. Refresh status."}
                </p>
              )}
              <small>Simulated ticket · Not valid for travel</small>
            </div>
            {book.status === "HELD" && !risk && (
              <button
                className="railMain"
                disabled={pending || !seconds}
                onClick={() => run(pay)}
              >
                Pay ₹{book.amount} · Demo
              </button>
            )}
            <div className="railRow">
              <button
                disabled={pending}
                onClick={() => run(() => load(book.bookingId))}
              >
                Check status
              </button>
              {book.status === "HELD" && !risk && (
                <button
                  disabled={pending}
                  onClick={() =>
                    run(async () =>
                      save(await api.cancelBooking(book.bookingId, trace)),
                    )
                  }
                >
                  Cancel hold
                </button>
              )}
              <button
                disabled={pending}
                onClick={() => run(() => seats(event))}
              >
                Seat map
              </button>
            </div>
            <b>Notifications</b>
            <small>
              {notes === false
                ? "Notification service unavailable"
                : notes?.length
                  ? notes.map((n) => <p key={n.id}>{n.message}</p>)
                  : "No records yet"}
            </small>
            <details>
              <summary>Payment key and replay</summary>
              <input
                aria-label="Idempotency key"
                value={key}
                onChange={(e) => change(e.target.value)}
                disabled={pending || book.status !== "HELD" || risk}
              />
              {book.status === "CONFIRMED" && (
                <button disabled={pending} onClick={() => run(pay)}>
                  Replay payment request
                </button>
              )}
            </details>
          </>
        )}
        <div className="railRow">
          <input
            style={{ flex: 1, minWidth: 120 }}
            placeholder="Booking UUID"
            aria-label="Booking UUID"
            value={lookup}
            onChange={(e) => query(e.target.value.trim())}
          />
          <button
            disabled={pending || !lookup}
            onClick={() => run(() => load(lookup))}
          >
            Look up
          </button>
        </div>
        <details>
          <summary>Request inspector · {traces.length} calls</summary>
          {traces.map((t) => (
            <div key={t.id} className="railCall">
              <b>
                {t.status} · {t.method} · {t.durationMs} ms{" "}
                {t.replayed ? "· Replay" : ""}
              </b>
              <small>{t.path}</small>
              <code>X-Correlation-Id: {t.correlationId}</code>
              {t.traceId && (
                <a href={link(t.traceId)} target="_blank" rel="noreferrer">
                  Tempo ↗ {t.traceId}
                </a>
              )}
            </div>
          ))}
        </details>
        <div className="railRow">
          <a href={graf + "/d/mumbai-sre"} target="_blank" rel="noreferrer">
            SRE dashboard ↗
          </a>
          <a href={graf + "/d/rail-red"} target="_blank" rel="noreferrer">
            Service health ↗
          </a>
          <a href={graf + "/alerting/list"} target="_blank" rel="noreferrer">
            Alerts ↗
          </a>
        </div>
        <button
          disabled={pending}
          onClick={() =>
            run(async () => {
              const r = await api.expireBookings(trace);
              if (book) await load(book.bookingId);
              else await seats(event);
              say("Expired bookings: " + r.expiredCount);
            })
          }
        >
          Run expiry sweep
        </button>
      </div>
    </dialog>
  );
}
