import React, { useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  Timestamp,
  addDoc,
} from "firebase/firestore";
import { FaClipboardCheck, FaFilePdf, FaSlidersH } from "react-icons/fa";
import { db } from "../firebase";
import { emptySafeMethod, normaliseSafeMethod } from "./sfbbSafeMethods";
import {
  array,
  assessReading,
  controlRows,
  dayKey,
  describeValue,
  formatDate,
  isManager,
  latestProfile,
  methodType,
  number,
  PROFILE_FIELDS,
  recordDate,
  recordTypes,
  REVIEW_QUESTIONS,
  SOURCES,
  validDay,
} from "./haccpModel";
import useHaccpData from "./useHaccpData";
import { Badge, Field, Header, Notice } from "./HaccpUi";

const freshEntry = (user) => ({
  recordType: "SAFE_METHOD",
  ccpId: "",
  result: "",
  checkedAtLocal: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16),
  observedValue: "",
  unit: "",
  notes: "",
  correctiveActionTaken: "",
  preventionActionTaken: "",
  completedBy: user?.displayName || user?.name || user?.email || "",
  openingChecksCompleted: false,
  closingChecksCompleted: false,
  safeMethodsFollowed: "",
  reviewChecklist: {},
  resolvesCheckId: "",
  fullProcedureChecked: false,
});
const snapshotOf = (m) =>
  Object.fromEntries(
    Object.keys(emptySafeMethod()).map((k) => [k, normaliseSafeMethod(m)[k]]),
  );

