import { useState } from "react";
import {
  FiArrowRight,
  FiCheck,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiSliders,
  FiThermometer,
  FiPackage,
  FiAlertTriangle,
} from "react-icons/fi";

function ProgressRing({ percent, hasChecks, done, total }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="ss-progress-ring">
      <svg viewBox="0 0 132 132" aria-hidden="true">
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke="#edf1ee"
          strokeWidth="9"
        />
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke="#267a66"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={
            circumference * (1 - (hasChecks ? percent : 0) / 100)
          }
          transform="rotate(-90 66 66)"
        />
      </svg>
      <span>
        <strong>{hasChecks ? Math.round(percent) + "%" : "—"}</strong>
        <small>
          {done} of {total} complete
        </small>
      </span>
    </div>
  );
}

export default function Dashboard({
  user,
  siteLabel,
  overview,
  overviewMode,
  setOverviewMode,
  compliance,
  failedTemps,
  stockAlerts,
  stockAlertLabel,
  stockUseByDrafts,
  setStockUseByDrafts,
  stockActionDrafts,
  setStockActionDrafts,
  updateUseBy,
  adjustStock,
  acknowledgeStock,
  daysUntil,
  onOpen,
  editDashboard,
  setEditDashboard,
  error,
  loading,
  children,
}) {
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState("");
  const { buckets, totalDue, totalDone, percent } = overview;
  const dailyDue = buckets.daily.total - buckets.daily.done;
  const issues = dailyDue + failedTemps.length + stockAlerts.length;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/London",
    }).format(new Date()),
  );
  const greeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const run = async (id, operation) => {
    setPending(id);
    setNotice("");
    try {
      await operation();
    } catch {
      setNotice("That change couldn’t be saved. Please try again.");
    } finally {
      setPending(null);
    }
  };
  const stats = [
    {
      label: "Daily checklists",
      value: buckets.daily.done + " / " + buckets.daily.total,
      detail: buckets.daily.total
        ? dailyDue
          ? dailyDue + " still to complete"
          : "All daily checklists complete"
        : "No daily checklists configured",
      icon: FiClipboard,
      tone: "green",
      target: "checklists",
    },
    {
      label: "Temperature alerts",
      value: failedTemps.length,
      detail: "Latest readings outside limits",
      icon: FiThermometer,
      tone: failedTemps.length ? "red" : "blue",
      target: "temp",
    },
    {
      label: "Stock to review",
      value: stockAlerts.length,
      detail: "Use-by dates need attention",
      icon: FiPackage,
      tone: stockAlerts.length ? "amber" : "green",
      target: "stock",
    },
    {
      label: "Recorded checks today",
      value: compliance.total,
      detail: compliance.total
        ? compliance.totalPass + " passing · based on recorded entries"
        : "No entries recorded today",
      icon: FiCheckCircle,
      tone: "green",
      target: "reports",
    },
  ];

  return (
    <div className="ss-dashboard">
      <div className="ss-page-heading">
        <div>
          <p className="ss-eyebrow">YOUR VENUE, AT A GLANCE</p>
          <h1>
            {greeting}, {user?.name?.split(" ")[0] || "team"}
            <span className="ss-heading-dot">.</span>
          </h1>
          <p className="ss-muted">
            Here’s what’s happening at {siteLabel} today.
          </p>
        </div>
        <button
          className="ss-btn ss-btn-secondary"
          onClick={() => onOpen("reports")}
        >
          View reports <FiArrowRight />
        </button>
      </div>
      {(error || loading) && (
        <p
          className={"ss-message " + (error ? "ss-message-error" : "")}
          role="status"
        >
          {error
            ? "Some records couldn’t load. Counts may be incomplete. Check your connection and refresh."
            : "Loading this venue’s records…"}
        </p>
      )}
      <div className="ss-stat-grid">
        {stats.map((stat) => {
          const { label, value, detail, tone, target } = stat;
          const StatsIcon = stat.icon;
          return (
            <button
              className="ss-stat"
              key={label}
              onClick={() => onOpen(target)}
            >
              <span className="ss-stat-top">
                <span>{label}</span>
                <span className={"ss-stat-icon ss-tone-" + tone}>
                  <StatsIcon />
                </span>
              </span>
              <strong>{loading ? "—" : value}</strong>
              <small>{detail}</small>
            </button>
          );
        })}
      </div>
      <div className="ss-dashboard-columns">
        <section className="ss-panel ss-progress-panel">
          <div className="ss-panel-heading">
            <div>
              <span className="ss-eyebrow">STAY ON TOP OF THE ROUTINE</span>
              <h2>Checklist progress</h2>
            </div>
            <span className="ss-icon ss-icon-small">
              <FiClipboard />
            </span>
          </div>
          <div className="ss-segmented" aria-label="Checklist period">
            {[
              ["ALL", "All"],
              ["DAILY", "Today"],
              ["WEEKLY", "Week"],
              ["MONTHLY", "Month"],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={overviewMode === key}
                onClick={() => setOverviewMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="ss-progress-overview">
            <ProgressRing
              percent={percent}
              hasChecks={Boolean(totalDue)}
              done={totalDone}
              total={totalDue}
            />
            <div>
              <span
                className={
                  "ss-badge " +
                  (totalDue && totalDone < totalDue ? "ss-badge-amber" : "")
                }
              >
                {!totalDue
                  ? "No scheduled checks"
                  : totalDone === totalDue
                    ? "Up to date"
                    : "In progress"}
              </span>
              <h3>
                {totalDue
                  ? totalDone === totalDue
                    ? "A job well done."
                    : "Keep the day on track."
                  : "Your routine starts here."}
              </h3>
              <p className="ss-muted">
                {totalDue
                  ? totalDue -
                    totalDone +
                    " scheduled checklist" +
                    (totalDue - totalDone === 1 ? "" : "s") +
                    " remaining in this view."
                  : "Scheduled checklists will appear once they’re set up for this venue."}
              </p>
            </div>
          </div>
          <div className="ss-checklist-rows">
            {[
              ["daily", "Daily checks", "Due today"],
              ["weekly", "Weekly checks", "Within the last 7 days"],
              ["monthly", "Monthly checks", "This calendar month"],
            ].map(([key, label, note]) => (
              <button key={key} onClick={() => onOpen("checklists")}>
                <span
                  className={
                    "ss-routine-check " +
                    (buckets[key].total &&
                    buckets[key].done === buckets[key].total
                      ? "is-done"
                      : "")
                  }
                >
                  {buckets[key].total &&
                  buckets[key].done === buckets[key].total ? (
                    <FiCheck />
                  ) : (
                    <FiClock />
                  )}
                </span>
                <span>
                  <strong>{label}</strong>
                  <small>{note}</small>
                </span>
                <span className="ss-routine-count">
                  {buckets[key].done}
                  <span> / {buckets[key].total}</span>
                </span>
                <FiArrowRight />
              </button>
            ))}
          </div>
          <button
            className="ss-panel-link"
            onClick={() => onOpen("checklists")}
          >
            Open checklists <FiArrowRight />
          </button>
        </section>
        <section className="ss-panel ss-attention-panel">
          <div className="ss-panel-heading">
            <div>
              <span className="ss-eyebrow">THE THINGS THAT MATTER</span>
              <h2>
                Needs attention <span className="ss-count">{issues}</span>
              </h2>
            </div>
            <span className="ss-icon ss-icon-small ss-tone-amber">
              <FiAlertTriangle />
            </span>
          </div>
          <div className="ss-alert-list">
            {loading || error ? (
              <p className="ss-muted">
                Review the data status above before relying on these alerts.
              </p>
            ) : (
              issues === 0 && (
                <div className="ss-empty-state">
                  <span className="ss-icon">
                    <FiCheckCircle />
                  </span>
                  <h3>No active alerts.</h3>
                  <p className="ss-muted">
                    There are no alerts in the loaded records. Keep recording
                    your checks throughout the day.
                  </p>
                </div>
              )
            )}
            {dailyDue > 0 && (
              <button
                className="ss-alert-row"
                onClick={() => onOpen("checklists")}
              >
                <span className="ss-alert-dot ss-tone-amber">
                  <FiClipboard />
                </span>
                <span>
                  <strong>Daily checks to complete</strong>
                  <small>
                    {dailyDue} checklist{dailyDue === 1 ? "" : "s"} still to do
                    today
                  </small>
                </span>
                <FiArrowRight />
              </button>
            )}
            {failedTemps.slice(0, 3).map((alert) => (
              <button
                className="ss-alert-row"
                key={alert.id}
                onClick={() => onOpen("temp")}
              >
                <span className="ss-alert-dot ss-tone-red">
                  <FiThermometer />
                </span>
                <span>
                  <strong>{alert.equipmentName}</strong>
                  <small>{alert.temp}°C · Outside configured limits</small>
                  <small>{alert.corrective}</small>
                </span>
                <FiArrowRight />
              </button>
            ))}
            {stockAlerts.slice(0, 3).map((batch) => {
              const quantity = stockActionDrafts[batch.id] || "";
              const remaining = Number(
                batch.quantityRemaining ?? batch.quantity ?? 0,
              );
              return (
                <details className="ss-stock-alert" key={batch.id}>
                  <summary>
                    <span className="ss-alert-dot ss-tone-amber">
                      <FiPackage />
                    </span>
                    <span>
                      <strong>
                        {batch.stockItemName ||
                          batch.itemName ||
                          batch.name ||
                          "Stock item"}
                      </strong>
                      <small>{stockAlertLabel(batch)}</small>
                    </span>
                    <span className="ss-stock-expand">Review +</span>
                  </summary>
                  <div className="ss-stock-alert-form">
                    <p className="ss-muted">
                      Remaining: {remaining} {batch.measurement || ""} ·
                      Received: {batch.dateReceived || "—"}
                    </p>
                    <label htmlFor={"date-" + batch.id}>
                      Confirmed use-by date
                    </label>
                    <div className="ss-inline-form">
                      <input
                        id={"date-" + batch.id}
                        type="date"
                        value={
                          stockUseByDrafts[batch.id] || batch.useByDate || ""
                        }
                        onChange={(e) =>
                          setStockUseByDrafts((previous) => ({
                            ...previous,
                            [batch.id]: e.target.value,
                          }))
                        }
                      />
                      <button
                        className="ss-btn ss-btn-secondary"
                        disabled={pending !== null}
                        onClick={() =>
                          run(batch.id, () =>
                            updateUseBy(
                              batch.id,
                              stockUseByDrafts[batch.id] ||
                                batch.useByDate ||
                                "",
                            ),
                          )
                        }
                      >
                        Save date
                      </button>
                    </div>
                    <label htmlFor={"qty-" + batch.id}>
                      Quantity to use or waste
                    </label>
                    <input
                      id={"qty-" + batch.id}
                      type="number"
                      min="0"
                      max={remaining}
                      step={batch.measurement === "kg" ? "0.1" : "1"}
                      value={quantity}
                      placeholder={"Up to " + remaining}
                      onChange={(e) =>
                        setStockActionDrafts((previous) => ({
                          ...previous,
                          [batch.id]: e.target.value,
                        }))
                      }
                    />
                    <div className="ss-stock-actions">
                      <button
                        className="ss-btn ss-btn-secondary"
                        disabled={pending !== null || !quantity}
                        onClick={() =>
                          run(batch.id, () =>
                            adjustStock(batch, "usage", quantity),
                          )
                        }
                      >
                        Use quantity
                      </button>
                      <button
                        className="ss-btn ss-btn-danger"
                        disabled={pending !== null || !quantity}
                        onClick={() =>
                          run(batch.id, () =>
                            adjustStock(batch, "waste", quantity),
                          )
                        }
                      >
                        Waste quantity
                      </button>
                      {batch.useByDate &&
                        batch.needsUseByReview !== true &&
                        daysUntil(batch.useByDate) >= 0 && (
                          <button
                            className="ss-btn ss-btn-quiet"
                            disabled={pending !== null}
                            onClick={() =>
                              run(batch.id, () => acknowledgeStock(batch))
                            }
                          >
                            Acknowledge
                          </button>
                        )}
                    </div>
                  </div>
                </details>
              );
            })}
            {(stockAlerts.length > 3 || failedTemps.length > 3) && (
              <p className="ss-alert-footnote">
                Showing the first 3 alerts of each type. Open stock or
                temperatures to review all records.
              </p>
            )}
          </div>
          {notice && (
            <p className="ss-message ss-message-error" role="alert">
              {notice}
            </p>
          )}
          <button className="ss-panel-link" onClick={() => onOpen("stock")}>
            Review stock <FiArrowRight />
          </button>
        </section>
      </div>
      <div className="ss-tools-heading">
        <div>
          <p className="ss-eyebrow">EVERYTHING IN ITS PLACE</p>
          <h2>Your tools</h2>
        </div>
        <button
          className="ss-btn ss-btn-secondary"
          aria-pressed={editDashboard}
          onClick={() => setEditDashboard((previous) => !previous)}
        >
          <FiSliders />
          {editDashboard ? "Done customising" : "Customise"}
        </button>
      </div>
      {editDashboard && (
        <p className="ss-message">
          Drag the handles to arrange your tools, or focus a handle and use
          Space and the arrow keys. Use the visibility button to show or hide a
          tool.
        </p>
      )}
      {children}
    </div>
  );
}
