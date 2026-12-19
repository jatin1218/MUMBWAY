import React, { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  ArrowRight,
  ShieldCheck,
  WifiOff,
  TrainFront,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { start, forget, config, recoverPassword } from "./api";
import Scenery from "./scenery";

export { forget };

export default function Login({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("login"); // login | signup | recover
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [offlineNote, setOfflineNote] = useState(false);

  async function init() {
    setError("");
    setOfflineNote(false);
    try {
      const u = await start();
      if (u) setUser(u);
    } catch (e) {
      setOfflineNote(!navigator.onLine);
      setError(e.message);
    } finally {
      setReady(true);
    }
  }

  useEffect(() => {
    init();
  }, []);

  if (user) {
    return children(user, async () => {
      await forget();
      location.reload();
    });
  }

  async function handleAuth(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (mode === "recover") {
      setBusy(true);
      try {
        await recoverPassword(cleanEmail);
        setNotice("Password reset link sent. Check your email inbox.");
        setMode("login");
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const u = await start({
        email: cleanEmail,
        password,
        signup: mode === "signup",
      });
      if (u) setUser(u);
    } catch (err) {
      if (mode === "signup" && /check your email|confirm/i.test(err.message)) {
        setNotice(err.message);
        setMode("login");
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoMode() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const u = await start(null, { guest: true });
      if (u) setUser(u);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const hasSupabase = Boolean(config?.supabase);
  const canDemo = !hasSupabase && config?.demo !== false;

  return (
    <div className="authShell">
      <section className="authVisual" aria-label="Mumbai suburban railway scene">
        <Scenery station="Churchgate" destination="Churchgate" central={false} />
        <div className="authVisualOverlay">
          <div className="brand">
            <img alt="Mumbway logo" src="logo.svg" />
            <span>Mumbway</span>
          </div>
          <div className="authHeroCopy">
            <span className="authBadge">
              <TrainFront aria-hidden="true" /> Mumbai Suburban Railway PWA
            </span>
            <h1>Your Mumbai local commute, simplified.</h1>
            <p>
              Plan routes with Via stations, compare corridors, track trains, and
              keep ES256-verified demo tickets ready offline.
            </p>
            <div className="authHighlights" aria-hidden="true">
              <span>
                <CheckCircle2 /> Offline ticket vault
              </span>
              <span>
                <CheckCircle2 /> Via routing &amp; live status
              </span>
              <span>
                <CheckCircle2 /> 132 stations · 11 corridors
              </span>
            </div>
          </div>
          <p className="authAttribution">
            Demo prototype · Not valid for real railway travel
          </p>
        </div>
      </section>

      <main className="authPanel">
        <div className="authCard">
          <div className="authBrandMobile">
            <img alt="Mumbway logo" src="logo.svg" />
            <strong>Mumbway</strong>
          </div>

          {!ready ? (
            <div className="authLoading" role="status">
              <div className="spinner" />
              <p>Connecting to railway network…</p>
            </div>
          ) : (
            <>
              <div className="authCardHead">
                <h2>
                  {mode === "signup"
                    ? "Create your account"
                    : mode === "recover"
                      ? "Reset password"
                      : "Welcome back"}
                </h2>
                <p>
                  {mode === "signup"
                    ? "Register to sync saved routes and demo tickets across devices."
                    : mode === "recover"
                      ? "Enter your email and we will send a recovery link."
                      : hasSupabase
                        ? "Sign in to access your saved journeys and offline ticket vault."
                        : "Supabase auth is not configured in this development environment."}
                </p>
              </div>

              {offlineNote && (
                <div className="authAlert info" role="status">
                  <WifiOff aria-hidden="true" />
                  <span>
                    Offline mode requires a previously signed-in device. Reconnect
                    for first-time setup.
                  </span>
                </div>
              )}

              {error && (
                <div className="authAlert error" role="alert">
                  {error}
                </div>
              )}

              {notice && (
                <div className="authAlert success" role="status">
                  <CheckCircle2 aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {hasSupabase && (
                <form className="authForm" onSubmit={handleAuth} noValidate>
                  <div className="authField">
                    <label htmlFor="auth-email">Email address</label>
                    <div className="authInputWrap">
                      <Mail aria-hidden="true" />
                      <input
                        id="auth-email"
                        type="email"
                        name="email"
                        autoComplete="email"
                        required
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  {mode !== "recover" && (
                    <div className="authField">
                      <div className="authLabelRow">
                        <label htmlFor="auth-password">Password</label>
                        {mode === "login" && (
                          <button
                            type="button"
                            className="linkBtn"
                            onClick={() => {
                              setError("");
                              setNotice("");
                              setMode("recover");
                            }}
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="authInputWrap">
                        <Lock aria-hidden="true" />
                        <input
                          id="auth-password"
                          type={showPw ? "text" : "password"}
                          name="password"
                          autoComplete={
                            mode === "signup" ? "new-password" : "current-password"
                          }
                          required
                          minLength={8}
                          placeholder={
                            mode === "signup" ? "At least 8 characters" : "Enter password"
                          }
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          className="pwToggle"
                          aria-label={showPw ? "Hide password" : "Show password"}
                          aria-pressed={showPw}
                          onClick={() => setShowPw(!showPw)}
                        >
                          {showPw ? <EyeOff /> : <Eye />}
                        </button>
                      </div>
                    </div>
                  )}

                  <button type="submit" className="primary full" disabled={busy}>
                    {busy
                      ? "Please wait…"
                      : mode === "signup"
                        ? "Create account"
                        : mode === "recover"
                          ? "Send reset link"
                          : "Sign in"}
                    {!busy && <ArrowRight aria-hidden="true" />}
                  </button>

                  <div className="authSwitch">
                    {mode === "login" ? (
                      <>
                        New to Mumbway?{" "}
                        <button
                          type="button"
                          className="linkBtn"
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setMode("signup");
                          }}
                        >
                          Create an account
                        </button>
                      </>
                    ) : (
                      <>
                        Already have an account?{" "}
                        <button
                          type="button"
                          className="linkBtn"
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setMode("login");
                          }}
                        >
                          Back to sign in
                        </button>
                      </>
                    )}
                  </div>
                </form>
              )}

              {canDemo && (
                <div className="authDemoBox">
                  {hasSupabase && <div className="authDivider">or</div>}
                  <div className="demoInfoRow">
                    <Sparkles aria-hidden="true" />
                    <div>
                      <strong>Development Demo Mode</strong>
                      <small>
                        Creates an isolated guest wallet on this browser. All
                        bookings, fares and payments are simulated.
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="primary full"
                    disabled={busy}
                    onClick={handleDemoMode}
                  >
                    {busy ? "Starting demo session…" : "Continue in Demo Mode"}
                    {!busy && <ArrowRight aria-hidden="true" />}
                  </button>
                </div>
              )}

              {!hasSupabase && !canDemo && (
                <div className="authAlert error" role="alert">
                  Authentication is unavailable. Configure Supabase or retry once
                  connected.
                </div>
              )}

              <p className="authFootNote">
                <ShieldCheck aria-hidden="true" />
                <span>
                  Demo only — tickets issued here are not valid for railway travel.
                </span>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
