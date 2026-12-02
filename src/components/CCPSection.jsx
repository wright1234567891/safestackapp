import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { FaPlus, FaShieldAlt, FaFilePdf } from "react-icons/fa";
import { db } from "../firebase";
import {
  emptySafeMethod,
  normaliseSafeMethod,
  SFBB_SAFE_METHODS,
  SFBB_SOURCE_URL,
  SFBB_CATEGORIES,
} from "./sfbbSafeMethods";
import {
  activeMethods,
  isManager,
  methodGaps,
  methodType,
  number,
  SOURCES,
} from "./haccpModel";
import useHaccpData from "./useHaccpData";
import HaccpControlForm from "./HaccpControlForm";
import HaccpEvidenceSetup from "./HaccpEvidenceSetup";
import { monitoringSetupIssues } from "./haccpEvidence";
import haccpSaveError from "./haccpSaveError";
import {
  controlPayload as payload,
  controlSignature as signature,
} from "./haccpControlVersion";
import { Badge, Header, Notice, Field } from "./HaccpUi";

export default function CCPSection({
  site,
  goBack,
  user,
  canManage = isManager(user),
  onOpenHaccp,
  onOpenReports,
}) {
  const { data, loading, errors, cached } = useHaccpData(site);
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All"),
    [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState(null),
    [draft, setDraft] = useState(null),
    [baseline, setBaseline] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const busyRef = useRef(false);
  const [connectEvidence, setConnectEvidence] = useState(false);
  const [saveWaiting, setSaveWaiting] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSaveWaiting(false);
      return;
    }
    const timer = setTimeout(() => setSaveWaiting(true), 15000);
    return () => clearTimeout(timer);
  }, [busy]);
  const all = useMemo(() => data.haccpPoints || [], [data.haccpPoints]),
    active = activeMethods(all),
    gaps = draft ? methodGaps(draft) : [];
  const rows = useMemo(
    () =>
      all
        .filter((m) => !!m.archived === showArchived)
        .filter((m) => category === "All" || m.category === category)
        .filter((m) =>
          `${m.name} ${m.step} ${m.category} ${m.hazardAnalysis || ""}`
            .toLowerCase()
            .includes(search.toLowerCase()),
        )
        .sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [all, search, category, showArchived],
  );
  const start = (m) => {
    setEditing(m?.id || "new");
    setDraft(normaliseSafeMethod(m || emptySafeMethod()));
    setBaseline(m ? signature(m) : "");
    setError("");
    setMessage("");
  };
  const mutate = async (task) => {
    if (!canManage || busyRef.current || loading || errors.length || cached)
      return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
    } catch (e) {
      setError(haccpSaveError(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const save = () =>
    mutate(async () => {
      if (!draft.name.trim()) throw new Error("Give this control a name.");
      for (const k of ["limitMin", "limitMax"])
        if (String(draft[k]).trim() && number(draft[k]) === null)
          throw new Error(
            "Numeric limits must contain numbers only. Put time and other conditions in the full limit.",
          );
      if (
        number(draft.limitMin) !== null &&
        number(draft.limitMax) !== null &&
        number(draft.limitMin) > number(draft.limitMax)
      )
        throw new Error("The minimum cannot exceed the maximum.");
      const ref =
        editing === "new"
          ? doc(collection(db, "haccpPoints"))
          : doc(db, "haccpPoints", editing);
      const revisionRef = doc(collection(db, "haccpChecks"));
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref),
          previous = snap.exists() ? snap.data() : null;
        if (
          editing !== "new" &&
          (!previous ||
            previous.site !== site ||
            signature(previous) !== baseline)
        )
          throw new Error(
            "This control changed while you were editing. Cancel and reopen its latest version before saving.",
          );
        const next = {
          ...payload(draft),
          name: draft.name.trim(),
          site,
          revision: (previous?.revision || 0) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: user?.uid || user?.id || null,
        };
        if (previous) tx.update(ref, next);
        else
          tx.set(ref, {
            ...next,
            createdAt: serverTimestamp(),
            createdBy: user?.uid || user?.id || null,
            source: draft.templateKey
              ? "SFBB starter adapted by site"
              : "Site-created",
            sourceUrl: draft.templateKey ? SFBB_SOURCE_URL : "",
          });
        tx.set(revisionRef, {
          site,
          recordType: "METHOD_REVISION",
          ccpId: ref.id,
          methodName: next.name,
          revision: next.revision,
          methodSnapshot: payload(draft),
          previousSnapshot: previous ? payload(previous) : null,
          completedBy:
            user?.displayName || user?.name || user?.email || "Unknown user",
          createdBy: user?.uid || user?.id || null,
          createdAt: serverTimestamp(),
        });
      });
      setDraft(null);
      setEditing(null);
      setMessage(
        "Control saved with its revision history. Missing details remain visible as plan gaps.",
      );
    });
  const archive = (m) =>
    mutate(async () => {
      const ref = doc(db, "haccpPoints", m.id),
        revisionRef = doc(collection(db, "haccpChecks"));
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data().site !== site)
          throw new Error("Control no longer available.");
        if (signature(snap.data()) !== signature(m))
          throw new Error(
            "This control changed. Please try again with the latest record.",
          );
        const archived = !m.archived;
        tx.update(ref, {
          archived,
          revision: (snap.data().revision || 0) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: user?.uid || user?.id || null,
        });
        tx.set(revisionRef, {
          site,
          recordType: "METHOD_REVISION",
          ccpId: m.id,
          methodName: m.name,
          action: archived ? "Archived" : "Restored",
          methodSnapshot: payload(snap.data()),
          completedBy: user?.displayName || user?.name || "Unknown user",
          createdAt: serverTimestamp(),
        });
      });
      setMessage(
        m.archived
          ? "Control restored."
          : "Control archived. Its monitoring records and history are retained.",
      );
    });
  const install = () =>
    mutate(async () => {
      const refs = SFBB_SAFE_METHODS.map((t) => ({
        template: t,
        ref: doc(
          db,
          "haccpPoints",
          `sfbb_${encodeURIComponent(site)}_${t.templateKey}`,
        ),
      }));
      let added = 0;
      await runTransaction(db, async (tx) => {
        const snaps = await Promise.all(refs.map((r) => tx.get(r.ref)));
        added = 0;
        const existing = new Set(all.map((m) => m.templateKey).filter(Boolean));
        refs.forEach(({ template, ref }, i) => {
          if (!snaps[i].exists() && !existing.has(template.templateKey)) {
            tx.set(ref, {
              ...payload(template),
              site,
              revision: 1,
              source: "SFBB starter adapted by site",
              sourceUrl: SFBB_SOURCE_URL,
              createdAt: serverTimestamp(),
              createdBy: user?.uid || user?.id || null,
            });
            added++;
          }
        });
      });
      setMessage(
        added
          ? `${added} starter methods added as drafts. Tailor the site procedures, hazards, responsibilities and reviews.`
          : "Starter methods are already present. Existing and archived controls were kept.",
      );
    });
  const blocked = busy || loading || !!errors.length || cached;
  const connectMethods = (config, selectedMethods) =>
    mutate(async () => {
      for (const method of selectedMethods) {
        const issues = monitoringSetupIssues({ ...method, ...config }, data);
        if (issues.length) throw new Error(issues.join(" "));
      }
      const changes = selectedMethods.map((method) => ({
        method,
        ref: doc(db, "haccpPoints", method.id),
        history: doc(collection(db, "haccpChecks")),
      }));
      await runTransaction(db, async (tx) => {
        const snaps = await Promise.all(
          changes.map((change) => tx.get(change.ref)),
        );
        changes.forEach((change, i) => {
          if (!snaps[i].exists())
            throw new Error(
              `${change.method.name || "A selected control"} is no longer available. Reopen the controls before connecting evidence.`,
            );
          if (snaps[i].data().site !== site)
            throw new Error(
              `${change.method.name || "A selected control"} is not assigned to this venue. Reopen the venue's controls before connecting evidence.`,
            );
          if (signature(snaps[i].data()) !== signature(change.method))
            throw new Error(
              `${change.method.name || "A selected control"} changed while these connections were open. Reopen its latest version before connecting evidence.`,
            );
        });
        changes.forEach((change, i) => {
          const before = snaps[i].data(),
            next = { ...payload(before), ...config };
          tx.update(change.ref, {
            ...config,
            revision: (before.revision || 0) + 1,
            updatedAt: serverTimestamp(),
            updatedBy: user?.uid || user?.id || null,
          });
          tx.set(change.history, {
            site,
            recordType: "METHOD_REVISION",
            ccpId: change.method.id,
            methodName: before.name,
            action: "Evidence workflow connected",
            methodSnapshot: next,
            previousSnapshot: payload(before),
            completedBy: user?.displayName || user?.name || "Unknown user",
            createdAt: serverTimestamp(),
          });
        });
      });
      setConnectEvidence(false);
      setMessage(
        `${changes.length} method${changes.length === 1 ? "" : "s"} connected. Matching checklist answers now feed HACCP evidence without a second entry.`,
      );
    });
  return (
    <section className="hc-workspace" aria-label="Controls and CCPs">
      <Header
        eyebrow="Your food safety plan"
        title="Controls & CCPs"
        description="Document what your venue does, who checks it and what happens if control is lost."
        goBack={goBack}
      >
        {onOpenHaccp && (
          <button className="hc-button" onClick={onOpenHaccp}>
            <FaShieldAlt /> HACCP overview
          </button>
        )}
        {onOpenReports && (
          <button className="hc-button" onClick={onOpenReports}>
            <FaFilePdf /> Create report
          </button>
        )}
        {canManage && !draft && (
          <button
            className="hc-button"
            disabled={blocked}
            onClick={() => setConnectEvidence((v) => !v)}
          >
            Connect routine evidence
          </button>
        )}
        {canManage && !draft && (
          <button
            className="hc-button hc-primary"
            disabled={blocked}
            onClick={() => start(null)}
          >
            <FaPlus /> New control
          </button>
        )}
      </Header>
      <Notice tone="bad">{connectEvidence && !draft ? "" : error}</Notice>
      <Notice tone="good">{message}</Notice>
      {!!errors.length && (
        <Notice tone="bad">
          Some data could not be loaded:{" "}
          {errors.map((k) => SOURCES[k]).join(", ")}. Changes are paused until
          the data is available.
        </Notice>
      )}
      {cached && (
        <Notice tone="warn">
          Showing cached data or pending changes. Reconnect and wait for server
          confirmation before editing the plan.
        </Notice>
      )}
      {!canManage && (
        <Notice>
          You can read the plan. A manager can add, edit or archive controls.
        </Notice>
      )}
      {connectEvidence && !draft && canManage && (
        <HaccpEvidenceSetup
          methods={all}
          data={data}
          busy={blocked}
          saving={busy}
          waiting={saveWaiting}
          error={error}
          blockedReason={
            errors.length
              ? "Some venue data could not be loaded. Reconnect and reload the controls before saving."
              : cached
                ? "Waiting for Firebase to confirm the latest venue data. Saving is paused."
                : loading
                  ? "Loading venue data before saving."
                  : ""
          }
          onApply={connectMethods}
          onCancel={() => setConnectEvidence(false)}
        />
      )}
      {draft ? (
        <section className="hc-panel">
          <div className="hc-panel-head">
            <div>
              <h2>
                {editing === "new" ? "New control" : `Edit ${draft.name}`}
              </h2>
              <p className="hc-muted">
                Save at any stage. A saved draft is not a completed or validated
                plan.
              </p>
            </div>
            <Badge tone={gaps.length ? "warn" : "good"}>
              {gaps.length
                ? `${gaps.length} details remaining`
                : "Required fields documented"}
            </Badge>
          </div>
          {editing === "new" && (
            <Field label="Start from a method (optional)">
              <select
                defaultValue=""
                onChange={(e) => {
                  const t = SFBB_SAFE_METHODS.find(
                    (t) => t.templateKey === e.target.value,
                  );
                  if (t) setDraft(normaliseSafeMethod(t));
                }}
              >
                <option value="">Choose a starter method</option>
                {SFBB_SAFE_METHODS.map((t) => (
                  <option key={t.templateKey} value={t.templateKey}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <HaccpControlForm value={draft} onChange={setDraft} data={data} />
            {gaps.length > 0 && (
              <details>
                <summary>See missing plan details ({gaps.length})</summary>
                <ul className="hc-muted">
                  {gaps.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="hc-actions hc-sticky">
              <button className="hc-button hc-primary" disabled={blocked}>
                Save control
              </button>
              <button
                type="button"
                className="hc-button"
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setEditing(null);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="hc-stats">
            <div className="hc-stat">
              <small>Active controls</small>
              <strong>{loading ? "—" : active.length}</strong>
              <small>Site-specific plan register</small>
            </div>
            <div className="hc-stat">
              <small>Critical control points</small>
              <strong>
                {loading
                  ? "—"
                  : active.filter((m) => methodType(m) === "CCP").length}
              </strong>
              <small>Determined by your hazard analysis</small>
            </div>
            <div className="hc-stat">
              <small>Plan details to complete</small>
              <strong>
                {loading
                  ? "—"
                  : active.filter((m) => methodGaps(m).length).length}
              </strong>
              <small>Controls with missing information</small>
            </div>
            <div className="hc-stat">
              <small>Not applicable</small>
              <strong>
                {loading
                  ? "—"
                  : active.filter((m) => m.appliesToBusiness === false).length}
              </strong>
              <small>Exclusions need a recorded reason</small>
            </div>
          </div>
          <section className="hc-panel hc-hero">
            <div className="hc-panel-head">
              <div>
                <p className="hc-eyebrow">Built around your operation</p>
                <h2>A clear plan, one control at a time.</h2>
                <p className="hc-muted">
                  Use starter methods for a starting point, then document your
                  own hazards, limits and procedures. Only classify a step as a
                  CCP when your analysis supports it.
                </p>
              </div>
              {canManage && (
                <button
                  className="hc-button"
                  disabled={blocked}
                  onClick={install}
                >
                  Add SFBB starter library
                </button>
              )}
            </div>
          </section>
          <div className="hc-toolbar">
            <input
              aria-label="Search controls"
              placeholder="Search controls, hazards or process steps…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option>All</option>
              {SFBB_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button
              className="hc-button"
              aria-pressed={showArchived}
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? "Show active" : "View archived"}
            </button>
          </div>
          {loading && <Notice>Loading your control register…</Notice>}
          {!loading && !rows.length && (
            <section className="hc-panel hc-empty">
              {all.length
                ? "No controls match this view."
                : "Start with one site control or add the starter library."}
            </section>
          )}
          {rows.map((m) => {
            const remaining = methodGaps(m);
            return (
              <section className="hc-panel hc-control" key={m.id}>
                <div className="hc-panel-head">
                  <div>
                    <div className="hc-control-title">
                      <Badge>{methodType(m)}</Badge>
                      <span className="hc-muted">{m.category}</span>
                      <Badge tone={remaining.length ? "warn" : "good"}>
                        {remaining.length
                          ? `${remaining.length} details to complete`
                          : m.appliesToBusiness === false
                            ? "Not applicable"
                            : "Documented"}
                      </Badge>
                    </div>
                    <h2>{m.name}</h2>
                    <p className="hc-muted">
                      {m.step || "Process step not recorded"} ·{" "}
                      {m.monitoringFrequency || "Frequency not recorded"} ·{" "}
                      {m.monitoringResponsible || "Assign an owner"}
                    </p>
                  </div>
                  {canManage && (
                    <div className="hc-actions">
                      <button
                        className="hc-button"
                        disabled={blocked}
                        onClick={() => start(m)}
                      >
                        Edit control
                      </button>
                      <button
                        className="hc-button"
                        disabled={blocked}
                        onClick={() => archive(m)}
                      >
                        {m.archived ? "Restore" : "Archive"}
                      </button>
                    </div>
                  )}
                </div>
                <details>
                  <summary>Procedure and outstanding details</summary>
                  <p className="hc-muted">
                    {m.businessProcedure ||
                      "Site procedure not yet documented."}
                  </p>
                  {remaining.length > 0 && (
                    <ul className="hc-muted">
                      {remaining.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  )}
                  <p className="hc-muted">
                    Version {m.version || "not set"} · Completed by{" "}
                    {m.completedBy || "not recorded"} · Review due{" "}
                    {m.reviewDueDate || "not set"}
                  </p>
                </details>
              </section>
            );
          })}
        </>
      )}
    </section>
  );
}
