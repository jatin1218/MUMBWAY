import React, { useEffect, useRef, useState } from "react";
import { getAuth } from "./api";

export function useOnboard(number, active) {
  const socket = useRef(null);
  const [ready, connect] = useState(false),
    [sharing, share] = useState(false);
  const [fix, setFix] = useState(null),
    [status, show] = useState("");
  useEffect(() => {
    if (!active || !getAuth()?.token) return;
    let closed = false,
      retry,
      expiry;
    function start() {
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/v1/onboard/" +
          number,
      );
      socket.current = ws;
      ws.onopen = () => ws.send(getAuth()?.token || "");
      ws.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.ready) connect(true);
        if (data.rejected)
          show("Fix rejected. Check accuracy and the selected route.");
        if (data.accepted) show("Sharing rounded phone location");
        if ("fix" in data) {
          clearTimeout(expiry);
          setFix(data.fix);
          if (data.fix)
            expiry = setTimeout(
              () => setFix(null),
              Math.max(0, 30000 - Date.now() + data.fix.at * 1000),
            );
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setFix(null);
        connect(false);
        share(false);
        show("");
        retry = setTimeout(start, 15000);
      };
    }
    start();
    return () => {
      closed = true;
      clearTimeout(retry);
      clearTimeout(expiry);
      const ws = socket.current;
      if (ws) {
        ws.onmessage = null;
        ws.onopen = null;
        ws.close();
      }
      connect(false);
      share(false);
      setFix(null);
      show("");
    };
  }, [active, number]);

  useEffect(() => {
    if (!sharing || !ready) return;
    const ws = socket.current;
    let last = 0,
      disabled = false;
    const stop = () => {
      share(false);
      show("");
    };
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    const timer = setTimeout(stop, 30 * 60 * 1000);
    const id = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        if (disabled || ws.readyState !== 1 || Date.now() - last < 4000) return;
        last = Date.now();
        ws.send(
          JSON.stringify({
            lat: +coords.latitude.toFixed(3),
            lon: +coords.longitude.toFixed(3),
            accuracy: coords.accuracy,
            at: timestamp / 1000,
          }),
        );
      },
      () => {
        share(false);
        show("Location unavailable. Check browser permission.");
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
    );
    return () => {
      disabled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      navigator.geolocation.clearWatch(id);
      if (ws.readyState === 1) ws.send("stop");
    };
  }, [sharing, ready]);

  const controls =
    active && !ready ? (
      <small className="rr-map-note">
        Passenger GPS connection unavailable · retrying
      </small>
    ) : (
      active &&
      ready && (
        <div className="ob-share">
          <strong>
            {fix
              ? "Passenger GPS · " +
                new Date(fix.at * 1000).toLocaleTimeString("en-GB", {
                  timeZone: "Asia/Kolkata",
                }) +
                " IST"
              : "No current passenger GPS"}
          </strong>
          <small>
            {status ||
              "Only share while riding this train. Viewers can see your rounded phone location. Sharing ends when hidden or after 30 minutes."}
          </small>
          {navigator.geolocation && window.isSecureContext ? (
            <button
              type="button"
              onClick={() => {
                show(sharing ? "" : "Locating phone…");
                share(!sharing);
              }}
            >
              {sharing ? "Stop sharing" : "I’m onboard · Share GPS"}
            </button>
          ) : (
            <small>Use HTTPS to share GPS.</small>
          )}
        </div>
      )
    );
  return { fix: active ? fix : null, controls };
}
