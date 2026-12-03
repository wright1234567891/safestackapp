import {
  dateValue,
  dayKey,
  validDay,
  recordDate,
  formatDate,
} from "./haccpDates.js";
import { normaliseSafeMethod, getCompletion } from "./sfbbSafeMethods.js";
import { linkedEvidence } from "./haccpEvidence.js";

export const SOURCES = {
  haccpPoints: "Control register",
  haccpChecks: "HACCP monitoring and reviews",
  equipment: "Equipment, temperature, cooking and cooling records",
  stockItems: "Stock items",
  dishes: "Dishes and recipes",
  completed: "Completed checklists",
  checklistDefinitions: "Available venue checklists",
  cleaningRecords: "Cleaning records",
  goodsIn: "Delivery bookings",
  goodsInLines: "Delivery lines",
  stockBatches: "Stock batches",
  fridgeBatches: "Fridge batches",
  trainingRecords: "Training records",
  suppliers: "Supplier register",
  stockMovements: "Stock movements",
  wasteLogs: "Waste records",
};
export const REVIEW_QUESTIONS = [
  ["methodsReviewed", "Safe methods reviewed"],
  ["allergensUpdated", "Allergen information updated"],
  ["equipmentChangesReviewed", "Equipment and process changes reviewed"],
  ["suppliersUpdated", "Supplier contacts reviewed"],
  ["cleaningScheduleReviewed", "Cleaning schedule reviewed"],
  ["newStaffTrained", "New staff training reviewed"],
  ["refresherTrainingReviewed", "Refresher training reviewed"],
  ["openingClosingReviewed", "Opening and closing checks reviewed"],
  ["complaintsInvestigated", "Food complaints reviewed"],
  ["probesCalibrated", "Probe calibration reviewed"],
  ["extraChecksComplete", "Extra checks reviewed"],
  ["proveItComplete", "Validation and prove-it checks reviewed"],
];
export const PROFILE_FIELDS = [
  ["businessName", "Business name"],
  ["address", "Site address"],
  ["owner", "Food safety lead / HACCP team"],
  ["scope", "Products, activities and scope"],
  ["intendedUse", "Intended customers and use"],
  ["processFlow", "Process flow (one step per line)"],
  ["flowVerified", "Flow checked on site by / date"],
  ["prerequisites", "Supporting hygiene programmes"],
  ["allergens", "Allergen management arrangements"],
  ["traceability", "Traceability, withdrawal and recall arrangements"],
  ["validation", "Validation and supporting references"],
  ["retention", "Record retention and access"],
  ["reviewTriggers", "When the plan must be reviewed"],
  ["version", "Plan version"],
  ["reviewedBy", "Reviewed by"],
  ["reviewDate", "Review date"],
  ["reviewDueDate", "Next review due"],
];
export const array = (v) => (Array.isArray(v) ? v : []);
export const number = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()))
    return null;
  return Number(v);
};
export {
  dateValue,
  dayKey,
  validDay,
  formatDate,
  recordDate,
} from "./haccpDates.js";
export const activeMethods = (rows) => array(rows).filter((r) => !r.archived);
export const isManager = (u) =>
  ["manager", "admin", "owner"].includes(String(u?.role || "").toLowerCase()) ||
  u?.isAdmin === true;
export const methodType = (m) =>
  m.isCCP || m.controlType === "CCP" ? "CCP" : m.controlType || "Safe method";
