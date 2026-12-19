import VoiceBooking,{VoiceEntry} from "./VoiceBooking";
import Balance from "./Balance";
import Rail,{RailWallet} from "./Rail";
import { tr, Language, Board, locate } from "./Essential";
import { useCommute, Commute } from "./Commute";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { get, set } from "idb-keyval";
import {
  Home,
  TrainFront,
  Ticket,
  History,
  CircleHelp,
  MapPin,
  ArrowRight,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Check,
  Bookmark,
  Plus,
  Minus,
  X,
  Trash2,
  Clock,
  Map as MapIcon,
  WifiOff,
  ShieldCheck,
  LocateFixed,
  Star,
  CalendarDays,
  Route,
  ArrowUpRight,
  Radio,
  Armchair,
  Snowflake,
  Search,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Printer,
  RotateCcw,
} from "lucide-react";
import {
  api,
  config,
  verified,
  sync,
  remember,
  checkout,
  checkOrderStatus,
  fetchBookings,
} from "./api";
import {
  byName,
  byCode,
  ref,
  describe,
  lines,
  names,
  stations,
  routeInfo,
  fareForDistance,
} from "./transit";
import { timetable } from "./tracking";
import { Guide, RailMap, Voice } from "./Tools";
import Tracker from "./Tracker";
import TrainsView from "./TrainsView";
import {
  UpiRequest,
  Payment,
  Processing,
  Receipt,
  Success,
  Rating,
} from "./Checkout";
import Login, { forget } from "./login";
import Scenery from "./scenery";
import Landmark from "./art";

const tabs = ["Home", "Trains", "My tickets", "History", "Help"];
const symbols = [Home, TrainFront, Ticket, History, CircleHelp];
const classes = ["Second class", "First class", "AC Local"];

const initial = {
  name: "Guest",
  saved: [
    ["Andheri", "Churchgate"],
    ["Bandra", "Dadar"],
    ["Thane", "CSMT"],
  ],
  tickets: [],
  bookings: [],
  stars: [],
  pending: null,
};

const format = (t, o) =>
  new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o });
