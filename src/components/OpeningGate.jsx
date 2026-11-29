import { useState } from "react";
import {
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiClipboard,
  FiPackage,
  FiShield,
} from "react-icons/fi";

export default function OpeningGate({
  siteLabel,
  isManager,
  onOpen,
  onOverride,
  onChangeSite,
  loading,
  error,
}) {
  const [busy, setBusy] = useState(false);
  const [overrideError, setOverrideError] = useState("");
  const override = async () => {
    setBusy(true);
    setOverrideError("");
    try {
      await onOverride();
    } catch {
      setOverrideError("The override couldn’t be recorded. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="ss-opening">
      <div className="ss-opening-heading">
        <span className="ss-eyebrow">A GOOD START TO THE DAY</span>
        <h1>First, let’s get ready.</h1>
        <p className="ss-muted">{siteLabel} · Your opening routine</p>
      </div>
      <div className="ss-opening-card ss-panel">
        <span className="ss-icon ss-opening-icon">
          <FiShield />
        </span>
        <span className="ss-badge ss-badge-amber">
          {loading
            ? "Loading records"
            : error
              ? "Records unavailable"
              : "Opening checks required"}
        </span>
        <h2>
          {loading
            ? "Checking today’s records…"
            : error
              ? "We couldn’t load today’s checks."
              : "A few checks. A safer day."}
        </h2>
        <p className="ss-muted">
          {loading
            ? "Please wait while we load this venue."
            : error
              ? "Check your connection and refresh before continuing."
              : "Complete your opening checklist to unlock the full workspace. Your team can still view the rota, deliveries and production plan."}
        </p>
        {!loading && !error && (
          <>
            <ul className="ss-opening-list">
              <li>
                <FiCheck /> Follow your venue’s opening checks
              </li>
              <li>
                <FiCheck /> Record anything that needs attention
              </li>
              <li>
                <FiCheck /> Keep a record for the whole team
              </li>
            </ul>
            <button
              className="ss-btn ss-btn-primary"
              onClick={() => onOpen("checklists")}
            >
              <FiClipboard /> Start opening checklist <FiArrowRight />
            </button>
          </>
        )}
        <div className="ss-opening-shortcuts">
          <button onClick={() => onOpen("myRota")}>
            <FiCalendar /> My rota
          </button>
          <button onClick={() => onOpen("production")}>
            <FiClipboard /> Production
          </button>
          <button onClick={() => onOpen("goodsIn")}>
            <FiPackage /> Goods in
          </button>
        </div>
        {isManager && !loading && !error && (
          <button
            className="ss-opening-override"
            disabled={busy}
            onClick={override}
          >
            {busy ? "Recording override…" : "Manager override"}
            <small>The override is recorded in the shift log.</small>
          </button>
        )}
        {overrideError && (
          <p className="ss-message ss-message-error" role="alert">
            {overrideError}
          </p>
        )}
      </div>
      <button className="ss-btn ss-btn-quiet" onClick={onChangeSite}>
        Change venue
      </button>
    </section>
  );
}