export default function HaccpDashboard({
  site,
  goBack,
  user,
  canManage = isManager(user),
  onOpenCcp,
  onOpenReports,
}) {
  const { data, loading, errors, cached, now } = useHaccpData(site);
  const [tab, setTab] = useState("overview"),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all");
  const [entry, setEntry] = useState(() => freshEntry(user)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [profileDraft, setProfileDraft] = useState(null);
  const busyRef = useRef(false);
  const rows = useMemo(() => controlRows(data, now), [data, now]);
  const checks = useMemo(
    () =>
      array(data.haccpChecks)
        .filter(
          (c) => !["PLAN_PROFILE", "METHOD_REVISION"].includes(c.recordType),
        )
        .sort(
          (a, b) =>
            (recordDate(b)?.getTime() || 0) - (recordDate(a)?.getTime() || 0),
        ),
    [data.haccpChecks],
  );
  const profile = latestProfile(data),
    active = rows.filter((r) => r.method.appliesToBusiness);
  const actions = rows.flatMap((r) =>
    r.issues.filter((i) => i.tone !== "info").map((i) => ({ ...i, row: r })),
  );
  const failures = checks.filter(
    (c) =>
      c.result === "FAIL" &&
      !checks.some(
        (v) =>
          v.recordType === "ACTION_VERIFICATION" &&
          v.resolvesCheckId === c.id &&
          v.result === "PASS" &&
          recordDate(v) &&
          recordDate(c) &&
          recordDate(v) >= recordDate(c) &&
          recordDate(v) <= new Date(),
      ),
  );
  const daily = checks.find(
    (c) =>
      c.recordType === "DAILY_DIARY" &&
      recordDate(c) &&
      dayKey(recordDate(c)) === dayKey(),
  );
  const review = checks.find(
    (c) =>
      c.recordType === "FOUR_WEEKLY_REVIEW" &&
      recordDate(c) &&
      recordDate(c) <= new Date(),
  );
  const reviewDue = !review || Date.now() - recordDate(review) > 28 * 86400000;
  const blocked = busy || loading || !!errors.length || cached;
  const selected = rows.find((r) => r.id === entry.ccpId);
  const set = (k, v) => setEntry((old) => ({ ...old, [k]: v }));
  const startCheck = (id) => {
    setEntry({
      ...freshEntry(user),
      ccpId: id || "",
      unit: rows.find((r) => r.id === id)?.method.limitUnit || "",
    });
    setTab("evidence");
    setError("");
    setMessage("");
  };
  const saveEvidence = async (e) => {
    e.preventDefault();
    if (blocked || busyRef.current) return;
    setError("");
    setMessage("");
    const checkedAt = new Date(entry.checkedAtLocal),
      type = entry.recordType;
    let result = entry.result;
    if (!user || !entry.completedBy.trim())
      return setError("Record who completed this check.");
    if (!Number.isFinite(checkedAt.getTime()) || checkedAt > new Date())
      return setError(
        "Choose a valid date and time that is not in the future.",
      );
    if (["SAFE_METHOD", "EXTRA_CHECK"].includes(type) && !selected)
      return setError("Choose the control you checked.");
    if (type === "DAILY_DIARY") {
      if (!entry.safeMethodsFollowed)
        return setError("Record whether your safe methods were followed.");
      result =
        entry.openingChecksCompleted &&
        entry.closingChecksCompleted &&
        entry.safeMethodsFollowed === "YES"
          ? "PASS"
          : "FAIL";
    }
    if (type === "FOUR_WEEKLY_REVIEW") {
      if (!canManage) return setError("A manager must record the plan review.");
      if (REVIEW_QUESTIONS.some(([k]) => !entry.reviewChecklist[k]))
        return setError("Answer every review question.");
      result = Object.values(entry.reviewChecklist).includes("NO")
        ? "FAIL"
        : "PASS";
      if (
        Object.values(entry.reviewChecklist).includes("NA") &&
        !entry.notes.trim()
      )
        return setError("Explain the N/A answers in your review notes.");
    }
    if (type === "ACTION_VERIFICATION") {
      if (!canManage || !failures.some((c) => c.id === entry.resolvesCheckId))
        return setError("Choose an outstanding failed check to verify.");
      if (!entry.notes.trim())
        return setError(
          "Describe the evidence that confirms the corrective action worked.",
        );
      const failed = failures.find((c) => c.id === entry.resolvesCheckId);
      if (!recordDate(failed) || checkedAt < recordDate(failed))
        return setError(
          "Verification must be dated on or after the failed check.",
        );
    }
    if (!["PASS", "FAIL"].includes(result))
      return setError("Record the outcome of the full check.");
    if (["SAFE_METHOD", "EXTRA_CHECK"].includes(type)) {
      if (entry.observedValue.trim() && number(entry.observedValue) === null)
        return setError(
          "Enter a numeric reading only. Put other observations in the notes.",
        );
      if (!entry.notes.trim())
        return setError(
          "Describe what you checked, including the batch or event where relevant.",
        );
      if (entry.observedValue.trim() && !entry.unit.trim())
        return setError("Enter the unit for this reading.");
      if (
        entry.observedValue.trim() &&
        selected.method.limitUnit &&
        entry.unit.trim() !== selected.method.limitUnit.trim()
      )
        return setError(
          `Use ${selected.method.limitUnit} for this control. Convert the reading correctly before recording it.`,
        );
      if (
        entry.recordType === "SAFE_METHOD" &&
        methodType(selected.method) === "CCP" &&
        (number(selected.method.limitMin) !== null ||
          number(selected.method.limitMax) !== null) &&
        !entry.observedValue.trim()
      )
        return setError(
          "Record the numeric reading for this CCP, as well as checking all conditions in the full limit.",
        );
      const assessed = assessReading(
        selected.method,
        entry.observedValue,
        entry.unit,
      );
      if (assessed.kind === "fail") result = "FAIL";
      if (!entry.fullProcedureChecked)
        return setError(
          "Confirm that you checked the complete procedure, including any time conditions.",
        );
    }
    if (result === "FAIL" && !entry.correctiveActionTaken.trim())
      return setError(
        "Record the immediate corrective action and what happened to affected food.",
      );
    busyRef.current = true;
    setBusy(true);
    try {
      const ref = doc(collection(db, "haccpChecks"));
      await runTransaction(db, async (tx) => {
        let method = null,
          failed = null;
        if (selected && ["SAFE_METHOD", "EXTRA_CHECK"].includes(type)) {
          const snap = await tx.get(doc(db, "haccpPoints", selected.id));
          if (
            !snap.exists() ||
            snap.data().site !== site ||
            snap.data().archived
          )
            throw new Error("The selected control is no longer available.");
          method = snap.data();
          if (
            JSON.stringify(snapshotOf(method)) !==
            JSON.stringify(snapshotOf(selected.method))
          )
            throw new Error(
              "The control changed while you were recording this check. Reopen the check and use the updated procedure.",
            );
        }
        if (type === "ACTION_VERIFICATION") {
          const snap = await tx.get(
            doc(db, "haccpChecks", entry.resolvesCheckId),
          );
          if (
            !snap.exists() ||
            snap.data().site !== site ||
            snap.data().result !== "FAIL"
          )
            throw new Error(
              "The failed check is not available for verification.",
            );
          failed = snap.data();
        }
        tx.set(ref, {
          site,
          recordType: type,
          ccpId: failed?.ccpId || (method ? selected.id : null),
          methodName: failed?.methodName || method?.name || null,
          result,
          checkedAt: Timestamp.fromDate(checkedAt),
          observedValue: entry.observedValue.trim(),
          unit: entry.unit.trim(),
          notes: entry.notes.trim(),
          correctiveActionTaken: entry.correctiveActionTaken.trim(),
          preventionActionTaken: entry.preventionActionTaken.trim(),
          completedBy: entry.completedBy.trim(),
          openingChecksCompleted:
            type === "DAILY_DIARY" ? entry.openingChecksCompleted : null,
          closingChecksCompleted:
            type === "DAILY_DIARY" ? entry.closingChecksCompleted : null,
          safeMethodsFollowed:
            type === "DAILY_DIARY" ? entry.safeMethodsFollowed : null,
          reviewChecklist:
            type === "FOUR_WEEKLY_REVIEW" ? entry.reviewChecklist : null,
          resolvesCheckId:
            type === "ACTION_VERIFICATION" ? entry.resolvesCheckId : null,
          methodSnapshot: method ? snapshotOf(method) : null,
          methodRevision: method?.revision || null,
          fullProcedureChecked: entry.fullProcedureChecked,
          createdAt: serverTimestamp(),
          createdBy: user?.uid || user?.id || null,
        });
      });
      setEntry(freshEntry(user));
      setMessage(
        result === "FAIL"
          ? "Failed check recorded with corrective action. A manager can verify the action when evidence is available."
          : "Evidence saved. The original record is retained in the log.",
      );
    } catch (err) {
      setError(err.message || "Could not save this check.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const saveProfile = async (e) => {
    e.preventDefault();
    if (!canManage || blocked || busyRef.current) return;
    setError("");
    for (const k of ["reviewDate", "reviewDueDate"])
      if (profileDraft[k] && !validDay(profileDraft[k]))
        return setError("Enter valid plan review dates.");
    if (profileDraft.reviewDate > dayKey())
      return setError("A completed review cannot be dated in the future.");
    busyRef.current = true;
    setBusy(true);
    try {
      await addDoc(collection(db, "haccpChecks"), {
        site,
        recordType: "PLAN_PROFILE",
        profile: profileDraft,
        completedBy:
          user?.displayName || user?.name || user?.email || "Unknown user",
        createdBy: user?.uid || user?.id || null,
        createdAt: serverTimestamp(),
      });
      setProfileDraft(null);
      setMessage(
        "Plan profile saved. Previous profile snapshots are retained.",
      );
    } catch (err) {
      setError(err.message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const visible = rows.filter(
    (r) =>
      (filter === "all" ||
        filter === r.tone ||
        (filter === "gaps" && r.gaps.length > 0) ||
        (filter === "ccp" && methodType(r.method) === "CCP")) &&
      `${r.method.name} ${r.method.category} ${r.method.step}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <section className="hc-workspace" aria-label="HACCP workspace">
      <Header
        eyebrow="Food safety, under control"
        title="HACCP workspace"
        description={`Your plan, checks and follow-up actions for ${site || "this venue"}.`}
        goBack={goBack}
      >
        {onOpenCcp && (
          <button className="hc-button" onClick={onOpenCcp}>
            <FaSlidersH /> Manage controls
          </button>
        )}
        {onOpenReports && (
          <button className="hc-button" onClick={onOpenReports}>
            <FaFilePdf /> Create report
          </button>
        )}
        <button
          className="hc-button hc-primary"
          disabled={loading || !!errors.length}
          onClick={() => startCheck()}
        >
          <FaClipboardCheck /> Record a check
        </button>
      </Header>
      <Notice tone="bad">{error}</Notice>
      <Notice tone="good">{message}</Notice>
      {!!errors.length && (
        <Notice tone="bad">
          Data unavailable: {errors.map((k) => SOURCES[k]).join(", ")}. This
          view is incomplete.
        </Notice>
      )}
      {cached && (
        <Notice tone="warn">
          Cached data or pending changes are showing. Editing resumes after
          server confirmation.
        </Notice>
      )}
      <nav className="hc-tabs" aria-label="HACCP workspace">
        {[
          ["overview", "Overview"],
          ["controls", "Control register"],
          ["evidence", "Evidence log"],
          ["plan", "Plan profile"],
        ].map(([k, l]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>
      {loading ? (
        <Notice>Loading your plan and monitoring records…</Notice>
      ) : (
        <>
          {tab === "overview" && (
            <>
              <div className="hc-stats">
                <button
                  className="hc-stat"
                  onClick={() => {
                    setTab("controls");
                    setFilter("all");
                  }}
                >
                  <small>Active controls</small>
                  <strong>{active.length}</strong>
                  <small>
                    {
                      active.filter((r) => methodType(r.method) === "CCP")
                        .length
                    }{" "}
                    critical control points
                  </small>
                </button>
                <button
                  className="hc-stat"
                  onClick={() => {
                    setTab("controls");
                    setFilter("gaps");
                  }}
                >
                  <small>Plan details incomplete</small>
                  <strong>{active.filter((r) => r.gaps.length).length}</strong>
                  <small>Controls that need documenting</small>
                </button>
                <button
                  className="hc-stat"
                  onClick={() => {
                    setTab("evidence");
                  }}
                >
                  <small>Actions awaiting verification</small>
                  <strong>{failures.length}</strong>
                  <small>Failed checks remain in the record</small>
                </button>
                <button className="hc-stat" onClick={() => setTab("plan")}>
                  <small>Plan review</small>
                  <strong style={{ fontSize: 22 }}>
                    {!profile.reviewDueDate || profile.reviewDueDate < dayKey()
                      ? "Review due"
                      : profile.reviewDueDate}
                  </strong>
                  <small>
                    {profile.reviewedBy
                      ? `Last reviewed by ${profile.reviewedBy}`
                      : "Record your plan review"}
                  </small>
                </button>
              </div>
              <div className="hc-split">
                <section className="hc-panel">
                  <div className="hc-panel-head">
                    <div>
                      <p className="hc-eyebrow">Start here</p>
                      <h2>Needs your attention</h2>
                    </div>
                    <Badge tone={actions.length ? "warn" : "neutral"}>
                      {actions.length} items
                    </Badge>
                  </div>
                  {!rows.length ? (
                    <div className="hc-empty">
                      <h3>Build your venue’s plan</h3>
                      <p>
                        Add controls in the CCP section, then record how they
                        are monitored.
                      </p>
                      {onOpenCcp && (
                        <button
                          className="hc-button hc-primary"
                          onClick={onOpenCcp}
                        >
                          Set up controls
                        </button>
                      )}
                    </div>
                  ) : actions.length ? (
                    rows
                      .filter((r) => r.issues.some((i) => i.tone !== "info"))
                      .slice(0, 6)
                      .map((r, i) => (
                        <div className="hc-list-row" key={i}>
                          <div>
                            <h3>{r.method.name}</h3>
                            <p>
                              {r.issues
                                .filter((i) => i.tone !== "info")
                                .map((i) => i.text)
                                .join(" · ")}
                            </p>
                          </div>
                          <button
                            className="hc-button"
                            onClick={() => {
                              setTab("controls");
                              setSearch(r.method.name);
                              setFilter("all");
                            }}
                          >
                            Review
                          </button>
                        </div>
                      ))
                  ) : (
                    <p className="hc-muted">
                      No current gaps detected in the available records. This is
                      a documentation check; verify practice on site.
                    </p>
                  )}
                  {actions.length > 6 && (
                    <button
                      className="hc-button"
                      onClick={() => setTab("controls")}
                    >
                      View all controls
                    </button>
                  )}
                </section>
                <div>
                  <section className="hc-panel hc-hero">
                    <p className="hc-eyebrow">The daily routine</p>
                    <h2>Keep the evidence together.</h2>
                    <div className="hc-list-row">
                      <div>
                        <h3>Today’s diary</h3>
                        <p>
                          {daily
                            ? `Recorded by ${daily.completedBy}`
                            : "Not yet recorded"}
                        </p>
                      </div>
                      <Badge tone={daily?.result === "PASS" ? "good" : "warn"}>
                        {daily ? daily.result : "Due"}
                      </Badge>
                    </div>
                    <div className="hc-list-row">
                      <div>
                        <h3>4-week review</h3>
                        <p>
                          {review
                            ? formatDate(recordDate(review))
                            : "No review recorded"}
                        </p>
                      </div>
                      <Badge
                        tone={
                          reviewDue || review?.result === "FAIL"
                            ? "warn"
                            : "good"
                        }
                      >
                        {reviewDue
                          ? "Due"
                          : review?.result === "FAIL"
                            ? "Follow-up needed"
                            : "Recorded"}
                      </Badge>
                    </div>
                    <button
                      className="hc-button hc-primary"
                      onClick={() => {
                        setEntry({
                          ...freshEntry(user),
                          recordType: "DAILY_DIARY",
                        });
                        setTab("evidence");
                      }}
                    >
                      Complete diary
                    </button>
                  </section>
                  <section className="hc-panel">
                    <h3>Built for review</h3>
                    <p className="hc-muted">
                      Your report combines the current plan with dated
                      supporting records. Missing information stays visible, so
                      you can address it before sharing.
                    </p>
                    {onOpenReports && (
                      <button
                        className="hc-button"
                        style={{ marginTop: 16 }}
                        onClick={onOpenReports}
                      >
                        Open Reports
                      </button>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
          {tab === "controls" && (
            <>
              <div className="hc-toolbar">
                <input
                  aria-label="Search control register"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find a control or process step…"
                />
                <select
                  aria-label="Filter control status"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">All controls</option>
                  <option value="bad">Action required</option>
                  <option value="warn">Needs review</option>
                  <option value="gaps">Plan details incomplete</option>
                  <option value="good">Documented</option>
                  <option value="ccp">CCPs only</option>
                </select>
              </div>
              {visible.length ? (
                visible.map((r) => (
                  <section className="hc-panel hc-control" key={r.id}>
                    <div className="hc-panel-head">
                      <div>
                        <div className="hc-control-title">
                          <Badge>{methodType(r.method)}</Badge>
                          <Badge tone={r.tone}>{r.label}</Badge>
                          <span className="hc-muted">{r.method.category}</span>
                        </div>
                        <h2>{r.method.name}</h2>
                        <p className="hc-muted">
                          {r.method.monitoringResponsible ||
                            "Owner not recorded"}{" "}
                          · {r.method.monitoringFrequency} · Latest entry:{" "}
                          {formatDate(recordDate(r.latest))}
                        </p>
                      </div>
                      <button
                        className="hc-button"
                        disabled={!r.method.appliesToBusiness}
                        onClick={() => startCheck(r.id)}
                      >
                        Record check
                      </button>
                    </div>
                    {r.issues.length > 0 && (
                      <ul className="hc-issues">
                        {r.issues.map((i, n) => (
                          <li key={n}>{i.text}</li>
                        ))}
                      </ul>
                    )}
                    <details>
                      <summary>View control and evidence</summary>
                      <div className="hc-detail-grid">
                        {[
                          ["Procedure", r.method.businessProcedure],
                          ["Hazards", r.method.hazardAnalysis],
                          ["Full limit", r.method.limitText],
                          [
                            "Monitoring",
                            `${r.method.monitoringMethod} — ${r.method.monitoringFrequency}`,
                          ],
                          ["Corrective action", r.method.correctiveAction],
                          ["Verification", r.method.verification],
                        ].map(([l, v]) => (
                          <div key={l}>
                            <h3>{l}</h3>
                            <p>{v || "Not recorded"}</p>
                          </div>
                        ))}
                      </div>
                      {r.links.length > 0 && (
                        <div className="hc-inset">
                          <h3>Linked equipment (supporting evidence)</h3>
                          {r.links.map((l) => (
                            <p key={l.id}>
                              {l.equipment?.name ||
                                `Missing equipment: ${l.id}`}{" "}
                              ·{" "}
                              {l.record
                                ? `${l.record.temp ?? l.record.temperature ?? "No value"} · ${formatDate(recordDate(l.record))}`
                                : "No dated readings"}{" "}
                              · {l.assessment.text}
                            </p>
                          ))}
                          <p className="hc-muted">
                            Equipment readings do not replace event-by-event
                            control checks.
                          </p>
                        </div>
                      )}
                      {r.gaps.length > 0 && (
                        <p className="hc-muted">Missing: {r.gaps.join(", ")}</p>
                      )}
                      {onOpenCcp && (
                        <button
                          className="hc-button"
                          style={{ marginTop: 16 }}
                          onClick={onOpenCcp}
                        >
                          Manage in CCPs
                        </button>
                      )}
                    </details>
                  </section>
                ))
              ) : (
                <section className="hc-panel hc-empty">
                  No controls match this view.
                </section>
              )}
            </>
          )}
          {tab === "evidence" && (
            <>
              <section className="hc-panel">
                <h2>Record evidence</h2>
                <p className="hc-muted">
                  Choose the type of record. A numeric comparison never replaces
                  checking the full procedure.
                </p>
                <form onSubmit={saveEvidence}>
                  <div className="hc-fields" style={{ marginTop: 20 }}>
                    <Field label="Record type">
                      <select
                        value={entry.recordType}
                        onChange={(e) =>
                          setEntry({
                            ...freshEntry(user),
                            recordType: e.target.value,
                          })
                        }
                      >
                        {[
                          ["SAFE_METHOD", "Control check"],
                          ["EXTRA_CHECK", "Extra / prove-it check"],
                          ["DAILY_DIARY", "Daily diary"],
                          ...(canManage
                            ? [
                                ["FOUR_WEEKLY_REVIEW", "4-week review"],
                                [
                                  "ACTION_VERIFICATION",
                                  "Verify corrective action",
                                ],
                              ]
                            : []),
                        ].map(([k, l]) => (
                          <option key={k} value={k}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Checked at (your local time)">
                      <input
                        type="datetime-local"
                        required
                        value={entry.checkedAtLocal}
                        onChange={(e) => set("checkedAtLocal", e.target.value)}
                      />
                    </Field>
                    {["SAFE_METHOD", "EXTRA_CHECK"].includes(
                      entry.recordType,
                    ) && (
                      <>
                        <Field label="Control">
                          <select
                            value={entry.ccpId}
                            onChange={(e) => {
                              const r = rows.find(
                                (r) => r.id === e.target.value,
                              );
                              setEntry({
                                ...entry,
                                ccpId: e.target.value,
                                unit: r?.method.limitUnit || "",
                                fullProcedureChecked: false,
                              });
                            }}
                          >
                            <option value="">Choose a control</option>
                            {active.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.method.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Numeric reading (optional)">
                          <input
                            inputMode="decimal"
                            value={entry.observedValue}
                            onChange={(e) =>
                              set("observedValue", e.target.value)
                            }
                          />
                        </Field>
                        <Field label="Unit">
                          <input
                            value={entry.unit}
                            onChange={(e) => set("unit", e.target.value)}
                            placeholder="e.g. °C"
                          />
                        </Field>
                        {selected && (
                          <div className="hc-inset hc-wide">
                            <h3>{selected.method.name}</h3>
                            <p>
                              {selected.method.businessProcedure ||
                                "Site procedure not recorded"}
                            </p>
                            <p>
                              <strong>Full limit:</strong>{" "}
                              {selected.method.limitText || "Not recorded"}
                            </p>
                            {entry.observedValue && (
                              <p>
                                {
                                  assessReading(
                                    selected.method,
                                    entry.observedValue,
                                    entry.unit,
                                  ).text
                                }
                              </p>
                            )}
                          </div>
                        )}
                        <Field label="Full procedure check" wide>
                          <span className="hc-checks">
                            <label>
                              <input
                                type="checkbox"
                                checked={entry.fullProcedureChecked}
                                onChange={(e) =>
                                  set("fullProcedureChecked", e.target.checked)
                                }
                              />
                              I checked the complete procedure and any time
                              conditions.
                            </label>
                          </span>
                        </Field>
                      </>
                    )}
                    {entry.recordType === "ACTION_VERIFICATION" && (
                      <Field label="Failed check to verify" wide>
                        <select
                          value={entry.resolvesCheckId}
                          onChange={(e) =>
                            set("resolvesCheckId", e.target.value)
                          }
                        >
                          <option value="">Choose an outstanding check</option>
                          {failures.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.methodName || recordTypes[c.recordType]} ·{" "}
                              {formatDate(recordDate(c))} ·{" "}
                              {c.correctiveActionTaken ||
                                "No corrective action recorded"}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                    {entry.recordType === "DAILY_DIARY" && (
                      <>
                        <Field label="Opening and closing checks" wide>
                          <span className="hc-checks">
                            {[
                              ["openingChecksCompleted", "Opening completed"],
                              ["closingChecksCompleted", "Closing completed"],
                            ].map(([k, l]) => (
                              <label key={k}>
                                <input
                                  type="checkbox"
                                  checked={entry[k]}
                                  onChange={(e) => set(k, e.target.checked)}
                                />
                                {l}
                              </label>
                            ))}
                          </span>
                        </Field>
                        <Field label="Were your safe methods followed?">
                          <select
                            value={entry.safeMethodsFollowed}
                            onChange={(e) =>
                              set("safeMethodsFollowed", e.target.value)
                            }
                          >
                            <option value="">Choose an answer</option>
                            <option value="YES">Yes</option>
                            <option value="NO">
                              No - record the action below
                            </option>
                          </select>
                        </Field>
                      </>
                    )}
                    {entry.recordType === "FOUR_WEEKLY_REVIEW" &&
                      REVIEW_QUESTIONS.map(([k, l]) => (
                        <Field key={k} label={l}>
                          <select
                            value={entry.reviewChecklist[k] || ""}
                            onChange={(e) =>
                              set("reviewChecklist", {
                                ...entry.reviewChecklist,
                                [k]: e.target.value,
                              })
                            }
                          >
                            <option value="">Not answered</option>
                            <option value="YES">Yes</option>
                            <option value="NO">No - action needed</option>
                            <option value="NA">N/A - explain in notes</option>
                          </select>
                        </Field>
                      ))}
                    {!["DAILY_DIARY", "FOUR_WEEKLY_REVIEW"].includes(
                      entry.recordType,
                    ) && (
                      <Field label="Outcome of the full check">
                        <select
                          value={entry.result}
                          onChange={(e) => set("result", e.target.value)}
                        >
                          <option value="">Choose the outcome</option>
                          <option value="PASS">Pass / action effective</option>
                          <option value="FAIL">
                            Fail / further action needed
                          </option>
                        </select>
                      </Field>
                    )}
                    <Field label="Completed by">
                      <input
                        required
                        value={entry.completedBy}
                        onChange={(e) => set("completedBy", e.target.value)}
                      />
                    </Field>
                    <Field
                      label="Evidence / observations"
                      hint="Identify the batch, delivery or service; describe the checks, time conditions and evidence. Explain review N/A answers here."
                      wide
                    >
                      <textarea
                        value={entry.notes}
                        onChange={(e) => set("notes", e.target.value)}
                      />
                    </Field>
                    <Field
                      label="Immediate corrective action"
                      hint="For a failed check, record the action taken and what happened to affected food."
                      wide
                    >
                      <textarea
                        value={entry.correctiveActionTaken}
                        onChange={(e) =>
                          set("correctiveActionTaken", e.target.value)
                        }
                      />
                    </Field>
                    <Field label="Prevention / follow-up (optional)" wide>
                      <textarea
                        value={entry.preventionActionTaken}
                        onChange={(e) =>
                          set("preventionActionTaken", e.target.value)
                        }
                      />
                    </Field>
                  </div>
                  <div className="hc-actions hc-sticky">
                    <button className="hc-button hc-primary" disabled={blocked}>
                      {busy ? "Saving…" : "Save evidence"}
                    </button>
                  </div>
                </form>
              </section>
              <section className="hc-panel">
                <h2>Evidence history</h2>
                <p className="hc-muted">
                  Original outcomes remain visible after corrective action is
                  verified.
                </p>
                {checks.length ? (
                  checks.map((c) => (
                    <details key={c.id}>
                      <summary>
                        <span className="hc-count">
                          <Badge tone={c.result === "FAIL" ? "bad" : "good"}>
                            {c.result || "Unknown"}
                          </Badge>
                          {c.methodName ||
                            recordTypes[c.recordType] ||
                            "Control check"}
                          <span className="hc-muted">
                            {formatDate(recordDate(c))}
                          </span>
                        </span>
                      </summary>
                      <div className="hc-detail-grid">
                        {[
                          ["Completed by", c.completedBy],
                          [
                            "Observation",
                            `${c.observedValue || ""} ${c.unit || ""}\n${c.notes || ""}`,
                          ],
                          ["Corrective action", c.correctiveActionTaken],
                          ["Prevention", c.preventionActionTaken],
                          ...(c.reviewChecklist
                            ? [
                                [
                                  "Review answers",
                                  describeValue(c.reviewChecklist),
                                ],
                              ]
                            : []),
                        ].map(([l, v]) => (
                          <div key={l}>
                            <h3>{l}</h3>
                            <p>{v || "Not recorded"}</p>
                          </div>
                        ))}
                      </div>
                      {canManage && failures.some((f) => f.id === c.id) && (
                        <button
                          className="hc-button"
                          onClick={() =>
                            setEntry({
                              ...freshEntry(user),
                              recordType: "ACTION_VERIFICATION",
                              resolvesCheckId: c.id,
                            })
                          }
                        >
                          Verify corrective action
                        </button>
                      )}
                    </details>
                  ))
                ) : (
                  <div className="hc-empty">
                    No monitoring evidence recorded yet.
                  </div>
                )}
              </section>
            </>
          )}
          {tab === "plan" && (
            <section className="hc-panel">
              <div className="hc-panel-head">
                <div>
                  <h2>Your venue’s plan profile</h2>
                  <p className="hc-muted">
                    The context for your controls and the opening section of
                    your food hygiene PDF.
                  </p>
                </div>
                {canManage && !profileDraft && (
                  <button
                    className="hc-button hc-primary"
                    disabled={blocked}
                    onClick={() => setProfileDraft({ ...profile })}
                  >
                    Edit plan profile
                  </button>
                )}
              </div>
              {profileDraft ? (
                <form onSubmit={saveProfile}>
                  <div className="hc-fields">
                    {PROFILE_FIELDS.map(([k, l]) => (
                      <Field
                        key={k}
                        label={l}
                        wide={
                          ![
                            "businessName",
                            "owner",
                            "version",
                            "reviewedBy",
                            "reviewDate",
                            "reviewDueDate",
                          ].includes(k)
                        }
                      >
                        {k.toLowerCase().includes("date") ? (
                          <input
                            type="date"
                            value={profileDraft[k] || ""}
                            onChange={(e) =>
                              setProfileDraft({
                                ...profileDraft,
                                [k]: e.target.value,
                              })
                            }
                          />
                        ) : (
                          <textarea
                            value={profileDraft[k] || ""}
                            onChange={(e) =>
                              setProfileDraft({
                                ...profileDraft,
                                [k]: e.target.value,
                              })
                            }
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                  <div className="hc-actions hc-sticky">
                    <button className="hc-button hc-primary" disabled={blocked}>
                      Save plan profile
                    </button>
                    <button
                      type="button"
                      className="hc-button"
                      disabled={busy}
                      onClick={() => setProfileDraft(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="hc-detail-grid">
                  {PROFILE_FIELDS.map(([k, l]) => (
                    <div key={k}>
                      <h3>{l}</h3>
                      <p>{profile[k] || "Not yet documented"}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
          <p className="hc-muted">
            Statuses describe the available documentation and recorded checks.
            Validate the plan for your operation and verify practice on site.
          </p>
        </>
      )}
    </section>
  );
}
