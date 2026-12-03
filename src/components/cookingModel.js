import { dayKey, dateValue, validDay } from "./haccpDates.js";
import { controlPayload, stableStringify } from "./haccpControlVersion.js";
export const PROCESS_TYPES = {
  COOK: "Cooking",
  COOLING: "Cooling",
  REHEAT: "Reheating",
  HOT_HOLD: "Hot holding",
  VAC_PACK: "Vacuum packing",
};
export const processName = (t) => PROCESS_TYPES[t] || t || "Process check";
export const processNumber = (v) =>
  typeof v === "number" && Number.isFinite(v)
    ? v
    : typeof v === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())
      ? Number(v)
      : null;
export const localDateTime = (date = new Date()) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
export const processEquipment = (e) =>
  ["Cooking", "VacPack", "Fridge", "Freezer"].includes(e?.type) ||
  /vac|pack/i.test(e?.name || "");
export const processFingerprint = (m) => stableStringify(controlPayload(m));
export function processSetupIssues(m) {
  const issues = [];
  if (!PROCESS_TYPES[m.monitoringProcessType])
    issues.push("Choose the cooking-log process for this control.");
  if (
    m.monitoringProcessType === "COOLING" &&
    (processNumber(m.processTimeLimitMinutes) === null ||
      Number(m.processTimeLimitMinutes) <= 0)
  )
    issues.push("Set the site cooling time limit in minutes.");
  if (
    ["COOK", "REHEAT"].includes(m.monitoringProcessType) &&
    String(m.processHoldSeconds ?? "").trim() &&
    (processNumber(m.processHoldSeconds) === null ||
      Number(m.processHoldSeconds) < 0)
  )
    issues.push(
      "The documented hold time must be zero or a positive number of seconds.",
    );
  return issues;
}
export function applicableProcessMethods(methods, entry, site) {
  return methods.filter(
    (m) =>
      m.site === site &&
      !m.archived &&
      m.appliesToBusiness !== false &&
      m.evidenceMode === "PROCESS_LOG" &&
      m.monitoringProcessType === entry.processType &&
      (!m.equipmentIds?.length || m.equipmentIds.includes(entry.equipmentId)) &&
      m.monitoringLinkStart &&
      dayKey(dateValue(entry.checkedAt)) >= m.monitoringLinkStart,
  );
}
export function assessProcess(m, entry) {
  const reasons = [];
  let unknown = false;
  if (entry.processType === "COOLING" && entry.processStage === "START")
    return {
      result: "PENDING",
      reason: "Cooling started; final time and temperature still required",
    };
  const temp = processNumber(entry.observedValue),
    min = processNumber(m.limitMin),
    max = processNumber(m.limitMax);
  if (entry.fullProcedureChecked === false)
    reasons.push("The full site procedure was not followed");
  if (["COOK", "REHEAT", "HOT_HOLD", "COOLING"].includes(entry.processType)) {
    if (
      m.limitUnit !== "°C" ||
      temp === null ||
      (entry.processType === "COOLING" ? max === null : min === null)
    )
      unknown = true;
    else if ((min !== null && temp < min) || (max !== null && temp > max))
      reasons.push("Temperature is outside this control’s documented limit");
  }
  if (
    ["COOK", "REHEAT"].includes(entry.processType) &&
    String(m.processHoldSeconds ?? "").trim()
  ) {
    const hold = processNumber(entry.holdSeconds),
      target = processNumber(m.processHoldSeconds);
    if (hold === null || target === null) unknown = true;
    else if (hold < target)
      reasons.push("Recorded hold time is shorter than the documented minimum");
  }
  if (entry.processType === "COOLING") {
    const start = dateValue(entry.startedAt),
      end = dateValue(entry.checkedAt),
      duration = start && end ? (end - start) / 60000 : null,
      target = processNumber(m.processTimeLimitMinutes);
    if (duration === null || duration <= 0 || target === null || target <= 0)
      unknown = true;
    else if (duration > target)
      reasons.push("Cooling exceeded this control’s documented time limit");
  }
  if (entry.processType === "VAC_PACK") {
    if (
      (m.isCCP || m.controlType === "CCP") &&
      (max === null || m.limitUnit !== "°C" || temp === null)
    )
      unknown = true;
    for (const key of [
      "cooledBeforePack",
      "sealOk",
      "labelChecked",
      "shelfLifeConfirmed",
      "cleaned",
    ])
      if (entry.packingChecks?.[key] === false)
        reasons.push("A packing, labelling or hygiene check failed");
      else if (entry.packingChecks?.[key] !== true) unknown = true;
    if (!entry.useBy || entry.useBy < dayKey(dateValue(entry.checkedAt)))
      reasons.push("Use-by date is before the packing date");
    if (min !== null || max !== null) {
      if (temp === null || m.limitUnit !== "°C") unknown = true;
      else if ((min !== null && temp < min) || (max !== null && temp > max))
        reasons.push(
          "Packing temperature is outside this control’s documented limit",
        );
    }
  }
  if (reasons.length)
    return { result: "FAIL", reason: [...new Set(reasons)].join("; ") };
  if (entry.fullProcedureChecked !== true || unknown)
    return {
      result: "UNKNOWN",
      reason:
        "The record does not demonstrate all required time, temperature or procedure criteria. Review the control configuration.",
    };
  return {
    result: "PASS",
    reason:
      "Recorded measurements and procedure confirmation meet the captured site criteria",
  };
}
export function makeProcessEntry(
  draft,
  { site, user, equipment, methods, now = new Date(), preview = false },
) {
  const when = new Date(draft.checkedAtLocal),
    n = processNumber(draft.value),
    start = new Date(draft.startedAtLocal);
  if (!site || !PROCESS_TYPES[draft.processType])
    throw Error("Choose a venue and process.");
  if (!draft.product?.trim()) throw Error("Enter the food or product.");
  if (!draft.batchRef?.trim()) throw Error("Enter the batch reference.");
  const eq = equipment.find(
    (e) => e.id === draft.equipmentId && e.site === site && processEquipment(e),
  );
  if (!eq) throw Error("Choose the equipment used for this batch.");
  if (
    !validDay(String(draft.checkedAtLocal || "").slice(0, 10)) ||
    !Number.isFinite(when.getTime()) ||
    when > now
  )
    throw Error("Choose a valid check time that is not in the future.");
  if (
    draft.processType !== "VAC_PACK" &&
    n === null &&
    draft.fullProcedure !== "NO"
  )
    throw Error("Enter the measured food temperature.");
  if (String(draft.value || "").trim() && n === null)
    throw Error("Enter a numeric temperature.");
  if (n !== null && (n < -100 || n > 300))
    throw Error(
      "Check the temperature: this value is outside the supported food-probe range.",
    );
  if (
    draft.processType === "COOLING" &&
    !["START", "FINISH"].includes(draft.processStage)
  )
    throw Error("Choose cooling start or finish.");
  const isStart =
    draft.processType === "COOLING" && draft.processStage === "START";
  if (!isStart && !["YES", "NO"].includes(draft.fullProcedure))
    throw Error("Record whether the full site procedure was followed.");
  if (
    draft.holdSeconds &&
    (processNumber(draft.holdSeconds) === null || Number(draft.holdSeconds) < 0)
  )
    throw Error("Enter a valid hold time in seconds.");
  if (
    draft.processType === "COOLING" &&
    !isStart &&
    (!draft.startRecordId || !Number.isFinite(start.getTime()) || start >= when)
  )
    throw Error("Choose the cooling batch and a finish time after its start.");
  if (
    draft.processType === "VAC_PACK" &&
    (!validDay(draft.useBy) || draft.useBy < dayKey(when))
  )
    throw Error("Choose a valid use-by date on or after the packing date.");
  if (
    draft.processType === "VAC_PACK" &&
    Object.keys(PACKING_CHECKS).some(
      (k) => !["YES", "NO"].includes(draft.packingChecks?.[k]),
    )
  )
    throw Error("Answer each packing check.");
  const person =
    typeof user === "string"
      ? user
      : user?.displayName || user?.name || user?.email;
  if (!person)
    throw Error("A signed-in staff member is required to record this check.");
  const entry = {
    site,
    recordType: "PROCESS_CHECK",
    schemaVersion: 1,
    processType: draft.processType,
    processStage:
      draft.processType === "COOLING"
        ? isStart
          ? "START"
          : "FINISH"
        : "CHECK",
    processState: isStart ? "OPEN" : "RECORDED",
    product: draft.product.trim(),
    batchRef: draft.batchRef.trim(),
    equipmentId: eq.id,
    equipmentName: eq.name || eq.type,
    observedValue: n === null ? "" : String(n),
    unit: n === null ? "" : "°C",
    holdSeconds: String(draft.holdSeconds ?? "").trim(),
    checkedAt: when,
    startedAt:
      draft.processType === "COOLING" ? (isStart ? when : start) : null,
    startTemperature:
      draft.processType === "COOLING"
        ? isStart
          ? String(n)
          : String(draft.startTemperature)
        : null,
    startRecordId: isStart ? null : draft.startRecordId || null,
    useBy: draft.processType === "VAC_PACK" ? draft.useBy : null,
    packingChecks:
      draft.processType === "VAC_PACK"
        ? Object.fromEntries(
            Object.keys(PACKING_CHECKS).map((k) => [
              k,
              draft.packingChecks[k] === "YES",
            ]),
          )
        : null,
    fullProcedureChecked: isStart ? null : draft.fullProcedure === "YES",
    notes: draft.notes?.trim() || "",
    correctiveActionTaken: draft.corrective?.trim() || "",
    foodDisposition: draft.disposition || "",
    completedBy: person,
    createdBy: typeof user === "object" ? user.uid || user.id || null : null,
    createdAt: now,
    methodName: `${processName(draft.processType)} · ${draft.product.trim()}`,
    ccpId: null,
  };
  const selected = applicableProcessMethods(methods, entry, site);
  entry.coveredMethods = selected.map((m) => ({
    ccpId: m.id,
    methodName: m.name,
    methodRevision: m.revision || null,
    methodSnapshot: controlPayload(m),
    ...assessProcess(m, entry),
  }));
  entry.affectedControlIds = entry.coveredMethods
    .filter((m) => m.result === "FAIL")
    .map((m) => m.ccpId);
  entry.result = isStart
    ? "PENDING"
    : draft.fullProcedure === "NO" ||
        (entry.processType === "VAC_PACK" &&
          Object.values(entry.packingChecks).some((v) => v === false)) ||
        entry.coveredMethods.some((m) => m.result === "FAIL")
      ? "FAIL"
      : !selected.length
        ? "RECORDED"
        : entry.coveredMethods.some((m) => m.result === "UNKNOWN")
          ? "UNKNOWN"
          : "PASS";
  if (
    !preview &&
    entry.result === "FAIL" &&
    (!entry.correctiveActionTaken || !entry.foodDisposition)
  )
    throw Error(
      "Record the corrective action and what happened to the food. The original failed check will be retained.",
    );
  entry.requestFingerprint = stableStringify(
    Object.fromEntries(
      [
        "site",
        "processType",
        "processStage",
        "product",
        "batchRef",
        "equipmentId",
        "observedValue",
        "unit",
        "holdSeconds",
        "checkedAt",
        "startedAt",
        "startTemperature",
        "startRecordId",
        "useBy",
        "packingChecks",
        "fullProcedureChecked",
        "notes",
        "correctiveActionTaken",
        "foodDisposition",
        "completedBy",
        "createdBy",
      ].map((k) => [k, entry[k]]),
    ),
  );
  return entry;
}
export const PACKING_CHECKS = {
  cooledBeforePack: "Food chilled under the site procedure before packing",
  sealOk: "Seal checked and intact",
  labelChecked: "Product, batch and use-by label checked",
  shelfLifeConfirmed: "Use-by follows the validated site shelf life",
  cleaned: "Packing equipment cleaned under the site procedure",
};
export function processEvidence(method, record) {
  if (record.recordType !== "PROCESS_CHECK" || record.site !== method.site)
    return null;
  const scope = record.coveredMethods?.find((m) => m.ccpId === method.id);
  if (!scope?.methodSnapshot) return null;
  return {
    id: `process:${encodeURIComponent(record.id)}:${encodeURIComponent(method.id)}`,
    site: record.site,
    ccpId: method.id,
    methodName: method.name,
    recordType: "PROCESS_EVIDENCE",
    result: scope.result,
    checkedAt: record.checkedAt,
    completedBy: record.completedBy,
    notes: `${processName(record.processType)} · ${record.product} · batch ${record.batchRef}\n${scope.reason}`,
    correctiveActionTaken: record.correctiveActionTaken || "",
    sourceCollection: "haccpChecks",
    sourceRecordId: record.id,
    sourceTitle: `${processName(record.processType)} · ${record.product}`,
    methodSnapshot: scope.methodSnapshot,
    methodRevision: scope.methodRevision,
    monitoringScopeCurrent:
      method.evidenceMode === "PROCESS_LOG" &&
      method.monitoringProcessType === record.processType &&
      processFingerprint(method) === processFingerprint(scope.methodSnapshot) &&
      dayKey(dateValue(record.checkedAt)) >= method.monitoringLinkStart,
    processState: record.processState,
    processStage: record.processStage,
  };
}

export function firebaseIndexUrl(message) {
  const match = String(message || "").match(
    /https:\/\/(?:console\.firebase\.google\.com|console\.cloud\.google\.com)\/[^\s)]+/,
  );
  if (!match) return null;
  try {
    const url = new URL(match[0]);
    return url.protocol === "https:" &&
      ["console.firebase.google.com", "console.cloud.google.com"].includes(
        url.hostname,
      )
      ? url.href
      : null;
  } catch {
    return null;
  }
}
