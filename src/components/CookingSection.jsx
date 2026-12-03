import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FaThermometerHalf,
  FaShieldAlt,
  FaPlus,
  FaHistory,
  FaSlidersH,
} from "react-icons/fa";
import { Header, Notice, Badge, Field } from "./HaccpUi";
import { isManager } from "./haccpModel";
import { dayKey, recordDate, formatDate, dateValue } from "./haccpDates";
import {
  PROCESS_TYPES,
  PACKING_CHECKS,
  processName,
  localDateTime,
  makeProcessEntry,
  applicableProcessMethods,
  processNumber,
  firebaseIndexUrl,
} from "./cookingModel";
import {
  saveCookingRecord,
  setCookingEquipmentVisibility,
} from "./cookingStore";
import useCookingLog from "./useCookingLog";
import haccpSaveError from "./haccpSaveError";
import "./CookingWorkspace.css";
const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const fresh = (type = "COOK", equipmentId = "") => ({
  processType: type,
  processStage: "START",
  equipmentId,
  product: "",
  batchRef: `B-${dayKey().replaceAll("-", "")}-${uid().slice(0, 6)}`,
  checkedAtLocal: localDateTime(),
  value: "",
  holdSeconds: "",
  fullProcedure: "",
  notes: "",
  corrective: "",
  disposition: "",
  useBy: "",
  packingChecks: {},
});
const vac = (e) => e.type === "VacPack" || /vac|pack/i.test(e.name || "");
const forProcess = (e, type) =>
  type === "VAC_PACK"
    ? vac(e)
    : type === "COOLING"
      ? !vac(e)
      : e.type === "Cooking" && !vac(e);
const outcomeTone = (r) =>
  r === "FAIL" ? "bad" : r === "PASS" ? "good" : "warn";
const outcomeName = (r) =>
  ({
    PASS: "Within captured site criteria",
    FAIL: "Action required",
    UNKNOWN: "Needs review",
    RECORDED: "Recorded · no control connected",
    PENDING: "Cooling in progress",
  })[r] || "Recorded";