export function methodGaps(source) {
  const m = normaliseSafeMethod(source);
  if (!m.appliesToBusiness)
    return m.exclusionReason?.trim()
      ? []
      : ["reason this control is not applicable"];
  const gaps = [...getCompletion(m).missing];
  for (const [key, label] of [
    ["name", "control name"],
    ["step", "process step"],
    ["hazardAnalysis", "specific hazards and significance"],
  ])
    if (!String(m[key] || "").trim()) gaps.push(label);
  if (!m.hazardTypes.length) gaps.push("hazard type");
  if (methodType(m) === "CCP")
    for (const [key, label] of [
      ["ccpRationale", "CCP determination"],
      ["limitText", "full critical limit"],
      ["limitBasis", "critical limit validation / source"],
    ])
      if (!String(m[key] || "").trim()) gaps.push(label);
  for (const key of ["completedDate", "reviewDueDate"])
    if (m[key] && !validDay(m[key]))
      gaps.push(
        `valid ${key === "completedDate" ? "completion" : "review due"} date`,
      );
  if (m.completedDate > dayKey())
    gaps.push("completion date must not be in the future");
  if (
    number(m.limitMin) !== null &&
    number(m.limitMax) !== null &&
    number(m.limitMin) > number(m.limitMax)
  )
    gaps.push("minimum must not exceed maximum");
  for (const c of m.safetyChecks)
    if (c.answer === "NA" && !c.details?.trim())
      gaps.push(`reason for N/A: ${c.question}`);
  return [...new Set(gaps)];
}
export function assessReading(method, value, unit) {
  const n = number(value),
    min = number(method.limitMin),
    max = number(method.limitMax);
  if (n === null || (min === null && max === null))
    return { kind: "unknown", text: "Numeric comparison unavailable" };
  if (
    !method.limitUnit ||
    String(unit || "").trim() !== method.limitUnit.trim()
  )
    return {
      kind: "unknown",
      text: "Unit is missing or does not match the control",
    };
  if ((min !== null && n < min) || (max !== null && n > max))
    return { kind: "fail", text: "Outside the documented numeric limit" };
  return {
    kind: "within",
    text: "Within numeric limits; the full procedure and any time limit still need checking",
  };
}
const frequencyHours = {
  Hourly: 1,
  "Twice daily": 12,
  Daily: 24,
  "Every shift": 12,
  Weekly: 168,
  "4-weekly": 672,
  Monthly: 744,
};
export function controlRows(data, now = new Date()) {
  const allChecks = array(data.haccpChecks).filter(
    (c) => !["PLAN_PROFILE", "METHOD_REVISION"].includes(c.recordType),
  );
  return activeMethods(data.haccpPoints)
    .map((raw) => {
      const m = normaliseSafeMethod(raw),
        gaps = methodGaps(m);
      const linked = linkedEvidence(m, data, now);
      const checks = [...allChecks, ...linked.records]
        .filter((c) => c.ccpId === raw.id)
        .sort(
          (a, b) =>
            (recordDate(b)?.getTime() || 0) - (recordDate(a)?.getTime() || 0),
        );
      const datedChecks = checks.filter(
        (c) => recordDate(c) && recordDate(c) <= now,
      );
      const latest = datedChecks[0];
      const monitoringCandidate = datedChecks.find(
        (c) =>
          [
            "SAFE_METHOD",
            "EXTRA_CHECK",
            "CHECKLIST_EVIDENCE",
            "DIARY_EVIDENCE",
            "PROCESS_EVIDENCE",
          ].includes(c.recordType || "SAFE_METHOD") &&
          c.monitoringScopeCurrent !== false,
      );
      const monitoring = ["PASS", "FAIL"].includes(monitoringCandidate?.result)
        ? monitoringCandidate
        : undefined;
      const openProcesses = linked.records.filter(
        (c) =>
          c.recordType === "PROCESS_EVIDENCE" &&
          c.processStage === "START" &&
          c.processState === "OPEN",
      );
      const overdueCooling = openProcesses.some((c) => {
        const minutes = number(c.methodSnapshot?.processTimeLimitMinutes);
        return (
          minutes !== null &&
          minutes > 0 &&
          now - recordDate(c) > minutes * 60000
        );
      });
      const hours = frequencyHours[m.monitoringFrequency];
      const monitoringMissing =
        !monitoring && m.monitoringFrequency !== "When changed";
      const monitoringOverdue = !!(
        hours &&
        monitoring &&
        (now - recordDate(monitoring) > hours * 3600000 ||
          (linked.mode !== "MANUAL" &&
            m.monitoringFrequency === "Daily" &&
            dayKey(recordDate(monitoring)) !== dayKey(now)))
      );
      const planReviewDue =
        !validDay(m.reviewDueDate) || m.reviewDueDate < dayKey(now);
      const uncertainMonitoringDates = checks.some(
        (c) => !recordDate(c) || recordDate(c) > now,
      );
      const links = m.equipmentIds.map((id) => {
        const equipment = array(data.equipment).find((e) => e.id === id);
        const records = (
          linked.mode === "PROCESS_LOG" ? [] : array(equipment?.records)
        )
          .filter((r) => recordDate(r) && recordDate(r) <= now)
          .sort((a, b) => recordDate(b) - recordDate(a));
        const record = records[0];
        return {
          id,
          equipment,
          record,
          assessment:
            linked.mode === "PROCESS_LOG"
              ? {
                  kind: "unknown",
                  text: "Use the named batch or event evidence; general equipment readings do not replace a process check.",
                }
              : assessReading(
                  m,
                  record?.temp ?? record?.temperature ?? record?.value,
                  record?.unit ||
                    (record?.temp !== undefined ||
                    record?.temperature !== undefined
                      ? "°C"
                      : ""),
                ),
        };
      });
      const issues = [];
      if (!m.appliesToBusiness) {
        if (gaps.length)
          issues.push({
            tone: "warn",
            text: "Add a reason for excluding this control",
          });
      } else {
        if (openProcesses.length)
          issues.push({
            tone: "warn",
            text: overdueCooling
              ? "A cooling finish has not been recorded within the captured site time limit. Check the batch and record the actual finish or corrective action."
              : `${openProcesses.length} cooling batch${openProcesses.length === 1 ? "" : "es"} still in progress`,
          });
        linked.setup.forEach((text) => issues.push({ tone: "warn", text }));
        if (monitoringCandidate?.result === "UNKNOWN")
          issues.push({
            tone: "warn",
            text:
              linked.mode === "PROCESS_LOG"
                ? "The process record does not demonstrate all required measurements or procedure criteria"
                : "Linked checklist answers are missing, changed or not applicable",
          });
        if (gaps.length)
          issues.push({
            tone: "warn",
            text: `${gaps.length} plan detail${gaps.length === 1 ? "" : "s"} to complete`,
          });
        if (m.safetyChecks.some((c) => c.answer === "NO"))
          issues.push({
            tone: "bad",
            text: "A site safety question is answered No",
          });
        if (planReviewDue)
          issues.push({ tone: "warn", text: "Plan review due" });
        // A subsequent pass does not close a failure: a separate verification record is required.
        const failures = checks.filter((c) => c.result === "FAIL");
        const unresolved = failures.filter(
          (f) =>
            ![
              ...checks,
              ...allChecks.filter(
                (c) => c.recordType === "ACTION_VERIFICATION",
              ),
            ].some(
              (c) =>
                c.recordType === "ACTION_VERIFICATION" &&
                (c.resolvesCheckId === f.id ||
                  (f.sourceRecordId &&
                    c.verificationSource?.collection === f.sourceCollection &&
                    c.verificationSource?.recordId === f.sourceRecordId &&
                    array(c.affectedControlIds).includes(f.ccpId))) &&
                c.result === "PASS" &&
                recordDate(c) &&
                recordDate(f) &&
                recordDate(c) >= recordDate(f) &&
                recordDate(c) <= now,
            ),
        );
        if (unresolved.length)
          issues.push({
            tone: "bad",
            text: `${unresolved.length} corrective action${unresolved.length === 1 ? "" : "s"} awaiting verification`,
          });
        if (links.some((l) => !l.equipment))
          issues.push({
            tone: "warn",
            text: "A linked equipment item is missing",
          });
        if (links.some((l) => l.assessment.kind === "fail"))
          issues.push({
            tone: "bad",
            text: "A linked equipment reading is outside the numeric limit",
          });
        if (monitoringMissing)
          issues.push({ tone: "warn", text: "No dated monitoring entry" });
        else if (monitoringOverdue)
          issues.push({ tone: "warn", text: "Monitoring entry overdue" });
        if (
          ["Per batch", "Per delivery", "Per service"].includes(
            m.monitoringFrequency,
          )
        )
          issues.push({
            tone: "info",
            text: "Confirm a check exists for every event",
          });
        if (uncertainMonitoringDates)
          issues.push({
            tone: "warn",
            text: "Undated or future monitoring needs review",
          });
      }
      const tone = issues.some((i) => i.tone === "bad")
        ? "bad"
        : issues.some((i) => i.tone === "warn")
          ? "warn"
          : "good";
      return {
        id: raw.id,
        method: m,
        gaps,
        checks,
        latest,
        linkedEvidence: linked.records,
        monitoring: {
          mode: linked.mode,
          setup: linked.setup,
          latest: monitoring,
          needed:
            monitoringMissing ||
            monitoringOverdue ||
            linked.setup.length > 0 ||
            openProcesses.length > 0,
        },
        links,
        issues,
        tone,
        label: !m.appliesToBusiness
          ? gaps.length
            ? "Exclusion incomplete"
            : "Not applicable"
          : tone === "bad"
            ? "Action required"
            : gaps.length
              ? "Plan incomplete"
              : planReviewDue
                ? "Plan review due"
                : linked.setup.length
                  ? "Connect evidence"
                  : overdueCooling
                    ? "Cooling finish overdue"
                    : openProcesses.length
                      ? "Cooling in progress"
                      : linked.mode === "PROCESS_LOG" &&
                          monitoringCandidate?.result === "UNKNOWN"
                        ? "Process evidence needs review"
                        : monitoringMissing
                          ? linked.mode === "PROCESS_LOG"
                            ? "Process check pending"
                            : linked.mode === "CHECKLIST"
                              ? "Checklist pending"
                              : linked.mode === "DAILY_DIARY"
                                ? "Daily sign-off pending"
                                : "Check not recorded"
                          : monitoringOverdue
                            ? "Check due"
                            : uncertainMonitoringDates
                              ? "Check date needs review"
                              : tone === "warn"
                                ? "Needs attention"
                                : "Documented",
      };
    })
    .sort(
      (a, b) =>
        a.method.category.localeCompare(b.method.category) ||
        a.method.name.localeCompare(b.method.name),
    );
}
export function latestProfile(data) {
  return (
    [...array(data.haccpChecks)]
      .filter((c) => c.recordType === "PLAN_PROFILE")
      .sort(
        (a, b) =>
          (dateValue(b.createdAt)?.getTime() || 0) -
          (dateValue(a.createdAt)?.getTime() || 0),
      )[0]?.profile || {}
  );
}
export const recordTypes = {
  SAFE_METHOD: "Control check",
  EXTRA_CHECK: "Extra check",
  DAILY_DIARY: "Daily diary",
  FOUR_WEEKLY_REVIEW: "4-week review",
  ACTION_VERIFICATION: "Action verification",
  PROCESS_CHECK: "Cooking & cooling check",
  PROCESS_EVIDENCE: "Linked cooking & cooling evidence",
  CHECKLIST_EVIDENCE: "Linked checklist evidence",
  DIARY_EVIDENCE: "Linked daily sign-off",
  PLAN_PROFILE: "Plan profile",
  METHOD_REVISION: "Control revision",
};
export function buildReport(data, states, options) {
  const now = options.now || new Date(),
    profile = latestProfile(data),
    controls = controlRows(data, now);
  const sections = [],
    undated = [],
    future = [];
  const inRange = (r, label) => {
    const d = recordDate(r);
    if (!d) {
      undated.push({ source: label, record: r });
      return false;
    }
    if (d > now) {
      future.push({ source: label, record: r });
      return false;
    }
    const k = dayKey(d);
    return k >= options.from && k <= options.to;
  };
  const add = (title, rows) =>
    sections.push({
      title,
      rows: rows
        .filter((r) => inRange(r, title))
        .sort((a, b) => recordDate(a) - recordDate(b)),
    });
  add(
    "HACCP checks, diary and reviews",
    array(data.haccpChecks).filter(
      (c) =>
        !["PLAN_PROFILE", "METHOD_REVISION", "PROCESS_CHECK"].includes(
          c.recordType,
        ),
    ),
  );
  add(
    "Cooking, cooling, reheating and packing",
    array(data.haccpChecks).filter((c) => c.recordType === "PROCESS_CHECK"),
  );
  add(
    "Equipment readings, cooking and cooling",
    array(data.equipment).flatMap((e) =>
      array(e.records).map((r, i) => ({
        ...r,
        id: `${e.id}/${i + 1}`,
        equipmentId: e.id,
        equipmentName: e.name || e.type,
      })),
    ),
  );
  for (const key of [
    "completed",
    "cleaningRecords",
    "goodsIn",
    "goodsInLines",
    "trainingRecords",
    "stockMovements",
    "wasteLogs",
  ])
    add(
      SOURCES[key],
      array(data[key]).filter((r) => r.deleted !== true),
    );
  const issues = controls.flatMap((c) =>
    c.issues.map((i) => ({ control: c.method.name, ...i })),
  );
  const missingCaptures = sections
    .flatMap((s) => s.rows)
    .filter((r) => r.haccpLinkCapture === "unavailable");
  if (missingCaptures.length)
    issues.push({
      control: "Evidence capture",
      tone: "warn",
      text: `${missingCaptures.length} checklist records were saved without captured HACCP link snapshots. Review their link history and source permissions.`,
    });
  const allChecks = array(data.haccpChecks);
  const unresolved = allChecks.filter(
    (c) =>
      c.result === "FAIL" &&
      !allChecks.some(
        (v) =>
          v.recordType === "ACTION_VERIFICATION" &&
          v.resolvesCheckId === c.id &&
          v.result === "PASS" &&
          recordDate(v) &&
          recordDate(c) &&
          recordDate(v) >= recordDate(c) &&
          recordDate(v) <= now,
      ),
  );
  for (const c of unresolved.filter(
    (c) =>
      !controls.some(
        (m) => m.id === c.ccpId || array(c.affectedControlIds).includes(m.id),
      ),
  ))
    issues.push({
      control: c.methodName || recordTypes[c.recordType] || "Historical check",
      tone: "bad",
      text: `Failed entry awaiting verification: ${c.id}`,
    });
  const profileGaps = PROFILE_FIELDS.filter(
    ([k]) => !String(profile[k] || "").trim(),
  ).map(([, l]) => l);
  if (!controls.length)
    issues.push({
      control: "Plan",
      tone: "warn",
      text: "No active controls documented",
    });
  if (profileGaps.length)
    issues.push({
      control: "Plan profile",
      tone: "warn",
      text: `Missing: ${profileGaps.join(", ")}`,
    });
  if (
    profile.reviewDueDate &&
    (!validDay(profile.reviewDueDate) || profile.reviewDueDate < dayKey(now))
  )
    issues.push({
      control: "Plan profile",
      tone: "warn",
      text: "Plan profile review due",
    });
  const availability = Object.entries(SOURCES).map(([key, title]) => ({
    key,
    title,
    ...states[key],
    count: array(data[key]).length,
  }));
  return {
    site: options.site,
    from: options.from,
    to: options.to,
    preparedBy: options.preparedBy || "Not recorded",
    generatedAt: now.toISOString(),
    profile,
    profileGaps,
    controls,
    issues,
    sections,
    undated,
    future,
    availability,
    archived: array(data.haccpPoints).filter((m) => m.archived),
    linkedEvidence: controls
      .flatMap((c) => c.linkedEvidence)
      .filter((r) => {
        const d = recordDate(r);
        return d && dayKey(d) >= options.from && dayKey(d) <= options.to;
      }),
    revisions: array(data.haccpChecks).filter((c) =>
      ["PLAN_PROFILE", "METHOD_REVISION"].includes(c.recordType),
    ),
    registers: [
      {
        title: "Equipment register (current snapshot)",
        rows: array(data.equipment).map(({ records, ...item }) => ({
          ...item,
          availableReadings: array(records).length,
        })),
      },
      {
        title: "Training register (current snapshot)",
        rows: array(data.trainingRecords).filter((r) => r.deleted !== true),
      },
      { title: "Suppliers (current snapshot)", rows: array(data.suppliers) },
      {
        title: "Stock batches (current snapshot)",
        rows: array(data.stockBatches),
      },
      {
        title: "Fridge batches (current snapshot)",
        rows: array(data.fridgeBatches),
      },
      {
        title: "Dishes and allergens (current snapshot)",
        rows: array(data.dishes),
      },
      { title: "Stock items (current snapshot)", rows: array(data.stockItems) },
    ],
  };
}
export function describeValue(value, depth = 0) {
  if (value === null || value === undefined || value === "")
    return "Not recorded";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (
    value instanceof Date ||
    typeof value?.toDate === "function" ||
    typeof value?.seconds === "number"
  )
    return formatDate(value);
  if (Array.isArray(value))
    return value
      .map((v, i) => `${i + 1}. ${describeValue(v, depth + 1)}`)
      .join("\n");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([k, v]) => `${humanise(k)}: ${describeValue(v, depth + 1)}`)
      .join("\n");
  return String(value);
}
export const humanise = (s) =>
  String(s)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
