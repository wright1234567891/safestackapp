import { recordDate, dayKey, validDay } from "./haccpDates.js";
import { emptySafeMethod, normaliseSafeMethod } from "./sfbbSafeMethods.js";
import {
  processEvidence,
  processSetupIssues,
  processName,
} from "./cookingModel.js";
import { stableStringify } from "./haccpControlVersion.js";

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ");
const answer = (v) => text(v).toUpperCase();
const hasNumber = (v) =>
  v !== null && v !== undefined && text(v) !== "" && Number.isFinite(Number(v));
export const evidenceModes = {
  MANUAL: "Dedicated control check",
  PROCESS_LOG: "Cooking & cooling log",
  CHECKLIST: "Linked checklist answers",
  DAILY_DIARY: "Daily safe-methods sign-off",
};
export const checklistKey = (c) =>
  `${c.source || c._source || "checklist"}:${c.id}`;
export function questionSignature(q = {}) {
  const follow = (side) => ({
    enabled: q.followUps?.[side]?.enabled === true,
    text: text(q.followUps?.[side]?.text),
    correctiveOn: q.followUps?.[side]?.correctiveOn || "no",
  });
  return JSON.stringify({
    id: q.id,
    text: text(q.text),
    correctiveOn: q.correctiveOn || "no",
    yes: follow("yes"),
    no: follow("no"),
  });
}
export function effectiveChecklists(data, site) {
  const links = list(data.siteTemplates);
  if (!links.length)
    return list(data.checklists)
      .filter((c) => c.site === site && c.enabled !== false)
      .map((c) => ({ ...c, source: "checklist", _source: "checklist" }));
  return links
    .filter((l) => l.site === site && l.enabled !== false)
    .map((link) => {
      const t = list(data.templates).find((t) => t.id === link.templateId);
      if (!t) return null;
      return {
        ...t,
        id: t.id,
        site,
        source: "template",
        _source: "template",
        title: link.overrides?.title || t.title,
        questions: list(t.questions).map((q) => ({
          ...q,
          enabled:
            link.overrides?.questions?.[q.id]?.enabled ?? q.enabled ?? true,
        })),
      };
    })
    .filter(Boolean);
}
export function sourceEligibility(method, mode) {
  if (mode === "MANUAL" || mode === "PROCESS_LOG") return "";
  if (
    method.isCCP ||
    method.controlType === "CCP" ||
    hasNumber(method.limitMin) ||
    hasNumber(method.limitMax)
  )
    return "Measured and critical controls need their dedicated evidence; a routine checkbox does not verify the full limit.";
  if (
    [
      "Per batch",
      "Per delivery",
      "Per service",
      "Hourly",
      "Twice daily",
    ].includes(method.monitoringFrequency)
  )
    return "Keep event-by-event or frequent monitoring in its dedicated record.";
  if (
    mode === "DAILY_DIARY" &&
    (method.monitoringFrequency !== "Daily" ||
      (method.controlType || "Safe method") !== "Safe method")
  )
    return "Daily sign-off can cover daily safe methods. Other frequencies keep their own monitoring.";
  return ["CHECKLIST", "DAILY_DIARY"].includes(mode)
    ? ""
    : "Choose a recognised evidence source.";
}
export function monitoringSetupIssues(method, data) {
  const mode = method.evidenceMode || "MANUAL",
    issues = [];
  const eligibility = sourceEligibility(method, mode);
  if (eligibility) issues.push(eligibility);
  if (mode === "MANUAL") return issues;
  if (mode === "PROCESS_LOG") issues.push(...processSetupIssues(method));
  if (!validDay(method.monitoringLinkStart))
    issues.push("Set the date from which this evidence link applies.");
  else if (method.monitoringLinkStart > dayKey())
    issues.push("The evidence link start date cannot be in the future.");
  if (mode === "CHECKLIST") {
    const ref = method.monitoringChecklist;
    const definition = list(data.checklistDefinitions).find(
      (c) => c.id === ref?.id && c.source === ref?.source,
    );
    if (!definition)
      issues.push(
        "The linked checklist is missing, disabled or unavailable at this venue.",
      );
    if (!list(method.monitoringQuestions).length)
      issues.push(
        "Choose the checklist questions that demonstrate this method.",
      );
    for (const link of list(method.monitoringQuestions)) {
      const matches = list(definition?.questions).filter(
        (q) => q.id === link.id && q.enabled !== false,
      );
      const q = matches[0];
      if (
        matches.length !== 1 ||
        !link.signature ||
        questionSignature(q) !== link.signature
      )
        issues.push(`Review the checklist link: ${link.text || link.id}.`);
      if (!["YES", "NO"].includes(link.expectedAnswer))
        issues.push("Choose the acceptable answer for every linked question.");
    }
  }
  return [...new Set(issues)];
}
function correctiveNeeded(rule, value) {
  const a = answer(value);
  return (
    (["always", "both"].includes(rule) && ["YES", "NO"].includes(a)) ||
    (rule === "yes" && a === "YES") ||
    ((rule || "no") === "no" && a === "NO")
  );
}
function evaluateQuestion(q, link) {
  if (!q || q.enabled === false || questionSignature(q) !== link.signature)
    return {
      result: "UNKNOWN",
      reason: "Question missing or its definition has changed",
    };
  const a = answer(q.answer);
  if (!["YES", "NO"].includes(a))
    return { result: "UNKNOWN", reason: "No applicable Yes/No observation" };
  if (a !== link.expectedAnswer || correctiveNeeded(q.correctiveOn, q.answer))
    return { result: "FAIL", reason: q.corrective || "Answer requires action" };
  const branch = a === "YES" ? "yes" : "no",
    follow = q.followUps?.[branch],
    observed = q.followUpAnswers?.[branch];
  if (follow?.enabled && text(follow.text)) {
    if (!["YES", "NO"].includes(answer(observed?.answer)))
      return {
        result: "UNKNOWN",
        reason: "Follow-up answer is missing or N/A",
      };
    if (correctiveNeeded(follow.correctiveOn, observed.answer))
      return {
        result: "FAIL",
        reason: observed.corrective || "Follow-up requires action",
      };
  }
  return { result: "PASS", reason: "Acceptable answer recorded" };
}
export function checklistEvidence(method, record) {
  const ref = method.monitoringChecklist;
  const id =
    ref?.source === "template" ? record.templateId : record.checklistId;
  if (
    !ref?.id ||
    id !== ref.id ||
    (record.source && record.source !== ref.source)
  )
    return null;
  const observed = list(method.monitoringQuestions).map((link) => ({
    id: link.id,
    text: link.text,
    expectedAnswer: link.expectedAnswer,
    answer:
      list(record.questions).find((q) => q.id === link.id)?.answer ||
      "Not recorded",
    ...evaluateQuestion(
      list(record.questions).filter((q) => q.id === link.id).length === 1
        ? list(record.questions).find((q) => q.id === link.id)
        : null,
      link,
    ),
  }));
  const result = observed.some((q) => q.result === "FAIL")
    ? "FAIL"
    : observed.length && observed.every((q) => q.result === "PASS")
      ? "PASS"
      : "UNKNOWN";
  return {
    id: `completed:${encodeURIComponent(record.id)}:${encodeURIComponent(method.id)}`,
    site: record.site,
    recordType: "CHECKLIST_EVIDENCE",
    ccpId: method.id,
    methodName: method.name,
    result,
    checkedAt:
      record.completedAt ||
      record.checkedAt ||
      record.createdAt ||
      recordDate(record),
    completedBy: record.person || record.completedBy || "Not recorded",
    notes: `${record.title || ref.title || "Checklist"}: ${observed.map((q) => `${q.text}: ${q.answer}`).join("; ")}`,
    correctiveActionTaken: observed
      .filter((q) => q.result === "FAIL")
      .map((q) => q.reason)
      .join("; "),
    sourceCollection: "completed",
    sourceRecordId: record.id,
    sourceTitle: record.title || ref.title || "Checklist",
    sourceQuestionIds: observed.map((q) => q.id),
    observedQuestions: observed,
    checklistReference: ref,
  };
}
const linkSignature = (m) =>
  stableStringify({
    mode: m.evidenceMode || "MANUAL",
    checklist: m.monitoringChecklist,
    questions: m.monitoringQuestions,
  });
