// Read-only projections of the existing SafeStack records.
// These helpers do not alter task schedules, equipment limits or stock balances.
export function recordDate(value) {
  if (!value) return null;
  const date = value?.toDate
    ? value.toDate()
    : value instanceof Date
      ? value
      : typeof value === "object" && Number.isFinite(value.seconds)
        ? new Date(value.seconds * 1000)
        : typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)
          ? new Date(value)
          : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function londonDay(value = new Date()) {
  const date = value instanceof Date ? value : recordDate(value);
  if (!date || !Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

export function labelDate(value) {
  if (!value) return "";
  if (typeof value === "string") {
    const text = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
    const date = new Date(text + "T12:00:00Z");
    return Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === text
      ? text
      : "";
  }
  return londonDay(value);
}

export function calendarDays(value, today = londonDay()) {
  const date = labelDate(value);
  if (!date || !labelDate(today)) return null;
  return Math.round(
    (Date.parse(date + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) /
      86400000,
  );
}

export function checklistMatches(record, checklist) {
  const id =
    (checklist._source === "template" && record.templateId) ||
    record.checklistId ||
    record.checklistRef ||
    record.checklist_id ||
    record.templateId;
  if (id) return String(id) === String(checklist.id);
  const normalise = (text) =>
    String(text || "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ");
  const title = normalise(checklist.title);
  return Boolean(
    title && title === normalise(record.title || record.checklistTitle),
  );
}

export function inChecklistPeriod(date, frequency, now = new Date()) {
  if (!date || date.getTime() > now.getTime() + 1000) return false;
  const day = londonDay(date),
    today = londonDay(now);
  if (frequency === "daily") return day === today;
  if (frequency === "weekly") {
    const difference = calendarDays(day, today);
    return difference !== null && difference >= -6 && difference <= 0;
  }
  return frequency === "monthly" && day.slice(0, 7) === today.slice(0, 7);
}

export function checklistOverview(
  checklists = [],
  completed = [],
  mode = "DAILY",
  now = new Date(),
) {
  const buckets = {
    daily: { total: 0, done: 0 },
    weekly: { total: 0, done: 0 },
    monthly: { total: 0, done: 0 },
  };
  const tasks = checklists
    .filter((checklist) => checklist.enabled !== false)
    .map((checklist) => {
      const frequency = String(checklist.frequency || "")
        .trim()
        .toLowerCase();
      if (!buckets[frequency]) return null;
      const matches = completed
        .filter((run) => checklistMatches(run, checklist))
        .map((run) => ({
          run,
          date: recordDate(run.completedAt || run.createdAt),
        }))
        .filter(({ date }) => date && date.getTime() <= now.getTime() + 1000)
        .sort((a, b) => b.date.getTime() - a.date.getTime());
      const latest = matches[0];
      const done = Boolean(
        latest && inChecklistPeriod(latest.date, frequency, now),
      );
      buckets[frequency].total++;
      if (done) buckets[frequency].done++;
      return {
        id: checklist.id,
        title: checklist.title || "Checklist",
        frequency,
        done,
        latest: done ? latest.run : null,
        completedAt: done ? latest.date : null,
        person: done
          ? latest.run.person ||
            latest.run.completedBy ||
            latest.run.createdBy ||
            "Staff"
          : "",
        questionCount: (checklist.questions || []).filter(
          (question) => question.enabled !== false,
        ).length,
      };
    })
    .filter(Boolean);
  const keys =
    mode === "ALL"
      ? Object.keys(buckets)
      : [String(mode).toLowerCase()].filter((key) => buckets[key]);
  const totalDue = keys.reduce((total, key) => total + buckets[key].total, 0);
  const totalDone = keys.reduce((total, key) => total + buckets[key].done, 0);
  return {
    buckets,
    tasks,
    totalDue,
    totalDone,
    percent: totalDue ? (totalDone / totalDue) * 100 : 0,
  };
}

export function stockOverview(batches = [], items = [], now = new Date()) {
  const parents = new Map(items.map((item) => [item.id, item]));
  const alerts = [],
    today = londonDay(now);
  let retained = 0,
    invalidBalances = 0;
  for (const raw of batches) {
    if (String(raw.status || "active").toLowerCase() === "closed") continue;
    const quantity = Number(raw.quantityRemaining ?? raw.quantity ?? 0);
    if (Number.isFinite(quantity) && quantity <= 0) continue;
    const item = parents.get(raw.stockItemId);
    if (!item) {
      retained++;
      continue;
    }
    if (!Number.isFinite(quantity)) {
      invalidBalances++;
      continue;
    }
    const date = labelDate(raw.useByDate),
      days = date ? calendarDays(date, today) : null;
    const category =
      days !== null && days < 0
        ? "expired"
        : !date || raw.needsUseByReview === true
          ? "review"
          : days === 0
            ? "today"
            : days <= 3
              ? "soon"
              : null;
    if (!category) continue;
    alerts.push({
      ...raw,
      stockItemName: item.name || raw.stockItemName || raw.name || "Stock item",
      measurement: raw.measurement || item.measurement || "unit",
      location: raw.location || item.location || "",
      quantityRemaining: quantity,
      useByDate: date,
      category,
      days,
    });
  }
  const rank = { expired: 0, review: 1, today: 2, soon: 3 };
  alerts.sort(
    (a, b) =>
      rank[a.category] - rank[b.category] ||
      (a.useByDate || "9999").localeCompare(b.useByDate || "9999") ||
      String(a.id).localeCompare(String(b.id)),
  );
  return { alerts, retained, invalidBalances };
}

// TempSection stores local date/time strings. Accept that exact legacy format
// and ISO dates without guessing ambiguous month/day order.
function equipmentDay(record, now) {
  const explicit = recordDate(record.createdAt || record.timestamp);
  if (explicit) return londonDay(explicit);
  const text = String(record.date || "");
  const iso = labelDate(text);
  if (iso) return iso;
  const formats = [
    now.toLocaleDateString(),
    now.toLocaleDateString("en-GB"),
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London" }).format(now),
  ];
  return formats.includes(text) ? londonDay(now) : "";
}

function numericTemperature(record) {
  return (
    record.temp !== null &&
    record.temp !== undefined &&
    String(record.temp).trim() !== "" &&
    Number.isFinite(Number(record.temp))
  );
}

export function equipmentOverview(equipment = [], now = new Date()) {
  const result = {
    total: 0,
    recorded: 0,
    missing: [],
    invalid: [],
    failed: [],
    logs: [],
  };
  const today = londonDay(now);
  equipment
    .filter(
      (unit) =>
        ["fridge", "freezer"].includes(String(unit.type || "").toLowerCase()) &&
        unit.active !== false &&
        unit.status !== "deleted",
    )
    .forEach((unit) => {
      result.total++;
      const name = unit.name || unit.type || "Equipment";
      const records = (Array.isArray(unit.records) ? unit.records : []).filter(
        (record) => equipmentDay(record, now) === today,
      );
      if (!records.length) {
        result.missing.push({ id: unit.id, equipmentName: name });
        return;
      }
      // The equipment module appends readings in recording order.
      const latest = records[records.length - 1];
      records.filter(numericTemperature).forEach((record, index) => {
        result.logs.push({
          id: unit.id + "-" + (record.id || index),
          equipmentName: name,
          temp: Number(record.temp),
          time: String(record.time || ""),
          person: record.person || "Staff",
          record,
          createdAt: recordDate(record.createdAt || record.timestamp),
        });
      });
      if (!numericTemperature(latest)) {
        result.invalid.push({ id: unit.id, equipmentName: name });
        return;
      }
      result.recorded++;
      const temp = Number(latest.temp);
      // These are the limits already used by SafeStack's overview.
      const failed =
        String(unit.type).toLowerCase() === "fridge"
          ? temp < 0 || temp > 5
          : temp > -18;
      if (failed)
        result.failed.push({
          id: unit.id,
          equipmentName: name,
          equipmentType: unit.type,
          temp,
          corrective: latest.corrective || latest.correctiveAction || "",
          time: latest.time || "",
        });
    });
  return result;
}

export function recentOverviewRecords(
  completed = [],
  cleaning = [],
  temperature = [],
  goodsIn = [],
  now = new Date(),
) {
  const today = londonDay(now),
    result = [];
  const push = (record) => {
    if (
      record.createdAt &&
      londonDay(record.createdAt) === today &&
      record.createdAt.getTime() <= now.getTime() + 1000
    )
      result.push(record);
  };
  completed.forEach((run) =>
    push({
      id: "check-" + run.id,
      title: run.title || run.checklistTitle || "Checklist recorded",
      person: run.person || run.completedBy || run.createdBy || "Staff",
      detail: "Checklist recorded",
      target: "checklists",
      kind: "checklist",
      createdAt: recordDate(run.completedAt || run.createdAt),
    }),
  );
  cleaning.forEach((run) =>
    push({
      id: "clean-" + run.id,
      title: run.task || run.area || "Cleaning recorded",
      person:
        run.person || run.name || run.completedBy || run.createdBy || "Staff",
      detail: run.area || "Cleaning record",
      target: "cleaning",
      kind: "cleaning",
      createdAt: recordDate(run.createdAt),
    }),
  );
  goodsIn.forEach((run) =>
    push({
      id: "delivery-" + run.id,
      title: "Goods In · " + (run.supplier || "Delivery"),
      person: run.createdBy || "Staff",
      detail:
        (run.lineCount || 0) +
        " delivery lines · Delivery date " +
        (run.deliveryDate || "not recorded"),
      target: "goodsIn",
      kind: "delivery",
      createdAt: recordDate(run.createdAt),
    }),
  );
  temperature.forEach((run) => {
    const timestamp = run.createdAt || new Date(today + "T12:00:00Z");
    result.push({
      id: "temperature-" + run.id,
      title: run.equipmentName,
      person: run.person,
      detail: run.temp + " °C recorded",
      target: "temp",
      kind: "temperature",
      createdAt: timestamp,
      time: run.time,
      approximateTime: !run.createdAt,
    });
  });
  const venueClock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const seconds = (record) => {
    // All rows are for the same venue day. Compare venue clock times so a
    // legacy local-time reading is ordered correctly during British Summer Time.
    const clock = record.approximateTime
      ? String(record.time)
      : venueClock.format(record.createdAt);
    const match = clock.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (!match) return 0;
    let hour = Number(match[1]);
    if (match[4])
      hour = (hour % 12) + (match[4].toUpperCase() === "PM" ? 12 : 0);
    return hour * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
  };
  return result.sort((a, b) => seconds(b) - seconds(a));
}
