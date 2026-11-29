import { useEffect, useMemo, useRef, useState } from "react";
import {
  FiArrowRight,
  FiArrowLeft,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiSliders,
  FiThermometer,
  FiPackage,
  FiAlertTriangle,
  FiStar,
  FiGrid,
  FiTruck,
  FiRefreshCw,
} from "react-icons/fi";
import "./Dashboard.css";
import { labelDate } from "./dashboardOverview";

const GROUPS = [
  [
    "Daily operations",
    ["checklists", "temp", "fridgeLog", "cleaning", "cooking"],
  ],
  [
    "Kitchen & stock",
    ["goodsIn", "stock", "production", "preOrders", "wasteLog", "dishes"],
  ],
  ["People & guidance", ["staff", "myRota", "training", "howto"]],
  ["Management", ["reports", "haccpDashboard", "ccp", "equipment", "admin"]],
];
const PERIODS = [
  ["DAILY", "Today"],
  ["WEEKLY", "Week"],
  ["MONTHLY", "Month"],
  ["ALL", "All"],
];
const FILTERS = [
  ["all", "All"],
  ["expired", "Past use-by"],
  ["today", "Today"],
  ["soon", "Next 3 days"],
  ["review", "Date review"],
];
const PERIOD_TITLES = {
  DAILY: "Today’s checklists",
  WEEKLY: "Weekly checklists",
  MONTHLY: "Monthly checklists",
  ALL: "Scheduled checklists",
};
const PERIOD_NOTES = {
  DAILY: "Recorded today",
  WEEKLY: "Recorded within the last 7 days",
  MONTHLY: "Recorded this calendar month",
  ALL: "Daily, weekly and monthly routines",
};
const qty = (value) =>
  Number(value).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const dateText = (value) => {
  const date = labelDate(value);
  return date
    ? new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "Not recorded";
};
const timeText = (value) =>
  value
    ? new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      }).format(value)
    : "";
const labelForBatch = (batch) =>
  batch.category === "expired"
    ? "Past use-by"
    : batch.category === "review"
      ? "Confirm label date"
      : batch.category === "today"
        ? "Use-by today"
        : batch.days === 1
          ? "Use-by tomorrow"
          : "Use-by in " + batch.days + " days";
const batchCode = (batch) =>
  batch.batchCode ||
  batch.batchNumber ||
  "Batch " + String(batch.id).slice(-8).toUpperCase();
function Action({
  children,
  kind = "normal",
  className = "",
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      className={"sso-button sso-button--" + kind + " " + className}
      {...props}
    >
      {children}
    </button>
  );
}
function Badge({ children, tone = "neutral" }) {
  return <span className={"sso-badge sso-badge--" + tone}>{children}</span>;
}