export function captureChecklistEvidence(
  methods,
  record,
  definition,
  now = new Date(),
) {
  return list(methods)
    .filter(
      (m) =>
        !m.archived &&
        m.appliesToBusiness !== false &&
        m.evidenceMode === "CHECKLIST",
    )
    .flatMap((raw) => {
      const m = normaliseSafeMethod(raw);
      if (
        monitoringSetupIssues(m, { checklistDefinitions: [definition] })
          .length ||
        !recordDate(record) ||
        dayKey(recordDate(record)) < m.monitoringLinkStart
      )
        return [];
      const evidence = checklistEvidence(m, record);
      if (!evidence) return [];
      return [
        {
          ...evidence,
          methodRevision: raw.revision || null,
          methodSnapshot: Object.fromEntries(
            Object.keys(emptySafeMethod()).map((k) => [k, m[k]]),
          ),
          capturedAt: now,
        },
      ];
    });
}
export function linkedEvidence(method, data, now) {
  const mode = method.evidenceMode || "MANUAL",
    setup = monitoringSetupIssues(method, data);
  const eligible = (r) => {
    const d = recordDate(r);
    return d && d <= now && (!method.site || r.site === method.site);
  };
  const records = list(data.completed)
    .filter(eligible)
    .flatMap((r) => {
      const stored = list(r.haccpEvidence).find((e) => e.ccpId === method.id);
      if (stored?.methodSnapshot) {
        const original = {
          ...stored.methodSnapshot,
          id: method.id,
          site: r.site,
        };
        const evidence = checklistEvidence(original, r);
        return evidence
          ? [
              {
                ...evidence,
                methodSnapshot: stored.methodSnapshot,
                methodRevision: stored.methodRevision,
                monitoringScopeCurrent:
                  !setup.length &&
                  mode === "CHECKLIST" &&
                  linkSignature(original) === linkSignature(method) &&
                  dayKey(recordDate(r)) >= method.monitoringLinkStart,
              },
            ]
          : [];
      }
      if (
        Array.isArray(r.haccpEvidence) ||
        mode !== "CHECKLIST" ||
        setup.length ||
        dayKey(recordDate(r)) < method.monitoringLinkStart
      )
        return [];
      const evidence = checklistEvidence(method, r);
      return evidence
        ? [
            {
              ...evidence,
              monitoringScopeCurrent: true,
              linkInterpretation:
                "Legacy checklist evaluated using the current manager-approved mapping",
            },
          ]
        : [];
    });
  records.push(
    ...list(data.haccpChecks)
      .filter((r) => r.recordType === "DAILY_DIARY" && eligible(r))
      .flatMap((r) => {
        // Old generic diaries are retained but never retroactively assigned to controls.
        const scope = list(r.coveredMethods).find((m) => m.ccpId === method.id);
        if (!scope) return [];
        const pass =
          r.result === "PASS" &&
          r.openingChecksCompleted === true &&
          r.closingChecksCompleted === true &&
          r.safeMethodsFollowed === "YES";
        return [
          {
            id: `diary:${encodeURIComponent(r.id)}:${encodeURIComponent(method.id)}`,
            site: r.site,
            recordType: "DIARY_EVIDENCE",
            ccpId: method.id,
            methodName: method.name,
            result: pass ? "PASS" : "FAIL",
            checkedAt: r.checkedAt || r.createdAt,
            completedBy: r.completedBy || "Not recorded",
            notes: r.notes || "",
            correctiveActionTaken: r.correctiveActionTaken || "",
            methodSnapshot: scope.methodSnapshot || null,
            methodRevision: scope.methodRevision || null,
            sourceCollection: "haccpChecks",
            sourceRecordId: r.id,
            sourceTitle: "Daily safe-methods sign-off",
            monitoringScopeCurrent:
              !setup.length &&
              mode === "DAILY_DIARY" &&
              dayKey(recordDate(r)) >= method.monitoringLinkStart,
          },
        ];
      }),
  );
  records.push(
    ...list(data.haccpChecks)
      .filter(eligible)
      .map((r) => processEvidence(method, r))
      .filter(Boolean)
      .map((e) => ({
        ...e,
        monitoringScopeCurrent: e.monitoringScopeCurrent && !setup.length,
      })),
  );
  return { mode, setup, records };
}
export function routineGroups(rows) {
  const groups = new Map();
  for (const row of rows.filter((r) => r.method.appliesToBusiness)) {
    if (!row.monitoring?.needed) continue;
    const m = row.method,
      mode = m.evidenceMode || "MANUAL";
    const setup =
      row.gaps.length ||
      row.monitoring.setup.length ||
      (mode === "MANUAL" && !sourceEligibility(m, "CHECKLIST"));
    const key = setup
      ? "setup"
      : mode === "PROCESS_LOG"
        ? `process:${m.monitoringProcessType}`
        : mode === "CHECKLIST"
          ? `checklist:${m.monitoringChecklist.source}:${m.monitoringChecklist.id}`
          : mode === "DAILY_DIARY"
            ? "diary"
            : `manual:${row.id}`;
    if (!groups.has(key))
      groups.set(key, {
        key,
        kind: setup
          ? "setup"
          : mode === "PROCESS_LOG"
            ? "process"
            : mode === "CHECKLIST"
              ? "checklist"
              : mode === "DAILY_DIARY"
                ? "diary"
                : "manual",
        title: setup
          ? "Connect routine evidence"
          : mode === "PROCESS_LOG"
            ? processName(m.monitoringProcessType)
            : mode === "CHECKLIST"
              ? m.monitoringChecklist.title
              : mode === "DAILY_DIARY"
                ? "Daily safe-methods sign-off"
                : m.name,
        checklist: m.monitoringChecklist,
        processType: m.monitoringProcessType,
        controls: [],
        methodId: row.id,
      });
    groups.get(key).controls.push({ id: row.id, name: m.name });
  }
  return [...groups.values()];
}

