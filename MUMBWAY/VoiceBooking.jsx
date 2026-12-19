import React, { useState, useEffect, useRef } from "react";
import { Mic, Square, ChevronRight, ArrowRight } from "lucide-react";
import { stations, routeInfo, byCode } from "./transit";
import { api } from "./api";

export function VoiceEntry({ open }) {
  return (
    <button className="voice-entry" onClick={open}>
      <span>
        <Mic />
      </span>
      <span>
        Book by voice<small>Tap to speak · “Virar to Dadar”</small>
      </span>
      <ChevronRight />
    </button>
  );
}
const clean = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
function station(value, tail) {
  const input = " " + clean(value) + " ";
  const matches = stations
    .flatMap((name) => {
      const names = [name];
      if (name === byCode.CSMT) names.push("csmt", "cst", "mumbai cst");
      if (name === byCode.DDR) names.push("dadar western");
      if (name === byCode.CCG) names.push("church gate");
      return names.map((n) => [name, " " + clean(n) + " "]);
    })
    .filter(([, n]) => (tail ? input.endsWith(n) : input.startsWith(n)))
    .sort((a, b) => b[1].length - a[1].length);
  return matches[0]?.[0];
}
export function parseRequest(value) {
  const q = clean(value);
  if (/\b(platform|monthly|quarterly|pass|cancel|refund|via)\b/.test(q))
    throw Error(
      "Use the manual planner for passes, via stops or other ticket types.",
    );
  const parts = q.split(/\bto\b/);
  const r =
    parts.length === 2
      ? [station(parts[0], true), station(parts[1], false)]
      : [];
  if (!r[0] || !r[1] || r[0] === r[1] || !routeInfo(r).distance)
    throw Error("Enter two connected stations, for example Virar to Dadar.");
  const numbers = q
    .replace(/\b(?:one|two) way\b/g, "")
    .replace(
      /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
      (x) =>
        String(
          "zero one two three four five six seven eight nine ten"
            .split(" ")
            .indexOf(x),
        ),
    );
  const children = numbers.match(/(\d+) (?:children|child|kids?)/)?.[1];
  const adults = numbers.match(/(\d+) adults?/)?.[1];
  const count = numbers.match(/\b(\d+)\b(?! (?:child|kid))/)?.[1];
  const a = Number(adults ?? count ?? 1),
    k = Number(children ?? (/\b(child|kid)\b/.test(q) ? 1 : 0));
  if (a < 1 || a + k > 6)
    throw Error("Choose 1–6 passengers including at least one adult.");
  const cls = /\b(ac|a c|air conditioned)\b/.test(q)
    ? 2
    : /\b(first|1st)\b/.test(q)
      ? 1
      : 0;
  return {
    r,
    a,
    k,
    cls,
    ret: /\b(return|round trip|both ways|two way)\b/.test(q),
  };
}

