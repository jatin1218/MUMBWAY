import Balance from "./Balance";
import { tr } from "./Essential";
import React, { useEffect, useState } from "react";
import {
  Star,
  CheckCircle,
  Printer,
  Smartphone,
  CreditCard,
  Radio,
  TrainFront,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Route,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { routeInfo } from "./transit";

export function Payment({ trip, summary, online, submit }) {
  const [card, pick] = useState("4242");
  const [balance, setBalance] = useState(0);
  const [method, select] = useState("UPI");
  return (
    <div className="checkoutBox">
      {summary(trip)}
      <h3 className="subHeading">{tr("Payment method")}</h3>
      <div className="payMethods" role="group" aria-label="Payment method">
        {[
          ["Wallet", "Demo balance", CreditCard],
          ["UPI", "Instant demo UPI", Smartphone],
          ["Card", "Demo card •••• " + card, CreditCard],
        ].map(([label, desc, Icon]) => (
          <button
            type="button"
            key={label}
            aria-pressed={method === label}
            onClick={() => select(label)}
          >
            <Icon aria-hidden="true" />
            <span>
              <strong>{label}</strong>
              <small>{desc}</small>
            </span>
          </button>
        ))}
      </div>
      {method === "Wallet" && (
        <>
          <Balance compact onBalance={setBalance} />
          {balance < trip.fare * 100 && (
            <p>Add ₹{trip.fare - balance / 100} to pay with wallet.</p>
          )}
        </>
      )}
      {method === "Card" && (
        <div className="cardMock">
          <CreditCard aria-hidden="true" />
          <div>
            <label>
              {tr("Change card")}
              <select
                className="cardPicker"
                value={card}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="4242">Visa •••• 4242</option>
                <option value="5555">Mastercard •••• 5555</option>
                <option value="6789">RuPay •••• 6789</option>
              </select>
            </label>
            <small>Simulated checkout. No card details needed.</small>
          </div>
        </div>
      )}
      <p className="demoNote">
        <ShieldCheck aria-hidden="true" />
        <span>
          {method === "Wallet"
            ? "Deduct demo credits once. Refunds return to this wallet."
            : method === "UPI"
              ? "Review and approve a simulated UPI request on the next screen. No money will move."
              : "Simulated card payment only. No real money will be charged. Your QR appears in My Tickets."}
        </span>
      </p>
      <button
        className="primary full"
        disabled={!online || (method === "Wallet" && balance < trip.fare * 100)}
        onClick={() => submit(method, method === "Card" ? card : undefined)}
      >
        {online
          ? tr("Pay") +
            " ₹" +
            trip.fare +
            (tr("Pay") === "Pay" ? " with " : " · ") +
            tr(method)
          : "Reconnect to pay"}
        <ArrowRight aria-hidden="true" />
      </button>
    </div>
  );
}

export function Processing({ order, finish }) {
  useEffect(() => {
    const timer = setTimeout(() => finish(order), 1200);
    return () => clearTimeout(timer);
  }, [order.id]);
  return (
    <div className="payWait" role="status">
      <div className="spinner" />
      <h3>
        {order.method === "UPI" ? "Checking" : "Processing"} ₹{order.fare}
      </h3>
      <small>
        {order.method === "UPI"
          ? "Opening your simulated UPI request…"
          : "Simulating your card payment…"}
      </small>
    </div>
  );
}

export function Receipt({ t, stamp, desc, pair, now }) {
  const via = t.viaName || "";
  const info = routeInfo(t.r, via);
  const line =
    t.product === "Platform" ? "Station entry" : t.route_label || info.label;
  const content = t.signed;
  const isValid = t.end > now;
  return (
    <article className="receipt">
      <div className="passHead">
        <span className="passLine">
          <TrainFront aria-hidden="true" /> {line}
        </span>
        <b>₹{t.fare}</b>
      </div>
      <div className="passBody">
        {pair(t.r)}
        {via && (
          <div className="viaBadge">
            <Route aria-hidden="true" /> Via {via}
          </div>
        )}
        <p className="passDesc">{desc(t)}</p>
        <div className="passGrid">
          <div>
            <small>{t.slot ? "Sample departure" : "Issued"}</small>
            <strong>{stamp(t.slot || t.issued)}</strong>
          </div>
          <div>
            <small>Valid until</small>
            <strong>{stamp(t.end)}</strong>
          </div>
          {t.booked && (
            <div>
              <small>Booked</small>
              <strong>{stamp(t.booked)}</strong>
            </div>
          )}
          <div>
            <small>Status</small>
            <strong className={isValid ? "okText" : "expText"}>
              {isValid ? "Signature verified" : "Expired"}
            </strong>
          </div>
        </div>
        <div className="qr">
          <span className="qrLabel">Signed ES256 Demo QR</span>
          <QRCodeSVG
            value={content}
            size={216}
            level="M"
            title="Demo journey QR code"
            marginSize={4}
          />
          <strong>{t.id}</strong>
        </div>
        <small className="passMeta">
          {t.upi_app ? "UPI · " + t.upi_app : t.method || "Demo"} · {t.ref}
        </small>
        <div className="demoStamp">
          <AlertTriangle aria-hidden="true" /> DEMO ONLY — NOT VALID FOR TRAVEL
        </div>
      </div>
    </article>
  );
}

export function Success({ ticket, receipt, warn, finish, track, wallet }) {
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("paidTitle")?.focus();
  }, []);
  return (
    <main className="paidPage">
      <div className="brand">
        <img alt="" src="logo.svg" />
        Mumbway
      </div>
      <div className="paidMark">
        <CheckCircle aria-hidden="true" />
      </div>
      <h1 id="paidTitle" tabIndex={-1}>
        Payment successful
      </h1>
      <small>
        {warn
          ? "Storage unavailable. Print your ticket before leaving."
          : "Your signed demo ticket is saved in My Tickets."}
      </small>
      {ticket.method === "Card" ? (
        <article className="cardResult">
          <CreditCard aria-hidden="true" />
          <strong>
            ₹{ticket.fare} paid by demo card {ticket.demo_card}
          </strong>
          <p>
            {ticket.product === "Platform" ? ticket.r[0] : ticket.r.join(" → ")}
            {ticket.viaName ? ` (via ${ticket.viaName})` : ""}
          </p>
          <small>Payment reference</small>
          <code>{ticket.ref}</code>
          <small>Your journey QR is available in My Tickets.</small>
        </article>
      ) : (
        receipt
      )}
      <div className="passTools">
        {ticket.method !== "Card" && (
          <button onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            Print / PDF
          </button>
        )}
        <button
          disabled={ticket.product === "Platform"}
          onClick={() => track(ticket.r)}
        >
          <Radio aria-hidden="true" />
          Live tracking
        </button>
      </div>
      <button className="primary full" onClick={wallet}>
        {tr("View my tickets")} <ArrowRight aria-hidden="true" />
      </button>
      <button className="text center" onClick={finish}>
        Finish &amp; exit <ArrowRight aria-hidden="true" />
      </button>
    </main>
  );
}