const time = (t) =>
  format(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = (t) =>
  format(t, { day: "numeric", month: "short", year: "numeric" });
const stamp = (t) => date(t) + " · " + time(t) + " IST";

function greetingText(now, name) {
  const istHour = Math.floor(((now / 60000 + 330) % 1440) / 60);
  const part =
    istHour < 12
      ? "Good morning"
      : istHour < 17
        ? "Good afternoon"
        : "Good evening";
  return `${part}, ${name || "Commuter"}`;
}

const desc = (t) =>
  [
    t.product && t.product !== "Journey"
      ? tr(t.product)
      : tr(t.ret ? "Return" : "One way"),
    t.product === "Platform" ? "" : tr(classes[t.cls] || "Second class"),
    (t.a || 1) + " adult" + ((t.a || 1) > 1 ? "s" : ""),
    t.k ? t.k + " child" + (t.k > 1 ? "ren" : "") : "",
  ]
    .filter(Boolean)
    .join(" · ");

const pair = (r) =>
  r[0] === r[1] ? (
    <b>{r[0]}</b>
  ) : (
    <span className="pair">
      <span>{r[0]}</span>
      <ArrowRight aria-hidden="true" />
      <span>{r[1]}</span>
    </span>
  );

const aliases = {
  CSMT: "CST Chhatrapati Shivaji Maharaj Terminus",
  "Vadala Road": "Wadala",
  Dadar: "दादर",
  Thane: "ठाणे",
  Bandra: "बांद्रा",
  Andheri: "अंधेरी",
  Churchgate: "चर्चगेट",
};

function Modal({ title, close, children }) {
  const refEl = useRef();
  useEffect(() => {
    const d = refEl.current;
    d.showModal();
    if (title !== "Live tracking") d.querySelector("input")?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={refEl}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === refEl.current) close();
      }}
    >
      <section>
        <div className="row dialoghead">
          <h2>{tr(title)}</h2>
          {!["Processing payment", "Confirming UPI"].includes(title) && (
            <button aria-label="Close" onClick={close}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        {children}
      </section>
    </dialog>
  );
}

function statusMeta(b, ticketMap, now) {
  const t = ticketMap.get(b.ticket_id || b.booking_id);
  if (b.state === "REFUNDED")
    return { label: "Refunded", tone: "muted", key: "refunded" };
  if (b.state === "COMPLETED") {
    if (t && t.end <= now)
      return { label: "Expired", tone: "muted", key: "expired" };
    return { label: "Completed", tone: "ok", key: "completed" };
  }
  if (b.state === "ISSUANCE_PENDING") {
    return { label: "Issuance pending", tone: "warn", key: "pending" };
  }
  if (b.state === "PENDING_PAYMENT") {
    return { label: "Payment pending", tone: "warn", key: "pending" };
  }
  if (b.state === "PAYMENT_FAILED") {
    return { label: "Failed", tone: "err", key: "failed" };
  }
  if (b.state === "CANCELLED") {
    return { label: "Cancelled", tone: "err", key: "failed" };
  }
  if (b.state === "EXPIRED") {
    return { label: "Expired", tone: "muted", key: "expired" };
  }
  return { label: b.state || "Recorded", tone: "muted", key: "all" };
}

function App({ user, leave }) {
  const [railBooking,setRailBooking]=useState(null);
  const railStore="mw-corridor:"+user.id;
  const storageKey = "mw-server:" + user.id;
  const [paid, showPaid] = useState(false);
  const [ended, endSession] = useState(null);
  const [signOut, logout] = useState(false);
  const paying = useRef(false);

  const [scene, setScene] = useState("Churchgate");
  const [tracked, setTracked] = useState(null);
  const [trainsSubTab, setTrainsSubTab] = useState("routes");
  const [historyFilter, setHistoryFilter] = useState("all");

  const [db, D] = useState(null);
  const [page, P] = useState(0);
  const [modal, M] = useState("");
  const [query, Q] = useState("");
  const [r, R] = useState([
    byCode.ADH || stations[0],
    byCode.CCG || stations[1],
  ]);
  const [via, setVia] = useState("");
  const [pref, setPref] = useState("shortest");
  const [cls, C] = useState(0);
  const [ret, U] = useState(false);
  const [a, A] = useState(1);
  const [k, K] = useState(0);
  const [draft, F] = useState([1, 0]);
  const [now, N] = useState(Date.now());
  const [slot, L] = useState(0);
  const [ticket, T] = useState(null);
  const [online, O] = useState(navigator.onLine);
  const [warn, W] = useState(false);
  const [rail, H] = useState(0);
  const [ready, V] = useState(false);
  const commuter = useCommute(r, via, pref);
  const [, language] = useState("");
  const [product, setProduct] = useState("Journey");
  const [error, fail] = useState("");
  const [plan, setPlan] = useState(null);
  const [checkingPending, setCheckingPending] = useState(false);

  const track = (route) => {
    setTracked(route);
    open("Live tracking");
  };

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      source: byName[r[0]] || r[0],
      destination: byName[r[1]] || r[1],
      preference: pref,
    });
    if (via && byName[via] && via !== r[0] && via !== r[1]) {
      params.set("via", byName[via]);
    }
    const routeKey = [r[0], r[1], via, pref].join("|");
    if (navigator.onLine && byName[r[0]] && byName[r[1]]) {
      api("/routes/plan?" + params.toString())
        .then((p) => {
          if (active) setPlan({ key: routeKey, info: describe(p) });
        })
        .catch(() => {
          if (active) setPlan(null);
        });
    }
    return () => {
      active = false;
    };
  }, [r[0], r[1], via, pref]);

  useEffect(() => {
    get(storageKey)
      .then(async (v) => {
        const base = v || { ...initial, name: user.name, saved: [] };
        D({
          ...base,
          bookings: base.bookings || [],
          tickets: await verified(base.tickets || []),
        });
      })
      .catch(() => {
        D({ ...initial, name: user.name, saved: [] });
        W(true);
      });

    const refresh = async () => {
      try {
        const current = (await get(storageKey)) || initial;
        const d = await sync(current);
        await set(storageKey, d);
        D(d);
      } catch (e) {
        fail(e.message);
      }
    };
    window.addEventListener("online", refresh);

    const update = () => {
      N(Date.now());
      O(navigator.onLine);
    };
    const timer = setInterval(update, 10000);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => V(true))
        .catch(() => {});
    }
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!db) return <main className="bootScreen">Loading Mumbway…</main>;

  const {
    saved = [],
    tickets = [],
    bookings = [],
    stars = [],
    pending,
    name,
  } = db;

  function save(part) {
    remember(part, db).catch((e) =>
      fail("Could not sync changes · " + e.message),
    );
    const d = { ...db, ...part };
    D(d);
    set(storageKey, d).catch(() => W(true));
  }

  function open(m) {
    Q("");
    M(m);
  }

  function nav(i, subTab) {
    if (subTab) setTrainsSubTab(subTab);
    P(i);
    open("");
    window.scrollTo(0, 0);
    if (i === 3 && navigator.onLine) {
      fetchBookings(1)
        .then((rows) => {
          const d = { ...db, bookings: rows };
          D(d);
          set(storageKey, d).catch(() => {});
        })
        .catch(() => {});
    }
  }

  const close = () => {
    if (!["Processing payment", "Confirming UPI"].includes(modal)) M("");
  };

  function exit(sign = false) {
    logout(sign);
    open("Before you go");
  }

  async function finish(ratingStars) {
    if (ratingStars) {
      const updated = {
        ...db,
        feedback: [
          {
            stars: ratingStars,
            at: Date.now(),
            ticket: paid ? ticket.id : null,
          },
          ...(db.feedback || []),
        ],
      };
      await set(storageKey, updated);
      D(updated);
    }
    if (signOut) {
      await forget();
      location.reload();
      return;
    }
    endSession(ratingStars);
    showPaid(false);
    nav(0);
  }

  const routeKey = [r[0], r[1], via, pref].join("|");
  const info = plan?.key === routeKey ? plan.info : routeInfo(r, via, pref);
  const fare = fareForDistance(info.distance, cls, a, k, ret);
  const platform = product === "Platform";
  const special = product !== "Journey";
  const trip = special
    ? {
        product,
        r: platform ? [r[0], r[0]] : r,
        via: platform ? "" : via,
        distance: platform ? 0 : info.distance,
        cls: platform ? 0 : cls,
        a: 1,
        k: 0,
        ret: false,
        slot: 0,
        fare: platform
          ? 10
          : fareForDistance(info.distance, cls, 1, 0, false) *
            (product === "Monthly" ? 20 : 55),
      }
    : { product, r, via, distance: info.distance, cls, a, k, ret, fare, slot };
  function specialReview(x) {
    setProduct(x);
    L(0);
    open(pending ? "Payment pending" : "Payment");
  }
  const fav = saved.some((x) => String(x) === String(r));

  function toggle() {
    save({
      saved: fav ? saved.filter((x) => String(x) !== String(r)) : [r, ...saved],
    });
  }

  function swapStations() {
    setScene(r[0]);
    R([r[1], r[0]]);
  }

  const options = stations
    .filter((x) => {
      if (modal === "From" && x === r[1]) return false;
      if (modal === "To" && x === r[0]) return false;
      if (modal === "Via" && (x === r[0] || x === r[1])) return false;
      return (
        x +
        " " +
        byName[x] +
        " " +
        (ref.stations[byName[x]]?.name_marathi || "") +
        " " +
        (aliases[x] || "") +
        " " +
        (ref.aliases[query.toUpperCase()] === byName[x] ? query : "")
      )
        .toLowerCase()
        .includes(query.toLowerCase().trim());
    })
    .sort((x, y) => Number(stars.includes(y)) - Number(stars.includes(x)));

  const trains =
    cls === 2
      ? []
      : timetable(r, now, true).filter(
          (x) =>
            x.offset <
            (ret ? ref.validity?.RETURN || 1440 : ref.validity?.SINGLE || 180),
        );

  function choose(x, t) {
    if (t?.product === "Platform" || x[0] === x[1]) {
      R([x[0], r[1] === x[0] ? r[0] : r[1]]);
      setVia("");
      nav(0);
      specialReview("Platform");
      return;
    }

    setScene(x[1]);
    R(x);
    setVia(t?.viaName || t?.via || "");
    if (t) {
      if (Number.isInteger(t.cls)) C(t.cls);
      if (typeof t.ret === "boolean") U(t.ret);
      if (Number.isInteger(t.a)) A(t.a);
      if (Number.isInteger(t.k)) K(t.k);
    }
    nav(0);
    if (["Monthly", "Quarterly"].includes(t?.product)) specialReview(t.product);
  }

  async function issue(t, decision) {
    try {
      const x = await checkout(
        t,
        async (pendingOrder) => {
          const d = { ...db, pending: pendingOrder };
          await set(storageKey, d);
          D(d);
        },
        decision,
      );
      if (x.approval) {
        open("UPI request");
        return;
      }
      let nextBookings = db.bookings || [];
      try {
        nextBookings = await fetchBookings(1);
      } catch {}
      const d = {
        ...db,
        pending: null,
        bookings: nextBookings,
        tickets: [x, ...tickets.filter((v) => v.id !== x.id)],
      };
      await set(storageKey, d);
      D(d);
      T(x);
      N(Date.now());
      M("");
      showPaid(true);
      fail("");
    } catch (e) {
      fail(e.message);
      if (e.terminal || e.status === 409) {
        save({ pending: null });
        M(t.method === "UPI" ? "Payment stopped" : "");
      } else {
        M("Payment pending");
      }
    } finally {
      paying.current = false;
    }
  }

  async function resumePendingOrder(orderObj) {
    if (!online || checkingPending) return;
    setCheckingPending(true);
    fail("");
    try {
      if (orderObj.ref) {
        const res = await checkOrderStatus(orderObj);
        if (res.approval) {
          const d = { ...db, pending: res.approval };
          await set(storageKey, d);
          D(d);
          open("UPI request");
          return;
        }
        if (res.stillPending) {
          const d = {
            ...db,
            pending: {
              ...orderObj,
              paymentState:
                res.status === "CAPTURED" ? "CAPTURED" : orderObj.paymentState,
            },
          };
          await set(storageKey, d);
          D(d);
          fail(
            res.status === "CAPTURED"
              ? "Payment captured. Ticket issuance is still in progress — check again shortly."
              : "Payment is still awaiting confirmation.",
          );
          open("Payment pending");
          return;
        }
        let nextBookings = db.bookings || [];
        try {
          nextBookings = await fetchBookings(1);
        } catch {}
        const d = {
          ...db,
          pending: null,
          bookings: nextBookings,
          tickets: [res, ...tickets.filter((v) => v.id !== res.id)],
        };
        await set(storageKey, d);
        D(d);
        T(res);
        N(Date.now());
        M("");
        showPaid(true);
        return;
      }
      open("Processing payment");
    } catch (e) {
      fail(e.message);
      if (e.terminal) {
        save({ pending: null });
        M("Payment stopped");
      } else {
        open("Payment pending");
      }
    } finally {
      setCheckingPending(false);
    }
  }

  async function book(method, demo_card) {
    const { r, via, slot, a, k, ret, cls, fare } = trip;
    if (!navigator.onLine || pending || paying.current) return;
    if (slot && slot <= Date.now()) {
      open("Departures");
      return;
    }
    paying.current = true;
    fail("");
    try {
      const payload = {
        product,
        ...(await locate()),
        source: byName[r[0]] || r[0],
        destination: byName[r[1]] || r[1],
        preference: pref,
        passenger_count: a + k,
        children: k,
        slot,
        journey_type: ret ? "RETURN" : "SINGLE",
        travel_class: ["SECOND_CLASS", "FIRST_CLASS", "AC_LOCAL"][cls],
      };
      if (via && byName[via] && via !== r[0] && via !== r[1]) {
        payload.via = byName[via];
      }
      const q = await api("/fares/quote", payload);
      if (q.amount_paise !== fare * 100) {
        throw Error("Fare updated by server. Please review and try again.");
      }
      const order = {
        id: crypto.randomUUID(),
        quote: q.quote_id,
        product,
        demo_card,
        r,
        via: via || "",
        viaCode: q.via || "",
        pref,
        distance: q.distance_km,
        cls,
        a,
        k,
        ret,
        slot,
        fare,
        method,
      };
      const d = { ...db, pending: order };
      await set(storageKey, d);
      D(d);
      open("Processing payment");
    } catch (e) {
      fail(e.message);
      M("");
      paying.current = false;
    }
  }

  function review(t = 0) {
    setProduct("Journey");
    L(t);
    open(pending ? "Payment pending" : "Payment");
  }

  const searchBox = (placeholder) => (
    <label className="search">
      <Search aria-hidden="true" />
      <input
        placeholder={placeholder}
        value={query}
        onChange={(e) => Q(e.target.value)}
      />
    </label>
  );

  const departures = (n) => (
    <div className="runs">
      {trains
        .slice(0, n)
        .map(({ departure: start, duration, number, end }, i) => {
          const arrive = start + duration * 60000;
          return (
            <button
              key={number + i}
              className="run"
              onClick={() => review(start)}
            >
              <span>
                <strong>{time(start)}</strong>
                <small>
                  {number} · to {end}
                </small>
              </span>
              <span className="duration">
                {duration} min
                <i />
              </span>
              <span>
                <strong>{time(arrive)}</strong>
                <small>
                  {date(arrive) === date(now) ? "Today" : "Tomorrow"}
                </small>
              </span>
              <b>₹{fare}</b>
              <ChevronRight aria-hidden="true" />
            </button>
          );
        })}
      {!trains.length && (
        <p className="mutedText padSm">
          {cls === 2
            ? "See the timetable for selected AC services. Demo tickets are untimed."
            : "No direct sample train within the ticket window. Book an unreserved demo ticket or check each leg separately."}
        </p>
      )}
    </div>
  );

  const stopsDetail = (
    <details>
      <summary>
        {info.label} · {info.stops.length - 1} stops · {info.distance} km
      </summary>
      <ol>
        {info.stops.map((s, idx) => (
          <li key={s + idx}>
            {s}
            {via && s === via && <b className="viaInline"> · Via</b>}
            {info.changes.includes(s) && <b> · Change here</b>}
          </li>
        ))}
      </ol>
    </details>
  );

  const summary = (t) => (
    <div className="summary">
      {pair(t.r)}
      {(t.via || via) && (t.via ?? via) && (
        <div className="viaBadge">
          <Route aria-hidden="true" /> Via {t.via || via}
        </div>
      )}
      <p>{desc(t)}</p>
      <small>
        {t.product === "Platform"
          ? "Station entry only · 2 hours"
          : info.label + " · " + (t.distance || info.distance) + " km"}
        {t.product === "Monthly"
          ? " · 30 days · 20 single fares"
          : t.product === "Quarterly"
            ? " · 90 days · 55 single fares"
            : ""}
      </small>
      {t.cls === 2 && (
        <small>
          AC estimate · May 2022 chart up to 120 km, demo fallback beyond.
          Confirm availability.
        </small>
      )}
      {t.slot > 0 && <p>Sample departure · {stamp(t.slot)}</p>}
      <div className="row sumRow">
        <span>{t.id ? "Total" : "Estimated fare"}</span>
        <strong>₹{t.fare}</strong>
      </div>
    </div>
  );

  const viewTicket = (t) => {
    T(t);
    M("My ticket");
  };

  const star = (s) =>
    save({
      stars: stars.includes(s) ? stars.filter((x) => x !== s) : [s, ...stars],
    });

  const activeTickets = tickets.filter((t) => t.end > now);
  const expiredTickets = tickets.filter((t) => t.end <= now);
  const ticketById = new Map(tickets.map((t) => [t.id, t]));

  // Build History rows from real passenger-owned backend bookings
  // Fallback to verified tickets if offline and bookings list isn't populated yet
  const historyRows = (
    bookings.length
      ? bookings
      : tickets.map((t) => ({
          booking_id: t.id,
          state: "COMPLETED",
          payment_state: "CAPTURED",
          ticket_state: t.end > now ? "ISSUED" : "EXPIRED",
          order_ref: t.ref,
          ticket_id: t.id,
          booked: t.booked || t.issued,
          quote: {
            names: t.r,
            via_name: t.viaName || "",
            via: t.via || "",
            amount_paise: t.fare * 100,
            travel_class:
              ["SECOND_CLASS", "FIRST_CLASS", "AC_LOCAL"][t.cls] ||
              "SECOND_CLASS",
            journey_type: t.ret ? "RETURN" : "SINGLE",
            passenger_count: (t.a || 1) + (t.k || 0),
            children: t.k || 0,
          },
        }))
  ).filter((b) => {
    const meta = statusMeta(b, ticketById, now);
    if (historyFilter !== "all" && meta.key !== historyFilter) return false;
    const text = [
      ...(b.quote?.names || []),
      b.quote?.via_name || "",
      b.quote?.via || "",
      b.booking_id || "",
      b.order_ref || "",
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(query.trim().toLowerCase());
  });

  const receipt = ticket && (
    <Receipt t={ticket} {...{ stamp, desc, pair, now }} />
  );

  if (ended !== null) {
    return (
      <main className="paidPage farewell">
        <div className="brand">
          <img alt="" src="logo.svg" />
          Mumbway
        </div>
        <h1>
          {ended ? "Thanks for your feedback!" : "Thanks for riding with us!"}
        </h1>
        <p>You can close this tab now.</p>
        <button className="primary full" onClick={() => location.reload()}>
          Open Mumbway
        </button>
      </main>
    );
  }

  return (
    <>
      {railBooking!==null && <Rail store={railStore} initial={railBooking} line={/harbour/i.test(info.label)?3:/central/i.test(info.label)?2:1} close={()=>setRailBooking(null)}/>}
      {!modal && commuter.banner}
      {paid ? (
        <Success
          ticket={ticket}
          receipt={receipt}
          warn={warn}
          finish={() => exit()}
          track={track}
          wallet={() => {
            showPaid(false);
            nav(2);
          }}
        />
      ) : (
        <div className="appFrame">
          <header className="topHeader">
            <div className="wrap headerInner">
              <button className="brand" onClick={() => nav(0)}>
                <img alt="" src="logo.svg" />
                <span>Mumbway</span>
              </button>

              <nav className="primaryNav" aria-label="Primary">
                {tabs.map((s, i) => {
                  const I = symbols[i];
                  return (
                    <button
                      key={s}
                      className={page === i ? "active" : ""}
                      onClick={() => nav(i)}
                      aria-current={page === i ? "page" : undefined}
                    >
                      <I aria-hidden="true" />
                      <span>{tr(s)}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="headerRight">
                {!online && (
                  <span className="statusPill offline">
                    <WifiOff aria-hidden="true" /> Offline
                  </span>
                )}
                <button
                  className="mapBtn"
                  aria-label="Rail map"
                  onClick={() => open("Rail network")}
                >
                  <MapIcon aria-hidden="true" />
                  <span>Rail map</span>
                </button>
                <button
                  aria-label="Profile"
                  className="avatar"
                  onClick={() => open("Profile")}
                >
                  {(name || "G")[0].toUpperCase()}
                </button>
              </div>
            </div>
          </header>

          {page === 0 && (
            <section className="heroStrip" aria-label="Current route scenery">
              <Scenery
                station={scene}
                destination={r[1]}
                central={info.last !== 0}
              />
              <div className="heroOverlay">
                <div className="wrap heroContent">
                  <div className="heroGreet">
                    <span>{greetingText(now, name)}</span>
                    <h1>
                      {r[0]} <ArrowRight aria-hidden="true" /> {r[1]}
                    </h1>
                    <p>
                      {info.label} · {info.distance} km ·{" "}
                      {info.stops.length - 1} stops ·{" "}
                      {info.changes.length
                        ? `${info.changes.length} change${info.changes.length > 1 ? "s" : ""}`
                        : "Direct connection"}
                      {via ? ` · Via ${via}` : ""}
                    </p>
                  </div>
                </div>
              </div>
            </section>
          )}

          <main className={"wrap mainBody" + (page === 0 ? " homeMain" : "")}>
            {error && (
              <div className="banner err" role="alert">
                <AlertCircle aria-hidden="true" />
                <span>{error}</span>
                <button
                  className="iconBtn"
                  aria-label="Dismiss error"
                  onClick={() => fail("")}
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            )}

            {(!online || warn) && (
              <div className="banner warn" role="status">
                <WifiOff aria-hidden="true" />
                <span>
                  {warn
                    ? "Device storage unavailable. Changes may not persist offline."
                    : "You are offline · Saved tickets remain verifiable in My tickets."}
                </span>
              </div>
            )}

            {pending && (
              <button
                className="banner recovery"
                onClick={() => open("Payment pending")}
              >
                <RefreshCw aria-hidden="true" />
                <span>
                  <strong>
                    {pending.paymentState === "CAPTURED"
                      ? "Payment succeeded · Ticket issuance pending"
                      : "Pending payment found"}
                  </strong>
                  <small>
                    {pending.r.join(" → ")} · ₹{pending.fare} · Ref{" "}
                    {pending.ref || pending.id.slice(0, 8)}
                  </small>
                </span>
                <span className="recoveryCta">
                  Check payment status <ChevronRight aria-hidden="true" />
                </span>
              </button>
            )}

            {/* HOME */}
            {page === 0 && (
              <div className="homeGrid">
                <section className="plannerCard" aria-label="Journey planner">
                  <div className="row plannerTop">
                    <div>
                      <h2>{tr("Book unreserved demo ticket")}</h2>
                      <small>
                        No train selection required for suburban tickets
                      </small>
                    </div>
                    <button
                      className={"saveBtn" + (fav ? " active" : "")}
                      aria-label={fav ? "Remove saved route" : "Save route"}
                      aria-pressed={fav}
                      onClick={toggle}
                    >
                      <Bookmark
                        aria-hidden="true"
                        fill={fav ? "currentColor" : "none"}
                      />
                    </button>
                  </div>

                  <VoiceEntry open={()=>open("Book by voice")}/>
                  <button className="railEntry" onClick={()=>setRailBooking("")}><Ticket size={19}/>Book corridor seats · ₹35 each<ArrowRight size={18}/></button>
                  <div className="modes hackModes">
                    <Language refresh={language} />
                    {["Monthly", "Quarterly", "Platform"].map((x) => (
                      <button
                        key={x}
                        disabled={x !== "Platform" && !info.distance}
                        onClick={() => specialReview(x)}
                      >
                        {tr(x)}
                      </button>
                    ))}
                  </div>
                  <div className="booking">
                    <div className="strip endpoints">
                      {r.map((s, i) => (
                        <button key={i} onClick={() => open(i ? "To" : "From")}>
                          <span>
                            <small>{tr(i ? "To" : "From")}</small>
                            {s}
                          </span>
                        </button>
                      ))}
                      <button
                        className="flip"
                        aria-label="Swap stations"
                        onClick={swapStations}
                      >
                        <ArrowLeftRight aria-hidden="true" />
                      </button>
                    </div>

                    <div className="viaInlineBar">
                      <button
                        className={"viaPill" + (via ? " set" : "")}
                        onClick={() => open("Via")}
                      >
                        <Route aria-hidden="true" />
                        <span>
                          {via ? `Via ${via}` : "Optional Via station"}
                        </span>
                      </button>
                      {via && (
                        <button
                          className="iconBtn"
                          aria-label="Remove via station"
                          onClick={() => setVia("")}
                        >
                          <X aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="strip dates">
                      <div>
                        <CalendarDays aria-hidden="true" />
                        <span>
                          <small>{tr("Journey")}</small>
                          {ret ? "Return" : "Single"}
                        </span>
                      </div>
                      <button aria-pressed={ret} onClick={() => U(!ret)}>
                        <span>
                          <small>{tr("Return")}</small>
                          {tr(ret ? "Included" : "Add return")}
                        </span>
                        {ret ? (
                          <X aria-hidden="true" />
                        ) : (
                          <Plus aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    <button
                      className="strip seat"
                      onClick={() => open("Travel class")}
                    >
                      <span>
                        <small>{tr("Class")}</small>
                        {tr(classes[cls])}
                      </span>
                      {cls === 2 ? (
                        <Snowflake aria-hidden="true" />
                      ) : (
                        <Armchair aria-hidden="true" />
                      )}
                    </button>

                    <div className="strip passengers">
                      <button
                        onClick={() => {
                          F([a, k]);
                          open("Passengers");
                        }}
                      >
                        <span>
                          <small>{tr("Passengers")}</small>
                          {a + k} <ChevronDown aria-hidden="true" />
                        </span>
                      </button>
                      <button
                        disabled={a + k === 1}
                        aria-label="Remove passenger"
                        onClick={() => (k ? K(k - 1) : A(a - 1))}
                      >
                        <Minus aria-hidden="true" />
                      </button>
                      <button
                        disabled={a + k >= 6}
                        aria-label="Add adult"
                        onClick={() => A(a + 1)}
                      >
                        <Plus aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      className="strip route routeMini"
                      onClick={() => nav(1, "routes")}
                    >
                      <Route aria-hidden="true" />
                      <span>
                        <small>
                          {info.distance} km · {info.stops.length - 1} stops
                        </small>
                        Compare routes
                      </span>
                    </button>
                    <button
                      className="strip route trackNow"
                      onClick={() => track(r)}
                    >
                      <Radio aria-hidden="true" />
                      <span>
                        <small>{tr("Train status")}</small>Live tracking
                      </span>
                    </button>
                  </div>

                  <div className="row totalBar">
                    <button
                      aria-label={"Compare fares, estimated total ₹" + fare}
                      onClick={() => open("Fare estimate")}
                    >
                      <small>{tr("Estimated fare")}</small>
                      <strong>₹{fare}</strong>
                    </button>
                    <div className="fareMeta">
                      <span>
                        {a} adult{a > 1 ? "s" : ""}
                        {k ? ` · ${k} child${k === 1 ? "" : "ren"}` : ""}
                      </span>
                      <small>
                        {tr(classes[cls])} · {ret ? "Return" : "One way"}
                      </small>
                    </div>
                  </div>

                  <button
                    className="primary full"
                    disabled={!fare || !info.distance}
                    onClick={() => review()}
                  >
                    {pending
                      ? "Check pending payment"
                      : tr("Continue to payment") + " · ₹" + fare}
                    <ArrowRight aria-hidden="true" />
                  </button>

                  <div className="plannerLinks">
                    <button
                      className="text"
                      onClick={() =>
                        open(cls === 2 ? "Route details" : "Departures")
                      }
                    >
                      <Clock aria-hidden="true" />
                      {cls === 2 ? "View route details" : "View departures"}
                    </button>
                    <button
                      className="text"
                      onClick={() => open("Route details")}
                    >
                      <Route aria-hidden="true" />
                      Stops ({info.stops.length})
                    </button>
                    <button className="text" onClick={() => open("Timetable")}>
                      {tr("Timetable")}
                    </button>
                  </div>
                  <button
                    className="commuteLaunch"
                    onClick={() => open("Commute assistant")}
                  >
                    <Radio />
                    <span>
                      Commute assistant
                      <small>
                        {commuter.alarm
                          ? "GPS alarm · " + commuter.alarm.to
                          : commuter.last
                            ? "Reminder set · " + commuter.last.time + " IST"
                            : commuter.watch
                              ? "Watching " + commuter.watch.number
                              : "Crowds, platforms, alerts & reminders"}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                </section>

                <div className="homeSide">
                  <section className="card">
                    <div className="cardHead">
                      <h2>Quick actions</h2>
                    </div>
                    <div className="quickGrid">
                      {[
                        [
                          Ticket,
                          "Offline tickets",
                          `${activeTickets.length} active`,
                          () => nav(2),
                        ],
                        [
                          Radio,
                          "Live status",
                          "RailRadar & boards",
                          () => nav(1, "status"),
                        ],
                        [
                          MapIcon,
                          "Railway map",
                          "11 corridors",
                          () => nav(1, "map"),
                        ],
                        [
                          LocateFixed,
                          "Onboard GPS",
                          "Nearest station",
                          () => track(r),
                        ],
                        [
                          Sparkles,
                          "AI assistant",
                          "Route & fare help",
                          () => nav(4),
                        ],
                        pending
                          ? [
                              RefreshCw,
                              "Recovery",
                              "Pending order",
                              () => open("Payment pending"),
                            ]
                          : [
                              History,
                              "History",
                              "Receipts & repeat",
                              () => nav(3),
                            ],
                      ].map(([Icon, title, sub, fn]) => (
                        <button key={title} className="quickTile" onClick={fn}>
                          <span className="quickIcon">
                            <Icon aria-hidden="true" />
                          </span>
                          <strong>{title}</strong>
                          <small>{sub}</small>
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="card">
                    <div className="cardHead">
                      <h2>Upcoming trains</h2>
                      <button
                        className="text"
                        onClick={() => open("Departures")}
                      >
                        View all <ChevronRight aria-hidden="true" />
                      </button>
                    </div>
                    <div className="row subRoute">
                      {pair(r)}
                      <span className="metaBadge arch">Archived · IST</span>
                    </div>
                    {departures(3)}
                  </section>
                </div>

                <section className="homeSavedSpan">
                  <div className="sectionHead">
                    <h2>Saved journeys &amp; favourites</h2>
                    <button
                      className="text"
                      onClick={() => open("Saved journeys")}
                    >
                      Manage <ChevronRight aria-hidden="true" />
                    </button>
                  </div>
                  <div className="saved">
                    {saved.slice(0, 3).map((x) => {
                      const line = routeInfo(x);
                      return (
                        <button
                          className="artCard"
                          key={String(x)}
                          onClick={() => choose(x)}
                        >
                          <Landmark
                            kind={
                              x[1] === "Churchgate"
                                ? 0
                                : x.includes("Bandra")
                                  ? 1
                                  : 2
                            }
                          />
                          <span className={"line line" + (line.first % 3)}>
                            <i />
                            {line.label}
                          </span>
                          {pair(x)}
                          <small className="repeatHint">
                            One-tap repeat booking · {line.distance} km
                          </small>
                        </button>
                      );
                    })}
                    {!saved.length && (
                      <button className="text" onClick={toggle}>
                        <Plus aria-hidden="true" />
                        Save {r.join(" to ")}
                      </button>
                    )}
                  </div>
                  {stars.length > 0 && (
                    <div className="favStationsRow">
                      <span className="favLabel">
                        <Star
                          aria-hidden="true"
                          fill="#f59e0b"
                          color="#d97706"
                        />
                        Favourite stations:
                      </span>
                      {stars.slice(0, 8).map((s) => (
                        <button
                          key={s}
                          className="chip"
                          onClick={() => {
                            if (s !== r[0]) {
                              setScene(s);
                              R([r[0], s]);
                            }
                          }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* TRAINS */}
            {page === 1 && (
              <TrainsView
                r={r}
                via={via}
                pref={pref}
                cls={cls}
                a={a}
                k={k}
                ret={ret}
                now={now}
                online={online}
                time={time}
                date={date}
                rail={rail}
                setRail={H}
                openPicker={open}
                swap={swapStations}
                clearVia={() => setVia("")}
                setPref={setPref}
                onBookRoute={(selectedVia, selectedPref) => {
                  setVia(selectedVia || "");
                  setPref(selectedPref || "shortest");
                  review();
                }}
                onSelectStation={(name) => {
                  if (name !== r[0]) {
                    setScene(name);
                    R([r[0], name]);
                  }
                }}
                openLiveModal={track}
                initialSubTab={trainsSubTab}
              />
            )}

            {/* MY TICKETS */}
            {page === 2 && (
              <section className="pageSection narrow">
                <div className="pageHeader">
                  <div>
                    <h1>My tickets</h1>
                    <p>Offline-ready ES256 signed demo ticket vault.</p>
                  </div>
                  <span
                    className={"vaultBadge" + (ready && !warn ? " ok" : "")}
                  >
                    <ShieldCheck aria-hidden="true" />
                    {ready && !warn
                      ? "Offline vault ready"
                      : "Local ticket wallet"}
                  </span>
                </div>

                <Balance/>
                <RailWallet store={railStore} open={setRailBooking}/>
                <div className="card">
                  <div className="cardHead">
                    <h2>Active tickets</h2>
                    <span className="countPill">{activeTickets.length}</span>
                  </div>
                  {activeTickets.length > 0 ? (
                    <div className="ticketList">
                      {activeTickets.map((t) => (
                        <button
                          key={t.id}
                          className="ticketCard"
                          onClick={() => viewTicket(t)}
                        >
                          <div className="ticketCardTop">
                            <span className="metaBadge ok">
                              Signature verified
                            </span>
                            <strong>₹{t.fare}</strong>
                          </div>
                          <div className="ticketRoute">
                            {pair(t.r)}
                            {t.viaName && (
                              <span className="viaTag">Via {t.viaName}</span>
                            )}
                          </div>
                          <div className="ticketMetaRow">
                            <span>{desc(t)}</span>
                            <span>Valid until {stamp(t.end)}</span>
                          </div>
                          <div className="ticketDemoLine">
                            DEMO ONLY — NOT VALID FOR TRAVEL
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty">
                      <Ticket aria-hidden="true" />
                      <h2>No active tickets</h2>
                      <p>
                        Active demo passes appear here after payment succeeds.
                      </p>
                      <button className="primary sm" onClick={() => nav(0)}>
                        Plan a trip
                      </button>
                    </div>
                  )}
                </div>

                {expiredTickets.length > 0 && (
                  <div className="card" style={{ marginTop: 18 }}>
                    <div className="cardHead">
                      <h2>Expired tickets</h2>
                      <span className="countPill muted">
                        {expiredTickets.length}
                      </span>
                    </div>
                    <div className="ticketList">
                      {expiredTickets.map((t) => (
                        <button
                          key={t.id}
                          className="ticketCard expired"
                          onClick={() => viewTicket(t)}
                        >
                          <div className="ticketCardTop">
                            <span className="metaBadge muted">Expired</span>
                            <strong>₹{t.fare}</strong>
                          </div>
                          <div className="ticketRoute">
                            {pair(t.r)}
                            {t.viaName && (
                              <span className="viaTag">Via {t.viaName}</span>
                            )}
                          </div>
                          <div className="ticketMetaRow">
                            <span>{desc(t)}</span>
                            <span>Issued {stamp(t.issued)}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* HISTORY */}
            {page === 3 && (
              <section className="pageSection narrow">
                <div className="pageHeader">
                  <div>
                    <h1>History</h1>
                    <p>
                      Your bookings, pending transactions and digital receipts.
                    </p>
                  </div>
                  <button
                    className="secondary sm"
                    disabled={!online}
                    onClick={() => {
                      fetchBookings(1)
                        .then((rows) => {
                          const d = { ...db, bookings: rows };
                          D(d);
                          set(storageKey, d).catch(() => {});
                        })
                        .catch((e) => fail(e.message));
                    }}
                  >
                    <RefreshCw aria-hidden="true" /> Refresh
                  </button>
                </div>

                <div className="card">
                  <div className="historyControls">
                    {searchBox("Search station, Via, or booking ID")}
                    <div
                      className="chipRow"
                      role="group"
                      aria-label="Filter history"
                    >
                      {[
                        ["all", "All"],
                        ["completed", "Completed"],
                        ["pending", "Pending"],
                        ["failed", "Failed / Cancelled"],
                        ["expired", "Expired"],
                      ].map(([id, label]) => (
                        <button
                          key={id}
                          className={
                            "chip" + (historyFilter === id ? " active" : "")
                          }
                          aria-pressed={historyFilter === id}
                          onClick={() => setHistoryFilter(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {historyRows.length > 0 ? (
                    <div className="historyList">
                      {historyRows.map((b) => {
                        const meta = statusMeta(b, ticketById, now);
                        const linkedTicket = ticketById.get(
                          b.ticket_id || b.booking_id,
                        );
                        const namesPair = b.quote?.names ||
                          linkedTicket?.r || ["Unknown", "Unknown"];
                        const viaLabel =
                          b.quote?.via_name || linkedTicket?.viaName || "";
                        const fareInr = b.quote?.amount_paise
                          ? Math.round(b.quote.amount_paise / 100)
                          : linkedTicket?.fare || 0;
                        const isPending = meta.key === "pending";
                        return (
                          <div key={b.booking_id} className="historyRow">
                            <div className="historyMain">
                              <div className="row">
                                <div className="historyTitle">
                                  {b.quote?.product &&
                                    b.quote.product !== "Journey" && (
                                      <small>{tr(b.quote.product)} · </small>
                                    )}
                                  {pair(namesPair)}
                                  {viaLabel && (
                                    <span className="viaTag">
                                      Via {viaLabel}
                                    </span>
                                  )}
                                </div>
                                <strong>₹{fareInr}</strong>
                              </div>
                              <div className="historyMeta">
                                <span className={"metaBadge " + meta.tone}>
                                  {meta.label}
                                </span>
                                <span>
                                  {b.booked ? stamp(b.booked) : "Recorded"}
                                </span>
                                <span className="monoId">
                                  {b.order_ref || b.booking_id.slice(0, 10)}
                                </span>
                              </div>
                            </div>
                            <div className="historyActions">
                              {linkedTicket && (
                                <button
                                  className="secondary sm"
                                  onClick={() => viewTicket(linkedTicket)}
                                >
                                  <Ticket aria-hidden="true" /> Receipt
                                </button>
                              )}
                              {isPending && (
                                <button
                                  className="primary sm"
                                  disabled={!online || checkingPending}
                                  onClick={() =>
                                    resumePendingOrder({
                                      id: b.booking_id,
                                      bookingId: b.booking_id,
                                      ref: b.order_ref,
                                      r: namesPair,
                                      via: viaLabel,
                                      fare: fareInr,
                                      cls: [
                                        "SECOND_CLASS",
                                        "FIRST_CLASS",
                                        "AC_LOCAL",
                                      ].indexOf(b.quote?.travel_class),
                                      ret: b.quote?.journey_type === "RETURN",
                                      a:
                                        (b.quote?.passenger_count || 1) -
                                        (b.quote?.children || 0),
                                      k: b.quote?.children || 0,
                                    })
                                  }
                                >
                                  Check status
                                </button>
                              )}
                              <button
                                className="text sm"
                                onClick={() =>
                                  choose(namesPair, {
                                    product: b.quote?.product,
                                    viaName: viaLabel,
                                    cls: Math.max(
                                      0,
                                      [
                                        "SECOND_CLASS",
                                        "FIRST_CLASS",
                                        "AC_LOCAL",
                                      ].indexOf(b.quote?.travel_class),
                                    ),
                                    ret: b.quote?.journey_type === "RETURN",
                                    a:
                                      (b.quote?.passenger_count || 1) -
                                      (b.quote?.children || 0),
                                    k: b.quote?.children || 0,
                                  })
                                }
                              >
                                <RotateCcw aria-hidden="true" /> Repeat
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty">
                      <History aria-hidden="true" />
                      <h2>
                        {query ? "No matching records" : "No bookings yet"}
                      </h2>
                      <p>Only your own backend booking records appear here.</p>
                      <button className="primary sm" onClick={() => nav(0)}>
                        Plan a trip
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* HELP */}
            {page === 4 && (
              <section className="pageSection narrow">
                <div className="pageHeader">
                  <div>
                    <h1>Help &amp; assistant</h1>
                    <p>AI route guidance, FAQs and account shortcuts.</p>
                  </div>
                </div>

                <Guide r={r} via={via} preference={pref} />

                <div className="card" style={{ marginTop: 18 }}>
                  <h2>Frequently asked questions</h2>
                  {[
                    [
                      "Booking a journey & Via tickets",
                      "Select your source, destination and optional Via station. The server computes the exact route graph distance and calculates the demo fare before generating a five-minute quote. No train selection is required for unreserved demo tickets.",
                    ],
                    [
                      "Payment pending or issuance delayed",
                      "If payment succeeds but ticket issuance is still pending, open the recovery banner or History tab and tap Check payment status. Mumbway checks the original order idempotently without charging again.",
                    ],
                    [
                      "Using signed tickets offline",
                      "Open My tickets once online on this browser. The service worker caches the app shell and IndexedDB saves your ES256 public verification key and signed tickets. Clearing site data removes local guest wallets.",
                    ],
                    [
                      "Data freshness & RailRadar limits",
                      "Live status calls use RailRadar with a shared cache and quota budget. When unavailable, Mumbway clearly labels responses as Sample, Archived, Cached, Outdated, or Estimated. Always verify real train timings independently.",
                    ],
                    [
                      "About Mumbway Demo",
                      "All fares, simulated UPI/card payments and QR tickets are for demonstration only. Every ticket displays DEMO ONLY — NOT VALID FOR TRAVEL.",
                    ],
                  ].map(([q, s]) => (
                    <details key={q}>
                      <summary>{q}</summary>
                      <p>{s}</p>
                    </details>
                  ))}
                  <div className="helpLinksRow">
                    <button
                      className="secondary sm"
                      onClick={() => open("Saved journeys")}
                    >
                      <Bookmark aria-hidden="true" /> Manage saved routes
                    </button>
                    <button
                      className="secondary sm"
                      onClick={() => open("Profile")}
                    >
                      Account settings
                    </button>
                    <a
                      className="text"
                      href="https://railmadad.indianrailways.gov.in/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Official RailMadad <ArrowUpRight aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </section>
            )}
          </main>

          <footer className="wrap appFooter">
            <span>
              Mumbway · Demo fares &amp; schedules · {ref.source} · DEMO ONLY —
              NOT VALID FOR TRAVEL
            </span>
            <button className="text" onClick={() => exit()}>
              Exit app
            </button>
          </footer>
        </div>
      )}

      {modal && (
        <Modal key={modal} title={modal} close={close}>
          {commuter.banner}
          {modal==="Book by voice" && <VoiceBooking review={request=>{
            R(request.r);setVia("");setPref("shortest");C(request.cls);U(request.ret);
            A(request.a);K(request.k);review();
          }}/>}
          {modal === "Commute assistant" && (
            <Commute c={commuter} r={r} now={now} info={info} via={via} />
          )}
          {modal === "Timetable" && (
            <>
              {pair(r)}
              {via && <p>Showing direct trains stopping via {via}</p>}
              <Board r={r} via={via} now={now} track={track} ac={cls === 2} />
            </>
          )}
          {modal === "Payment" && ref.gps_radius > 0 && (
            <p>
              GPS check required within {ref.gps_radius} m of {r[0]}.
              Coordinates are discarded after checking.
            </p>
          )}
          {["From", "To", "Via"].includes(modal) && (
            <>
              {searchBox(
                modal === "Via"
                  ? "Choose an optional Via station"
                  : tr("Find a station"),
              )}
              <div className="pickerActions">
                <Voice onText={Q} />
                {modal === "Via" && via && (
                  <button
                    className="secondary sm"
                    onClick={() => {
                      setVia("");
                      close();
                    }}
                  >
                    Clear Via
                  </button>
                )}
              </div>
              <p className="mutedText">
                Star stations to keep them at the top.
              </p>
              <div className="stationList">
                {options.map((s) => (
                  <div className="row stop" key={s}>
                    <button
                      onClick={() => {
                        if (modal === "Via") {
                          setVia(s);
                        } else {
                          setScene(s);
                          R(modal === "From" ? [s, r[1]] : [r[0], s]);
                          if (via === s) setVia("");
                        }
                        close();
                      }}
                    >
                      <MapPin aria-hidden="true" />
                      <span>
                        {s}
                        <small>{byName[s]}</small>
                      </span>
                    </button>
                    <button
                      aria-label={"Favourite " + s}
                      aria-pressed={stars.includes(s)}
                      onClick={() => star(s)}
                    >
                      <Star
                        aria-hidden="true"
                        fill={stars.includes(s) ? "#f59e0b" : "none"}
                        color={stars.includes(s) ? "#d97706" : "#64748b"}
                      />
                    </button>
                  </div>
                ))}
              </div>
              {!options.length && (
                <p className="mutedText">Try another station on the network.</p>
              )}
            </>
          )}

          {modal === "Live tracking" && (
            <Tracker route={tracked} {...{ now, online, time, date }} />
          )}

          {modal === "Route details" && (
            <>
              {pair(r)}
              {via && (
                <div className="viaBadge">
                  <Route aria-hidden="true" /> Via {via}
                </div>
              )}
              <p>
                {info.duration} minutes · {info.distance} km · {ref.source}
              </p>
              {window.speechSynthesis && (
                <button
                  className="text"
                  onClick={() =>
                    speechSynthesis.speak(
                      new SpeechSynthesisUtterance(info.stops.join(", ")),
                    )
                  }
                >
                  Read stops aloud
                </button>
              )}
              {stopsDetail}
              <button
                className="primary full"
                onClick={() => {
                  close();
                  nav(1, "routes");
                }}
              >
                Compare alternative routes
              </button>
            </>
          )}

          {modal === "Travel class" && (
            <div className="travelOptions">
              {classes.map((label, i) => (
                <button
                  key={label}
                  className="travelOption"
                  aria-pressed={cls === i}
                  onClick={() => {
                    C(i);
                    L(0);
                    close();
                  }}
                >
                  <span className="seatIcon">
                    {i === 2 ? (
                      <Snowflake aria-hidden="true" />
                    ) : (
                      <Armchair aria-hidden="true" />
                    )}
                  </span>
                  <span className="seatName">
                    {tr(label)}
                    {i === 2 && (
                      <small>Historical estimate · Untimed ticket</small>
                    )}
                  </span>
                  <strong>
                    ₹{fareForDistance(info.distance, i, a, k, ret)}
                  </strong>
                  <span className="seatMark">
                    {cls === i && <Check aria-hidden="true" />}
                  </span>
                </button>
              ))}
              <details>
                <summary>AC fare chart · May 2022</summary>
                <p>
                  Historical single fare estimates without CIDCO surcharge.
                  Beyond 120 km, demo fare uses first class + ₹10.
                </p>
                {ref.ac_chart?.map(([km, v], i, rows) => (
                  <div className="schedule" key={km}>
                    <span>
                      {i ? rows[i - 1][0] + 1 : 1}–{km} km
                    </span>
                    <b>₹{v}</b>
                  </div>
                ))}
              </details>
              <p>
                Estimated total for {a + k}{" "}
                {a + k === 1 ? "passenger" : "passengers"} ·{" "}
                {ret ? "Return" : "One way"}
                {via ? ` · Via ${via}` : ""}
              </p>
            </div>
          )}

          {modal === "Passengers" && (
            <>
              {draft.map((n, i) => {
                const label = i ? "child" : "adult";
                const adjust = (d) =>
                  F(draft.map((x, j) => (i === j ? x + d : x)));
                return (
                  <div className="row count" key={i}>
                    <b>{i ? "Children" : "Adults"}</b>
                    <button
                      aria-label={"Remove " + label}
                      disabled={n === (i ? 0 : 1)}
                      onClick={() => adjust(-1)}
                    >
                      <Minus aria-hidden="true" />
                    </button>
                    <span>{n}</span>
                    <button
                      aria-label={"Add " + label}
                      disabled={draft[0] + draft[1] >= 6}
                      onClick={() => adjust(1)}
                    >
                      <Plus aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
              <p>
                Up to six travellers. The same demo fare applies to each
                passenger.
              </p>
              <button
                className="primary full"
                onClick={() => {
                  A(draft[0]);
                  K(draft[1]);
                  close();
                }}
              >
                Apply passengers
              </button>
            </>
          )}

          {modal === "Departures" && (
            <>
              {pair(r)}
              <p>{desc({ cls, a, k, ret })}</p>
              <p className="banner info">
                {cls === 2
                  ? "AC Local · Untimed demo ticket."
                  : "Sample departures in IST. Select a time to review your trip."}
              </p>
              <button className="text trackLink" onClick={() => track(r)}>
                <Radio aria-hidden="true" />
                Live tracking by train number
              </button>
              {departures(6)}
              {stopsDetail}
            </>
          )}

          {modal === "Fare estimate" && (
            <>
              {pair(r)}
              {via && (
                <div className="viaBadge">
                  <Route aria-hidden="true" /> Via {via}
                </div>
              )}
              <p>
                Estimated fares for {a + k} · {ret ? "Return" : "One way"} ·{" "}
                {info.distance} km
              </p>
              {classes.map((s, i) => (
                <button
                  className="entry"
                  key={s}
                  onClick={() => {
                    C(i);
                    review();
                  }}
                >
                  <span>{tr(s)}</span>
                  <b style={{ marginLeft: "auto" }}>
                    ₹{fareForDistance(info.distance, i, a, k, ret)}
                  </b>
                  <ChevronRight aria-hidden="true" />
                </button>
              ))}
            </>
          )}

          {modal === "Payment" && (
            <Payment
              trip={trip}
              summary={summary}
              online={online}
              submit={book}
            />
          )}

          {modal === "UPI request" && pending && (
            <UpiRequest
              order={pending}
              online={online}
              decide={(choice) => {
                if (paying.current) return;
                paying.current = true;
                M("Confirming UPI");
                issue(pending, choice);
              }}
            />
          )}

          {modal === "Payment stopped" && (
            <>
              <h3>{error || "Payment stopped"}</h3>
              <p>No money moved and no ticket was issued.</p>
              <button
                className="primary full"
                onClick={() => {
                  fail("");
                  nav(0);
                }}
              >
                Return to planner
              </button>
            </>
          )}

          {modal === "Confirming UPI" && (
            <div className="payWait" role="status">
              <div className="spinner" />
              Checking demo payment…
            </div>
          )}

          {modal === "Processing payment" && pending && (
            <Processing order={pending} finish={issue} />
          )}

          {modal === "Before you go" && (
            <Rating done={finish} signOut={signOut} />
          )}

          {modal === "Payment pending" && pending && (
            <>
              {summary(pending)}
              <p className="mutedText">
                {pending.ref || pending.id} ·{" "}
                {pending.paymentState === "CAPTURED"
                  ? "Payment succeeded. Ticket issuance is pending — check status without charging again."
                  : "Check this transaction before starting a new booking."}
              </p>
              <button
                className="primary full"
                disabled={!online || checkingPending}
                onClick={() => {
                  if (pending.ref) resumePendingOrder(pending);
                  else open("Processing payment");
                }}
              >
                {!online
                  ? "Reconnect to check"
                  : checkingPending
                    ? "Checking status…"
                    : "Check demo payment status"}
              </button>
            </>
          )}

          {modal === "My ticket" && ticket && (
            <>
              {receipt}
              {ticket.end > now && (
                <button
                  className="text"
                  disabled={!online}
                  onClick={async () => {
                    if (
                      !confirm(
                        "Refund ₹" +
                          ticket.fare +
                          " and invalidate this demo ticket?",
                      )
                    )
                      return;
                    try {
                      await api("/bookings/" + ticket.id + "/refund", {});
                      const d = {
                        ...db,
                        tickets: tickets.filter((t) => t.id !== ticket.id),
                        bookings: bookings.map((b) =>
                          b.booking_id === ticket.id
                            ? {
                                ...b,
                                state: "REFUNDED",
                                payment_state: "REFUNDED",
                                ticket_state: "REFUNDED",
                              }
                            : b,
                        ),
                      };
                      D(d);
                      T(null);
                      close();
                      await set(storageKey, d);
                      alert("Demo refund completed · ₹" + ticket.fare);
                    } catch (e) {
                      alert(e.message);
                    }
                  }}
                >
                  {tr("Demo refund")} · ₹{ticket.fare}
                </button>
              )}
              <div className="passTools" style={{ marginTop: 12 }}>
                <button onClick={() => window.print()}>
                  <Printer aria-hidden="true" /> Print / PDF
                </button>
                <button
                  disabled={ticket.product === "Platform"}
                  onClick={() => track(ticket.r)}
                >
                  <Radio aria-hidden="true" /> Live tracking
                </button>
              </div>
              <details>
                <summary>Payment receipt</summary>
                <p>
                  Simulated success · ₹{ticket.fare}
                  <br />
                  Payment reference {ticket.ref}
                  <br />
                  Booked {stamp(ticket.booked || ticket.issued)}
                  <br />
                  Issued {stamp(ticket.issued)}
                </p>
              </details>
              <button
                className="primary full"
                onClick={() => choose(ticket.r, ticket)}
              >
                Repeat trip
              </button>
              <button className="text center" onClick={() => exit()}>
                Finish &amp; exit
              </button>
            </>
          )}

          {modal === "Saved journeys" && (
            <>
              {saved.map((x) => (
                <div className="row stop" key={String(x)}>
                  <button onClick={() => choose(x)}>{pair(x)}</button>
                  <button
                    aria-label={"Remove " + x.join(" to ")}
                    onClick={() =>
                      save({ saved: saved.filter((s) => s !== x) })
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              ))}
              {!fav && (
                <button className="primary full" onClick={toggle}>
                  Save {r.join(" to ")}
                </button>
              )}
              {!saved.length && <p>Save a route to find it here.</p>}
            </>
          )}

          {modal === "Rail network" && (
            <>
              <div className="lineTabs" role="tablist">
                {names.map((l, i) => (
                  <button
                    key={l}
                    role="tab"
                    aria-selected={rail === i}
                    className={rail === i ? "active" : ""}
                    onClick={() => H(i)}
                  >
                    {l.replaceAll("_", " ")}
                  </button>
                ))}
              </div>
              <RailMap rail={rail} routeStops={info.stops} height={265} />
              <p>Choose a destination from {r[0]}.</p>
              <ol>
                {lines[rail].map((s) => (
                  <li key={s}>
                    <button
                      disabled={r[0] === s}
                      onClick={() => choose([r[0], s])}
                    >
                      {s}
                    </button>
                    {lines.filter((l) => l.includes(s)).length > 1 && (
                      <small>Shared station</small>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}

          {modal === "Profile" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const nextName = e.target.person.value.trim();
                if (nextName) {
                  save({ name: nextName });
                  close();
                }
              }}
            >
              <p className="mutedText">
                {config.supabase
                  ? `Signed in via Supabase${user.email ? " · " + user.email : ""}`
                  : "Development Demo Mode · Signing out removes access to this local guest wallet."}
              </p>
              <label className="inputLabel" htmlFor="person">
                Display name
                <input
                  className="inputControl"
                  id="person"
                  name="person"
                  required
                  pattern=".*\S.*"
                  defaultValue={name}
                  maxLength={24}
                />
              </label>
              <button className="primary full" style={{ marginTop: 14 }}>
                Save changes
              </button>
              <div className="profileQuickLinks">
                <button
                  type="button"
                  className="secondary full"
                  onClick={() => open("Saved journeys")}
                >
                  <Bookmark aria-hidden="true" /> Saved journeys ({saved.length}
                  )
                </button>
                <button
                  type="button"
                  className="secondary full"
                  onClick={() => exit(true)}
                >
                  Sign out
                </button>
              </div>
              <button
                type="button"
                className="text center"
                onClick={() => exit()}
              >
                Exit app
              </button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(
  <Login>{(user, leave) => <App user={user} leave={leave} />}</Login>,
);
