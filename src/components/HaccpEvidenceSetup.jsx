import React, { useState } from "react";
import { Badge, Field, Notice } from "./HaccpUi";
import {
  checklistKey,
  evidenceModes,
  questionSignature,
  sourceEligibility,
  monitoringSetupIssues,
  routineGroups,
} from "./haccpEvidence";
import { PROCESS_TYPES } from "./cookingModel";
import { dayKey } from "./haccpDates";

export function EvidenceSourceFields({ value, onChange, data }) {
  const mode = value.evidenceMode || "MANUAL",
    definitions = data.checklistDefinitions || [];
  const chosen = definitions.find(
    (c) =>
      checklistKey(c) ===
      `${value.monitoringChecklist?.source}:${value.monitoringChecklist?.id}`,
  );
  const questions = value.monitoringQuestions || [];
  const set = (key, v) => onChange({ ...value, [key]: v });
  const chooseChecklist = (key) => {
    const c = definitions.find((c) => checklistKey(c) === key);
    onChange({
      ...value,
      monitoringChecklist: c
        ? { id: c.id, source: c.source, title: c.title }
        : null,
      monitoringQuestions: [],
    });
  };
  return (
    <div className="hc-fields">
      <Field
        label="Where should monitoring evidence come from?"
        wide
        hint="Choose this once. Staff then record the check in that workflow, and HACCP reads the original record."
      >
        <select
          value={mode}
          onChange={(e) =>
            onChange({
              ...value,
              evidenceMode: e.target.value,
              monitoringLinkStart: value.monitoringLinkStart || dayKey(),
            })
          }
        >
          {Object.entries(evidenceModes).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {mode !== "MANUAL" && (
        <Field
          label="Use linked evidence from"
          hint="Earlier records remain in history and are not silently assigned to this method."
        >
          <input
            type="date"
            max={dayKey()}
            value={value.monitoringLinkStart || ""}
            onChange={(e) => set("monitoringLinkStart", e.target.value)}
          />
        </Field>
      )}
      {mode === "CHECKLIST" && (
        <>
          <Field label="Linked checklist" wide>
            <select
              value={chosen ? checklistKey(chosen) : ""}
              onChange={(e) => chooseChecklist(e.target.value)}
            >
              <option value="">Choose a venue checklist</option>
              {definitions.map((c) => (
                <option key={checklistKey(c)} value={checklistKey(c)}>
                  {c.title} · {c.frequency || "Ad hoc"}
                </option>
              ))}
            </select>
          </Field>
          {!definitions.length && (
            <Notice tone="warn">
              No enabled checklist definitions are available. Create or enable a
              checklist in Checklists first.
            </Notice>
          )}
          {chosen && (
            <div className="hc-wide">
              <h3>Which answers demonstrate this method?</h3>
              <p className="hc-muted">
                Select the relevant questions and the acceptable answer. Linking
                the checklist title alone does not count as evidence.
              </p>
              {(chosen.questions || [])
                .filter((q) => q.enabled !== false)
                .map((q) => {
                  const link = questions.find((l) => l.id === q.id);
                  return (
                    <div className="hc-list-row" key={q.id || q.text}>
                      <label className="hc-link-choice">
                        <input
                          type="checkbox"
                          disabled={!q.id}
                          checked={!!link}
                          onChange={(e) =>
                            set(
                              "monitoringQuestions",
                              e.target.checked
                                ? [
                                    ...questions,
                                    {
                                      id: q.id,
                                      text: q.text,
                                      signature: questionSignature(q),
                                      expectedAnswer:
                                        q.correctiveOn === "yes" ? "NO" : "YES",
                                    },
                                  ]
                                : questions.filter((l) => l.id !== q.id),
                            )
                          }
                        />
                        <span>
                          {q.text}
                          {!q.id && (
                            <small>
                              Save this question in Checklists to give it a
                              stable ID.
                            </small>
                          )}
                        </span>
                      </label>
                      {link && (
                        <Field label={`Acceptable answer: ${q.text}`}>
                          <select
                            value={link.expectedAnswer}
                            onChange={(e) =>
                              set(
                                "monitoringQuestions",
                                questions.map((l) =>
                                  l.id === q.id
                                    ? { ...l, expectedAnswer: e.target.value }
                                    : l,
                                ),
                              )
                            }
                          >
                            <option value="YES">Yes</option>
                            <option value="NO">No</option>
                          </select>
                        </Field>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </>
      )}
      {mode === "PROCESS_LOG" && (
        <>
          <Field label="Cooking-log process" wide>
            <select
              value={value.monitoringProcessType || ""}
              onChange={(e) =>
                onChange({
                  ...value,
                  monitoringProcessType: e.target.value,
                  processTimeLimitMinutes: "",
                  processHoldSeconds: "",
                })
              }
            >
              <option value="">Choose the process this control monitors</option>
              {Object.entries(PROCESS_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {value.monitoringProcessType === "COOLING" && (
            <Field
              label="Site cooling time limit (minutes)"
              hint="Use your documented, validated site cooling limit."
            >
              <input
                inputMode="decimal"
                value={value.processTimeLimitMinutes || ""}
                onChange={(e) => set("processTimeLimitMinutes", e.target.value)}
              />
            </Field>
          )}
          {["COOK", "REHEAT"].includes(value.monitoringProcessType) && (
            <Field
              label="Site minimum hold time (seconds)"
              hint="Enter it when the documented time/temperature method requires a hold."
            >
              <input
                inputMode="decimal"
                value={value.processHoldSeconds ?? ""}
                onChange={(e) => set("processHoldSeconds", e.target.value)}
              />
            </Field>
          )}
          <Notice>
            Staff log each food batch or event in Cooking &amp; cooling. Its
            actual readings, time and procedure confirmation supply evidence for
            this control. Temperature limits come from this control’s minimum,
            maximum and unit fields. Equipment links restrict which records can
            cover it. Existing records are not retrospectively assigned.
          </Notice>
        </>
      )}
      {mode === "DAILY_DIARY" && (
        <Notice>
          Daily sign-off covers explicitly assigned daily safe methods. The next
          diary shows the methods being confirmed. Older general diaries are
          retained without retrospective control links.
        </Notice>
      )}
      {mode !== "MANUAL" && monitoringSetupIssues(value, data).length > 0 && (
        <Notice tone="warn">
          {monitoringSetupIssues(value, data).join(" ")}
        </Notice>
      )}
    </div>
  );
}

export default function HaccpEvidenceSetup({
  methods,
  data,
  busy,
  saving = false,
  waiting = false,
  error = "",
  blockedReason = "",
  onApply,
  onCancel,
}) {
  const [config, setConfig] = useState({
    evidenceMode: "CHECKLIST",
    monitoringChecklist: null,
    monitoringQuestions: [],
    monitoringLinkStart: dayKey(),
    monitoringProcessType: "",
    processTimeLimitMinutes: "",
    processHoldSeconds: "",
  });
  const [ids, setIds] = useState([]);
  const available = methods.filter(
    (m) => !m.archived && m.appliesToBusiness !== false,
  );
  const eligible = available.filter(
    (m) => !sourceEligibility(m, config.evidenceMode),
  );
  const selected = eligible.filter((m) => ids.includes(m.id));
  return (
    <section className="hc-panel hc-hero">
      <div className="hc-panel-head">
        <div>
          <p className="hc-eyebrow">Manager setup · do this once</p>
          <h2>Connect routine evidence</h2>
          <p className="hc-muted">
            One completed checklist can support several methods. Keep
            measurements and batch checks in their dedicated logs.
          </p>
        </div>
        <Badge>{selected.length} methods selected</Badge>
      </div>
      <EvidenceSourceFields value={config} onChange={setConfig} data={data} />
      <h3 style={{ marginTop: 24 }}>Apply this connection to</h3>
      <p className="hc-muted">
        Only choose methods actually covered by those questions or by the daily
        supervision sign-off.
      </p>
      <div className="hc-checks" style={{ marginTop: 12 }}>
        {eligible.map((m) => (
          <label key={m.id}>
            <input
              type="checkbox"
              checked={ids.includes(m.id)}
              onChange={(e) =>
                setIds(
                  e.target.checked
                    ? [...ids, m.id]
                    : ids.filter((id) => id !== m.id),
                )
              }
            />
            {m.name}
          </label>
        ))}
      </div>
      {!eligible.length && (
        <Notice tone="warn">
          No controls are eligible for this source. Critical controls, numeric
          limits and event-by-event checks keep their dedicated evidence.
        </Notice>
      )}
      <p className="hc-muted" style={{ marginTop: 12 }}>
        {available.length - eligible.length} other controls retain their own
        monitoring because of their limits, type or frequency.
      </p>
      <Notice tone="bad">{error}</Notice>
      {!error && saving && (
        <Notice tone={waiting ? "warn" : "info"}>
          {waiting
            ? "Still waiting for Firebase to confirm the save. No success has been confirmed. Keep this page open; another save is blocked while this request is pending."
            : "Saving evidence connections. Waiting for Firebase confirmation…"}
        </Notice>
      )}
      {!error && !saving && <Notice tone="warn">{blockedReason}</Notice>}
      <div className="hc-actions" style={{ marginTop: 20 }}>
        <button
          className="hc-button hc-primary"
          disabled={busy || !selected.length}
          onClick={() => onApply(config, selected)}
        >
          {saving ? "Saving connections…" : "Save evidence connections"}
        </button>
        <button className="hc-button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

export function RoutineWorkPanel({
  rows,
  onOpenChecklist,
  onOpenCooking,
  onRecordDiary,
  onRecordCheck,
  onManage,
  canManage,
}) {
  const groups = routineGroups(rows),
    work = groups.filter((g) => g.kind !== "setup"),
    setup = groups.find((g) => g.kind === "setup");
  return (
    <section className="hc-panel">
      <div className="hc-panel-head">
        <div>
          <p className="hc-eyebrow">Staff routine</p>
          <h2>Routine to complete</h2>
          <p className="hc-muted">
            Each source appears once, even when it supports several methods.
          </p>
        </div>
        <Badge tone={work.length ? "warn" : "neutral"}>
          {work.length} workflow{work.length === 1 ? "" : "s"}
        </Badge>
      </div>
      {work.length ? (
        work.map((group) => (
          <div className="hc-list-row" key={group.key}>
            <div>
              <h3>{group.title}</h3>
              <p>
                {group.controls.length} method
                {group.controls.length === 1 ? "" : "s"} ·{" "}
                {group.controls.map((c) => c.name).join(", ")}
              </p>
            </div>
            <button
              className="hc-button"
              onClick={() =>
                group.kind === "process"
                  ? onOpenCooking?.(group.processType)
                  : group.kind === "checklist"
                    ? onOpenChecklist?.(group.checklist)
                    : group.kind === "diary"
                      ? onRecordDiary()
                      : onRecordCheck(group.methodId)
              }
            >
              {group.kind === "process"
                ? "Open cooking log"
                : group.kind === "checklist"
                  ? "Open checklist"
                  : group.kind === "diary"
                    ? "Daily sign-off"
                    : "Record check"}
            </button>
          </div>
        ))
      ) : (
        <p className="hc-muted">
          No configured monitoring workflow is waiting in the available records.
          Check event-by-event logs as work happens.
        </p>
      )}
      {setup && (
        <div className="hc-inset">
          <h3>
            Manager setup · {setup.controls.length} method
            {setup.controls.length === 1 ? "" : "s"}
          </h3>
          <p>
            These methods need a completed plan or an evidence connection. They
            are setup work, rather than {setup.controls.length} separate daily
            staff tasks.
          </p>
          {canManage && onManage && (
            <button
              className="hc-button"
              style={{ marginTop: 12 }}
              onClick={onManage}
            >
              Set up evidence connections
            </button>
          )}
        </div>
      )}
      <details>
        <summary>How the routine works</summary>
        <p className="hc-muted">
          Complete the linked opening, service or closing checklist once. HACCP
          reads its selected answers, name, time and corrective actions. Daily
          sign-off covers only methods explicitly assigned to it. Batch checks
          and measurements retain their dedicated records.
        </p>
      </details>
    </section>
  );
}
