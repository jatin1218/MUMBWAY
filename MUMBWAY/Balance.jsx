import React, { useState, useEffect, useRef } from "react";
import { api } from "./api";
import { Wallet } from "lucide-react";
export default function Balance({ onBalance, compact = false }) {
  const [data, set] = useState(),
    [amount, choose] = useState(100),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const request = useRef();
  async function load() {
    const x = await api("/wallet");
    set(x);
    onBalance?.(x.balance);
  }
  useEffect(() => {
    load().catch(() => warn("Connect to view your wallet."));
  }, []);
  async function add() {
    lock(true);
    warn("");
    try {
      if (!request.current) request.current = crypto.randomUUID();
      await api("/wallet/top-up", { rupees: Number(amount) }, request.current);
      request.current = null;
      await load();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="railBox mwBalance">
      <div className="railRow">
        <b>
          <Wallet size={17} /> Mumbway wallet
        </b>
        <strong>{data ? "₹" + data.balance / 100 : "—"}</strong>
      </div>
      <small>Demo credits only · No real money</small>
      {data?.enabled && (
        <div className="railRow">
          <input
            type="number"
            min="1"
            max="5000"
            aria-label="Demo top-up amount in rupees"
            disabled={busy}
            value={amount}
            onChange={(e) => {
              request.current = null;
              choose(e.target.value);
            }}
          />
          <button
            type="button"
            onClick={add}
            disabled={
              busy || !Number.isInteger(+amount) || amount < 1 || amount > 5000
            }
          >
            {busy ? "Adding…" : "Add ₹" + amount}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!compact && (
        <details>
          <summary>Wallet activity</summary>
          {data?.entries.length
            ? data.entries.map((x, i) => (
                <div key={i} className="railRow">
                  <span>
                    {x.kind}
                    <small>
                      {new Date(x.at).toLocaleString("en-IN")} ·{" "}
                      {x.reference?.slice(0, 8)}
                    </small>
                  </span>
                  <strong>
                    {x.paise > 0 ? "+" : ""}₹{x.paise / 100}
                  </strong>
                </div>
              ))
            : "No activity yet"}
        </details>
      )}
    </section>
  );
}
