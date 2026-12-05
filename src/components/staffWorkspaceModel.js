export const staffText = (value) => String(value ?? "").trim();
export const staffNameKey = (value) =>
  staffText(value).toLowerCase().replace(/\s+/g, " ");
export const staffDate = (value) => {
  if (!value) return null;
  const d = value?.toDate
    ? value.toDate()
    : value?.seconds !== undefined
      ? new Date(value.seconds * 1000)
      : new Date(value);
  return Number.isFinite(d.getTime()) ? d : null;
};
export function staffLocalDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key).value)
    .join("-");
}
export function validStaffDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "")) return false;
  const date = new Date(`${day}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}
export function staffNumber(value) {
  const text = staffText(value);
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) &&
    Number.isFinite(Number(text))
    ? Number(text)
    : null;
}
export const managerAccess = (user) =>
  ["manager", "admin"].includes(staffNameKey(user?.role)) ||
  ["chris", "chloe"].includes(staffNameKey(user?.name));
export function validateStaffProfile(
  {
    name,
    email,
    pin,
    role,
    holidayBalanceEnabled = false,
    holidayEntitlementHours = 0,
    holidayHoursUsedBeforeTracking = 0,
    holidayYearStart,
    holidayYearEnd,
  },
  creating = false,
) {
  if (!staffText(name) || staffText(name).length > 120)
    return "Enter a staff name, up to 120 characters.";
  if (
    email &&
    (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffText(email)) ||
      staffText(email).length > 254)
  )
    return "Enter a valid email address or leave it blank.";
  if ((creating || staffText(pin)) && !/^\d{4,12}$/.test(staffText(pin)))
    return "Enter a PIN containing 4–12 digits. Existing PINs stay unchanged when the edit field is blank.";
  if (!["Staff", "Kitchen", "Front", "Manager", "Admin"].includes(role))
    return "Choose a recognised staff role.";
  if (holidayBalanceEnabled) {
    const entitlement = staffNumber(holidayEntitlementHours),
      used = staffNumber(holidayHoursUsedBeforeTracking);
    if (entitlement === null || entitlement <= 0 || used === null || used < 0)
      return "Enter entitlement above zero and previously used hours of zero or more.";
    if (
      !validStaffDay(holidayYearStart) ||
      !validStaffDay(holidayYearEnd) ||
      holidayYearEnd < holidayYearStart
    )
      return "Set a valid holiday-year start and end date.";
  }
  return "";
}
export function requestMatchesMember(request, member, staff = []) {
  if (!member) return false;
  if (request.staffId) return String(request.staffId) === String(member.id);
  const name = staffNameKey(request.staffName);
  return (
    !!name &&
    name === staffNameKey(member.name) &&
    (!staff.length ||
      staff.filter((s) => staffNameKey(s.name) === name).length === 1)
  );
}
export function rangeOverlap(aStart, aEnd, bStart, bEnd) {
  const dates = [aStart, aEnd, bStart, bEnd].map(staffDate);
  return dates.every(Boolean) && dates[0] < dates[3] && dates[1] > dates[2];
}
export function validateStaffShift(
  { staffId, startAt, endAt, id },
  { staff = [], shifts = [], holidays = [], sick = [], absences = [] },
) {
  const member = staff.find((s) => s.id === staffId),
    start = staffDate(startAt),
    end = staffDate(endAt);
  if (!member || member.active === false)
    return "Choose an active staff member.";
  if (!start || !end || end <= start)
    return "Choose valid times with the end after the start.";
  if (end - start > 86400000) return "A shift cannot exceed 24 hours.";
  if (
    shifts.some(
      (s) =>
        s.id !== id &&
        s.staffId === staffId &&
        s.status !== "cancelled" &&
        rangeOverlap(start, end, s.startAt, s.endAt),
    )
  )
    return "This staff member already has an overlapping shift. Change the time or edit the existing shift.";
  const unavailable = [
    ...holidays.filter((h) => staffNameKey(h.status) === "approved"),
    ...sick.filter((a) => a.cancelled !== true),
    ...absences.filter((a) => a.cancelled !== true),
  ];
  if (
    unavailable.some(
      (a) =>
        requestMatchesMember(a, member, staff) &&
        rangeOverlap(start, end, a.startDate, a.endDate || a.startDate),
    )
  )
    return "This staff member is unavailable because of approved holiday, sickness or authorised absence.";
  return "";
}
export function validateAbsenceDates(start, end) {
  return validStaffDay(start) && validStaffDay(end) && end >= start
    ? ""
    : "Choose valid absence dates with the end on or after the start.";
}
export function shiftHours(shift) {
  const start = staffDate(shift.startAt),
    end = staffDate(shift.endAt);
  return start && end && end > start ? (end - start) / 3600000 : 0;
}
export function shiftEmailSignature(shift) {
  return JSON.stringify([
    shift.staffId,
    shift.staffName,
    shift.role,
    staffDate(shift.startAt)?.getTime(),
    staffDate(shift.endAt)?.getTime(),
    shift.location || "",
    shift.notes || "",
    shift.status,
  ]);
}
export function holidayBalanceWarning(member, requests, staff = []) {
  if (!member?.holidayBalanceEnabled) return "";
  const relevant = requests.filter(
    (r) =>
      staffNameKey(r.status) === "approved" &&
      requestMatchesMember(r, member, staff),
  );
  if (
    !validStaffDay(member.holidayYearStart) ||
    !validStaffDay(member.holidayYearEnd)
  )
    return "Holiday year needs review.";
  const start = member.holidayYearStart,
    end = member.holidayYearEnd;
  const overlapping = relevant.filter((r) => {
    const a = staffDate(r.startDate),
      b = staffDate(r.endDate) || a;
    return a && b && staffLocalDay(a) <= end && staffLocalDay(b) >= start;
  });
  if (
    overlapping.some(
      (r) =>
        staffNumber(r.approvedHours) === null ||
        staffNumber(r.approvedHours) <= 0,
    )
  )
    return "Balance is provisional: approved leave has missing hours.";
  if (
    overlapping.some(
      (r) =>
        staffLocalDay(staffDate(r.startDate)) < start ||
        staffLocalDay(staffDate(r.endDate) || staffDate(r.startDate)) > end,
    )
  )
    return "Balance needs review: a request spans holiday years. Its full hours are currently included; no split is assumed.";
  return "";
}