export function evidenceHistory(data, rows) {
  const manual = list(data.haccpChecks).filter(
    (c) => !["PLAN_PROFILE", "METHOD_REVISION"].includes(c.recordType),
  );
  const groups = new Map();
  for (const record of rows
    .flatMap((r) => r.linkedEvidence)
    .filter((r) => r.recordType === "CHECKLIST_EVIDENCE")) {
    if (!groups.has(record.sourceRecordId))
      groups.set(record.sourceRecordId, []);
    groups.get(record.sourceRecordId).push(record);
  }
  const sources = [...groups.entries()].map(([sourceId, records]) => {
    const failed = records.filter((r) => r.result === "FAIL"),
      first = records[0];
    const result = failed.length
      ? "FAIL"
      : records.some((r) => r.result === "UNKNOWN")
        ? "UNKNOWN"
        : "PASS";
    return {
      ...first,
      id: `completed:${encodeURIComponent(sourceId)}`,
      ccpId: null,
      methodName: first.sourceTitle,
      result,
      coveredControlIds: records.map((r) => r.ccpId),
      affectedControlIds: failed.map((r) => r.ccpId),
      coveredMethods: records.map((r) => ({
        ccpId: r.ccpId,
        methodName: r.methodName,
      })),
      observedQuestions: [
        ...new Map(
          records
            .flatMap((r) => r.observedQuestions || [])
            .map((q) => [q.id, q]),
        ).values(),
      ],
      notes: records.map((r) => `${r.methodName}: ${r.result}`).join("; "),
      correctiveActionTaken: [
        ...new Set(failed.map((r) => r.correctiveActionTaken).filter(Boolean)),
      ].join("; "),
    };
  });
  return [...manual, ...sources].sort(
    (a, b) => (recordDate(b)?.getTime() || 0) - (recordDate(a)?.getTime() || 0),
  );
}
