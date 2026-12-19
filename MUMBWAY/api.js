import { get, set, del } from "idb-keyval";
import { setup, byName, byCode, ref } from "./transit";

let auth, keys;
export let config = {};
export const getAuth = () => auth;
export const storage = () => "mw-server:" + auth.id;

export async function api(path, body, key, method = body ? "POST" : "GET") {
  const headers = { "Content-Type": "application/json" };
  if (auth?.token) headers.Authorization = "Bearer " + auth.token;
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch("/api/v1" + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok)
    throw Object.assign(
      new Error(
        typeof data.detail === "string"
          ? data.detail
          : "Request failed (" + response.status + ")",
      ),
      { status: response.status },
    );
  return data;
}

const bytes = (x) =>
  Uint8Array.from(atob(x.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
const decode = (x) => JSON.parse(new TextDecoder().decode(bytes(x)));

export async function verify(t) {
  if (!keys?.length || !t?.signed) throw Error("Missing verification key");
  const [h, p, s, ...extra] = t.signed.split("."),
    head = decode(h),
    body = decode(p);
  const jwk = keys.find((x) => x.kid === head.kid);
  if (
    extra.length ||
    !jwk ||
    head.alg !== "ES256" ||
    body.iss !== "mumbway-demo" ||
    !body.demo_only ||
    body.sub !== auth.id ||
    body.id !== t.id ||
    t.state !== "ISSUED" ||
    body.r?.length !== 2 ||
    !Number.isInteger(body.exp) ||
    !Number.isInteger(body.nbf) ||
    body.nbf * 1000 > Date.now() + 30000 ||
    body.exp <= body.nbf ||
    !Number.isInteger(body.fare)
  )
    throw Error("Invalid ticket");
  const pub = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  if (
    !(await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pub,
      bytes(s),
      new TextEncoder().encode(h + "." + p),
    ))
  )
    throw Error("Invalid signature");
  const viaCode = body.via || "";
  const resolvedVia = viaCode
    ? byCode[
        (body.rule?.startsWith("demo-v1-") && ref?.legacy?.[viaCode]) || viaCode
      ] ||
      body.via_name ||
      viaCode
    : "";
  return {
    ...body,
    r:
      body.codes?.map(
        (x, i) =>
          byCode[
            (body.rule?.startsWith("demo-v1-") && ref?.legacy?.[x]) || x
          ] || body.r[i],
      ) || body.r,
    via: viaCode,
    viaName: resolvedVia,
    signed: t.signed,
    state: t.state,
    issued: body.iat * 1000,
    end: body.exp * 1000,
  };
}

export async function verified(rows = []) {
  const result = await Promise.allSettled(rows.map(verify));
  return result.filter((x) => x.status === "fulfilled").map((x) => x.value);
}

export async function forget() {
  if (auth) await del(storage());
  await del("mw-auth");
  auth = null;
}

export async function loadConfig() {
  try {
    config = await api("/config");
    await set("mw-config", config);
    return { config, online: true };
  } catch {
    config = (await get("mw-config")) || {};
    return { config, online: false };
  }
}

export async function recoverPassword(email) {
  if (!config?.supabase || !config?.publishable) {
    throw Error("Password recovery requires Supabase authentication.");
  }
  const res = await fetch(config.supabase + "/auth/v1/recover", {
    method: "POST",
    headers: {
      apikey: config.publishable,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) {
    let d = {};
    try {
      d = await res.json();
    } catch {}
    throw Error(
      d.msg || d.error_description || "Could not send recovery email.",
    );
  }
  return true;
}

export async function start(credentials, options = {}) {
  auth = await get("mw-auth");
  const { online } = await loadConfig();
  if (!online) {
    if (!auth || !config) throw Error("Connect to the server for first use.");
    const cachedRef = await get("mw-ref");
    if (cachedRef) setup(cachedRef);
    keys = (await get("mw-keys")) || [];
    return auth;
  }
  if (auth && auth.project !== config.supabase) {
    await forget();
  }
  // If user is explicitly signing in / signing up with Supabase credentials
  if (config.supabase && (credentials || auth?.refresh)) {
    if (!credentials && auth && auth.expires >= Date.now() + 60000) {
      // Valid existing Supabase session
    } else {
      const { signup, email, password } = credentials || {};
      const path = signup
        ? "signup"
        : "token?grant_type=" + (credentials ? "password" : "refresh_token");
      const res = await fetch(config.supabase + "/auth/v1/" + path, {
        method: "POST",
        headers: {
          apikey: config.publishable,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          credentials ? { email, password } : { refresh_token: auth.refresh },
        ),
      });
      const d = await res.json();
      if (!d.access_token) {
        if (!credentials) await forget();
        throw Error(
          d.msg ||
            d.error_description ||
            "Check your email to confirm, then sign in.",
        );
      }
      auth = {
        id: d.user.id,
        email: d.user.email,
        token: d.access_token,
        refresh: d.refresh_token,
        expires: d.expires_at * 1000,
        mode: "supabase",
      };
    }
  } else if (!auth) {
    // Do NOT silently bypass authentication on first visit.
    // Only create a guest demo session when explicitly requested.
    if (options.guest && !config.supabase && config.demo) {
      auth = await api("/auth/guest", {});
      auth.mode = "demo";
    } else {
      return null;
    }
  }

  auth.project = config.supabase;
  await set("mw-auth", auth);
  try {
    const profile = await api("/auth/session", {});
    auth.name = profile.name;
    const data = await api("/sync/bootstrap");
    keys = data.keys;
    setup(data.reference);
    await set("mw-ref", ref);
    await set("mw-keys", keys);
    const local = (await get(storage())) || {};
    const saved = data.saved
      .map((x) => [byCode[x.source], byCode[x.destination]])
      .filter((x) => x.every(Boolean));
    const stars = data.stars.map((x) => byCode[x.source]).filter(Boolean);
    let bookings = local.bookings || [];
    try {
      bookings = await api("/bookings?page=1");
    } catch {}
    await set(storage(), {
      ...local,
      name: auth.name,
      saved,
      stars,
      tickets: data.tickets,
      bookings,
      cursor: data.cursor,
    });
    return auth;
  } catch (e) {
    if (e.status === 401) await forget();
    throw e;
  }
}

export async function fetchBookings(page = 1) {
  return api("/bookings?page=" + page);
}

export async function sync(db) {
  const data = await api(
    "/sync/changes?cursor=" + encodeURIComponent(db.cursor || ""),
  );
  if (data.version !== ref.version) {
    location.reload();
    return db;
  }
  keys = data.keys;
  await set("mw-keys", keys);
  const rows = new Map((db.tickets || []).map((x) => [x.id, x]));
  for (const x of data.tickets) rows.set(x.id, x);
  let bookings = db.bookings || [];
  try {
    bookings = await api("/bookings?page=1");
  } catch {}
  return {
    ...db,
    cursor: data.cursor,
    bookings,
    tickets: (await verified([...rows.values()])).sort(
      (a, b) => b.issued - a.issued,
    ),
  };
}

export function remember(part, db) {
  const ops = [];
  if (part.name) ops.push(api("/users/me", { name: part.name }, null, "PATCH"));
  for (const [field, path] of [
    ["saved", "/saved-routes"],
    ["stars", "/favourites"],
  ]) {
    if (!part[field]) continue;
    const mapping = (rows) =>
      new Map(
        rows.map((x) => {
          let [source, destination = ""] = [x]
            .flat()
            .map((n) => byName[n] || n);
          return [source + "-" + destination, { source, destination }];
        }),
      );
    const old = mapping(db[field] || []),
      next = mapping(part[field]);
    for (const [k, v] of next) if (!old.has(k)) ops.push(api(path, v));
    for (const k of old.keys())
      if (!next.has(k)) ops.push(api(path + "/" + k, null, null, "DELETE"));
  }
  return Promise.all(ops);
}

export async function checkout(t, checkpoint, decision) {
  const b = await api("/bookings", { quote_id: t.quote }, t.id);
  const p = await api(
    "/payments/orders",
    { booking_id: b.booking_id, method: t.method, demo_card: t.demo_card },
    t.id,
  );
  const pending = {
    ...t,
    bookingId: b.booking_id,
    ref: p.order_ref,
    expires: p.expires_at,
  };
  await checkpoint(pending);
  const endpoint = "/payments/orders/" + p.order_ref + "/confirm";
  if (p.method === "UPI") {
    if (decision && t.ref === p.order_ref) await api(endpoint, decision);
  } else await api(endpoint, {});
  const verifiedPay = await api("/payments/verify", { order_ref: p.order_ref });
  if (verifiedPay.awaiting_approval) return { approval: pending };
  if (
    ["FAILED", "EXPIRED", "CANCELLED", "REFUNDED"].includes(verifiedPay.status)
  ) {
    const message = {
      FAILED: "Demo payment declined",
      REFUNDED: "Already refunded",
      EXPIRED: "UPI request expired",
      CANCELLED: "Payment cancelled",
    }[verifiedPay.status];
    throw Object.assign(Error(message), { terminal: true });
  }
  if (verifiedPay.status === "CAPTURED") {
    pending.paymentState = "CAPTURED";
    await checkpoint(pending);
  }
  for (let i = 0; i < 16; i++) {
    const status = await api("/bookings/" + b.booking_id + "/status");
    if (status.payment_state === "FAILED")
      throw Object.assign(Error("Demo payment declined."), { terminal: true });
    if (status.ticket_id) {
      return verify(await api("/tickets/" + status.ticket_id));
    }
    await new Promise((resolve) => setTimeout(resolve, 550));
  }
  throw Object.assign(
    Error(
      verifiedPay.status === "CAPTURED"
        ? "Payment succeeded. Ticket issuance is pending — tap Check payment status to resume."
        : "Still processing. Check the same order again.",
    ),
    { pendingIssuance: verifiedPay.status === "CAPTURED" },
  );
}

export async function checkOrderStatus(order) {
  const verifiedPay = await api("/payments/verify", { order_ref: order.ref });
  if (verifiedPay.awaiting_approval) return { approval: order };
  if (
    ["FAILED", "EXPIRED", "CANCELLED", "REFUNDED"].includes(verifiedPay.status)
  ) {
    const message = {
      FAILED: "Demo payment declined",
      REFUNDED: "Already refunded",
      EXPIRED: "UPI request expired",
      CANCELLED: "Payment cancelled",
    }[verifiedPay.status];
    throw Object.assign(Error(message), { terminal: true });
  }
  if (order.bookingId) {
    const status = await api("/bookings/" + order.bookingId + "/status");
    if (status.ticket_id) {
      return verify(await api("/tickets/" + status.ticket_id));
    }
  }
  return { stillPending: true, status: verifiedPay.status };
}