export default function Dashboard({
  user,
  siteLabel,
  overview,
  overviewMode,
  setOverviewMode,
  temperatureSummary,
  failedTemps = [],
  stockAlerts = [],
  retainedStockBatches = 0,
  invalidStockBalances = 0,
  stockUseByDrafts,
  setStockUseByDrafts,
  updateUseBy,
  onOpen,
  editDashboard,
  setEditDashboard,
  error,
  loading,
  tools = [],
  favouriteKeys = [],
  toggleFavourite,
  moveFavourite,
  preferencesLoading,
  preferencesReady,
  preferencesSaving,
  preferencesError,
  retryPreferences,
  recentRecords = [],
  recentRecordsIncomplete,
  widgetsError,
  hasSavedReports,
  children,
}) {
  const [stockFilter, setStockFilter] = useState("all");
  const [showAllTools, setShowAllTools] = useState(false);
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const operation = useRef(false),
    feedback = useRef(null);
  useEffect(() => {
    if (actionError) feedback.current?.focus();
  }, [actionError]);
  const { buckets, totalDue, totalDone, percent, tasks = [] } = overview;
  const dailyRemaining = Math.max(0, buckets.daily.total - buckets.daily.done);
  const unavailable = loading || error;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/London",
    }).format(new Date()),
  );
  const greeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name =
    typeof user === "string"
      ? user.split(" ")[0]
      : (user?.name || user?.displayName || "team").split(" ")[0];
  const canCustomise =
    preferencesReady && !preferencesLoading && !preferencesSaving;
  const catalogVisible = showAllTools || editDashboard;
  const stockCounts = useMemo(() => {
    const counts = {
      all: stockAlerts.length,
      expired: 0,
      review: 0,
      today: 0,
      soon: 0,
    };
    stockAlerts.forEach((batch) => {
      if (batch.category in counts) counts[batch.category]++;
    });
    return counts;
  }, [stockAlerts]);
  const stockGroups = useMemo(() => {
    const grouped = new Map();
    stockAlerts
      .filter(
        (batch) => stockFilter === "all" || batch.category === stockFilter,
      )
      .forEach((batch) => {
        const key = batch.stockItemId || batch.stockItemName;
        if (!grouped.has(key))
          grouped.set(key, { id: key, name: batch.stockItemName, batches: [] });
        grouped.get(key).batches.push(batch);
      });
    return [...grouped.values()];
  }, [stockAlerts, stockFilter]);
  const visibleTasks = tasks
    .filter(
      (task) =>
        overviewMode === "ALL" || task.frequency === overviewMode.toLowerCase(),
    )
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) || a.title.localeCompare(b.title),
    );
  const selectedTools = favouriteKeys
    .map((key) => tools.find((tool) => tool.key === key))
    .filter(Boolean);
  const isManager =
    (user?.role || "").toLowerCase() === "manager" ||
    ["chris", "chloe"].includes((user?.name || "").toLowerCase());

  const saveDate = async (event, batch) => {
    event.preventDefault();
    if (operation.current || unavailable) return;
    operation.current = true;
    setPending(batch.id);
    setNotice("");
    setActionError("");
    try {
      await updateUseBy(
        batch.id,
        stockUseByDrafts[batch.id] || batch.useByDate || "",
      );
      setNotice(
        "The confirmed label date for " +
          batch.stockItemName +
          " was saved with its review record.",
      );
    } catch (failure) {
      setActionError(
        failure.message || "This date could not be saved. Please try again.",
      );
    } finally {
      operation.current = false;
      setPending(null);
    }
  };
  const openStockFilter = (filter) => {
    setStockFilter(filter);
    window.requestAnimationFrame(() =>
      document
        .getElementById("sso-stock-heading")
        ?.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
  };

  return (
    <div className="ss-overview">
      <header className="sso-heading">
        <div>
          <p className="sso-eyebrow">{siteLabel} · YOUR DAILY OVERVIEW</p>
          <h1>
            {greeting}, {name}
            <span>.</span>
          </h1>
          <p className="sso-muted">
            Today’s work, the issues to review and your latest records.
          </p>
        </div>
        <Action onClick={() => onOpen("reports")}>
          <FiArrowRight />
          View records
        </Action>
      </header>
      {(loading || error) && (
        <p
          className={"sso-message " + (error ? "sso-message--error" : "")}
          role={error ? "alert" : "status"}
        >
          {error
            ? "Some venue records could not load. Counts are unavailable until the connection is restored. Reopen this venue to retry."
            : "Loading this venue’s records…"}
        </p>
      )}
      {notice && (
        <p className="sso-message" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p
          className="sso-message sso-message--error"
          role="alert"
          ref={feedback}
          tabIndex={-1}
        >
          {actionError}
        </p>
      )}

      <div className="sso-stats">
        <button
          type="button"
          className="sso-stat sso-stat--primary"
          onClick={() => onOpen("checklists")}
        >
          <span className="sso-stat-label">
            Today’s checklists
            <FiClipboard />
          </span>
          <strong>
            {unavailable ? "—" : buckets.daily.done}
            <small>
              {unavailable ? "" : " / " + buckets.daily.total + " complete"}
            </small>
          </strong>
          <span className="sso-stat-detail">
            {unavailable
              ? "Waiting for records"
              : !buckets.daily.total
                ? "No daily checklists configured"
                : dailyRemaining
                  ? dailyRemaining + " still to complete"
                  : "All daily checklists recorded"}
          </span>
        </button>
        <button
          type="button"
          className="sso-stat"
          onClick={() => onOpen("temp")}
        >
          <span className="sso-stat-label">
            Equipment temperatures
            <FiThermometer />
          </span>
          <strong>
            {unavailable ? "—" : temperatureSummary.recorded}
            <small>
              {unavailable
                ? ""
                : " / " + temperatureSummary.total + " units recorded"}
            </small>
          </strong>
          <span className="sso-stat-detail">
            {unavailable
              ? "Waiting for records"
              : temperatureSummary.total
                ? temperatureSummary.missing.length +
                  " without a reading · " +
                  failedTemps.length +
                  " outside limits"
                : "No fridges or freezers configured"}
          </span>
        </button>
        <button
          type="button"
          className="sso-stat"
          onClick={() => onOpen("stock")}
        >
          <span className="sso-stat-label">
            Stock dates
            <FiPackage />
          </span>
          <strong>
            {unavailable ? "—" : stockAlerts.length}
            <small>{unavailable ? "" : " batches to review"}</small>
          </strong>
          <span className="sso-stat-detail">
            {unavailable
              ? "Waiting for records"
              : "Active batches linked to current stock items"}
          </span>
        </button>
      </div>

      {!unavailable && (
        <div className="sso-priorities">
          {failedTemps.length > 0 && (
            <div className="sso-priority sso-priority--danger">
              <FiThermometer />
              <span>
                <strong>
                  {failedTemps.length} latest temperature{" "}
                  {failedTemps.length === 1 ? "reading is" : "readings are"}{" "}
                  outside limits.
                </strong>{" "}
                Review the reading and recorded action.
              </span>
              <Action kind="quiet" onClick={() => onOpen("temp")}>
                Review
                <FiArrowRight />
              </Action>
            </div>
          )}
          {stockCounts.expired > 0 && (
            <div className="sso-priority sso-priority--danger">
              <FiAlertTriangle />
              <span>
                <strong>
                  {stockCounts.expired}{" "}
                  {stockCounts.expired === 1 ? "batch is" : "batches are"} past
                  use-by.
                </strong>{" "}
                Review the affected stock.
              </span>
              <Action kind="quiet" onClick={() => openStockFilter("expired")}>
                Review
                <FiArrowRight />
              </Action>
            </div>
          )}
          {(temperatureSummary.missing.length > 0 ||
            temperatureSummary.invalid.length > 0) && (
            <div className="sso-priority">
              <FiClock />
              <span>
                <strong>
                  {temperatureSummary.missing.length > 0
                    ? temperatureSummary.missing.length +
                      " " +
                      (temperatureSummary.missing.length === 1
                        ? "unit has"
                        : "units have") +
                      " no temperature reading today."
                    : "Some latest temperature readings need review."}
                </strong>
                {temperatureSummary.invalid.length > 0
                  ? " " +
                    temperatureSummary.invalid.length +
                    " latest readings could not be read."
                  : ""}
              </span>
              <Action kind="quiet" onClick={() => onOpen("temp")}>
                Record
                <FiArrowRight />
              </Action>
            </div>
          )}
        </div>
      )}

      <div className="sso-columns">
        <section className="sso-panel" aria-labelledby="sso-checklist-heading">
          <div className="sso-panel-heading">
            <div>
              <h2 id="sso-checklist-heading">
                {PERIOD_TITLES[overviewMode] || "Scheduled checklists"}
              </h2>
              <p className="sso-small">{PERIOD_NOTES[overviewMode]}</p>
            </div>
            <Badge
              tone={!unavailable && totalDue > totalDone ? "amber" : "neutral"}
            >
              {unavailable
                ? "—"
                : Math.max(0, totalDue - totalDone) + " remaining"}
            </Badge>
          </div>
          <div className="sso-periods" aria-label="Checklist period">
            {PERIODS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={overviewMode === key}
                onClick={() => setOverviewMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {unavailable ? (
            <p className="sso-empty">
              Checklist totals will appear when the venue records are available.
            </p>
          ) : (
            <>
              <div className="sso-progress-label">
                <span>
                  {totalDone} of {totalDue} recorded
                </span>
                <span>{totalDue ? Math.round(percent) + "%" : "—"}</span>
              </div>
              <div
                className="sso-progress"
                role="progressbar"
                aria-label="Scheduled checklists recorded"
                aria-valuemin={0}
                aria-valuemax={totalDue || 1}
                aria-valuenow={totalDone}
              >
                <span style={{ width: (totalDue ? percent : 0) + "%" }} />
              </div>
              <div className="sso-checklist-list">
                {visibleTasks.slice(0, 6).map((task) => (
                  <div className="sso-task" key={task.id}>
                    <span
                      className={
                        "sso-task-state " + (task.done ? "is-done" : "")
                      }
                    >
                      {task.done ? <FiCheckCircle /> : <FiClock />}
                    </span>
                    <div>
                      <strong>{task.title}</strong>
                      <small>
                        {task.done
                          ? "Recorded " +
                            timeText(task.completedAt) +
                            " · " +
                            task.person
                          : task.questionCount
                            ? "Awaiting a record for this period"
                            : "No active questions · review setup"}
                      </small>
                    </div>
                    <Action
                      kind={task.done ? "quiet" : "normal"}
                      aria-label={"Open checklists for " + task.title}
                      onClick={() => onOpen("checklists")}
                    >
                      Open
                      <FiArrowRight />
                    </Action>
                  </div>
                ))}
              </div>
              {!visibleTasks.length && (
                <p className="sso-empty">
                  No checklists are configured for this period.
                </p>
              )}
              {visibleTasks.length > 6 && (
                <p className="sso-small sso-after">
                  Showing 6 of {visibleTasks.length} checklists.
                </p>
              )}
            </>
          )}
          <div className="sso-panel-footer">
            <span className="sso-small">Named, timestamped records</span>
            <Action kind="quiet" onClick={() => onOpen("checklists")}>
              Open checklists
              <FiArrowRight />
            </Action>
          </div>
        </section>

        <section className="sso-panel" aria-labelledby="sso-stock-heading">
          <div className="sso-panel-heading">
            <div>
              <h2 id="sso-stock-heading">Stock that needs attention</h2>
              <p className="sso-small">
                {unavailable
                  ? "Waiting for stock records"
                  : stockAlerts.length +
                    " batches across " +
                    new Set(stockAlerts.map((batch) => batch.stockItemId))
                      .size +
                    " items"}
              </p>
            </div>
            <FiPackage className="sso-heading-icon" />
          </div>
          <div className="sso-filters" aria-label="Stock issue type">
            {FILTERS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={stockFilter === key}
                onClick={() => setStockFilter(key)}
              >
                {label}
                <span>{unavailable ? "—" : stockCounts[key]}</span>
              </button>
            ))}
          </div>
          {unavailable ? (
            <p className="sso-empty">
              Stock alerts will appear when the records are available.
            </p>
          ) : (
            <>
              {stockGroups.slice(0, 4).map((group) => (
                <details
                  className="sso-stock-group"
                  key={stockFilter + ":" + group.id}
                >
                  <summary>
                    <span
                      className={
                        "sso-stock-symbol " +
                        (group.batches[0].category === "expired"
                          ? "is-danger"
                          : "")
                      }
                    >
                      {group.batches[0].category === "expired" ? (
                        <FiAlertTriangle />
                      ) : (
                        <FiPackage />
                      )}
                    </span>
                    <span>
                      <strong>{group.name}</strong>
                      <small>
                        {group.batches.length}{" "}
                        {group.batches.length === 1 ? "batch" : "batches"} ·{" "}
                        {labelForBatch(group.batches[0])}
                      </small>
                    </span>
                    <FiArrowRight className="sso-chevron" />
                  </summary>
                  {group.batches.slice(0, 3).map((batch) => (
                    <div className="sso-batch" key={batch.id}>
                      <div className="sso-batch-meta">
                        <strong>{batchCode(batch)}</strong>
                        <span>
                          {qty(batch.quantityRemaining)} {batch.measurement}
                        </span>
                      </div>
                      <p className="sso-small">
                        {batch.location || "Location not recorded"} · Received{" "}
                        {batch.dateReceived
                          ? dateText(batch.dateReceived)
                          : "date not recorded"}
                      </p>
                      <p className="sso-small">
                        {batch.useByDate
                          ? "Label date " + dateText(batch.useByDate)
                          : "Label date not recorded"}
                      </p>
                      {batch.category === "review" ? (
                        <form
                          className="sso-date-form"
                          onSubmit={(event) => saveDate(event, batch)}
                        >
                          <label htmlFor={"sso-date-" + batch.id}>
                            Confirmed date on the label
                            <input
                              id={"sso-date-" + batch.id}
                              type="date"
                              value={
                                stockUseByDrafts[batch.id] ??
                                batch.useByDate ??
                                ""
                              }
                              required
                              disabled={pending !== null}
                              onChange={(event) => {
                                const value = event.target.value;
                                setStockUseByDrafts((old) => ({
                                  ...old,
                                  [batch.id]: value,
                                }));
                              }}
                            />
                          </label>
                          <Action type="submit" disabled={pending !== null}>
                            {pending === batch.id ? "Saving…" : "Save date"}
                          </Action>
                        </form>
                      ) : (
                        <div className="sso-batch-action">
                          <Badge
                            tone={
                              batch.category === "expired" ? "red" : "amber"
                            }
                          >
                            {labelForBatch(batch)}
                          </Badge>
                          <Action kind="quiet" onClick={() => onOpen("stock")}>
                            Review in Stock
                            <FiArrowRight />
                          </Action>
                        </div>
                      )}
                    </div>
                  ))}
                  {group.batches.length > 3 && (
                    <p className="sso-small sso-after">
                      Showing 3 of {group.batches.length} batches. Open Stock to
                      review the rest.
                    </p>
                  )}
                </details>
              ))}
              {!stockGroups.length && (
                <p className="sso-empty">
                  {stockAlerts.length
                    ? "No active batches in this group."
                    : "No date alerts in the loaded active batch records."}
                </p>
              )}
              {stockGroups.length > 4 && (
                <p className="sso-small sso-after">
                  Showing 4 of {stockGroups.length} items. Open Stock for the
                  full list.
                </p>
              )}
              {invalidStockBalances > 0 && (
                <p className="sso-inline-warning">
                  {invalidStockBalances}{" "}
                  {invalidStockBalances === 1
                    ? "batch balance needs"
                    : "batch balances need"}{" "}
                  review. Check Stock before relying on the displayed totals.
                </p>
              )}
              {isManager && retainedStockBatches > 0 && (
                <details className="sso-retained">
                  <summary>About retained batch records</summary>
                  <p className="sso-small">
                    {retainedStockBatches} retained{" "}
                    {retainedStockBatches === 1 ? "batch does" : "batches do"}{" "}
                    not link to a current stock item and are excluded from this
                    list. Their stored history is retained.
                  </p>
                </details>
              )}
            </>
          )}
          <div className="sso-panel-footer">
            <span className="sso-small">Grouped by item</span>
            <Action kind="quiet" onClick={() => onOpen("stock")}>
              Open Stock
              <FiArrowRight />
            </Action>
          </div>
        </section>
      </div>

      <section className="sso-section" aria-labelledby="sso-shortcuts-heading">
        <div className="sso-section-heading">
          <div>
            <h2 id="sso-shortcuts-heading">Your shortcuts</h2>
            <p className="sso-small">Keep up to six everyday tools close.</p>
          </div>
          <div className="sso-actions">
            <Action
              kind="quiet"
              aria-expanded={catalogVisible}
              aria-controls="sso-tools-catalog"
              onClick={() => {
                if (editDashboard) setEditDashboard(false);
                setShowAllTools(!catalogVisible);
              }}
            >
              <FiGrid />
              {catalogVisible ? "Close tools" : "All tools"}
            </Action>
            <Action
              aria-pressed={editDashboard}
              disabled={!canCustomise}
              onClick={() => setEditDashboard((old) => !old)}
            >
              <FiSliders />
              {editDashboard ? "Done" : "Customise"}
            </Action>
          </div>
        </div>
        {preferencesLoading && (
          <p className="sso-small" role="status">
            Loading your saved shortcuts…
          </p>
        )}
        {preferencesSaving && (
          <p className="sso-small" role="status">
            Saving your preferences…
          </p>
        )}
        {preferencesError && (
          <div className="sso-message sso-message--error" role="alert">
            <span>{preferencesError}</span>
            {!preferencesReady && !preferencesLoading && (
              <Action onClick={retryPreferences}>
                <FiRefreshCw />
                Retry preferences
              </Action>
            )}
          </div>
        )}
        {editDashboard && (
          <p className="sso-editor-note">
            Use the arrows to reorder shortcuts. Star a tool below to pin it, or
            remove its star to make room.
          </p>
        )}
        <div className="sso-shortcuts">
          {selectedTools.map((tool, index) => (
            <div className="sso-shortcut" key={tool.key}>
              <button
                type="button"
                className="sso-tool-button"
                onClick={() => onOpen(tool.key)}
              >
                <span className="sso-tool-icon">{tool.icon}</span>
                <span>
                  <strong>{tool.label}</strong>
                  <small>{tool.description}</small>
                </span>
                <FiArrowRight className="sso-tool-arrow" />
              </button>
              {editDashboard && (
                <div className="sso-shortcut-controls">
                  <Action
                    kind="quiet"
                    aria-label={"Move " + tool.label + " earlier"}
                    disabled={!canCustomise || index === 0}
                    onClick={() => moveFavourite(tool.key, -1)}
                  >
                    <FiArrowLeft />
                  </Action>
                  <Action
                    kind="quiet"
                    aria-label={"Move " + tool.label + " later"}
                    disabled={
                      !canCustomise || index === selectedTools.length - 1
                    }
                    onClick={() => moveFavourite(tool.key, 1)}
                  >
                    <FiArrowRight />
                  </Action>
                  <Action
                    kind="quiet"
                    disabled={!canCustomise}
                    aria-label={"Unpin " + tool.label}
                    onClick={() => toggleFavourite(tool.key)}
                  >
                    <FiStar />
                    Pinned
                  </Action>
                </div>
              )}
            </div>
          ))}
        </div>
        {!selectedTools.length && !preferencesLoading && (
          <p className="sso-empty">
            No shortcuts are pinned. Open Customise to choose your everyday
            tools.
          </p>
        )}
        {catalogVisible && (
          <div id="sso-tools-catalog" className="sso-catalog">
            <div className="sso-catalog-heading">
              <h2>All tools</h2>
              <p className="sso-small">
                Every tool available for your role, organised by task.
              </p>
            </div>
            <div className="sso-catalog-groups">
              {GROUPS.map(([title, keys]) => {
                const group = tools.filter((tool) => keys.includes(tool.key));
                return group.length ? (
                  <section key={title} aria-label={title}>
                    <h3>{title}</h3>
                    {group.map((tool) => (
                      <div className="sso-catalog-row" key={tool.key}>
                        <button type="button" onClick={() => onOpen(tool.key)}>
                          <span>{tool.icon}</span>
                          {tool.label}
                        </button>
                        {editDashboard && (
                          <button
                            type="button"
                            className="sso-pin"
                            aria-pressed={favouriteKeys.includes(tool.key)}
                            aria-label={
                              (favouriteKeys.includes(tool.key)
                                ? "Unpin "
                                : "Pin ") + tool.label
                            }
                            disabled={!canCustomise}
                            onClick={() => toggleFavourite(tool.key)}
                          >
                            <FiStar />
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                ) : null;
              })}
            </div>
          </div>
        )}
      </section>

      <section className="sso-section" aria-labelledby="sso-records-heading">
        <div className="sso-section-heading">
          <div>
            <h2 id="sso-records-heading">Latest checks & deliveries</h2>
            <p className="sso-small">
              Checklist, temperature, cleaning and delivery records.
            </p>
          </div>
          <Action kind="quiet" onClick={() => onOpen("reports")}>
            View records
            <FiArrowRight />
          </Action>
        </div>
        <div className="sso-panel sso-records">
          {(unavailable || recentRecordsIncomplete) && (
            <p className="sso-small sso-records-note">
              Some records are loading or unavailable. This list may be
              incomplete.
            </p>
          )}
          {recentRecords.slice(0, 5).map((record) => (
            <button
              type="button"
              className="sso-record"
              key={record.id}
              onClick={() => onOpen(record.target)}
            >
              <span className="sso-record-icon">
                {record.kind === "temperature" ? (
                  <FiThermometer />
                ) : record.kind === "delivery" ? (
                  <FiTruck />
                ) : (
                  <FiCheckCircle />
                )}
              </span>
              <span>
                <strong>{record.title}</strong>
                <small>
                  {record.detail} · {record.person}
                </small>
              </span>
              <span className="sso-record-time">
                {record.approximateTime
                  ? record.time || "Today"
                  : timeText(record.createdAt)}
                <FiArrowRight />
              </span>
            </button>
          ))}
          {!recentRecords.length &&
            !unavailable &&
            !recentRecordsIncomplete && (
              <p className="sso-empty">
                No checks or deliveries have been recorded today.
              </p>
            )}
        </div>
      </section>

      {hasSavedReports || editDashboard ? (
        <section className="sso-section sso-saved-widgets">
          <div className="sso-section-heading">
            <h2>Saved dashboard widgets</h2>
          </div>
          {widgetsError && (
            <p className="sso-inline-warning">
              Saved report widgets could not load. Reopen this venue to retry.
            </p>
          )}
          {editDashboard && (
            <p className="sso-small sso-after">
              Drag widget handles to reorder, or use Space and the arrow keys.
              Visibility controls apply to these widgets.
            </p>
          )}
          {children}
        </section>
      ) : (
        <details className="sso-section sso-widget-drawer">
          <summary>Saved dashboard widgets</summary>
          {widgetsError && (
            <p className="sso-inline-warning">
              Saved report widgets could not load. Reopen this venue to retry.
            </p>
          )}
          {children}
        </details>
      )}
    </div>
  );
}