export default function CookingSection({
  site,
  user,
  goBack,
  onOpenHaccp,
  onOpenCcp,
  initialProcessType = "",
  onInitialProcessOpened,
  returnToHaccp = false,
}) {
  const log = useCookingLog(site),
    [tab, setTab] = useState("record"),
    [draft, setDraft] = useState(() => fresh()),
    [saving, setSaving] = useState(false),
    [waiting, setWaiting] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(null),
    [detail, setDetail] = useState(null),
    [eqBusy, setEqBusy] = useState(""),
    [eqError, setEqError] = useState("");
  const request = useRef(uid()),
    busy = useRef(false),
    opened = useRef(""),
    generation = useRef(0),
    venue = useRef(site);
  venue.current = site;
  const manager = isManager(user),
    visible = log.equipment.filter((e) => e.cookingEnabled !== false),
    equipmentOptions = visible.filter((e) => forProcess(e, draft.processType));
  useEffect(() => {
    generation.current++;
    busy.current = false;
    setSaving(false);
    setEqBusy("");
    setEqError("");
    setDraft(fresh());
    setTab("record");
    setDetail(null);
    setError("");
    setSaved(null);
    request.current = uid();
    opened.current = "";
  }, [site]);
  useEffect(() => {
    if (
      initialProcessType &&
      PROCESS_TYPES[initialProcessType] &&
      opened.current !== `${site}:${initialProcessType}`
    ) {
      setDraft(fresh(initialProcessType));
      setTab("record");
      opened.current = `${site}:${initialProcessType}`;
      onInitialProcessOpened?.();
    }
  }, [site, initialProcessType, onInitialProcessOpened]);
  useEffect(() => {
    if (!saving) {
      setWaiting(false);
      return;
    }
    const t = setTimeout(() => setWaiting(true), 15000);
    return () => clearTimeout(t);
  }, [saving]);
  const blocked =
    log.loading ||
    log.errors.length > 0 ||
    log.cached ||
    (draft.processType === "COOLING" && !!log.openError) ||
    saving;
  const set = (key, value) => {
    setDraft((old) => ({ ...old, [key]: value }));
    setError("");
    setSaved(null);
  };
  const matching = useMemo(() => {
    const when = dateValue(draft.checkedAtLocal);
    return when
      ? applicableProcessMethods(
          log.methods,
          { ...draft, checkedAt: when },
          site,
        )
      : [];
  }, [draft, log.methods, site]);
  const recentFoods = [
    ...new Set(
      log.records
        .filter((r) => r.processType === draft.processType)
        .map((r) => r.product)
        .filter(Boolean),
    ),
  ].slice(0, 4);
  const preview = useMemo(() => {
    try {
      return makeProcessEntry(draft, {
        site,
        user,
        equipment: log.equipment,
        methods: log.methods,
        now: log.now,
        preview: true,
      });
    } catch {
      return null;
    }
  }, [draft, site, user, log.equipment, log.methods, log.now]);
  const failuresToday = log.records.filter(
    (r) =>
      r.result === "FAIL" &&
      recordDate(r) &&
      dayKey(recordDate(r)) === dayKey(log.now),
  );
  const legacy = useMemo(
    () =>
      log.equipment
        .flatMap((eq) =>
          (eq.records || []).map((r) => ({
            ...r,
            id: `legacy:${eq.id}:${r.id || r.createdAt?.seconds || r.date + ":" + r.time}`,
            equipmentName: eq.name,
            completedBy: r.person,
            legacy: true,
          })),
        )
        .sort((a, b) => (recordDate(b) || 0) - (recordDate(a) || 0))
        .slice(0, 80),
    [log.equipment],
  );
  const changeProcess = (type) => {
    setDraft((old) =>
      fresh(
        type,
        equipmentOptions.some(
          (e) => e.id === old.equipmentId && forProcess(e, type),
        )
          ? old.equipmentId
          : "",
      ),
    );
    request.current = uid();
    setError("");
    setSaved(null);
  };
  const finish = (start) => {
    setDraft({
      ...fresh("COOLING", start.equipmentId),
      processStage: "FINISH",
      product: start.product,
      batchRef: start.batchRef,
      startRecordId: start.id,
      startedAtLocal: localDateTime(dateValue(start.checkedAt)),
      startTemperature: start.observedValue,
    });
    request.current = uid();
    setTab("record");
    setSaved(null);
    setError("");
  };
  const save = async (e) => {
    e.preventDefault();
    if (blocked || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    setSaved(null);
    const saveSite = site,
      token = generation.current;
    try {
      const result = await saveCookingRecord({
        id: request.current,
        site,
        user,
        draft,
        equipment: log.equipment,
        methods: log.methods,
      });
      if (venue.current !== saveSite) return;
      setSaved(result);
      setDraft(fresh(draft.processType, draft.equipmentId));
      request.current = uid();
    } catch (e) {
      if (venue.current === saveSite) setError(haccpSaveError(e));
    } finally {
      if (generation.current === token) {
        busy.current = false;
        if (venue.current === saveSite) setSaving(false);
      }
    }
  };
  const visibility = async (eq, enabled) => {
    if (eqBusy) return;
    const equipmentSite = site;
    setEqBusy(eq.id);
    setEqError("");
    try {
      await setCookingEquipmentVisibility({ id: eq.id, site, user, enabled });
    } catch (e) {
      if (venue.current === equipmentSite) setEqError(haccpSaveError(e));
    } finally {
      if (venue.current === equipmentSite) setEqBusy("");
    }
  };
  return (
    <section
      className="hc-workspace cooking-workspace"
      aria-label="Cooking and cooling records"
    >
      <Header
        eyebrow="Kitchen records"
        title="Cooking & cooling"
        description="Record the food, measurements and action once. Connected HACCP controls use the same original evidence."
        goBack={saving ? undefined : goBack}
      >
        {onOpenHaccp && (
          <button className="hc-button" disabled={saving} onClick={onOpenHaccp}>
            <FaShieldAlt />{" "}
            {returnToHaccp ? "Return to HACCP" : "HACCP overview"}
          </button>
        )}
      </Header>
      {log.loading && (
        <Notice>Loading your venue’s equipment and controls…</Notice>
      )}
      {!!log.errors.length && (
        <Notice tone="bad">
          Equipment or HACCP controls could not be loaded. Your entry cannot be
          saved until venue data is available. {manager && log.errors.join(" ")}
        </Notice>
      )}
      {log.cached && (
        <Notice tone="warn">
          Waiting for confirmed venue data from Firebase before recording a
          check.
        </Notice>
      )}
      <div className="hc-stats cook-stats">
        <div className="hc-stat">
          <small>Cooling in progress</small>
          <strong>{log.open.length}</strong>
          <small>Each batch needs a finish reading</small>
        </div>
        <div className="hc-stat">
          <small>Recent checks today</small>
          <strong>
            {
              log.records.filter(
                (r) =>
                  recordDate(r) && dayKey(recordDate(r)) === dayKey(log.now),
              ).length
            }
          </strong>
          <small>From the latest loaded records</small>
        </div>
        <div className="hc-stat">
          <small>Failed checks today</small>
          <strong>{failuresToday.length}</strong>
          <small>Original outcomes remain in history</small>
        </div>
      </div>
      <div className="hc-tabs" role="group" aria-label="Cooking log views">
        <button
          className={`hc-button ${tab === "record" ? "hc-primary" : ""}`}
          disabled={saving}
          onClick={() => setTab("record")}
        >
          <FaPlus /> Record check
        </button>
        <button
          className={`hc-button ${tab === "history" ? "hc-primary" : ""}`}
          disabled={saving}
          onClick={() => setTab("history")}
        >
          <FaHistory /> History
        </button>
        {manager && (
          <button
            className={`hc-button ${tab === "equipment" ? "hc-primary" : ""}`}
            disabled={saving}
            onClick={() => setTab("equipment")}
          >
            <FaSlidersH /> Equipment shown here
          </button>
        )}
      </div>
      {log.openError && (
        <Notice tone="bad">
          Cooling batches could not be loaded. New cooling checks are paused
          until the batch list is available.
          {manager && (
            <details>
              <summary>Manager setup details</summary>
              {log.openError}
              {firebaseIndexUrl(log.openError) && (
                <p>
                  <a
                    href={firebaseIndexUrl(log.openError)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open Firebase index setup
                  </a>
                </p>
              )}
            </details>
          )}
        </Notice>
      )}
      {log.open.length > 0 && (
        <section className="hc-panel">
          <div className="hc-panel-head">
            <div>
              <p className="hc-eyebrow">Follow through</p>
              <h2>Finish cooling batches</h2>
            </div>
            <Badge tone="warn">{log.open.length} open</Badge>
          </div>
          <div className="cook-batches">
            {log.open.map((r) => {
              const elapsed = Math.max(
                  0,
                  Math.floor((log.now - dateValue(r.checkedAt)) / 60000),
                ),
                targets = (r.coveredMethods || [])
                  .map((m) =>
                    processNumber(m.methodSnapshot?.processTimeLimitMinutes),
                  )
                  .filter((n) => n !== null && n > 0),
                target = targets.length ? Math.min(...targets) : null;
              return (
                <div className="cook-batch" key={r.id}>
                  <div>
                    <h3>{r.product}</h3>
                    <p>
                      {r.batchRef} · {r.equipmentName}
                    </p>
                    <p>
                      {r.observedValue}°C at {formatDate(r.checkedAt)} ·{" "}
                      {elapsed} minutes elapsed
                    </p>
                    <Badge tone={target && elapsed > target ? "bad" : "warn"}>
                      {target
                        ? elapsed > target
                          ? `Finish not recorded within the ${target}-minute site limit`
                          : `${target}-minute site limit`
                        : "Site time limit not configured"}
                    </Badge>
                  </div>
                  <button
                    className="hc-button hc-primary"
                    disabled={saving}
                    onClick={() => finish(r)}
                  >
                    Finish cooling
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {tab === "record" && (
        <>
          {saved && (
            <Notice tone={saved.result === "FAIL" ? "warn" : "good"}>
              <strong>
                {saved.alreadySaved
                  ? "Original record confirmed."
                  : "Check saved."}
              </strong>{" "}
              {outcomeName(saved.result)}.{" "}
              {saved.coveredMethods.length
                ? `${saved.coveredMethods.length} linked control${saved.coveredMethods.length === 1 ? "" : "s"} use this record.`
                : "This is a process record; no HACCP control was connected to it."}{" "}
              <span className="cook-reference">Reference: {saved.id}</span>
            </Notice>
          )}
          <section className="hc-panel">
            <p className="hc-eyebrow">What are you recording?</p>
            <div className="cook-processes">
              {Object.entries(PROCESS_TYPES).map(([type, label]) => (
                <button
                  className={`cook-process ${draft.processType === type ? "is-active" : ""}`}
                  aria-pressed={draft.processType === type}
                  disabled={saving}
                  key={type}
                  onClick={() => changeProcess(type)}
                >
                  <FaThermometerHalf aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
            {!log.loading &&
              !equipmentOptions.length &&
              draft.processStage !== "FINISH" && (
                <Notice tone="warn">
                  No equipment is enabled for this process. A manager can
                  restore equipment under Equipment shown here, or add it in Add
                  Equipment.
                </Notice>
              )}
            <form onSubmit={save} className="cook-form">
              <div className="hc-panel-head">
                <div>
                  <h2>
                    {draft.processType === "COOLING"
                      ? draft.processStage === "FINISH"
                        ? "Finish cooling"
                        : "Start cooling"
                      : processName(draft.processType)}
                  </h2>
                  <p className="hc-muted">
                    {draft.processType === "COOLING"
                      ? "Record the start now, then finish this same batch with its final food temperature."
                      : "Use the actual food reading and your site’s documented procedure."}
                  </p>
                </div>
              </div>
              <div className="hc-fields">
                <Field label="Food / product" wide>
                  <input
                    value={draft.product}
                    disabled={saving || draft.processStage === "FINISH"}
                    onChange={(e) => set("product", e.target.value)}
                    placeholder="e.g. baked eggs, soup, cooked chicken"
                    required
                  />
                </Field>
                {recentFoods.length > 0 && draft.processStage !== "FINISH" && (
                  <div className="hc-wide cook-quick-foods">
                    <span>Recent foods</span>
                    {recentFoods.map((food) => (
                      <button
                        type="button"
                        className="hc-button"
                        disabled={saving}
                        key={food}
                        onClick={() => set("product", food)}
                      >
                        {food}
                      </button>
                    ))}
                  </div>
                )}
                <Field label="Equipment used">
                  <select
                    value={draft.equipmentId}
                    disabled={saving || draft.processStage === "FINISH"}
                    onChange={(e) => set("equipmentId", e.target.value)}
                    required
                  >
                    <option value="">Choose equipment</option>
                    {(draft.processStage === "FINISH"
                      ? log.equipment
                      : equipmentOptions
                    ).map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name}
                        {eq.cookingEnabled === false
                          ? " · removed from new checks"
                          : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Batch reference"
                  hint="A reference is provided; use your own production or batch reference if needed."
                >
                  <input
                    value={draft.batchRef}
                    disabled={saving || draft.processStage === "FINISH"}
                    onChange={(e) => set("batchRef", e.target.value)}
                    required
                  />
                </Field>
                {draft.processType === "COOLING" &&
                  draft.processStage === "FINISH" && (
                    <div className="hc-inset hc-wide">
                      <strong>Original cooling start</strong>
                      <p>
                        {draft.startTemperature}°C ·{" "}
                        {formatDate(new Date(draft.startedAtLocal))}
                      </p>
                      <p>The original start reading is retained.</p>
                    </div>
                  )}
                <Field
                  label={
                    draft.processType === "COOLING"
                      ? draft.processStage === "FINISH"
                        ? "Finish time"
                        : "Start time"
                      : "Checked at"
                  }
                >
                  <input
                    type="datetime-local"
                    step="1"
                    max={localDateTime()}
                    value={draft.checkedAtLocal}
                    disabled={saving}
                    onChange={(e) => set("checkedAtLocal", e.target.value)}
                    required
                  />
                </Field>
                <Field
                  label={
                    draft.processType === "COOLING"
                      ? draft.processStage === "FINISH"
                        ? "Final food temperature (°C)"
                        : "Starting food temperature (°C)"
                      : `Food temperature (°C)${draft.processType === "VAC_PACK" ? " · if required by your control" : ""}`
                  }
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.value}
                    disabled={saving}
                    onChange={(e) => set("value", e.target.value)}
                    placeholder="Enter measured temperature"
                    required={
                      draft.processType !== "VAC_PACK" &&
                      draft.fullProcedure !== "NO"
                    }
                  />
                </Field>
                {["COOK", "REHEAT"].includes(draft.processType) && (
                  <Field
                    label="Hold time (seconds)"
                    hint="Record the actual time at the measured temperature when your site procedure requires it."
                  >
                    <input
                      inputMode="decimal"
                      value={draft.holdSeconds}
                      disabled={saving}
                      onChange={(e) => set("holdSeconds", e.target.value)}
                      placeholder="According to your site procedure"
                    />
                  </Field>
                )}
                {draft.processType === "VAC_PACK" && (
                  <>
                    <Field
                      label="Use-by date"
                      hint="Use the validated site shelf life. SafeStack does not generate or extend it."
                    >
                      <input
                        type="date"
                        min={draft.checkedAtLocal.slice(0, 10)}
                        value={draft.useBy}
                        disabled={saving}
                        onChange={(e) => set("useBy", e.target.value)}
                        required
                      />
                    </Field>
                    {Object.entries(PACKING_CHECKS).map(([key, label]) => (
                      <Field label={label} key={key}>
                        <select
                          value={draft.packingChecks[key] || ""}
                          disabled={saving}
                          onChange={(e) =>
                            set("packingChecks", {
                              ...draft.packingChecks,
                              [key]: e.target.value,
                            })
                          }
                          required
                        >
                          <option value="">Choose answer</option>
                          <option value="YES">Yes</option>
                          <option value="NO">No · action required</option>
                        </select>
                      </Field>
                    ))}
                  </>
                )}
                <div className="hc-wide cook-controls">
                  <h3>Connected HACCP controls</h3>
                  {matching.length ? (
                    matching.map((m) => (
                      <div className="hc-inset" key={m.id}>
                        <strong>{m.name}</strong>
                        <p>
                          {m.businessProcedure ||
                            "Site procedure still needs completing."}
                        </p>
                        <p>
                          <strong>Full limit:</strong>{" "}
                          {m.limitText || "Not documented"}
                        </p>
                        <p className="hc-muted">
                          {m.limitMin !== "" && m.limitMin != null
                            ? `Minimum ${m.limitMin}${m.limitUnit} · `
                            : ""}
                          {m.limitMax !== "" && m.limitMax != null
                            ? `Maximum ${m.limitMax}${m.limitUnit} · `
                            : ""}
                          {m.monitoringProcessType === "COOLING"
                            ? `Cooling within ${m.processTimeLimitMinutes || "not set"} minutes`
                            : m.processHoldSeconds !== ""
                              ? `Hold for ${m.processHoldSeconds || "not set"} seconds`
                              : ""}
                        </p>
                      </div>
                    ))
                  ) : (
                    <Notice tone="warn">
                      No control is connected to this process and equipment. You
                      can record the check; it will not mark an unrelated HACCP
                      control as complete.{" "}
                      {manager && onOpenCcp && (
                        <button
                          type="button"
                          className="hc-button"
                          disabled={saving}
                          onClick={onOpenCcp}
                        >
                          Set up connection in CCPs
                        </button>
                      )}
                    </Notice>
                  )}
                </div>
                {!(
                  draft.processType === "COOLING" &&
                  draft.processStage === "START"
                ) && (
                  <Field
                    label="Was the full site procedure followed?"
                    wide
                    hint="Include all time, temperature and other requirements shown in the documented control."
                  >
                    <select
                      value={draft.fullProcedure}
                      disabled={saving}
                      onChange={(e) => set("fullProcedure", e.target.value)}
                      required
                    >
                      <option value="">Choose answer</option>
                      <option value="YES">
                        Yes · checked for this batch / event
                      </option>
                      <option value="NO">No · record the action taken</option>
                    </select>
                  </Field>
                )}
                <Field label="Notes (optional)" wide>
                  <textarea
                    rows="2"
                    value={draft.notes}
                    disabled={saving}
                    onChange={(e) => set("notes", e.target.value)}
                  />
                </Field>
                {(preview?.result === "FAIL" ||
                  draft.fullProcedure === "NO") && (
                  <>
                    <Notice tone="bad">
                      This check needs corrective action. Record the actual
                      reading and follow the site procedure; the failed
                      observation will remain visible.
                    </Notice>
                    <Field label="Corrective action taken" wide>
                      <textarea
                        value={draft.corrective}
                        disabled={saving}
                        onChange={(e) => set("corrective", e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="What happened to the food?">
                      <select
                        value={draft.disposition}
                        disabled={saving}
                        onChange={(e) => set("disposition", e.target.value)}
                        required
                      >
                        <option value="">Choose action</option>
                        <option>Held / isolated for assessment</option>
                        <option>Further processing and recheck</option>
                        <option>Discarded</option>
                        <option>Manager assessed under site procedure</option>
                      </select>
                    </Field>
                  </>
                )}
              </div>
              {preview && (
                <Notice tone={outcomeTone(preview.result)}>
                  {outcomeName(preview.result)}
                  {preview.result === "PASS"
                    ? ". Applies to this named batch / event only."
                    : ""}
                </Notice>
              )}
              <Notice tone="bad">{error}</Notice>
              {saving && (
                <Notice tone={waiting ? "warn" : "info"}>
                  {waiting
                    ? "Still waiting for Firebase confirmation. Keep this page open; a second save is blocked."
                    : "Saving this check…"}
                </Notice>
              )}
              <div className="hc-actions cook-submit">
                <button className="hc-button hc-primary" disabled={blocked}>
                  {saving
                    ? "Saving…"
                    : draft.processType === "COOLING" &&
                        draft.processStage === "START"
                      ? "Save cooling start"
                      : "Save check"}
                </button>
                <span className="hc-muted">
                  Recorded by{" "}
                  {typeof user === "string"
                    ? user
                    : user?.displayName || user?.name || "signed-in staff"}
                </span>
              </div>
            </form>
          </section>
        </>
      )}
      {tab === "history" && (
        <section className="hc-panel">
          <div className="hc-panel-head">
            <div>
              <p className="hc-eyebrow">Original evidence</p>
              <h2>Recent checks</h2>
              <p className="hc-muted">
                Measurements, people, outcomes and control versions remain
                attached to the original record.
              </p>
            </div>
          </div>
          {log.historyError && (
            <Notice tone="bad">
              Record history could not be loaded.{" "}
              {manager && (
                <details>
                  <summary>Manager setup details</summary>
                  {log.historyError}
                  {firebaseIndexUrl(log.historyError) && (
                    <p>
                      <a
                        href={firebaseIndexUrl(log.historyError)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open Firebase index setup
                      </a>
                    </p>
                  )}
                </details>
              )}
            </Notice>
          )}
          {!log.records.length && !log.historyError && (
            <p>No new process checks recorded yet.</p>
          )}
          {log.records.map((r) => (
            <details className="cook-history" key={r.id}>
              <summary>
                <span>
                  <strong>{r.product}</strong>
                  <small>
                    {processName(r.processType)} · {r.batchRef} ·{" "}
                    {formatDate(r.checkedAt)}
                  </small>
                </span>
                <Badge tone={outcomeTone(r.result)}>
                  {r.processStage === "START" && r.processState === "COMPLETE"
                    ? "Cooling start · finished"
                    : outcomeName(r.result)}
                </Badge>
              </summary>
              <dl>
                <dt>Equipment</dt>
                <dd>{r.equipmentName}</dd>
                <dt>Reading</dt>
                <dd>
                  {r.observedValue !== ""
                    ? `${r.observedValue} ${r.unit}`
                    : "Not recorded"}
                </dd>
                <dt>Recorded by</dt>
                <dd>{r.completedBy}</dd>
                {r.startedAt && (
                  <>
                    <dt>Cooling start</dt>
                    <dd>
                      {r.startTemperature}°C · {formatDate(r.startedAt)}
                    </dd>
                  </>
                )}
                {r.holdSeconds && (
                  <>
                    <dt>Hold time</dt>
                    <dd>{r.holdSeconds} seconds</dd>
                  </>
                )}
                {r.useBy && (
                  <>
                    <dt>Use-by</dt>
                    <dd>{r.useBy}</dd>
                  </>
                )}
                {r.packingChecks &&
                  Object.entries(PACKING_CHECKS).map(([key, label]) => (
                    <React.Fragment key={key}>
                      <dt>{label}</dt>
                      <dd>
                        {r.packingChecks[key] === true
                          ? "Yes"
                          : r.packingChecks[key] === false
                            ? "No"
                            : "Not recorded"}
                      </dd>
                    </React.Fragment>
                  ))}
                <dt>Notes</dt>
                <dd>{r.notes || "None"}</dd>
                {r.correctiveActionTaken && (
                  <>
                    <dt>Corrective action</dt>
                    <dd>
                      {r.correctiveActionTaken} · {r.foodDisposition}
                    </dd>
                  </>
                )}
                <dt>Connected methods</dt>
                <dd>
                  {r.coveredMethods
                    .map((m) => `${m.methodName}: ${m.result} — ${m.reason}`)
                    .join("\n") || "No methods connected at the time"}
                </dd>
                <dt>Record reference</dt>
                <dd className="cook-reference">{r.id}</dd>
              </dl>
            </details>
          ))}
          {log.pageError && <Notice tone="bad">{log.pageError}</Notice>}
          {log.more && (
            <button
              className="hc-button"
              onClick={log.loadMore}
              disabled={log.paging}
            >
              {log.paging ? "Loading…" : "Load older checks"}
            </button>
          )}
          <details className="cook-legacy">
            <summary>
              Earlier equipment records ({legacy.length}
              {legacy.length === 80 ? "+" : ""} shown)
            </summary>
            <p className="hc-muted">
              These historical records are retained. They are not
              retrospectively assigned to newly connected controls.
            </p>
            {legacy.map((r, i) => (
              <button
                className="cook-legacy-row"
                key={`${r.id}:${i}`}
                onClick={() => setDetail(r)}
              >
                <strong>{r.meta?.product || r.equipmentName}</strong>
                <span>
                  {r.type} · {r.value || ""} {r.unit || ""} · {r.date} {r.time}{" "}
                  · {r.completedBy}
                </span>
              </button>
            ))}
          </details>
        </section>
      )}
      {detail && (
        <section className="hc-panel">
          <h2>Earlier record · {detail.equipmentName}</h2>
          <p>
            {detail.meta?.product || detail.type} · {detail.value || ""}{" "}
            {detail.unit || ""}
          </p>
          <p>
            {detail.date} {detail.time} · {detail.completedBy}
          </p>
          <p>{detail.notes || "No notes"}</p>
          {detail.meta &&
            Object.entries(detail.meta).map(([k, v]) => (
              <p key={k}>
                {k}: {String(v)}
              </p>
            ))}
          <button className="hc-button" onClick={() => setDetail(null)}>
            Close record
          </button>
        </section>
      )}
      {tab === "equipment" && manager && (
        <section className="hc-panel">
          <p className="hc-eyebrow">Manager controls</p>
          <h2>Equipment shown to staff</h2>
          <p className="hc-muted">
            Remove equipment from new checks here, then restore it if needed.
            Its records and open cooling batches remain available.
          </p>
          <Notice tone="bad">{eqError}</Notice>
          {log.equipment.map((eq) => (
            <div className="cook-equipment-row" key={eq.id}>
              <div>
                <strong>{eq.name}</strong>
                <p>
                  {eq.type} ·{" "}
                  {eq.cookingEnabled === false
                    ? "Removed from new checks"
                    : "Available for staff"}
                </p>
              </div>
              <button
                className="hc-button"
                disabled={!!eqBusy}
                onClick={() => visibility(eq, eq.cookingEnabled === false)}
              >
                {eqBusy === eq.id
                  ? "Saving…"
                  : eq.cookingEnabled === false
                    ? "Restore"
                    : "Remove from this section"}
              </button>
            </div>
          ))}
          {!log.equipment.length && (
            <p>Add the venue’s equipment in Add Equipment to begin.</p>
          )}
        </section>
      )}
    </section>
  );
}
