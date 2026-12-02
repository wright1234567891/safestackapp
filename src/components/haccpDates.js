export function dateValue(v) {
  if (!v) return null;
  let d;
  if (v instanceof Date) d = new Date(v);
  else if (typeof v.toDate === "function") d = v.toDate();
  else if (typeof v === "object" && typeof v.seconds === "number")
    d = new Date(v.seconds * 1000);
  else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(v))
    d = new Date(v);
  return d && Number.isFinite(d.getTime()) ? d : null;
}
export const dayKey = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
export const validDay = (v) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v || "") &&
  dateValue(v)?.toISOString().slice(0, 10) === v;
export const formatDate = (v) =>
  dateValue(v)?.toLocaleString("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }) || "Not recorded";
export function verificationDate(value, failedAt, now = new Date()) {
  const entered = dateValue(value),
    failed = dateValue(failedAt);
  if (
    !entered ||
    !failed ||
    entered > now ||
    failed > now ||
    Math.floor(entered.getTime() / 1000) < Math.floor(failed.getTime() / 1000)
  )
    return null;
  // The form records whole seconds; retain source milliseconds within that second.
  return new Date(Math.max(entered.getTime(), failed.getTime()));
}
export function recordDate(r = {}) {
  // Preserve occurrence dates; createdAt is only a fallback when no occurrence date exists.
  const stamp =
    r.checkedAt ||
    r.completedAt ||
    r.loggedAt ||
    r.timestamp ||
    (!r.deliveryDate &&
    !r.completedOn &&
    (r.temp !== undefined || r.value !== undefined)
      ? r.createdAt
      : null);
  if (stamp) return dateValue(stamp);
  const raw = r.deliveryDate || r.date || r.completedOn;
  if (raw) {
    if (typeof raw !== "string") return dateValue(raw);
    const uk = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
    const key = uk
      ? `${uk[3]}-${uk[2].padStart(2, "0")}-${uk[1].padStart(2, "0")}`
      : raw.slice(0, 10);
    if (!validDay(key)) return null;
    // Date-only values stay on that London calendar day, independent of browser timezone.
    const time = /^([01]\d|2[0-3]):[0-5]\d/.test(r.time || "")
      ? r.time.slice(0, 5)
      : "12:00";
    const candidate = new Date(`${key}T${time}:00Z`);
    const offsetLabel = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      timeZoneName: "shortOffset",
    })
      .formatToParts(candidate)
      .find((p) => p.type === "timeZoneName")?.value;
    const adjusted = new Date(
      candidate.getTime() - (offsetLabel === "GMT+1" ? 3600000 : 0),
    );
    return dayKey(adjusted) === key ? adjusted : null;
  }
  return dateValue(r.createdAt);
}
