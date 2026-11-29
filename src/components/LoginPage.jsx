import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, orderBy } from "firebase/firestore";
import {
  FiArrowRight,
  FiCheck,
  FiLock,
  FiShield,
  FiUsers,
} from "react-icons/fi";
import { db } from "../firebase";
import Brand from "./Brand";

export default function LoginPage({ setUser }) {
  const [staff, setStaff] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState(false);

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "stafflogin"), orderBy("name")),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((s) => s.active !== false);
          setStaff(rows);
          setSelectedId((previous) =>
            rows.some((s) => s.id === previous) ? previous : rows[0]?.id || "",
          );
          setLoading(false);
          setConnectionError(false);
        },
        () => {
          setLoading(false);
          setConnectionError(true);
          setStaff([]);
        },
      ),
    [],
  );

  const selectedUser = useMemo(
    () => staff.find((s) => s.id === selectedId),
    [staff, selectedId],
  );
  const handleLogin = (event) => {
    event.preventDefault();
    setError("");
    if (!selectedUser) return;
    if (!selectedUser.pin)
      return setError("No PIN is set for this account. Please ask a manager.");
    if (pin.trim() !== String(selectedUser.pin).trim())
      return setError("That PIN doesn’t match. Please try again.");
    setUser({
      id: selectedUser.id,
      name: selectedUser.name,
      email: selectedUser.email || "",
      role: selectedUser.role || "Staff",
    });
  };

  return (
    <main className="ss-login">
      <section className="ss-login-story" aria-label="Welcome to SafeStack">
        <Brand />
        <div className="ss-login-story-copy">
          <span className="ss-eyebrow">A LITTLE MORE PEACE OF MIND</span>
          <h1>
            Good food.
            <br />
            Safe hands.
          </h1>
          <p>
            The daily details, all in one place.
            <br />
            Keep your kitchen running with confidence.
          </p>
          <div className="ss-login-illustration" aria-hidden="true">
            <div className="ss-illustration-top">
              <span className="ss-icon">
                <FiShield />
              </span>
              <span>
                Ready for the day
                <small>Your opening routine, made simple.</small>
              </span>
            </div>
            {["Opening checks", "Fridge temperatures", "Cleaning records"].map(
              (text) => (
                <div className="ss-illustration-row" key={text}>
                  <span className="ss-check">
                    <FiCheck />
                  </span>
                  {text}
                  <span className="ss-illustration-line" />
                </div>
              ),
            )}
          </div>
        </div>
        <p className="ss-story-footer">
          Built for busy kitchens. Made for your team.
        </p>
      </section>
      <section className="ss-login-panel">
        <div className="ss-login-mobile-brand">
          <Brand />
        </div>
        <div className="ss-login-form-wrap">
          <span className="ss-icon ss-login-icon">
            <FiUsers />
          </span>
          <p className="ss-eyebrow">YOUR DAILY WORKSPACE</p>
          <h2>Welcome back.</h2>
          <p className="ss-muted">
            Choose your name and enter your staff PIN to get started.
          </p>
          <form onSubmit={handleLogin} className="ss-login-form">
            <label htmlFor="staff-member">Your name</label>
            <select
              id="staff-member"
              value={selectedId}
              disabled={loading || !staff.length}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setPin("");
                setError("");
              }}
            >
              {!staff.length && (
                <option value="">
                  {loading ? "Loading your team…" : "No staff available"}
                </option>
              )}
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role || "Staff"}
                </option>
              ))}
            </select>
            <label htmlFor="staff-pin">Staff PIN</label>
            <input
              id="staff-pin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError("");
              }}
              placeholder="Enter your PIN"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "login-error" : undefined}
            />
            {error && (
              <p
                id="login-error"
                className="ss-message ss-message-error"
                role="alert"
              >
                {error}
              </p>
            )}
            {connectionError && (
              <p className="ss-message ss-message-error" role="alert">
                We couldn’t load the team. Check your connection and refresh to
                try again.
              </p>
            )}
            {!loading && !connectionError && !staff.length && (
              <p className="ss-message" role="status">
                No active staff accounts were found. Ask a manager to check
                Staff Manager.
              </p>
            )}
            <button
              className="ss-btn ss-btn-primary"
              type="submit"
              disabled={!selectedUser || !pin.trim()}
            >
              Sign in <FiArrowRight />
            </button>
          </form>
          <p className="ss-login-help">
            <FiLock aria-hidden="true" /> Need a PIN? Your manager can help.
          </p>
        </div>
        <p className="ss-login-footer">SafeStack · Food safety, simplified.</p>
      </section>
    </main>
  );
}