export function Rating({ done, signOut }) {
  const [stars, rate] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(false);
  const action = signOut ? "sign out" : "exit";
  async function submit(value) {
    wait(true);
    try {
      await done(value);
    } catch {
      fail(true);
      wait(false);
    }
  }
  return (
    <div className="rate">
      <h3>How was your booking experience?</h3>
      <div className="ratings" role="group" aria-label="Rate your experience">
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            aria-label={i + (i === 1 ? " star" : " stars")}
            aria-pressed={stars === i}
            onClick={() => rate(i)}
          >
            <Star
              fill={i <= stars ? "#ffbc27" : "none"}
              color={i <= stars ? "#c77e00" : "#8792a1"}
            />
          </button>
        ))}
      </div>
      <b aria-live="polite">
        {
          ["Select a rating", "Poor", "Fair", "Good", "Very good", "Excellent"][
            stars
          ]
        }
      </b>
      <small>
        {error
          ? "Could not save. Retry or skip."
          : "Your rating is saved only on this device."}
      </small>
      <button
        className="primary full"
        disabled={!stars || busy}
        onClick={() => submit(stars)}
      >
        Submit &amp; {action}
      </button>
      <button className="text center" disabled={busy} onClick={() => submit(0)}>
        Skip &amp; {action}
      </button>
    </div>
  );
}

export function UpiRequest({ order, online, decide }) {
  const [app, select] = useState("Demo QR");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((order.expires * 1000 - now) / 1000));
  const clock =
    Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0");
  return (
    <div className="upiRequest">
      <div className="upiHead">
        <span>Mumbway · Demo UPI</span>
        <strong>₹{order.fare}</strong>
      </div>
      <div className="upiTrip">
        {order.product === "Platform" ? order.r[0] : order.r.join(" → ")}
        {order.via ? ` · Via ${order.via}` : ""}
      </div>
      <div className="upiTime" role="timer">
        {remaining ? "Approve within " + clock : "Request expired"}
      </div>
      {remaining > 0 && (
        <>
          <div
            className="upiChoices"
            role="group"
            aria-label="Simulated UPI methods"
          >
            {["Demo QR", "Google Pay", "PhonePe", "Paytm"].map((x) => (
              <button
                key={x}
                aria-pressed={app === x}
                onClick={() => select(x)}
              >
                {x}
              </button>
            ))}
          </div>
          {app === "Demo QR" ? (
            <div className="upiCode">
              <QRCodeSVG
                title="Non-payable demo reference"
                value={
                  "MUMBWAY DEMO ONLY | No transfer | INR " +
                  order.fare +
                  " | " +
                  order.ref
                }
                marginSize={4}
                size={158}
              />
              <small>Preview only · This QR cannot transfer money.</small>
            </div>
          ) : (
            <div className="upiSim">
              <Smartphone aria-hidden="true" />
              <strong>{app} simulation</strong>
              <small>
                Approve here. No banking app will open and no PIN is needed.
              </small>
            </div>
          )}
        </>
      )}
      <small>
        Request {order.ref.slice(-10).toUpperCase()} · No real payment
      </small>
      <button
        className="primary full"
        disabled={!online}
        onClick={() =>
          decide(remaining ? { action: "approve", app } : undefined)
        }
      >
        {!online
          ? "Reconnect to continue"
          : remaining
            ? tr("Approve demo payment") + " · ₹" + order.fare
            : "Check expired request"}
      </button>
      {remaining > 0 && (
        <div className="upiActions">
          <button
            disabled={!online}
            onClick={() => decide({ action: "decline", app })}
          >
            Simulate decline
          </button>
          <button
            disabled={!online}
            onClick={() => decide({ action: "cancel", app })}
          >
            {tr("Cancel payment")}
          </button>
        </div>
      )}
    </div>
  );
}