export default function VoiceBooking({ review }) {
  const [value, set] = useState(""),
    [listening, listen] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const mic = useRef(),
    alive = useRef(true);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const m = mic.current;
      mic.current = null;
      m?.abort();
    };
  }, []);
  function speak() {
    if (!window.isSecureContext)
      return fail("Open Mumbway on HTTPS or localhost to use the microphone.");
    if (mic.current) {
      mic.current.stop();
      return;
    }
    try {
      const m = new Speech();
      mic.current = m;
      fail("");
      listen(true);
      m.lang = "en-IN";
      m.interimResults = true;
      m.continuous = false;
      m.onresult = (e) => {
        if (mic.current === m)
          set(
            Array.from(e.results, (r) => r[0].transcript)
              .join(" ")
              .slice(0, 300),
          );
      };
      m.onend = () => {
        if (mic.current === m) {
          mic.current = null;
          listen(false);
        }
      };
      m.onerror = (event) => {
        if (mic.current === m) {
          const reason = event.error;
          fail(
            {
              "not-allowed":
                "Microphone access denied. Allow Microphone in site settings and Windows privacy settings, then reload.",
              "service-not-allowed":
                "Browser speech service blocked. Try Chrome or Windows dictation.",
              "audio-capture":
                "Cannot capture audio. Check the selected input and close other recording apps.",
              "no-speech":
                "No speech detected. Tap again and speak when Listening appears.",
              network:
                "Speech service connection failed. Check your internet or use Windows dictation.",
              "language-not-supported":
                "English (India) recognition unavailable. Use Windows dictation.",
              aborted: "Listening interrupted. Tap to retry.",
            }[reason] ||
              "Speech recognition failed (" +
                reason +
                "). Try Windows dictation.",
          );
          listen(false);
          mic.current = null;
        }
      };
      m.start();
    } catch {
      mic.current = null;
      listen(false);
      fail("Microphone unavailable. Type your request below.");
    }
  }
  async function submit(ai) {
    fail("");
    wait(true);
    try {
      const text = ai
        ? (await api("/assistant/voice", { text: value })).request
        : value;
      const trip = parseRequest(text);
      if (alive.current) review(trip);
    } catch (e) {
      if (alive.current) fail(e.message);
    } finally {
      if (alive.current) wait(false);
    }
  }
  return (
    <div className="voice-sheet">
      <p>
        Try “Book a ticket from Virar to Dadar” or “Two first class return
        tickets from Andheri to Churchgate”.
      </p>
      {Speech ? (
        <button className="primary full" disabled={busy} onClick={speak}>
          {listening ? (
            <>
              <Square /> Listening… Tap to stop
            </>
          ) : (
            <>
              <Mic /> Tap to speak
            </>
          )}
        </button>
      ) : (
        <small>
          Speech recognition is unavailable in this browser. Type your request
          below.
        </small>
      )}
      <label>
        Your request
        <textarea
          maxLength={300}
          value={value}
          disabled={listening || busy}
          onChange={(e) => {
            set(e.target.value);
            fail("");
          }}
          placeholder="Virar to Dadar"
        />
      </label>
      {error && <small role="alert">{error}</small>}
      {!listening && !busy && (error || !Speech) && <MicCheck />}
      <small>
        Windows dictation: Click Your request, press Windows + H and speak.
      </small>
      <button
        className="primary full"
        disabled={busy || listening || !value.trim()}
        onClick={() => submit(false)}
      >
        Review journey <ArrowRight />
      </button>
      <small>
        Defaults to one adult, second class, one way. Your browser may send
        audio to its speech service. Confirm demo payment separately.
      </small>
      <details>
        <summary>AI assistance · optional</summary>
        <small>
          Send the text above to Gemini to interpret a more complex request.
          Requires a configured server key.
        </small>
        <button
          className="secondary full"
          disabled={busy || listening || !value.trim()}
          onClick={() => submit(true)}
        >
          {busy ? "Reading…" : "Review with Gemini"}
        </button>
      </details>
    </div>
  );
}
function MicCheck() {
  const [message, show] = useState(""),
    [running, run] = useState(false);
  const session = useRef(null);
  function stop() {
    const s = session.current;
    if (!s) return;
    session.current = null;
    clearInterval(s.timer);
    s.stream?.getTracks().forEach((t) => t.stop());
    s.context?.close().catch(() => {});
  }
  useEffect(() => () => stop(), []);
  async function test() {
    const s = {};
    session.current = s;
    run(true);
    show("Allow microphone access, then speak for three seconds.");
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Use HTTPS or localhost in Chrome.");
      s.context = new AudioContext();
      await s.context.resume();
      if (session.current !== s) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== s) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      s.stream = stream;
      const node = s.context.createAnalyser();
      s.context.createMediaStreamSource(stream).connect(node);
      const samples = new Float32Array(node.fftSize);
      let peak = 0,
        ticks = 0;
      s.timer = setInterval(() => {
        node.getFloatTimeDomainData(samples);
        for (const x of samples) peak = Math.max(peak, Math.abs(x));
        show("Speak now · Peak input " + Math.round(peak * 100) + "%");
        if (++ticks >= 30) {
          stop();
          run(false);
          show(
            peak > 0.01
              ? "Audio detected. Retry Tap to speak or click Your request and press Windows + H."
              : "Very little audio. Check mute and select your microphone in Windows Settings → System → Sound → Input.",
          );
        }
      }, 100);
    } catch (e) {
      if (session.current !== s) return;
      stop();
      run(false);
      show(
        e.name === "NotAllowedError"
          ? "Allow microphone access in browser site settings and Windows privacy settings."
          : e.name === "NotFoundError"
            ? "No microphone found. Connect an input device."
            : e.message,
      );
    }
  }
  return (
    <div>
      <button
        type="button"
        className="secondary full"
        disabled={running}
        onClick={test}
      >
        Test microphone locally
      </button>
      <small role="status">
        {message || "This three-second test stays on your device."}
      </small>
    </div>
  );
}
