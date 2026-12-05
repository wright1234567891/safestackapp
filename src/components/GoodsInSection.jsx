import React, { useEffect, useMemo, useRef, useState } from "react";
import Select from "react-select";
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
} from "firebase/firestore";
import {
  FiArrowLeft,
  FiTruck,
  FiPlus,
  FiTrash2,
  FiPackage,
  FiCheck,
  FiClock,
  FiSearch,
  FiRefreshCw,
  FiUsers,
  FiAlertTriangle,
} from "react-icons/fi";
import { db } from "../firebase";
import useGoodsInData from "./useGoodsInData.js";
import {
  DELIVERY_DAYS,
  MAX_DELIVERY_LINES,
  canManageGoods,
  cleanText,
  freshGoodsDraft,
  freshGoodsLine,
  goodsDateLabel,
  goodsDay,
  goodsError,
  normaliseName,
  prepareGoodsDelivery,
} from "./goodsInModel.js";
import {
  correctGoodsDate,
  postGoodsDelivery,
  toggleGoodsSupplierDay,
} from "./goodsInStore.js";
import "./GoodsInWorkspace.css";

function Field({ label, hint, children, wide = false }) {
  return (
    <label className={`gi-field${wide ? " gi-wide" : ""}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
function Notice({ children, bad = false }) {
  return (
    <div
      className={`gi-notice${bad ? " gi-bad" : ""}`}
      role={bad ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
function Check({ label, value, onChange, disabled }) {
  return (
    <div className="gi-check">
      <div>
        <strong>{label}</strong>
        <small>Record what you checked on this delivery.</small>
      </div>
      <div className="gi-choice" role="group" aria-label={label}>
        {[
          ["YES", "All OK"],
          ["PART", "Some rejected"],
          ["NO", "All rejected"],
        ].map(([key, text]) => (
          <button
            type="button"
            disabled={disabled}
            key={key}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {value === key && <FiCheck aria-hidden="true" />}
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
const outcomeLabel = (record) =>
  record.status === "rejected"
    ? "Rejected · no stock added"
    : record.status === "part-rejected"
      ? "Part accepted"
      : record.schemaVersion >= 2
        ? "Added to stock"
        : record.status || "Recorded";

function DeliveryHistoryCard({ record, site, user, isManager, onCorrected }) {
  const [items, setItems] = useState(record.items || null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const [editing, setEditing] = useState(false),
    [date, setDate] = useState(record.deliveryDate || ""),
    [reason, setReason] = useState(""),
    [saving, setSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function loadDetails(event) {
    if (!event.currentTarget.open || items || loading) return;
    setLoading(true);
    setError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "goodsInLines"),
          where("site", "==", site),
          where("deliveryId", "==", record.id),
        ),
      );
      if (alive.current)
        setItems(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
    } catch (e) {
      if (alive.current) setError(goodsError(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }
  async function saveDate(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await correctGoodsDate({ site, record, date, reason, user });
      if (alive.current) {
        setEditing(false);
        await onCorrected();
      }
    } catch (e) {
      if (alive.current) setError(goodsError(e));
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  return (
    <article className="gi-history-card">
      <div className="gi-card-heading">
        <div>
          <h3>{record.supplier || "Supplier not recorded"}</h3>
          <p>
            {goodsDateLabel(record.deliveryDate)} ·{" "}
            {record.deliveryRef || "No reference"} · {record.lineCount || 0}{" "}
            items
          </p>
        </div>
        <span
          className={`gi-badge${record.rejectedLineCount || record.status === "rejected" ? " gi-amber" : ""}`}
        >
          {outcomeLabel(record)}
        </span>
      </div>
      <details onToggle={loadDetails}>
        <summary>View delivery and checks</summary>
        <div className="gi-meta">
          <span>
            Recorded by <strong>{record.createdBy || "Not recorded"}</strong>
          </span>
          {record.dateCorrectedBy && (
            <span>
              Date corrected by <strong>{record.dateCorrectedBy}</strong>
              {record.dateCorrectionReason &&
                ` · ${record.dateCorrectionReason}`}
            </span>
          )}
        </div>
        {record.receiptChecks ? (
          <div className="gi-saved-checks">
            {[
              ["packaging", "Packaging"],
              ["quality", "Products and condition"],
              ["dates", "Dates and labels"],
            ].map(([key, name]) => (
              <span key={key}>
                {name}:{" "}
                <strong>
                  {{ YES: "All OK", PART: "Some rejected", NO: "All rejected" }[
                    record.receiptChecks[key]
                  ] || "Not recorded"}
                </strong>
              </span>
            ))}
            {record.receiptChecks.correctiveAction && (
              <p>Action: {record.receiptChecks.correctiveAction}</p>
            )}
          </div>
        ) : (
          <Notice>
            This earlier receipt has no delivery-check answers recorded.
          </Notice>
        )}
        {loading && <p className="gi-muted">Loading items…</p>}
        {items && !items.length && (
          <p className="gi-muted">No item detail was found for this receipt.</p>
        )}
        {items?.map((line, index) => (
          <div className="gi-saved-line" key={line.id || index}>
            <div>
              <strong>{line.stockItemName || line.name || "Product"}</strong>
              <small>
                {line.quantity} {line.measurement || "unit"} ·{" "}
                {line.location || "Location not recorded"}
                {line.supplierBatch && ` · Batch ${line.supplierBatch}`}
              </small>
            </div>
            <div>
              <strong>
                {line.outcome === "REJECT"
                  ? "Rejected"
                  : line.outcome === "ACCEPT"
                    ? "Accepted"
                    : "Recorded"}
              </strong>
              <small>
                {line.useByDate
                  ? `Use by ${goodsDateLabel(line.useByDate)}`
                  : "Use-by not recorded"}
                {line.temperature !== null &&
                  line.temperature !== undefined &&
                  ` · ${line.temperature}°C`}
              </small>
              {line.rejectionReason && (
                <small className="gi-warning">{line.rejectionReason}</small>
              )}
            </div>
          </div>
        ))}
        {record.notes && <p className="gi-notes">{record.notes}</p>}
        {isManager && !editing && (
          <button
            type="button"
            className="gi-button"
            onClick={() => {
              setDate(record.deliveryDate || "");
              setEditing(true);
            }}
          >
            Correct received date
          </button>
        )}
        {editing && (
          <form className="gi-date-correction" onSubmit={saveDate}>
            <fieldset disabled={saving}>
              <legend>Correct received date</legend>
              <div className="gi-grid">
                <Field label="Correct received date">
                  <input
                    type="date"
                    required
                    max={goodsDay()}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <Field label="Reason for correction">
                  <input
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain the date correction"
                  />
                </Field>
              </div>
              <p className="gi-muted">
                Updates the linked receipt, batches and movement dates.
                Quantities stay the same and the correction is recorded.
              </p>
              <div className="gi-actions">
                <button className="gi-button gi-primary" type="submit">
                  {saving ? "Saving…" : "Save date correction"}
                </button>
                <button
                  className="gi-button"
                  type="button"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
              </div>
            </fieldset>
          </form>
        )}
        <p className="gi-reference">Receipt {record.id}</p>
      </details>
      {error && <Notice bad>{error}</Notice>}
    </article>
  );
}

function GoodsInWorkspace({
  site,
  goBack,
  user,
  initialDeliveryDate = "",
  initialSupplier = "",
  openingMode = false,
  onDeliverySaved,
}) {
  const [draft, setDraft] = useState(() =>
    freshGoodsDraft(initialDeliveryDate || goodsDay(), initialSupplier),
  );
  const [tab, setTab] = useState("receive"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [showSupplier, setShowSupplier] = useState(false),
    [supplierName, setSupplierName] = useState(""),
    [supplierAddress, setSupplierAddress] = useState(""),
    [supplierBusy, setSupplierBusy] = useState(false);
  const [supplierSearch, setSupplierSearch] = useState(""),
    [scheduleBusy, setScheduleBusy] = useState(""),
    [historySearch, setHistorySearch] = useState(""),
    [historyFilter, setHistoryFilter] = useState("all");
  const inFlight = useRef(false),
    requestId = useRef(crypto.randomUUID()),
    mounted = useRef(true),
    scheduleLock = useRef(false),
    errorBox = useRef(null);
  const log = useGoodsInData(site, draft.deliveryDate),
    isManager = canManageGoods(user);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (error)
      errorBox.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
  }, [error]);
  const stock = useMemo(() => log.data.stockItems || [], [log.data.stockItems]),
    suppliers = useMemo(
      () =>
        [...(log.data.suppliers || [])].sort((a, b) =>
          (a.name || "").localeCompare(b.name || ""),
        ),
      [log.data.suppliers],
    );
  const equipment = log.data.equipment || [],
    options = log.data.adminOptions || [];
  const units = [
    ...new Set(
      [
        "unit",
        "kg",
        "g",
        "litre",
        "ml",
        "slice",
        "portion",
        ...options.filter((o) => o.type === "measurements").map((o) => o.value),
        ...stock.map((item) => item.measurement),
      ].filter(Boolean),
    ),
  ];
  const locations = [
    ...new Set(
      [
        "Ambient",
        ...equipment
          .filter((e) => /fridge|freezer/i.test(e.type || "") && !e.archived)
          .map((e) => e.name || e.type),
        ...options.filter((o) => o.type === "locations").map((o) => o.value),
        ...draft.lines.map((line) => line.location),
      ].filter(Boolean),
    ),
  ];
  const productOptions = useMemo(() => {
    const rows = stock
      .map((item) => ({ value: item.id, label: item.name, item }))
      .sort((a, b) => (a.label || "").localeCompare(b.label || ""));
    const preferred = rows.filter(
      (row) =>
        normaliseName(row.item.supplier) === normaliseName(draft.supplier),
    );
    return preferred.length
      ? [
          { label: "From this supplier", options: preferred },
          {
            label: "Other products",
            options: rows.filter((row) => !preferred.includes(row)),
          },
        ]
      : rows;
  }, [stock, draft.supplier]);
  const bookedNames = new Set(
    log.day.rows.map((row) => normaliseName(row.supplier)),
  );
  const weekday = new Date(`${draft.deliveryDate}T12:00:00Z`).getUTCDay();
  const expected = suppliers.filter((s) =>
    (s.deliveryDays || []).map(Number).includes(weekday),
  );
  const accepted = draft.lines.filter(
      (line) => line.outcome === "ACCEPT",
    ).length,
    rejected = draft.lines.length - accepted;
  const missingDates = draft.lines.filter(
    (line) => line.outcome === "ACCEPT" && !line.useByDate,
  ).length;
  const set = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
  function setLine(id, key, value) {
    setDraft((old) => ({
      ...old,
      lines: old.lines.map((line) =>
        line.id === id ? { ...line, [key]: value } : line,
      ),
    }));
  }
  function chooseProduct(id, option) {
    const item = option?.item;
    setDraft((old) => ({
      ...old,
      lines: old.lines.map((line) =>
        line.id !== id
          ? line
          : {
              ...line,
              stockItemId: item?.id || "",
              name: item?.name || "",
              measurement: item?.measurement || "unit",
              location: item?.location || "Ambient",
              price: item?.price ?? "",
              storage: /freez/i.test(item?.location || "")
                ? "FROZEN"
                : /fridge|chill/i.test(item?.location || "")
                  ? "CHILLED"
                  : "AMBIENT",
              temperature: "",
              temperatureAcceptable: "",
            },
      ),
    }));
  }
  function reset() {
    requestId.current = crypto.randomUUID();
    setDraft(
      freshGoodsDraft(
        openingMode ? initialDeliveryDate || goodsDay() : goodsDay(),
        openingMode ? initialSupplier : "",
      ),
    );
    setError("");
  }
  async function save(event) {
    event.preventDefault();
    if (inFlight.current || log.loading) return;
    setError("");
    setSuccess("");
    let prepared;
    try {
      prepared = prepareGoodsDelivery({
        site,
        user,
        draft,
        stockItems: stock,
        suppliers,
      });
    } catch (e) {
      setError(goodsError(e));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await postGoodsDelivery({
        id: requestId.current,
        prepared,
        user,
      });
      if (!mounted.current) return;
      setSuccess(
        `${prepared.supplier} delivery saved. ${prepared.acceptedLineCount} accepted item${prepared.acceptedLineCount === 1 ? "" : "s"} added to stock${prepared.rejectedLineCount ? `; ${prepared.rejectedLineCount} rejected item${prepared.rejectedLineCount === 1 ? "" : "s"} recorded separately` : ""}.`,
      );
      reset();
      if (openingMode) {
        if (onDeliverySaved) onDeliverySaved(result);
        else goBack?.();
      }
    } catch (e) {
      if (mounted.current) setError(goodsError(e));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function addSupplier(event) {
    event.preventDefault();
    if (supplierBusy) return;
    const name = cleanText(supplierName);
    if (!name) {
      setError("Enter a supplier name.");
      return;
    }
    const existing = suppliers.find(
      (s) => normaliseName(s.name) === normaliseName(name),
    );
    if (existing) {
      set("supplier", existing.name);
      setShowSupplier(false);
      return;
    }
    setSupplierBusy(true);
    setError("");
    try {
      await addDoc(collection(db, "suppliers"), {
        site,
        name,
        address: cleanText(supplierAddress) || null,
        deliveryDays: [],
        createdAt: serverTimestamp(),
        createdBy: user?.uid || user?.id || null,
      });
      if (mounted.current) {
        set("supplier", name);
        setShowSupplier(false);
        setSupplierName("");
        setSupplierAddress("");
        setSuccess(
          `${name} added. A manager can set its delivery days in Suppliers.`,
        );
      }
    } catch (e) {
      if (mounted.current) setError(goodsError(e));
    } finally {
      if (mounted.current) setSupplierBusy(false);
    }
  }
  async function toggleDay(supplier, value) {
    if (!isManager || scheduleLock.current) return;
    scheduleLock.current = true;
    setScheduleBusy(supplier.id);
    setError("");
    try {
      await toggleGoodsSupplierDay({
        site,
        supplierId: supplier.id,
        day: value,
        user,
      });
    } catch (e) {
      if (mounted.current) setError(goodsError(e));
    } finally {
      scheduleLock.current = false;
      if (mounted.current) setScheduleBusy("");
    }
  }
  function changeTab(next) {
    setTab(next);
    setError("");
    if (next === "history" && !log.history.loaded) log.loadHistory(true);
  }
  const historyRows = log.history.rows.filter(
    (record) =>
      (!historySearch ||
        normaliseName(
          [
            record.supplier,
            record.deliveryRef,
            record.notes,
            ...(record.items || []).map(
              (item) => `${item.stockItemName} ${item.supplierBatch || ""}`,
            ),
          ].join(" "),
        ).includes(normaliseName(historySearch))) &&
      (historyFilter === "all" ||
        (historyFilter === "issues" &&
          (record.rejectedLineCount > 0 || record.status === "rejected")) ||
        (historyFilter === "today" && record.deliveryDate === goodsDay())),
  );
  return (
    <section className="gi-workspace">
      <header className="gi-header">
        <div>
          <p className="gi-eyebrow">KITCHEN & STOCK</p>
          <h1>
            Goods in<span>.</span>
          </h1>
          <p>Check deliveries, put stock away and keep a clear record.</p>
        </div>
        {goBack && (
          <button
            className="gi-button"
            type="button"
            onClick={goBack}
            disabled={busy}
          >
            <FiArrowLeft aria-hidden="true" />
            {openingMode ? "Back to checklist" : "Back"}
          </button>
        )}
      </header>
      {openingMode && (
        <Notice>
          <strong>
            Opening checklist ·{" "}
            {goodsDateLabel(initialDeliveryDate || draft.deliveryDate)}
          </strong>
          <p>
            Book in the missed delivery here. Saving returns you to the
            checklist automatically.
          </p>
        </Notice>
      )}
      <nav className="gi-tabs" aria-label="Goods in sections">
        {[
          ["receive", "Receive delivery", FiTruck],
          ["history", "Delivery history", FiClock],
          ["suppliers", "Suppliers", FiUsers],
        ].map(([key, title, icon]) => (
          <button
            type="button"
            key={key}
            disabled={busy}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => changeTab(key)}
          >
            {React.createElement(icon, { "aria-hidden": true })}
            {title}
          </button>
        ))}
      </nav>
      {success && (
        <Notice>
          <FiCheck aria-hidden="true" /> {success}
        </Notice>
      )}
      {Object.entries(log.errors)
        .filter(([, value]) => value)
        .map(([key, value]) => (
          <Notice bad key={key}>
            {key === "adminOptions"
              ? "Custom units and locations could not be loaded. "
              : ""}
            {value}
          </Notice>
        ))}
      {error && (
        <div ref={errorBox}>
          <Notice bad>{error}</Notice>
        </div>
      )}
      {log.loading && (
        <p className="gi-muted" role="status">
          Loading products and suppliers…
        </p>
      )}
      {tab === "receive" && (
        <>
          <div className="gi-stats">
            <div>
              <span>Expected suppliers</span>
              <strong>{expected.length}</strong>
              <small>{goodsDateLabel(draft.deliveryDate)}</small>
            </div>
            <div>
              <span>Deliveries recorded</span>
              <strong>{log.day.ready ? log.day.rows.length : "—"}</strong>
              <small>For the selected date</small>
            </div>
            <div>
              <span>Expected suppliers not booked</span>
              <strong>
                {log.day.ready
                  ? expected.filter(
                      (s) => !bookedNames.has(normaliseName(s.name)),
                    ).length
                  : "—"}
              </strong>
              <small>Delivery exceptions are managed in Checklists</small>
            </div>
          </div>
          {log.day.error && <Notice bad>{log.day.error}</Notice>}
          {expected.length > 0 && (
            <div className="gi-expected">
              <span className="gi-muted">Expected on this date</span>
              <div className="gi-actions">
                {expected.map((s) => (
                  <button
                    type="button"
                    disabled={busy}
                    className={`gi-supplier-shortcut${draft.supplier === s.name ? " gi-selected" : ""}`}
                    key={s.id}
                    onClick={() => set("supplier", s.name)}
                  >
                    {bookedNames.has(normaliseName(s.name)) ? (
                      <FiCheck aria-hidden="true" />
                    ) : (
                      <FiTruck aria-hidden="true" />
                    )}
                    {s.name}
                    {bookedNames.has(normaliseName(s.name)) && (
                      <small>Recorded</small>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
          {showSupplier && (
            <form className="gi-panel gi-add-supplier" onSubmit={addSupplier}>
              <h2>Add supplier</h2>
              <fieldset disabled={supplierBusy}>
                <div className="gi-grid">
                  <Field label="Supplier name">
                    <input
                      required
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                    />
                  </Field>
                  <Field label="Supplier address (optional)">
                    <input
                      value={supplierAddress}
                      onChange={(e) => setSupplierAddress(e.target.value)}
                    />
                  </Field>
                </div>
                <div className="gi-actions">
                  <button type="submit" className="gi-button gi-primary">
                    {supplierBusy ? "Adding…" : "Add supplier"}
                  </button>
                  <button
                    type="button"
                    className="gi-button"
                    onClick={() => setShowSupplier(false)}
                  >
                    Cancel
                  </button>
                </div>
              </fieldset>
            </form>
          )}
          <form onSubmit={save} noValidate>
            <fieldset className="gi-form-body" disabled={busy}>
              <section className="gi-panel">
                <div className="gi-section-heading">
                  <span className="gi-step">1</span>
                  <div>
                    <h2>Delivery details</h2>
                    <p>
                      Choose the supplier and the date the goods actually
                      arrived.
                    </p>
                  </div>
                </div>
                <div className="gi-grid gi-details-grid">
                  <Field label="Supplier">
                    <select
                      value={draft.supplier}
                      onChange={(e) => set("supplier", e.target.value)}
                    >
                      <option value="">Choose supplier</option>
                      {suppliers.map((s) => (
                        <option value={s.name} key={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Received date">
                    <input
                      type="date"
                      max={goodsDay()}
                      disabled={openingMode && !!initialDeliveryDate}
                      value={draft.deliveryDate}
                      onChange={(e) => set("deliveryDate", e.target.value)}
                    />
                  </Field>
                  <Field label="Delivery / invoice reference (optional)">
                    <input
                      value={draft.deliveryRef}
                      onChange={(e) => set("deliveryRef", e.target.value)}
                      placeholder="e.g. INV-1048"
                    />
                  </Field>
                </div>
                <button
                  className="gi-text-button"
                  type="button"
                  onClick={() => setShowSupplier(true)}
                >
                  <FiPlus aria-hidden="true" />
                  Add a supplier
                </button>
              </section>
              <section className="gi-panel">
                <div className="gi-section-heading">
                  <span className="gi-step">2</span>
                  <div>
                    <h2>What arrived?</h2>
                    <p>
                      Search existing products or add a new one. For a
                      part-rejected product, use separate accepted and rejected
                      rows.
                    </p>
                  </div>
                </div>
                <div className="gi-lines">
                  {draft.lines.map((line, index) => (
                    <article
                      className={`gi-line${line.outcome === "REJECT" ? " gi-line-rejected" : ""}`}
                      key={line.id}
                    >
                      <div className="gi-line-heading">
                        <strong>
                          <FiPackage aria-hidden="true" />
                          Item {index + 1}
                        </strong>
                        <div className="gi-actions">
                          <div
                            className="gi-choice"
                            role="group"
                            aria-label={`Item ${index + 1} outcome`}
                          >
                            {[
                              ["ACCEPT", "Accept"],
                              ["REJECT", "Reject"],
                            ].map(([key, title]) => (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={line.outcome === key}
                                onClick={() => setLine(line.id, "outcome", key)}
                              >
                                {title}
                              </button>
                            ))}
                          </div>
                          <button
                            className="gi-icon-button"
                            type="button"
                            disabled={draft.lines.length === 1}
                            aria-label={`Remove item ${index + 1}`}
                            onClick={() =>
                              setDraft((old) => ({
                                ...old,
                                lines: old.lines.filter(
                                  (row) => row.id !== line.id,
                                ),
                              }))
                            }
                          >
                            <FiTrash2 aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="gi-item-main">
                        <div className="gi-field">
                          <div className="gi-product-heading">
                            <label htmlFor={`product-${line.id}`}>
                              Product
                            </label>
                            <button
                              type="button"
                              className="gi-text-button"
                              onClick={() =>
                                setDraft((old) => ({
                                  ...old,
                                  lines: old.lines.map((row) =>
                                    row.id === line.id
                                      ? {
                                          ...freshGoodsLine(),
                                          id: line.id,
                                          mode:
                                            line.mode === "new"
                                              ? "existing"
                                              : "new",
                                        }
                                      : row,
                                  ),
                                }))
                              }
                            >
                              {line.mode === "new"
                                ? "Choose existing"
                                : "+ New product"}
                            </button>
                          </div>
                          {line.mode === "new" ? (
                            <input
                              id={`product-${line.id}`}
                              value={line.name}
                              placeholder="New product name"
                              onChange={(e) =>
                                setLine(line.id, "name", e.target.value)
                              }
                            />
                          ) : (
                            <Select
                              inputId={`product-${line.id}`}
                              className="gi-select"
                              classNamePrefix="gi-product"
                              options={productOptions}
                              value={
                                line.stockItemId
                                  ? {
                                      value: line.stockItemId,
                                      label:
                                        stock.find(
                                          (item) =>
                                            item.id === line.stockItemId,
                                        )?.name || line.name,
                                    }
                                  : null
                              }
                              onChange={(option) =>
                                chooseProduct(line.id, option)
                              }
                              isClearable
                              isDisabled={busy || log.loading}
                              placeholder="Search products…"
                              noOptionsMessage={() =>
                                "No products found. Add a new product."
                              }
                            />
                          )}
                        </div>
                        <Field label="Quantity">
                          <input
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(e) =>
                              setLine(line.id, "quantity", e.target.value)
                            }
                            placeholder="0"
                          />
                        </Field>
                        <Field label="Unit">
                          <select
                            value={line.measurement}
                            disabled={
                              line.mode === "existing" && !!line.stockItemId
                            }
                            onChange={(e) =>
                              setLine(line.id, "measurement", e.target.value)
                            }
                          >
                            {units.map((unit) => (
                              <option key={unit}>{unit}</option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      <div className="gi-grid gi-line-fields">
                        <Field label="Put away in">
                          <select
                            value={line.location}
                            onChange={(e) =>
                              setLine(line.id, "location", e.target.value)
                            }
                          >
                            {locations.map((location) => (
                              <option key={location}>{location}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Storage type">
                          <select
                            value={line.storage}
                            onChange={(e) => {
                              setLine(line.id, "storage", e.target.value);
                              setLine(line.id, "temperatureAcceptable", "");
                            }}
                          >
                            <option value="AMBIENT">Ambient</option>
                            <option value="CHILLED">Chilled</option>
                            <option value="FROZEN">Frozen</option>
                          </select>
                        </Field>
                        <Field label="Use-by date if shown">
                          <input
                            type="date"
                            value={line.useByDate}
                            onChange={(e) =>
                              setLine(line.id, "useByDate", e.target.value)
                            }
                          />
                        </Field>
                      </div>
                      {line.storage !== "AMBIENT" && (
                        <div className="gi-temperature">
                          <Field label="Actual delivery temperature (°C)">
                            <input
                              inputMode="decimal"
                              value={line.temperature}
                              placeholder={
                                line.storage === "FROZEN"
                                  ? "e.g. -19"
                                  : "e.g. 4"
                              }
                              onChange={(e) =>
                                setLine(line.id, "temperature", e.target.value)
                              }
                            />
                          </Field>
                          <Field
                            label="Meets your site delivery temperature procedure?"
                            hint="Use your documented limit for this food. A reading alone is not an automatic pass."
                          >
                            <select
                              value={line.temperatureAcceptable}
                              onChange={(e) =>
                                setLine(
                                  line.id,
                                  "temperatureAcceptable",
                                  e.target.value,
                                )
                              }
                            >
                              <option value="">Choose outcome</option>
                              <option value="YES">
                                Yes · checked against our procedure
                              </option>
                              <option value="NO">No · reject this item</option>
                            </select>
                          </Field>
                        </div>
                      )}
                      {line.outcome === "REJECT" && (
                        <Field
                          label="Why rejected and what happened to the goods?"
                          wide
                        >
                          <textarea
                            value={line.rejectionReason}
                            onChange={(e) =>
                              setLine(
                                line.id,
                                "rejectionReason",
                                e.target.value,
                              )
                            }
                            placeholder="e.g. Packaging damaged; returned to driver and supplier contacted."
                          />
                        </Field>
                      )}
                      <details className="gi-extra">
                        <summary>Batch reference and price</summary>
                        <div className="gi-grid">
                          <Field label="Supplier batch / lot (optional)">
                            <input
                              value={line.supplierBatch}
                              onChange={(e) =>
                                setLine(
                                  line.id,
                                  "supplierBatch",
                                  e.target.value,
                                )
                              }
                            />
                          </Field>
                          <Field label="Price per unit (£, optional)">
                            <input
                              inputMode="decimal"
                              value={line.price}
                              onChange={(e) =>
                                setLine(line.id, "price", e.target.value)
                              }
                            />
                          </Field>
                        </div>
                      </details>
                    </article>
                  ))}
                </div>
                <button
                  type="button"
                  className="gi-button"
                  disabled={draft.lines.length >= MAX_DELIVERY_LINES}
                  onClick={() =>
                    setDraft((old) => ({
                      ...old,
                      lines: [...old.lines, freshGoodsLine()],
                    }))
                  }
                >
                  <FiPlus aria-hidden="true" />
                  Add another item
                </button>
              </section>
              <section className="gi-panel">
                <div className="gi-section-heading">
                  <span className="gi-step">3</span>
                  <div>
                    <h2>Delivery checks</h2>
                    <p>
                      Confirm the checks you actually made before accepting the
                      goods.
                    </p>
                  </div>
                </div>
                <Check
                  label="Packaging intact and clean"
                  value={draft.packaging}
                  onChange={(value) => set("packaging", value)}
                  disabled={busy}
                />
                <Check
                  label="Correct products and acceptable condition"
                  value={draft.quality}
                  onChange={(value) => set("quality", value)}
                  disabled={busy}
                />
                <Check
                  label="Dates and labels checked"
                  value={draft.dates}
                  onChange={(value) => set("dates", value)}
                  disabled={busy}
                />
                {["packaging", "quality", "dates"].some(
                  (key) => draft[key] && draft[key] !== "YES",
                ) && (
                  <Field label="Action taken for failed delivery checks" wide>
                    <textarea
                      value={draft.correctiveAction}
                      onChange={(e) => set("correctiveAction", e.target.value)}
                      placeholder="Record the affected items, action taken and supplier contact."
                    />
                  </Field>
                )}
                <Field label="Delivery notes (optional)" wide>
                  <textarea
                    value={draft.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    placeholder="Anything else the team needs to know"
                  />
                </Field>
              </section>
              {missingDates > 0 && (
                <Notice>
                  <FiAlertTriangle aria-hidden="true" /> {missingDates} accepted
                  item{missingDates === 1 ? " has" : "s have"} no use-by date
                  recorded. {missingDates === 1 ? "It will" : "They will"}{" "}
                  appear in Stock for date review, as before.
                </Notice>
              )}
              <div className="gi-save-bar">
                <div>
                  <strong>
                    {accepted} accepted · {rejected} rejected
                  </strong>
                  <small>
                    Recorded by{" "}
                    {user?.name ||
                      user?.displayName ||
                      user?.email ||
                      "Unknown"}{" "}
                    · {site}
                  </small>
                </div>
                <button
                  className="gi-button gi-primary"
                  type="submit"
                  disabled={busy || log.loading || supplierBusy}
                >
                  {busy
                    ? "Saving delivery…"
                    : openingMode
                      ? "Save & return to checklist"
                      : "Save delivery"}
                </button>
              </div>
            </fieldset>
          </form>
        </>
      )}
      {tab === "history" && (
        <section className="gi-panel">
          <div className="gi-card-heading">
            <div>
              <p className="gi-eyebrow">DELIVERY RECORDS</p>
              <h2>Delivery history</h2>
              <p>
                Accepted goods, rejections and the checks recorded at receipt.
              </p>
            </div>
            <button
              type="button"
              className="gi-button"
              disabled={log.history.loading}
              onClick={() => log.loadHistory(true)}
            >
              <FiRefreshCw aria-hidden="true" />
              Refresh
            </button>
          </div>
          <div className="gi-history-tools">
            <Field label="Search loaded deliveries">
              <div className="gi-search">
                <FiSearch aria-hidden="true" />
                <input
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Supplier, reference, product or batch"
                />
              </div>
            </Field>
            <Field label="Show">
              <select
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
              >
                <option value="all">All deliveries</option>
                <option value="today">Received today</option>
                <option value="issues">With rejected items</option>
              </select>
            </Field>
          </div>
          <p className="gi-muted">
            Searching {log.history.rows.length} loaded receipts. Load older
            deliveries to search further back. Earlier receipts can be searched
            by supplier and reference.
          </p>
          {log.history.error && <Notice bad>{log.history.error}</Notice>}
          {historyRows.map((record) => (
            <DeliveryHistoryCard
              key={record.id}
              record={record}
              site={site}
              user={user}
              isManager={isManager}
              onCorrected={() => log.loadHistory(true)}
            />
          ))}
          {!historyRows.length &&
            !log.history.loading &&
            !log.history.error && (
              <div className="gi-empty">
                <FiTruck aria-hidden="true" />
                <h3>No matching deliveries</h3>
                <p>
                  Saved receipts will appear here. Try another search or load
                  older records.
                </p>
              </div>
            )}
          {log.history.loading && (
            <p role="status" className="gi-muted">
              Loading deliveries…
            </p>
          )}
          {log.history.more && (
            <button
              type="button"
              className="gi-button"
              disabled={log.history.loading}
              onClick={() => log.loadHistory()}
            >
              {log.history.loading ? "Loading…" : "Load older deliveries"}
            </button>
          )}
        </section>
      )}
      {tab === "suppliers" && (
        <section className="gi-panel">
          <div className="gi-card-heading">
            <div>
              <p className="gi-eyebrow">YOUR SUPPLIERS</p>
              <h2>Delivery schedules</h2>
              <p>
                Scheduled days tell the opening checklist which deliveries to
                account for.
              </p>
            </div>
            <span className="gi-badge">{suppliers.length} suppliers</span>
          </div>
          <Field label="Search suppliers">
            <input
              value={supplierSearch}
              onChange={(e) => setSupplierSearch(e.target.value)}
              placeholder="Supplier name"
            />
          </Field>
          {!isManager && (
            <p className="gi-muted">Ask a manager to change delivery days.</p>
          )}
          {suppliers
            .filter((s) =>
              normaliseName(s.name).includes(normaliseName(supplierSearch)),
            )
            .map((s) => (
              <div className="gi-supplier-row" key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {s.address || "Address not recorded"} ·{" "}
                    {(s.deliveryDays || []).length
                      ? "Scheduled delivery"
                      : "Ad hoc delivery"}
                  </small>
                </div>
                <div
                  className="gi-days"
                  role="group"
                  aria-label={`${s.name} delivery days`}
                >
                  {DELIVERY_DAYS.map((day) => (
                    <button
                      type="button"
                      aria-pressed={(s.deliveryDays || [])
                        .map(Number)
                        .includes(day.value)}
                      disabled={!isManager || !!scheduleBusy}
                      key={day.value}
                      onClick={() => toggleDay(s, day.value)}
                    >
                      {scheduleBusy === s.id ? "…" : day.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          {!suppliers.length && (
            <p className="gi-muted">
              Add your first supplier from Receive delivery.
            </p>
          )}
        </section>
      )}
    </section>
  );
}

export default function GoodsInSection(props) {
  return (
    <GoodsInWorkspace
      key={`${props.site}:${props.initialDeliveryDate || ""}:${props.initialSupplier || ""}`}
      {...props}
    />
  );
}
