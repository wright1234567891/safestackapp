// src/components/StaffManager.jsx
import React, { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  orderBy,
  updateDoc,
  doc,
  deleteDoc,
  where,
  Timestamp,
  writeBatch,
  getDocs,
} from "firebase/firestore";
import { db } from "../firebase";
import {
  FaChevronLeft,
  FaUserPlus,
  FaUserSlash,
  FaUserCheck,
  FaPlus,
  FaTrashAlt,
  FaPen,
  FaEnvelope,
  FaRegCalendarCheck,
} from "react-icons/fa";

const STAFF_COLLECTION = "stafflogin";
const SHIFTS_COLLECTION = "Shifts";
const HOLIDAY_COLLECTION = "HolidayRequests";
const SICK_COLLECTION = "SickRecords";
const AUTHORISED_ABSENCE_COLLECTION = "AuthorisedAbsences";

const CURRENT_HOLIDAY_YEAR = new Date().getFullYear();
const DEFAULT_HOLIDAY_YEAR_START = `${CURRENT_HOLIDAY_YEAR}-01-01`;
const DEFAULT_HOLIDAY_YEAR_END = `${CURRENT_HOLIDAY_YEAR}-12-31`;

const chip = (bg, fg) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "6px 10px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 700,
  background: bg,
  color: fg,
});

const roleChip = (role) => {
  const r = (role || "Staff").toLowerCase();
  if (r === "manager") return chip("#eef2ff", "#3730a3");
  return chip("#f3f4f6", "#374151");
};

const statusChip = (active) => (active ? chip("#dcfce7", "#166534") : chip("#fee2e2", "#991b1b"));

const pad2 = (n) => String(n).padStart(2, "0");

const startOfWeekMonday = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  x.setDate(x.getDate() + diff);
  return x;
};

const addDays = (d, days) => {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
};

const isoDate = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
};

const fmtDay = (d) =>
  new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });

const fmtDateLong = (d) =>
  new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

const fmtTime = (ts) => {
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

const combineDateTimeToTimestamp = (dateStr, timeStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return Timestamp.fromDate(dt);
};

const toDateInput = (ts) => {
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  return isoDate(d);
};

const toTimeInput = (ts) => {
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const inputStyle = {
  padding: 12,
  borderRadius: 12,
  border: "1px solid #e5e7eb",
  fontSize: 14,
  outline: "none",
  width: "100%",
};

const overlayStyle = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.35)",
  display: "grid",
  placeItems: "center",
  padding: 16,
  zIndex: 50,
};

const modalStyle = {
  width: "min(860px, 100%)",
  background: "#fff",
  borderRadius: 16,
  boxShadow: "0 12px 30px rgba(0,0,0,0.25)",
  padding: 16,
};

const holidayInputStyle = {
  width: "100%",
  padding: "10px 12px",
  border: "1px solid #dbe2ea",
  borderRadius: 10,
  background: "#fff",
  color: "#111827",
  fontSize: 14,
  outline: "none",
  boxSizing: "border-box",
};

const primaryButton = {
  padding: "10px 13px",
  border: 0,
  borderRadius: 10,
  background: "#1b6858",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};

const secondaryButton = {
  padding: "10px 13px",
  border: "1px solid #dbe2ea",
  borderRadius: 10,
  background: "#fff",
  color: "#374151",
  fontWeight: 800,
  cursor: "pointer",
};

const dangerButton = {
  ...secondaryButton,
  color: "#b91c1c",
};

const toDate = (value) => {
  if (!value) return null;
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const parseLocalDate = (value) => {
  if (!value) return null;
  const [year, month, day] = String(value).split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 0, 0, 0, 0);
};

const formatDate = (value) => {
  const date = toDate(value);
  if (!date) return "Date not recorded";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const formatShortDate = (value) => {
  const date = parseLocalDate(value);
  if (!date) return "Not set";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const formatHours = (value) =>
  new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: Number(value) % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const normaliseStatus = (request) =>
  String(request?.status || "pending").toLowerCase();

const requestBelongsToStaff = (request, member) => {
  if (request?.staffId && member?.id) {
    return String(request.staffId) === String(member.id);
  }

  return (
    String(request?.staffName || "").trim().toLowerCase() ===
    String(member?.name || "").trim().toLowerCase()
  );
};

const requestOverlapsHolidayYear = (request, member) => {
  const yearStart = parseLocalDate(member?.holidayYearStart);
  const yearEnd = parseLocalDate(member?.holidayYearEnd);
  const requestStart = toDate(request?.startDate);
  const requestEnd = toDate(request?.endDate) || requestStart;

  if (!yearStart || !yearEnd || !requestStart || !requestEnd) return false;

  yearEnd.setHours(23, 59, 59, 999);
  return requestEnd >= yearStart && requestStart <= yearEnd;
};

const statusColours = {
  approved: { background: "#dcfce7", color: "#166534" },
  rejected: { background: "#fee2e2", color: "#991b1b" },
  pending: { background: "#fef3c7", color: "#92400e" },
};

const StatusPill = ({ status }) => {
  const normalised = String(status || "pending").toLowerCase();
  const colours = statusColours[normalised] || statusColours.pending;

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "5px 9px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 900,
        textTransform: "capitalize",
        ...colours,
      }}
    >
      {normalised}
    </span>
  );
};

function HolidayRequestsSection({
  staff = [],
  holidayRequests = [],
  holidayHoursDrafts = {},
  setHolidayHoursDrafts,
  busy = false,
  updateHolidayRequest,
  saveHolidayHours,
  deleteHolidayRequest,
  onEditStaff,
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [historyStaffId, setHistoryStaffId] = useState("all");
  const [historyStatus, setHistoryStatus] = useState("all");
  const [historyLimit, setHistoryLimit] = useState(10);

  const trackedStaff = useMemo(
    () => staff.filter((member) => member.holidayBalanceEnabled === true),
    [staff]
  );

  const pendingRequests = useMemo(
    () =>
      holidayRequests.filter(
        (request) => normaliseStatus(request) === "pending"
      ),
    [holidayRequests]
  );

  const balanceSummaries = useMemo(
    () =>
      trackedStaff.map((member) => {
        const entitlement = Number(member.holidayEntitlementHours) || 0;
        const usedBeforeTracking =
          Number(member.holidayHoursUsedBeforeTracking) || 0;
        const approvedInYear = holidayRequests.filter(
          (request) =>
            normaliseStatus(request) === "approved" &&
            requestBelongsToStaff(request, member) &&
            requestOverlapsHolidayYear(request, member)
        );
        const approvedHours = approvedInYear.reduce((total, request) => {
          const hours = Number(request.approvedHours);
          return total + (Number.isFinite(hours) && hours > 0 ? hours : 0);
        }, 0);
        const missingHoursCount = approvedInYear.filter((request) => {
          const hours = Number(request.approvedHours);
          return !Number.isFinite(hours) || hours <= 0;
        }).length;
        const usedHours = usedBeforeTracking + approvedHours;
        const remainingHours = entitlement - usedHours;
        const usedPercentage = entitlement
          ? Math.min(100, Math.max(0, (usedHours / entitlement) * 100))
          : 0;
        const pendingCount = pendingRequests.filter((request) =>
          requestBelongsToStaff(request, member)
        ).length;

        return {
          member,
          entitlement,
          usedBeforeTracking,
          approvedHours,
          usedHours,
          remainingHours,
          usedPercentage,
          missingHoursCount,
          pendingCount,
        };
      }),
    [holidayRequests, pendingRequests, trackedStaff]
  );

  const balanceByStaffId = useMemo(() => {
    const map = new Map();
    balanceSummaries.forEach((summary) => {
      map.set(String(summary.member.id), summary);
    });
    return map;
  }, [balanceSummaries]);

  const historyRequests = useMemo(() => {
    return holidayRequests.filter((request) => {
      const status = normaliseStatus(request);
      if (status === "pending") return false;
      if (historyStatus !== "all" && status !== historyStatus) return false;
      if (
        historyStaffId !== "all" &&
        String(request.staffId || "") !== String(historyStaffId)
      ) {
        const selectedMember = staff.find(
          (member) => String(member.id) === String(historyStaffId)
        );
        if (!selectedMember || !requestBelongsToStaff(request, selectedMember)) {
          return false;
        }
      }
      return true;
    });
  }, [holidayRequests, historyStaffId, historyStatus, staff]);

  const openMemberHistory = (memberId) => {
    setHistoryStaffId(String(memberId));
    setHistoryStatus("all");
    setHistoryLimit(10);
    setShowHistory(true);
  };

  const setDraftHours = (requestId, value) => {
    setHolidayHoursDrafts((previous) => ({
      ...previous,
      [requestId]: value,
    }));
  };

  return (
    <section
      style={{
        marginTop: 30,
        border: "1px solid #dfe5ec",
        borderRadius: 18,
        padding: 18,
        color: "#111827",
        background: "#f8fafc",
        boxShadow: "0 2px 8px rgba(15, 23, 42, 0.05)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h3 style={{ margin: 0, color: "#0f172a", fontSize: 20 }}>
            Holiday overview
          </h3>
          <div style={{ color: "#64748b", fontSize: 13, marginTop: 5 }}>
            See each tracked balance first, then deal with requests that need
            attention.
          </div>
        </div>
        <span
          style={{
            padding: "7px 11px",
            borderRadius: 999,
            background: pendingRequests.length ? "#fef3c7" : "#dcfce7",
            color: pendingRequests.length ? "#92400e" : "#166534",
            fontSize: 12,
            fontWeight: 900,
          }}
        >
          {pendingRequests.length
            ? `${pendingRequests.length} awaiting review`
            : "Nothing awaiting review"}
        </span>
      </div>

      {balanceSummaries.length ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(270px, 1fr))",
            gap: 12,
            marginTop: 18,
          }}
        >
          {balanceSummaries.map((summary) => {
            const isOverAllowance = summary.remainingHours < 0;

            return (
              <article
                key={summary.member.id}
                style={{
                  border: "1px solid #dbeafe",
                  borderRadius: 16,
                  padding: 16,
                  background: "#fff",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    alignItems: "flex-start",
                  }}
                >
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 900 }}>
                      {summary.member.name || "Unnamed staff member"}
                    </div>
                    <div
                      style={{
                        marginTop: 3,
                        color: "#64748b",
                        fontSize: 11,
                      }}
                    >
                      {formatShortDate(summary.member.holidayYearStart)} –{" "}
                      {formatShortDate(summary.member.holidayYearEnd)}
                    </div>
                  </div>
                  {summary.member.active === false ? (
                    <span
                      style={{
                        padding: "4px 8px",
                        borderRadius: 999,
                        background: "#f1f5f9",
                        color: "#64748b",
                        fontSize: 10,
                        fontWeight: 900,
                      }}
                    >
                      Inactive
                    </span>
                  ) : null}
                </div>

                <div style={{ marginTop: 18 }}>
                  <div
                    style={{
                      color: isOverAllowance ? "#b91c1c" : "#175547",
                      fontSize: 30,
                      lineHeight: 1,
                      fontWeight: 950,
                    }}
                  >
                    {formatHours(summary.remainingHours)}h
                  </div>
                  <div style={{ color: "#64748b", fontSize: 12, marginTop: 5 }}>
                    {isOverAllowance ? "over allowance" : "remaining"}
                  </div>
                </div>

                <div
                  style={{
                    height: 8,
                    marginTop: 14,
                    overflow: "hidden",
                    borderRadius: 999,
                    background: "#e2e8f0",
                  }}
                  aria-label={`${Math.round(summary.usedPercentage)}% of allowance used`}
                >
                  <div
                    style={{
                      width: `${summary.usedPercentage}%`,
                      height: "100%",
                      borderRadius: 999,
                      background: isOverAllowance ? "#dc2626" : "#1b6858",
                    }}
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 8,
                    marginTop: 14,
                  }}
                >
                  {[
                    ["Allowance", summary.entitlement],
                    ["Approved", summary.approvedHours],
                    ["Earlier use", summary.usedBeforeTracking],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      style={{
                        padding: "9px 8px",
                        borderRadius: 10,
                        background: "#f8fafc",
                      }}
                    >
                      <div style={{ fontWeight: 900, fontSize: 13 }}>
                        {formatHours(value)}h
                      </div>
                      <div
                        style={{ color: "#64748b", fontSize: 10, marginTop: 2 }}
                      >
                        {label}
                      </div>
                    </div>
                  ))}
                </div>

                {summary.pendingCount ? (
                  <div
                    style={{
                      marginTop: 12,
                      color: "#92400e",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    {summary.pendingCount} pending request
                    {summary.pendingCount === 1 ? "" : "s"} not yet deducted
                  </div>
                ) : null}

                {summary.missingHoursCount ? (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 9,
                      borderRadius: 9,
                      background: "#fff7ed",
                      color: "#9a3412",
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {summary.missingHoursCount} approved request
                    {summary.missingHoursCount === 1 ? " needs" : "s need"}
                    {" "}hours adding before this balance is complete.
                  </div>
                ) : null}

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginTop: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => openMemberHistory(summary.member.id)}
                    style={{ ...secondaryButton, padding: "8px 10px", fontSize: 12 }}
                  >
                    View history
                  </button>
                  {onEditStaff ? (
                    <button
                      type="button"
                      onClick={() => onEditStaff(summary.member)}
                      style={{ ...secondaryButton, padding: "8px 10px", fontSize: 12 }}
                    >
                      Edit allowance
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            marginTop: 16,
            padding: 14,
            border: "1px dashed #cbd5e1",
            borderRadius: 12,
            background: "#fff",
            color: "#64748b",
            fontSize: 13,
          }}
        >
          No staff member has balance tracking switched on. Enable “Show
          holiday hours” when editing the relevant staff member.
        </div>
      )}

      <div
        style={{
          marginTop: 20,
          paddingTop: 18,
          borderTop: "1px solid #dfe5ec",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontWeight: 900 }}>Needs a decision</div>
            <div style={{ color: "#64748b", fontSize: 12, marginTop: 3 }}>
              Enter the paid hours before approving a request.
            </div>
          </div>
          <span style={{ color: "#64748b", fontSize: 12, fontWeight: 800 }}>
            {pendingRequests.length} pending
          </span>
        </div>

        {pendingRequests.length === 0 ? (
          <div
            style={{
              marginTop: 12,
              padding: 14,
              borderRadius: 12,
              background: "#fff",
              color: "#64748b",
              fontSize: 13,
            }}
          >
            All caught up — there are no holiday requests waiting for review.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
            {pendingRequests.map((request) => {
              const hoursValue = holidayHoursDrafts[request.id] ?? "";
              const summary = balanceByStaffId.get(String(request.staffId));
              const hours = Number(hoursValue);
              const projectedRemaining =
                summary && Number.isFinite(hours) && hours > 0
                  ? summary.remainingHours - hours
                  : null;

              return (
                <article
                  key={request.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(min(220px, 100%), 1fr))",
                    gap: 14,
                    alignItems: "end",
                    padding: 14,
                    border: "1px solid #e2e8f0",
                    borderRadius: 14,
                    background: "#fff",
                  }}
                >
                  <div style={{ alignSelf: "center", minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>{request.staffName || "Unknown staff"}</strong>
                      <StatusPill status="pending" />
                    </div>
                    <div style={{ color: "#475569", fontSize: 13, marginTop: 6 }}>
                      {formatDate(request.startDate)} – {formatDate(request.endDate)}
                    </div>
                    {request.reason ? (
                      <div
                        style={{ color: "#64748b", fontSize: 12, marginTop: 5 }}
                      >
                        {request.reason}
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        marginBottom: 5,
                        color: "#475569",
                        fontSize: 11,
                        fontWeight: 900,
                      }}
                    >
                      Paid holiday hours
                    </label>
                    <input
                      type="number"
                      min="0.25"
                      step="0.25"
                      value={hoursValue}
                      onChange={(event) =>
                        setDraftHours(request.id, event.target.value)
                      }
                      placeholder="e.g. 8"
                      style={holidayInputStyle}
                    />
                    {projectedRemaining !== null ? (
                      <div
                        style={{
                          color: projectedRemaining < 0 ? "#b91c1c" : "#175547",
                          fontSize: 11,
                          fontWeight: 800,
                          marginTop: 5,
                        }}
                      >
                        Leaves {formatHours(projectedRemaining)}h remaining
                      </div>
                    ) : null}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      justifyContent: "flex-end",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => updateHolidayRequest(request.id, "approved")}
                      disabled={busy}
                      style={{
                        ...primaryButton,
                        opacity: busy ? 0.6 : 1,
                        cursor: busy ? "not-allowed" : "pointer",
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => updateHolidayRequest(request.id, "rejected")}
                      disabled={busy}
                      style={{
                        ...secondaryButton,
                        opacity: busy ? 0.6 : 1,
                        cursor: busy ? "not-allowed" : "pointer",
                      }}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHolidayRequest(request.id)}
                      disabled={busy}
                      style={{
                        ...dangerButton,
                        opacity: busy ? 0.6 : 1,
                        cursor: busy ? "not-allowed" : "pointer",
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <div
        style={{
          marginTop: 18,
          paddingTop: 16,
          borderTop: "1px solid #dfe5ec",
        }}
      >
        <button
          type="button"
          onClick={() => setShowHistory((current) => !current)}
          aria-expanded={showHistory}
          style={{
            ...secondaryButton,
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            textAlign: "left",
          }}
        >
          <span>Past requests ({holidayRequests.length - pendingRequests.length})</span>
          <span aria-hidden="true">{showHistory ? "−" : "+"}</span>
        </button>

        {showHistory ? (
          <div style={{ marginTop: 12 }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(180px, 100%), 1fr))",
                gap: 10,
              }}
            >
              <select
                value={historyStaffId}
                onChange={(event) => {
                  setHistoryStaffId(event.target.value);
                  setHistoryLimit(10);
                }}
                style={holidayInputStyle}
                aria-label="Filter holiday history by staff member"
              >
                <option value="all">All staff</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name || "Unnamed staff member"}
                  </option>
                ))}
              </select>
              <select
                value={historyStatus}
                onChange={(event) => {
                  setHistoryStatus(event.target.value);
                  setHistoryLimit(10);
                }}
                style={holidayInputStyle}
                aria-label="Filter holiday history by status"
              >
                <option value="all">Approved and rejected</option>
                <option value="approved">Approved only</option>
                <option value="rejected">Rejected only</option>
              </select>
            </div>

            {historyRequests.length === 0 ? (
              <div
                style={{
                  marginTop: 12,
                  padding: 14,
                  borderRadius: 12,
                  background: "#fff",
                  color: "#64748b",
                  fontSize: 13,
                }}
              >
                No past requests match these filters.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                {historyRequests.slice(0, historyLimit).map((request) => {
                  const status = normaliseStatus(request);
                  const hasApprovedHours =
                    Number.isFinite(Number(request.approvedHours)) &&
                    Number(request.approvedHours) > 0;
                  const hoursValue = holidayHoursDrafts[request.id] ?? "";

                  return (
                    <article
                      key={request.id}
                      style={{
                        padding: 13,
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        background: "#fff",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              alignItems: "center",
                              flexWrap: "wrap",
                            }}
                          >
                            <strong>{request.staffName || "Unknown staff"}</strong>
                            <StatusPill status={status} />
                            {status === "approved" && hasApprovedHours ? (
                              <span
                                style={{
                                  color: "#475569",
                                  fontSize: 12,
                                  fontWeight: 800,
                                }}
                              >
                                {formatHours(request.approvedHours)}h
                              </span>
                            ) : null}
                          </div>
                          <div
                            style={{ color: "#64748b", fontSize: 12, marginTop: 5 }}
                          >
                            {formatDate(request.startDate)} – {formatDate(request.endDate)}
                          </div>
                          {request.reason ? (
                            <div
                              style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}
                            >
                              {request.reason}
                            </div>
                          ) : null}
                        </div>

                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            alignItems: "end",
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                          }}
                        >
                          {status === "approved" ? (
                            <>
                              <div style={{ width: 120 }}>
                                <label
                                  style={{
                                    display: "block",
                                    marginBottom: 4,
                                    color: "#64748b",
                                    fontSize: 10,
                                    fontWeight: 900,
                                  }}
                                >
                                  Hours
                                </label>
                                <input
                                  type="number"
                                  min="0.25"
                                  step="0.25"
                                  value={hoursValue}
                                  onChange={(event) =>
                                    setDraftHours(request.id, event.target.value)
                                  }
                                  style={{ ...holidayInputStyle, padding: "8px 9px" }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => saveHolidayHours(request.id)}
                                disabled={busy}
                                style={{
                                  ...secondaryButton,
                                  padding: "8px 10px",
                                  opacity: busy ? 0.6 : 1,
                                  cursor: busy ? "not-allowed" : "pointer",
                                }}
                              >
                                Save hours
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => deleteHolidayRequest(request.id)}
                            disabled={busy}
                            style={{
                              ...dangerButton,
                              padding: "8px 10px",
                              opacity: busy ? 0.6 : 1,
                              cursor: busy ? "not-allowed" : "pointer",
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {status === "approved" && !hasApprovedHours ? (
                        <div
                          style={{
                            marginTop: 9,
                            padding: 9,
                            borderRadius: 9,
                            background: "#fff7ed",
                            color: "#9a3412",
                            fontSize: 11,
                            fontWeight: 800,
                          }}
                        >
                          Add the paid hours so this request is included in the
                          staff member’s balance.
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}

            {historyRequests.length > historyLimit ? (
              <button
                type="button"
                onClick={() => setHistoryLimit((current) => current + 10)}
                style={{ ...secondaryButton, marginTop: 10 }}
              >
                Show 10 more
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function StaffManager({ goBack }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [role, setRole] = useState("Staff");
  const [staff, setStaff] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  const [editStaff, setEditStaff] = useState(null);
  const [editStaffName, setEditStaffName] = useState("");
  const [editStaffEmail, setEditStaffEmail] = useState("");
  const [editStaffPin, setEditStaffPin] = useState("");
  const [editStaffRole, setEditStaffRole] = useState("Staff");
  const [editHolidayBalanceEnabled, setEditHolidayBalanceEnabled] =
    useState(false);
  const [editHolidayEntitlementHours, setEditHolidayEntitlementHours] =
    useState("");
  const [
    editHolidayHoursUsedBeforeTracking,
    setEditHolidayHoursUsedBeforeTracking,
  ] = useState("0");
  const [editHolidayYearStart, setEditHolidayYearStart] = useState(
    DEFAULT_HOLIDAY_YEAR_START
  );
  const [editHolidayYearEnd, setEditHolidayYearEnd] = useState(
    DEFAULT_HOLIDAY_YEAR_END
  );

  const [tab, setTab] = useState("staff");

  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()));
  const [shifts, setShifts] = useState([]);
  const [holidayRequests, setHolidayRequests] = useState([]);
  const [holidayHoursDrafts, setHolidayHoursDrafts] = useState({});
  const [sickRecords, setSickRecords] = useState([]);

const [authorisedAbsences, setAuthorisedAbsences] = useState([]);

const [absenceStaffId, setAbsenceStaffId] = useState("");

const [absenceStart, setAbsenceStart] = useState(() => isoDate(new Date()));

const [absenceEnd, setAbsenceEnd] = useState(() => isoDate(new Date()));

const [absenceReason, setAbsenceReason] = useState("");

  const [rotaView, setRotaView] = useState("list");

  const [showAddShift, setShowAddShift] = useState(false);
  const [shiftStaffId, setShiftStaffId] = useState("");
  const [shiftRole, setShiftRole] = useState("Staff");
  const [shiftDate, setShiftDate] = useState(() => isoDate(new Date()));
  const [shiftStart, setShiftStart] = useState("09:00");
  const [shiftEnd, setShiftEnd] = useState("15:00");
  const [shiftNotes, setShiftNotes] = useState("");
  const [shiftLocation, setShiftLocation] = useState("");

  const [editShift, setEditShift] = useState(null);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, STAFF_COLLECTION), orderBy("name")),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setStaff(rows);

        if (!shiftStaffId) {
          const firstActive = rows.find((s) => s.active !== false);
          if (firstActive) {
            setShiftStaffId(firstActive.id);
            setShiftRole(firstActive.role || "Staff");
          }
        }
      },
      (err) => {
        console.error("Staff subscribe error:", err);
        setStaff([]);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    if (showInactive) return staff;
    return staff.filter((s) => s.active !== false);
  }, [staff, showInactive]);

  const activeStaff = useMemo(() => staff.filter((s) => s.active !== false), [staff]);

  const staffById = useMemo(() => {
    const m = new Map();
    staff.forEach((s) => m.set(s.id, s));
    return m;
  }, [staff]);

  const canAdd = useMemo(() => name.trim().length > 0 && !busy, [name, busy]);

  const addStaff = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await addDoc(collection(db, STAFF_COLLECTION), {
        name: name.trim(),
        email: email.trim() || "",
        pin: pin.trim() || "",
        role,
        active: true,
        holidayBalanceEnabled: false,
        holidayEntitlementHours: 0,
        holidayHoursUsedBeforeTracking: 0,
        holidayYearStart: DEFAULT_HOLIDAY_YEAR_START,
        holidayYearEnd: DEFAULT_HOLIDAY_YEAR_END,
        createdAt: new Date(),
      });

      setName("");
      setEmail("");
      setPin("");
      setRole("Staff");
    } catch (e) {
      console.error("Add staff failed:", e);
      alert("Couldn’t add staff. Check Firestore permissions / connection.");
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (s) => {
    if (!s?.id) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, STAFF_COLLECTION, s.id), { active: !(s.active !== false) });
    } catch (e) {
      console.error("Toggle active failed:", e);
      alert("Couldn’t update staff. Check Firestore permissions / connection.");
    } finally {
      setBusy(false);
    }
  };

  const openEditStaff = (s) => {
    if (!s?.id) return;
    setEditStaff(s);
    setEditStaffName(s.name || "");
    setEditStaffEmail(s.email || "");
    setEditStaffPin(s.pin || "");
    setEditStaffRole(s.role || "Staff");
    setEditHolidayBalanceEnabled(s.holidayBalanceEnabled === true);
    setEditHolidayEntitlementHours(
      String(s.holidayEntitlementHours ?? "")
    );
    setEditHolidayHoursUsedBeforeTracking(
      String(s.holidayHoursUsedBeforeTracking ?? 0)
    );
    setEditHolidayYearStart(
      s.holidayYearStart || DEFAULT_HOLIDAY_YEAR_START
    );
    setEditHolidayYearEnd(
      s.holidayYearEnd || DEFAULT_HOLIDAY_YEAR_END
    );
  };

  const holidaySettingsValid = useMemo(() => {
    if (!editHolidayBalanceEnabled) return true;

    const entitlement = Number(editHolidayEntitlementHours);
    const previouslyUsed = Number(editHolidayHoursUsedBeforeTracking);

    return (
      editHolidayEntitlementHours !== "" &&
      Number.isFinite(entitlement) &&
      entitlement > 0 &&
      editHolidayHoursUsedBeforeTracking !== "" &&
      Number.isFinite(previouslyUsed) &&
      previouslyUsed >= 0 &&
      !!editHolidayYearStart &&
      !!editHolidayYearEnd &&
      editHolidayYearEnd >= editHolidayYearStart
    );
  }, [
    editHolidayBalanceEnabled,
    editHolidayEntitlementHours,
    editHolidayHoursUsedBeforeTracking,
    editHolidayYearStart,
    editHolidayYearEnd,
  ]);

  const canSaveEditStaff = useMemo(() => {
    if (!editStaff?.id) return false;
    if (busy) return false;
    return editStaffName.trim().length > 0 && holidaySettingsValid;
  }, [editStaff, busy, editStaffName, holidaySettingsValid]);

  const saveEditStaff = async () => {
    if (!canSaveEditStaff) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, STAFF_COLLECTION, editStaff.id), {
        name: editStaffName.trim(),
        email: editStaffEmail.trim() || "",
        pin: editStaffPin.trim() || "",
        role: editStaffRole || "Staff",
        holidayBalanceEnabled: editHolidayBalanceEnabled,
        holidayEntitlementHours: editHolidayBalanceEnabled
          ? Number(editHolidayEntitlementHours)
          : 0,
        holidayHoursUsedBeforeTracking: editHolidayBalanceEnabled
          ? Number(editHolidayHoursUsedBeforeTracking)
          : 0,
        holidayYearStart:
          editHolidayYearStart || DEFAULT_HOLIDAY_YEAR_START,
        holidayYearEnd: editHolidayYearEnd || DEFAULT_HOLIDAY_YEAR_END,
      });
      setEditStaff(null);
    } catch (e) {
      console.error("Save staff edit failed:", e);
      alert("Couldn’t update staff member.");
    } finally {
      setBusy(false);
    }
  };

  const weekEnd = useMemo(() => addDays(weekStart, 7), [weekStart]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  useEffect(() => {
    const qy = query(
      collection(db, SHIFTS_COLLECTION),
      where("startAt", ">=", Timestamp.fromDate(weekStart)),
      where("startAt", "<", Timestamp.fromDate(weekEnd)),
      orderBy("startAt", "asc")
    );

    const unsub = onSnapshot(
      qy,
      (snap) => setShifts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => {
        console.error("Shifts subscribe error:", err);
        setShifts([]);
      }
    );
    return () => unsub();
  }, [weekStart, weekEnd]);

  useEffect(() => {
  const qy = query(
    collection(db, HOLIDAY_COLLECTION),
    orderBy("createdAt", "desc")
  );

  const unsub = onSnapshot(
    qy,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setHolidayRequests(rows);
      setHolidayHoursDrafts((previous) => {
        const next = { ...previous };

        rows.forEach((request) => {
          if (next[request.id] === undefined) {
            next[request.id] = String(
              request.approvedHours ?? request.hoursRequested ?? ""
            );
          }
        });

        return next;
      });
    },
    (err) => {
      console.error("Holiday requests subscribe error:", err);
      setHolidayRequests([]);
    }
  );

  return () => unsub();
}, []);

useEffect(() => {
  const unsub = onSnapshot(query(collection(db, SICK_COLLECTION), orderBy("createdAt", "desc")), (snap) => {
    setSickRecords(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  });

  return () => unsub();
}, []);

useEffect(() => {
  const unsub = onSnapshot(query(collection(db, AUTHORISED_ABSENCE_COLLECTION), orderBy("createdAt", "desc")), (snap) => {
    setAuthorisedAbsences(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  });

  return () => unsub();
}, []);

  const shiftsByDay = useMemo(() => {
    const map = new Map();
    for (const d of days) map.set(isoDate(d), []);
    for (const s of shifts) {
      const d = s.startAt?.toDate?.() ? s.startAt.toDate() : null;
      if (!d) continue;
      const key = isoDate(d);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(s);
    }
    return map;
  }, [days, shifts]);

  const shiftsByStaffByDay = useMemo(() => {
    const map = new Map();
    for (const st of activeStaff) {
      const inner = new Map();
      for (const d of days) inner.set(isoDate(d), []);
      map.set(st.id, inner);
    }
    for (const s of shifts) {
      const d = s.startAt?.toDate?.() ? s.startAt.toDate() : null;
      if (!d) continue;
      const dayKey = isoDate(d);
      const staffId = s.staffId;
      if (!map.has(staffId)) {
        const inner = new Map();
        for (const dd of days) inner.set(isoDate(dd), []);
        map.set(staffId, inner);
      }
      const inner = map.get(staffId);
      if (!inner.has(dayKey)) inner.set(dayKey, []);
      inner.get(dayKey).push(s);
    }
    return map;
  }, [activeStaff, days, shifts]);

  const getApprovedHolidayForStaffDay = (staffId, d) => {
  const day = new Date(d);
  day.setHours(12, 0, 0, 0);

  return holidayRequests.find((h) => {
    if (String(h.status || "").toLowerCase() !== "approved") return false;
    if (String(h.staffId || "") !== String(staffId || "")) return false;

    const start = h.startDate?.toDate ? h.startDate.toDate() : null;
    const end = h.endDate?.toDate ? h.endDate.toDate() : null;
    if (!start || !end) return false;

    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    return day >= start && day <= end;
  });
};

const getAbsenceForStaffDay = (staffId, d) => {
  const day = new Date(d);
  day.setHours(12, 0, 0, 0);

  const findAbsence = (list, label) => {
    const match = list.find((a) => {
      if (String(a.staffId || "") !== String(staffId || "")) return false;

      const start = a.startDate?.toDate ? a.startDate.toDate() : null;
      const end = a.endDate?.toDate ? a.endDate.toDate() : null;
      if (!start || !end) return false;

      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);

      return day >= start && day <= end;
    });

    return match ? label : null;
  };

  return (
    findAbsence(sickRecords, "Sick") ||
    findAbsence(authorisedAbsences, "Authorised absence") ||
    null
  );
};

  const openAddShift = (d) => {
    setShiftDate(isoDate(d));
    const firstActive = staff.find((s) => s.active !== false);
    if (firstActive) {
      setShiftStaffId(firstActive.id);
      setShiftRole(firstActive.role || "Staff");
    }
    setShiftStart("09:00");
    setShiftEnd("15:00");
    setShiftNotes("");
    setShiftLocation("");
    setShowAddShift(true);
  };

const openAddShiftForStaffDay = (staffId, d) => {
  const holiday = getApprovedHolidayForStaffDay(staffId, d);
  const absence = getAbsenceForStaffDay(staffId, d);

  if (holiday || absence) {
    alert(`This staff member is unavailable: ${holiday ? "Holiday" : absence}.`);
    return;
  }

  setShiftDate(isoDate(d));
  setShiftStaffId(staffId);
  const st = staffById.get(staffId);
  setShiftRole(st?.role || "Staff");
  setShiftStart("09:00");
  setShiftEnd("15:00");
  setShiftNotes("");
  setShiftLocation("");
  setShowAddShift(true);
};

  const canSaveShift = useMemo(() => {
    if (busy) return false;
    if (!shiftStaffId) return false;
    if (!shiftDate) return false;
    if (!shiftStart || !shiftEnd) return false;
    const st = combineDateTimeToTimestamp(shiftDate, shiftStart).toDate();
    const et = combineDateTimeToTimestamp(shiftDate, shiftEnd).toDate();
    return et > st;
  }, [busy, shiftStaffId, shiftDate, shiftStart, shiftEnd]);

  const addShift = async () => {
    if (!canSaveShift) return;
    setBusy(true);
    try {
      const s = staffById.get(shiftStaffId);
      const startAt = combineDateTimeToTimestamp(shiftDate, shiftStart);
      const endAt = combineDateTimeToTimestamp(shiftDate, shiftEnd);

      await addDoc(collection(db, SHIFTS_COLLECTION), {
        staffId: shiftStaffId,
        staffName: s?.name || "",
        staffEmail: (s?.email || "").trim().toLowerCase(),
        role: shiftRole || s?.role || "Staff",
        startAt,
        endAt,
        location: shiftLocation?.trim() || "",
        notes: shiftNotes?.trim() || "",
        status: "draft",
        publishedAt: null,
        emailedAt: null,
        createdAt: Timestamp.now(),
      });

      setShowAddShift(false);
    } catch (e) {
      console.error("Add shift failed:", e);
      alert("Couldn’t add shift. Check Firestore permissions / connection.");
    } finally {
      setBusy(false);
    }
  };

  const removeShift = async (shiftId) => {
    if (!shiftId) return;
    if (!confirm("Delete this shift?")) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, SHIFTS_COLLECTION, shiftId));
    } catch (e) {
      console.error("Delete shift failed:", e);
      alert("Couldn’t delete shift. Check Firestore permissions / connection.");
    } finally {
      setBusy(false);
    }
  };

  const setShiftStatus = async (shiftId, status) => {
    if (!shiftId) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, SHIFTS_COLLECTION, shiftId), {
        status,
        ...(status === "published" ? { publishedAt: Timestamp.now(), emailedAt: null } : {}),
      });
    } catch (e) {
      console.error("Set shift status failed:", e);
      alert("Couldn’t update shift status.");
    } finally {
      setBusy(false);
    }
  };

  const publishWeek = async () => {
    setBusy(true);
    try {
      const qy = query(
        collection(db, SHIFTS_COLLECTION),
        where("startAt", ">=", Timestamp.fromDate(weekStart)),
        where("startAt", "<", Timestamp.fromDate(weekEnd)),
        orderBy("startAt", "asc")
      );
      const snap = await getDocs(qy);
      const batch = writeBatch(db);
      const now = Timestamp.now();
      snap.docs.forEach((d) => batch.update(d.ref, { status: "published", publishedAt: now, emailedAt: null }));
      await batch.commit();
    } catch (e) {
      console.error("Publish week failed:", e);
      alert("Couldn’t publish week. Check Firestore index / permissions.");
    } finally {
      setBusy(false);
    }
  };

  const emailShiftLink = (s) => {
    const st = staffById.get(s.staffId);
    const staffEmail = st?.email || "";
    if (!staffEmail) return null;

    const dateObj = s.startAt?.toDate?.() ? s.startAt.toDate() : null;
    const date = dateObj ? fmtDateLong(dateObj) : "";
    const subject = encodeURIComponent(`Your shift: ${date} ${fmtTime(s.startAt)}–${fmtTime(s.endAt)} (Oak & Smoke)`);
    const body = encodeURIComponent(
      `Hi ${s.staffName || st?.name || ""},\n\nYou’re scheduled for:\n${date}\n${fmtTime(s.startAt)} – ${fmtTime(
        s.endAt
      )}\nRole: ${s.role || ""}\n${s.location ? `Location: ${s.location}\n` : ""}${s.notes ? `Notes: ${s.notes}\n` : ""}\n\nThanks,\nChris`
    );
    return `mailto:${staffEmail}?subject=${subject}&body=${body}`;
  };

  const buildStaffRotaMailto = (staffEmail, staffName, shiftsList, rangeLabel) => {
    if (!staffEmail) return null;

    const lines = shiftsList
      .slice()
      .sort((a, b) => (a.startAt?.toMillis?.() || 0) - (b.startAt?.toMillis?.() || 0))
      .map((s) => {
        const dateObj = s.startAt?.toDate?.() ? s.startAt.toDate() : null;
        const date = dateObj ? fmtDateLong(dateObj) : "";
        const time = `${fmtTime(s.startAt)}–${fmtTime(s.endAt)}`;
        const loc = s.location ? ` | ${s.location}` : "";
        const roleTxt = s.role ? ` | ${s.role}` : "";
        const notes = s.notes ? ` | Notes: ${s.notes}` : "";
        return `• ${date} | ${time}${loc}${roleTxt}${notes}`;
      });

    const subject = encodeURIComponent(`Your shifts (${rangeLabel}) — Oak & Smoke`);
    const body = encodeURIComponent(
      `Hi ${staffName || ""},\n\nHere are your newly published shifts (${rangeLabel}):\n\n${lines.join(
        "\n"
      )}\n\nThanks,\nChris`
    );

    return `mailto:${staffEmail}?subject=${subject}&body=${body}`;
  };

  const fetchUnemailedPublishedShifts = async (rangeStartDate, rangeEndDate) => {
    const qy = query(
      collection(db, SHIFTS_COLLECTION),
      where("status", "==", "published"),
      where("emailedAt", "==", null),
      where("startAt", ">=", Timestamp.fromDate(rangeStartDate)),
      where("startAt", "<", Timestamp.fromDate(rangeEndDate)),
      orderBy("startAt", "asc")
    );
    const snap = await getDocs(qy);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  };

  const emailAndMarkRange = async (rangeStartDate, rangeEndDate, rangeLabel) => {
    setBusy(true);
    try {
      const items = await fetchUnemailedPublishedShifts(rangeStartDate, rangeEndDate);

      if (items.length === 0) {
        alert("No newly published shifts to email in this range.");
        return;
      }

      const byStaff = new Map();
      for (const s of items) {
        const key = s.staffId || "unknown";
        if (!byStaff.has(key)) byStaff.set(key, []);
        byStaff.get(key).push(s);
      }

      let opened = 0;
      let missingEmailCount = 0;
      const shiftIdsToMark = [];

      for (const [staffId, list] of byStaff.entries()) {
        const st = staffById.get(staffId);
        const staffEmail = st?.email || "";
        if (!staffEmail) {
          missingEmailCount += list.length;
          continue;
        }

        const mailto = buildStaffRotaMailto(staffEmail, st?.name || list[0]?.staffName || "", list, rangeLabel);
        if (!mailto) {
          missingEmailCount += list.length;
          continue;
        }

        window.open(mailto, "_blank");
        opened += 1;

        list.forEach((x) => shiftIdsToMark.push(x.id));
      }

      if (opened === 0) {
        alert("No emails could be created (missing staff emails).");
        return;
      }

      const batch = writeBatch(db);
      const now = Timestamp.now();
      shiftIdsToMark.forEach((id) => batch.update(doc(db, SHIFTS_COLLECTION, id), { emailedAt: now }));
      await batch.commit();

      const msg =
        `Prepared ${opened} email(s) — one per staff member.\n` +
        `Marked ${shiftIdsToMark.length} shift(s) as emailed.` +
        (missingEmailCount ? `\n\n${missingEmailCount} shift(s) were NOT emailed because staff are missing an email address.` : "");
      alert(msg);
    } catch (e) {
      console.error("Email range failed:", e);
      alert("Couldn’t prepare emails. You may need a Firestore composite index for this query.");
    } finally {
      setBusy(false);
    }
  };

  const openEditShift = (s) => {
    if (!s?.id) return;
    const st = staffById.get(s.staffId);
    setEditShift(s);
    setShiftStaffId(s.staffId || "");
    setShiftRole(s.role || st?.role || "Staff");
    setShiftDate(toDateInput(s.startAt));
    setShiftStart(toTimeInput(s.startAt));
    setShiftEnd(toTimeInput(s.endAt));
    setShiftLocation(s.location || "");
    setShiftNotes(s.notes || "");
  };

  const canSaveEdit = useMemo(() => {
    if (!editShift?.id) return false;
    if (busy) return false;
    if (!shiftStaffId) return false;
    if (!shiftDate || !shiftStart || !shiftEnd) return false;
    const st = combineDateTimeToTimestamp(shiftDate, shiftStart).toDate();
    const et = combineDateTimeToTimestamp(shiftDate, shiftEnd).toDate();
    return et > st;
  }, [editShift, busy, shiftStaffId, shiftDate, shiftStart, shiftEnd]);

  const saveEditShift = async () => {
    if (!canSaveEdit) return;
    setBusy(true);
    try {
      const startAt = combineDateTimeToTimestamp(shiftDate, shiftStart);
      const endAt = combineDateTimeToTimestamp(shiftDate, shiftEnd);
      const st = staffById.get(shiftStaffId);

      const patch = {
        staffId: shiftStaffId,
        staffName: st?.name || "",
        staffEmail: (st?.email || "").trim().toLowerCase(),
        role: shiftRole || st?.role || "Staff",
        startAt,
        endAt,
        location: shiftLocation?.trim() || "",
        notes: shiftNotes?.trim() || "",
      };

      if (editShift?.status === "published") {
        patch.emailedAt = null;
      }

      await updateDoc(doc(db, SHIFTS_COLLECTION, editShift.id), patch);
      setEditShift(null);
    } catch (e) {
      console.error("Edit shift failed:", e);
      alert("Couldn’t edit shift.");
    } finally {
      setBusy(false);
    }
  };

  const updateHolidayRequest = async (requestId, status) => {
  if (!requestId) return;

  const hours = Number(holidayHoursDrafts[requestId]);

  if (
    status === "approved" &&
    (!Number.isFinite(hours) || hours <= 0)
  ) {
    alert("Enter the holiday hours to deduct before approving.");
    return;
  }

  setBusy(true);

  try {
    await updateDoc(doc(db, HOLIDAY_COLLECTION, requestId), {
      status,
      reviewedAt: Timestamp.now(),
      ...(status === "approved" ? { approvedHours: hours } : {}),
    });
  } catch (e) {
    console.error("Holiday update failed:", e);
    alert("Couldn't update holiday request.");
  } finally {
    setBusy(false);
  }
};

const saveHolidayHours = async (requestId) => {
  if (!requestId) return;

  const hours = Number(holidayHoursDrafts[requestId]);

  if (!Number.isFinite(hours) || hours <= 0) {
    alert("Enter holiday hours greater than zero.");
    return;
  }

  setBusy(true);

  try {
    await updateDoc(doc(db, HOLIDAY_COLLECTION, requestId), {
      approvedHours: hours,
      hoursUpdatedAt: Timestamp.now(),
    });
  } catch (e) {
    console.error("Holiday hours update failed:", e);
    alert("Couldn't update the holiday hours.");
  } finally {
    setBusy(false);
  }
};

const deleteHolidayRequest = async (requestId) => {
  if (!requestId) return;
  if (!confirm("Delete this holiday request?")) return;

  setBusy(true);

  try {
    await deleteDoc(doc(db, HOLIDAY_COLLECTION, requestId));
  } catch (e) {
    console.error("Holiday delete failed:", e);
    alert("Couldn't delete holiday request.");
  } finally {
    setBusy(false);
  }
};

  const toggleBtn = (active) => ({
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: active ? "#1b6858" : "#fff",
    color: active ? "#fff" : "#111",
    fontWeight: 800,
    cursor: "pointer",
  });

  const addAbsenceRecord = async (type) => {
  if (!absenceStaffId) {
    alert("Choose a staff member.");
    return;
  }

  const st = staffById.get(absenceStaffId);
  const collectionName = type === "sick" ? SICK_COLLECTION : AUTHORISED_ABSENCE_COLLECTION;

  setBusy(true);

  try {
    await addDoc(collection(db, collectionName), {
      staffId: absenceStaffId,
      staffName: st?.name || "",
      startDate: combineDateTimeToTimestamp(absenceStart, "00:00"),
      endDate: combineDateTimeToTimestamp(absenceEnd, "23:59"),
      reason: absenceReason.trim() || "",
      createdAt: Timestamp.now(),
    });

    setAbsenceReason("");
  } catch (e) {
    console.error("Add absence failed:", e);
    alert("Couldn’t add absence.");
  } finally {
    setBusy(false);
  }
};

const deleteAbsenceRecord = async (type, id) => {
  if (!id) return;
  if (!confirm("Delete this absence record?")) return;

  const collectionName = type === "sick" ? SICK_COLLECTION : AUTHORISED_ABSENCE_COLLECTION;

  setBusy(true);

  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (e) {
    console.error("Delete absence failed:", e);
    alert("Couldn’t delete absence.");
  } finally {
    setBusy(false);
  }
};

  const tabBtn = (active) => ({
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: active ? "#111827" : "#fff",
    color: active ? "#fff" : "#111827",
    fontWeight: 900,
    cursor: "pointer",
  });

  const viewBtn = (active) => ({
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: active ? "#111827" : "#fff",
    color: active ? "#fff" : "#111827",
    fontWeight: 900,
    cursor: "pointer",
  });

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "40px 20px", fontFamily: "'Inter', sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <button
          onClick={goBack}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            borderRadius: 10,
            border: "1px solid #e5e7eb",
            background: "#fff",
            cursor: "pointer",
            fontWeight: 800,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#f9fafb")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#fff")}
        >
          <FaChevronLeft /> Back
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              background: "#f3f4f6",
              display: "grid",
              placeItems: "center",
            }}
          >
            <FaUserCheck color="#374151" />
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 900, color: "#111" }}>Staff</div>
            <div style={{ fontSize: 12, color: "#6b7280" }}>Manage staff + weekly rota</div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
        <button style={tabBtn(tab === "staff")} onClick={() => setTab("staff")}>
          Staff
        </button>
        <button style={tabBtn(tab === "rota")} onClick={() => setTab("rota")}>
          Rota
        </button>

        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          {tab === "staff" ? (
            <>
              <button onClick={() => setShowInactive(false)} style={toggleBtn(!showInactive)}>
                Active
              </button>
              <button onClick={() => setShowInactive(true)} style={toggleBtn(showInactive)}>
                All
              </button>
            </>
          ) : (
            <>
              <button style={viewBtn(rotaView === "list")} onClick={() => setRotaView("list")}>
                List
              </button>
              <button style={viewBtn(rotaView === "grid")} onClick={() => setRotaView("grid")}>
                Grid
              </button>
            </>
          )}
        </div>
      </div>

      {tab === "staff" ? (
        <>
          <div
            style={{
              marginTop: 18,
              background: "#fff",
              borderRadius: 16,
              padding: 18,
              boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontWeight: 900, color: "#111" }}>Add staff member</div>
              <span style={chip("#eef2ff", "#3730a3")}>Shows on login</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12, marginTop: 14 }}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name e.g. Sam" style={inputStyle} />
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" style={inputStyle} />
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="PIN e.g. 1234"
                type="password"
                inputMode="numeric"
                style={inputStyle}
              />
              <select value={role} onChange={(e) => setRole(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
                <option value="Manager">Manager</option>
                <option value="Staff">Staff</option>
                <option value="Kitchen">Kitchen</option>
                <option value="Front">Front</option>
              </select>
            </div>

            <div style={{ display: "flex", gap: 12, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
              <button
                onClick={addStaff}
                disabled={!canAdd}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "12px 14px",
                  borderRadius: 12,
                  border: "none",
                  background: canAdd ? "#1b6858" : "#a7c3b5",
                  color: "#fff",
                  fontWeight: 900,
                  cursor: canAdd ? "pointer" : "not-allowed",
                }}
              >
                <FaUserPlus /> {busy ? "Saving..." : "Add staff"}
              </button>
            </div>
          </div>

          <div
            style={{
              marginTop: 18,
              background: "#fff",
              borderRadius: 16,
              padding: 18,
              boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontWeight: 900, color: "#111" }}>Existing staff</div>
              <span style={chip("#f3f4f6", "#111827")}>{filtered.length} shown</span>
            </div>

            {filtered.length === 0 ? (
              <div style={{ marginTop: 14, color: "#6b7280", fontSize: 13 }}>No staff to show.</div>
            ) : (
              <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                {filtered.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr auto",
                      gap: 12,
                      alignItems: "center",
                      border: "1px solid #e5e7eb",
                      borderRadius: 14,
                      padding: 14,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 900, color: "#111", fontSize: 15 }}>
                        {s.name} <span style={{ ...roleChip(s.role), marginLeft: 8 }}>{s.role || "Staff"}</span>{" "}
                        <span style={{ ...statusChip(s.active !== false), marginLeft: 8 }}>
                          {s.active !== false ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#6b7280", marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {s.email ? (
                          <span style={chip("#f3f4f6", "#111827")}>{s.email}</span>
                        ) : (
                          <span style={chip("#fff7ed", "#9a3412")}>No email</span>
                        )}
                        {s.pin ? (
                          <span style={chip("#ecfdf5", "#166534")}>PIN set</span>
                        ) : (
                          <span style={chip("#fff7ed", "#9a3412")}>No PIN</span>
                        )}
                        {s.holidayBalanceEnabled === true ? (
                          <span style={chip("#ecfeff", "#0e7490")}>
                            Holiday balance visible ·{" "}
                            {Number(s.holidayEntitlementHours || 0)}h
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <button
                        onClick={() => openEditStaff(s)}
                        disabled={busy}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "10px 12px",
                          borderRadius: 12,
                          border: "1px solid #e5e7eb",
                          background: "#fff",
                          cursor: busy ? "not-allowed" : "pointer",
                          fontWeight: 900,
                          color: "#111827",
                          whiteSpace: "nowrap",
                        }}
                        title="Edit name / email / PIN / role"
                      >
                        <FaPen /> Edit
                      </button>

                      <button
                        onClick={() => toggleActive(s)}
                        disabled={busy}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "10px 12px",
                          borderRadius: 12,
                          border: "1px solid #e5e7eb",
                          background: "#fff",
                          cursor: busy ? "not-allowed" : "pointer",
                          fontWeight: 900,
                          color: s.active !== false ? "#b91c1c" : "#1d6d58",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <FaUserSlash /> {s.active !== false ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {editStaff ? (
            <div style={overlayStyle} onClick={() => !busy && setEditStaff(null)}>
              <div style={modalStyle} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 900, color: "#111", fontSize: 16 }}>Edit staff</div>
                    <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>Update login details, shift email, and holiday balance visibility</div>
                  </div>
                  <button style={toggleBtn(false)} onClick={() => !busy && setEditStaff(null)}>
                    Close
                  </button>
                </div>

                <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
                  <input value={editStaffName} onChange={(e) => setEditStaffName(e.target.value)} placeholder="Name" style={inputStyle} />
                  <input value={editStaffEmail} onChange={(e) => setEditStaffEmail(e.target.value)} placeholder="Email" style={inputStyle} />
                  <input
                    value={editStaffPin}
                    onChange={(e) => setEditStaffPin(e.target.value)}
                    placeholder="PIN e.g. 1234"
                    type="password"
                    inputMode="numeric"
                    style={inputStyle}
                  />
                  <select
                    value={editStaffRole}
                    onChange={(e) => setEditStaffRole(e.target.value)}
                    style={{ ...inputStyle, cursor: "pointer" }}
                  >
                    <option value="Manager">Manager</option>
                    <option value="Staff">Staff</option>
                    <option value="Kitchen">Kitchen</option>
                    <option value="Front">Front</option>
                  </select>
                </div>

                <div
                  style={{
                    marginTop: 14,
                    padding: 14,
                    border: "1px solid #dbeafe",
                    borderRadius: 14,
                    background: "#eff6ff",
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      cursor: "pointer",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 900, color: "#1e3a8a" }}>
                        Show holiday hours to this staff member
                      </div>
                      <div
                        style={{
                          marginTop: 4,
                          fontSize: 12,
                          color: "#475569",
                        }}
                      >
                        Leave this off for everyone except the people who should
                        see a holiday balance.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={editHolidayBalanceEnabled}
                      onChange={(event) =>
                        setEditHolidayBalanceEnabled(event.target.checked)
                      }
                      style={{ width: 22, height: 22, cursor: "pointer" }}
                    />
                  </label>

                  {editHolidayBalanceEnabled ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fit, minmax(180px, 1fr))",
                        gap: 12,
                        marginTop: 14,
                      }}
                    >
                      <div>
                        <label
                          style={{
                            fontSize: 12,
                            fontWeight: 900,
                            color: "#374151",
                          }}
                        >
                          Annual entitlement (hours)
                        </label>
                        <input
                          type="number"
                          min="0.25"
                          step="0.25"
                          value={editHolidayEntitlementHours}
                          onChange={(event) =>
                            setEditHolidayEntitlementHours(event.target.value)
                          }
                          placeholder="e.g. 224"
                          style={{ ...inputStyle, marginTop: 6 }}
                        />
                      </div>

                      <div>
                        <label
                          style={{
                            fontSize: 12,
                            fontWeight: 900,
                            color: "#374151",
                          }}
                        >
                          Previously used hours
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={editHolidayHoursUsedBeforeTracking}
                          onChange={(event) =>
                            setEditHolidayHoursUsedBeforeTracking(
                              event.target.value
                            )
                          }
                          placeholder="e.g. 48"
                          style={{ ...inputStyle, marginTop: 6 }}
                        />
                        <div
                          style={{
                            marginTop: 5,
                            fontSize: 11,
                            color: "#64748b",
                          }}
                        >
                          Only include hours not already recorded in an
                          approved request below.
                        </div>
                      </div>

                      <div>
                        <label
                          style={{
                            fontSize: 12,
                            fontWeight: 900,
                            color: "#374151",
                          }}
                        >
                          Holiday year starts
                        </label>
                        <input
                          type="date"
                          value={editHolidayYearStart}
                          onChange={(event) =>
                            setEditHolidayYearStart(event.target.value)
                          }
                          style={{ ...inputStyle, marginTop: 6 }}
                        />
                      </div>

                      <div>
                        <label
                          style={{
                            fontSize: 12,
                            fontWeight: 900,
                            color: "#374151",
                          }}
                        >
                          Holiday year ends
                        </label>
                        <input
                          type="date"
                          value={editHolidayYearEnd}
                          min={editHolidayYearStart}
                          onChange={(event) =>
                            setEditHolidayYearEnd(event.target.value)
                          }
                          style={{ ...inputStyle, marginTop: 6 }}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <button style={toggleBtn(false)} onClick={() => !busy && setEditStaff(null)}>
                    Cancel
                  </button>
                  <button
                    onClick={saveEditStaff}
                    disabled={!canSaveEditStaff}
                    style={{
                      ...toggleBtn(false),
                      background: canSaveEditStaff ? "#1b6858" : "#a7c3b5",
                      border: "none",
                      color: "#fff",
                      cursor: canSaveEditStaff ? "pointer" : "not-allowed",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 900,
                    }}
                  >
                    <FaPen /> {busy ? "Saving..." : "Save"}
                  </button>
                </div>

                {!canSaveEditStaff ? (
                  <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>
                    Enter a name and valid holiday settings. Entitlement must
                    be greater than zero, previously used hours cannot be
                    negative, and the holiday-year end must follow its start.
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === "rota" ? (
        <>
          <div
            style={{
              marginTop: 18,
              background: "#fff",
              borderRadius: 16,
              padding: 18,
              boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 900, color: "#111" }}>Weekly rota</div>
                <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>
                  Week of {fmtDay(weekStart)} → {fmtDay(addDays(weekStart, 6))}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button style={toggleBtn(false)} onClick={() => setWeekStart((w) => addDays(w, -7))}>
                  ← Prev
                </button>
                <button style={toggleBtn(false)} onClick={() => setWeekStart(startOfWeekMonday(new Date()))}>
                  This week
                </button>
                <button style={toggleBtn(false)} onClick={() => setWeekStart((w) => addDays(w, 7))}>
                  Next →
                </button>

                <button
                  onClick={publishWeek}
                  disabled={busy}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 12,
                    border: "1px solid #111827",
                    background: "#111827",
                    color: "#fff",
                    fontWeight: 900,
                    cursor: busy ? "not-allowed" : "pointer",
                  }}
                  title="Mark all shifts this week as Published"
                >
                  <FaRegCalendarCheck /> Publish week
                </button>

                <button
                  onClick={() => emailAndMarkRange(weekStart, weekEnd, `Week of ${fmtDay(weekStart)}`)}
                  disabled={busy}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 12,
                    border: "1px solid #e5e7eb",
                    background: "#fff",
                    color: "#111827",
                    fontWeight: 900,
                    cursor: busy ? "not-allowed" : "pointer",
                  }}
                  title="One email per staff member for newly published shifts this week"
                >
                  <FaEnvelope /> Email new (week)
                </button>

                <button
                  onClick={() => {
                    const monthStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), 1);
                    const monthEnd = new Date(weekStart.getFullYear(), weekStart.getMonth() + 1, 1);
                    const label = monthStart.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
                    emailAndMarkRange(monthStart, monthEnd, label);
                  }}
                  disabled={busy}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 12,
                    border: "1px solid #e5e7eb",
                    background: "#fff",
                    color: "#111827",
                    fontWeight: 900,
                    cursor: busy ? "not-allowed" : "pointer",
                  }}
                  title="One email per staff member for newly published shifts this month"
                >
                  <FaEnvelope /> Email new (month)
                </button>
              </div>
            </div>

            {rotaView === "list" ? (
              <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                {days.map((d) => {
                  const key = isoDate(d);
                  const dayShifts = shiftsByDay.get(key) || [];
                  return (
                    <div key={key} style={{ border: "1px solid #e5e7eb", borderRadius: 14, padding: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <div style={{ fontWeight: 900, color: "#111" }}>{fmtDay(d)}</div>
                        <button
                          style={{ ...toggleBtn(false), display: "inline-flex", alignItems: "center", gap: 8 }}
                          onClick={() => openAddShift(d)}
                        >
                          <FaPlus /> Add shift
                        </button>
                      </div>

                      {dayShifts.length === 0 ? (
                        <div style={{ marginTop: 10, fontSize: 13, color: "#6b7280" }}>No shifts.</div>
                      ) : (
                        <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                          {dayShifts.map((s) => {
                            const mailto = emailShiftLink(s);
                            return (
                              <div
                                key={s.id}
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "1fr auto",
                                  gap: 12,
                                  alignItems: "center",
                                  border: "1px solid #e5e7eb",
                                  borderRadius: 12,
                                  padding: 12,
                                  background: "#f9fafb",
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 900, color: "#111", fontSize: 14 }}>
                                    {s.staffName || staffById.get(s.staffId)?.name || "Unknown"}{" "}
                                    <span style={{ ...roleChip(s.role), marginLeft: 8 }}>{s.role || "Staff"}</span>
                                    {s.status === "published" ? (
                                      <span style={{ ...chip("#dcfce7", "#166534"), marginLeft: 8 }}>Published</span>
                                    ) : (
                                      <span style={{ ...chip("#fef9c3", "#854d0e"), marginLeft: 8 }}>Draft</span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: 12, color: "#374151", marginTop: 4 }}>
                                    {fmtTime(s.startAt)} – {fmtTime(s.endAt)}
                                    {s.location ? <span style={{ color: "#6b7280" }}> · {s.location}</span> : null}
                                    {s.notes ? <span style={{ color: "#6b7280" }}> · {s.notes}</span> : null}
                                  </div>
                                </div>

                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                  <button
                                    onClick={() => openEditShift(s)}
                                    disabled={busy}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 8,
                                      padding: "10px 12px",
                                      borderRadius: 12,
                                      border: "1px solid #e5e7eb",
                                      background: "#fff",
                                      cursor: busy ? "not-allowed" : "pointer",
                                      fontWeight: 900,
                                      color: "#111827",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    <FaPen /> Edit
                                  </button>

                                  {s.status !== "published" ? (
                                    <button
                                      onClick={() => setShiftStatus(s.id, "published")}
                                      disabled={busy}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 8,
                                        padding: "10px 12px",
                                        borderRadius: 12,
                                        border: "1px solid #1d6d58",
                                        background: "#1d6d58",
                                        cursor: busy ? "not-allowed" : "pointer",
                                        fontWeight: 900,
                                        color: "#fff",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      Publish
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => setShiftStatus(s.id, "draft")}
                                      disabled={busy}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 8,
                                        padding: "10px 12px",
                                        borderRadius: 12,
                                        border: "1px solid #e5e7eb",
                                        background: "#fff",
                                        cursor: busy ? "not-allowed" : "pointer",
                                        fontWeight: 900,
                                        color: "#111827",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      Unpublish
                                    </button>
                                  )}

                                  {mailto ? (
                                    <a
                                      href={mailto}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 8,
                                        padding: "10px 12px",
                                        borderRadius: 12,
                                        border: "1px solid #e5e7eb",
                                        background: "#fff",
                                        fontWeight: 900,
                                        color: "#111827",
                                        whiteSpace: "nowrap",
                                        textDecoration: "none",
                                      }}
                                      title="Email this shift"
                                    >
                                      <FaEnvelope /> Email
                                    </a>
                                  ) : (
                                    <span style={{ ...chip("#fff7ed", "#9a3412"), height: 32, alignSelf: "center" }}>No email</span>
                                  )}

                                  <button
                                    onClick={() => removeShift(s.id)}
                                    disabled={busy}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 8,
                                      padding: "10px 12px",
                                      borderRadius: 12,
                                      border: "1px solid #e5e7eb",
                                      background: "#fff",
                                      cursor: busy ? "not-allowed" : "pointer",
                                      fontWeight: 900,
                                      color: "#b91c1c",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    <FaTrashAlt /> Delete
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {rotaView === "grid" ? (
              <div style={{ marginTop: 14, overflowX: "auto" }}>
                <div style={{ minWidth: 980, border: "1px solid #e5e7eb", borderRadius: 14, overflow: "hidden" }}>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "220px repeat(7, 1fr)",
                      background: "#f9fafb",
                      borderBottom: "1px solid #e5e7eb",
                    }}
                  >
                    <div style={{ padding: 12, fontWeight: 900, color: "#111827" }}>Staff</div>
                    {days.map((d) => (
                      <div key={isoDate(d)} style={{ padding: 12, fontWeight: 900, color: "#111827" }}>
                        {fmtDay(d)}
                      </div>
                    ))}

                  </div>

                  {activeStaff.length === 0 ? (
                    <div style={{ padding: 12, color: "#6b7280" }}>No active staff.</div>
                  ) : (
                    activeStaff.map((st) => {
                      const inner = shiftsByStaffByDay.get(st.id);
                      return (
                        <div
                          key={st.id}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "220px repeat(7, 1fr)",
                            borderBottom: "1px solid #e5e7eb",
                          }}
                        >
                          <div style={{ padding: 12 }}>
                            <div style={{ fontWeight: 900, color: "#111" }}>{st.name}</div>
                            <div style={{ marginTop: 6 }}>
                              <span style={roleChip(st.role)}>{st.role || "Staff"}</span>
                            </div>
                          </div>

                          {days.map((d) => {
const dayKey = isoDate(d);

const cellShifts = inner?.get(dayKey) || [];

const approvedHoliday = getApprovedHolidayForStaffDay(st.id, d);
const absenceLabel = getAbsenceForStaffDay(st.id, d);
const unavailableLabel = approvedHoliday ? "Holiday" : absenceLabel;
                            return (
                              <div key={dayKey} style={{ padding: 10, borderLeft: "1px solid #e5e7eb", minHeight: 64 }}>
<button
  disabled={!!unavailableLabel}
  onClick={() => openAddShiftForStaffDay(st.id, d)}
  style={{
    padding: "6px 8px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: unavailableLabel ? "#dcfce7" : "#fff",
    color: unavailableLabel ? "#166534" : "#111",
    cursor: unavailableLabel ? "not-allowed" : "pointer",
    fontWeight: 900,
    fontSize: 12,
  }}
  title={unavailableLabel ? `${unavailableLabel} - cannot add shift` : "Add shift for this person on this day"}
>
  {unavailableLabel || "+ Add"}
</button>

{unavailableLabel ? (
  <div
    style={{
      marginTop: 8,
      border: "1px solid #86efac",
      borderRadius: 10,
      padding: 8,
      background: "#f0fdf4",
      color: "#166534",
      fontWeight: 900,
      fontSize: 12,
    }}
  >
    {unavailableLabel}
  </div>
) : null}

                                {cellShifts.length === 0 ? null : (
                                  <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
                                    {cellShifts.map((s) => (
                                      <div
                                        key={s.id}
                                        style={{
                                          border: "1px solid #e5e7eb",
                                          borderRadius: 12,
                                          padding: 10,
                                          background: s.status === "published" ? "#ecfdf5" : "#fff7ed",
                                        }}
                                      >
                                        <div style={{ fontWeight: 900, fontSize: 12, color: "#111827" }}>
                                          {fmtTime(s.startAt)} – {fmtTime(s.endAt)}
                                        </div>
                                        {s.location ? (
                                          <div style={{ marginTop: 4, fontSize: 12, color: "#6b7280", fontWeight: 700 }}>
                                            {s.location}
                                          </div>
                                        ) : null}
                                        <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
                                          <button
                                            onClick={() => openEditShift(s)}
                                            style={{
                                              padding: "6px 8px",
                                              borderRadius: 10,
                                              border: "1px solid #e5e7eb",
                                              background: "#fff",
                                              cursor: "pointer",
                                              fontWeight: 900,
                                              fontSize: 12,
                                            }}
                                          >
                                            Edit
                                          </button>
                                          {s.status !== "published" ? (
                                            <button
                                              onClick={() => setShiftStatus(s.id, "published")}
                                              style={{
                                                padding: "6px 8px",
                                                borderRadius: 10,
                                                border: "1px solid #1d6d58",
                                                background: "#1d6d58",
                                                cursor: "pointer",
                                                fontWeight: 900,
                                                fontSize: 12,
                                                color: "#fff",
                                              }}
                                            >
                                              Publish
                                            </button>
                                          ) : null}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : null}
<HolidayRequestsSection
  staff={staff}
  holidayRequests={holidayRequests}
  holidayHoursDrafts={holidayHoursDrafts}
  setHolidayHoursDrafts={setHolidayHoursDrafts}
  busy={busy}
  updateHolidayRequest={updateHolidayRequest}
  saveHolidayHours={saveHolidayHours}
  deleteHolidayRequest={deleteHolidayRequest}
  onEditStaff={(member) => {
    setTab("staff");
    openEditStaff(member);
  }}
/>
<div
  style={{
    marginTop: 18,
    border: "1px solid #e5e7eb",
    borderRadius: 14,
    padding: 18,
    color: "#111827",
    background: "#fff",
  }}
>
  <h3 style={{ margin: "0 0 12px 0", color: "#111827" }}>Sick / Authorised Absence</h3>

  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 10 }}>
    <select value={absenceStaffId} onChange={(e) => setAbsenceStaffId(e.target.value)} style={inputStyle}>
      <option value="">Choose staff</option>
      {activeStaff.map((s) => (
        <option key={s.id} value={s.id}>{s.name}</option>
      ))}
    </select>

    <input type="date" value={absenceStart} onChange={(e) => setAbsenceStart(e.target.value)} style={inputStyle} />
    <input type="date" value={absenceEnd} onChange={(e) => setAbsenceEnd(e.target.value)} style={inputStyle} />
  </div>

  <input
    value={absenceReason}
    onChange={(e) => setAbsenceReason(e.target.value)}
    placeholder="Reason / notes"
    style={{ ...inputStyle, marginTop: 10 }}
  />

  <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
    <button onClick={() => addAbsenceRecord("sick")} disabled={busy}>Add Sick</button>
    <button onClick={() => addAbsenceRecord("authorised")} disabled={busy}>Add Authorised Absence</button>
  </div>

  <h4>Sick Records</h4>
  {sickRecords.map((r) => (
    <div key={r.id} style={{ border: "1px solid #e5e7eb", borderRadius: 12, padding: 12, marginBottom: 8 }}>
      <strong>{r.staffName}</strong><br />
      {r.startDate?.toDate ? fmtDateLong(r.startDate.toDate()) : ""} →{" "}
      {r.endDate?.toDate ? fmtDateLong(r.endDate.toDate()) : ""}
      {r.reason ? <div>{r.reason}</div> : null}
      <button onClick={() => deleteAbsenceRecord("sick", r.id)} disabled={busy}>Delete</button>
    </div>
  ))}

  <h4>Authorised Absences</h4>
  {authorisedAbsences.map((r) => (
    <div key={r.id} style={{ border: "1px solid #e5e7eb", borderRadius: 12, padding: 12, marginBottom: 8 }}>
      <strong>{r.staffName}</strong><br />
      {r.startDate?.toDate ? fmtDateLong(r.startDate.toDate()) : ""} →{" "}
      {r.endDate?.toDate ? fmtDateLong(r.endDate.toDate()) : ""}
      {r.reason ? <div>{r.reason}</div> : null}
      <button onClick={() => deleteAbsenceRecord("authorised", r.id)} disabled={busy}>Delete</button>
    </div>
  ))}
</div>
          </div>

          {showAddShift ? (
            <div style={overlayStyle} onClick={() => !busy && setShowAddShift(false)}>
              <div style={modalStyle} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 900, color: "#111", fontSize: 16 }}>Add shift</div>
                    <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>Draft until you publish</div>
                  </div>
                  <button style={toggleBtn(false)} onClick={() => !busy && setShowAddShift(false)}>
                    Close
                  </button>
                </div>

                <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
                  <select
                    value={shiftStaffId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setShiftStaffId(id);
                      const s = staffById.get(id);
                      if (s?.role) setShiftRole(s.role);
                    }}
                    style={{ ...inputStyle, cursor: "pointer" }}
                  >
                    {staff
                      .filter((s) => s.active !== false)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.role || "Staff"})
                        </option>
                      ))}
                  </select>

                  <select value={shiftRole} onChange={(e) => setShiftRole(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
                    <option value="Manager">Manager</option>
                    <option value="Staff">Staff</option>
                    <option value="Kitchen">Kitchen</option>
                    <option value="Front">Front</option>
                  </select>
                </div>

                <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
                  <input type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} style={inputStyle} />
                  <input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} style={inputStyle} />
                  <input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} style={inputStyle} />
                </div>

                <div style={{ marginTop: 12 }}>
                  <input
                    value={shiftLocation}
                    onChange={(e) => setShiftLocation(e.target.value)}
                    placeholder="Location (optional) e.g. Micklegate / Thorganby / Private booking"
                    style={inputStyle}
                  />
                </div>

                <div style={{ marginTop: 12 }}>
                  <input value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} placeholder="Notes (optional)" style={inputStyle} />
                </div>

                <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <button style={toggleBtn(false)} onClick={() => !busy && setShowAddShift(false)}>
                    Cancel
                  </button>
                  <button
                    onClick={addShift}
                    disabled={!canSaveShift}
                    style={{
                      ...toggleBtn(false),
                      background: canSaveShift ? "#1b6858" : "#a7c3b5",
                      border: "none",
                      color: "#fff",
                      cursor: canSaveShift ? "pointer" : "not-allowed",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 900,
                    }}
                  >
                    <FaPlus /> {busy ? "Saving..." : "Save shift"}
                  </button>
                </div>

                {!canSaveShift ? (
                  <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>End time must be after start time.</div>
                ) : null}
              </div>
            </div>
          ) : null}

          {editShift ? (
            <div style={overlayStyle} onClick={() => !busy && setEditShift(null)}>
              <div style={modalStyle} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 900, color: "#111", fontSize: 16 }}>Edit shift</div>
                    <div style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>Reassign / change times</div>
                  </div>
                  <button style={toggleBtn(false)} onClick={() => !busy && setEditShift(null)}>
                    Close
                  </button>
                </div>

                <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
                  <select
                    value={shiftStaffId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setShiftStaffId(id);
                      const s = staffById.get(id);
                      if (s?.role) setShiftRole(s.role);
                    }}
                    style={{ ...inputStyle, cursor: "pointer" }}
                  >
                    {staff
                      .filter((s) => s.active !== false)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.role || "Staff"})
                        </option>
                      ))}
                  </select>

                  <select value={shiftRole} onChange={(e) => setShiftRole(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
                    <option value="Manager">Manager</option>
                    <option value="Staff">Staff</option>
                    <option value="Kitchen">Kitchen</option>
                    <option value="Front">Front</option>
                  </select>
                </div>

                <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
                  <input type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} style={inputStyle} />
                  <input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} style={inputStyle} />
                  <input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} style={inputStyle} />
                </div>

                <div style={{ marginTop: 12 }}>
                  <input
                    value={shiftLocation}
                    onChange={(e) => setShiftLocation(e.target.value)}
                    placeholder="Location (optional) e.g. Micklegate / Thorganby / Private booking"
                    style={inputStyle}
                  />
                </div>

                <div style={{ marginTop: 12 }}>
                  <input value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} placeholder="Notes (optional)" style={inputStyle} />
                </div>

                <div style={{ display: "flex", gap: 10, marginTop: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <button style={toggleBtn(false)} onClick={() => !busy && setEditShift(null)}>
                    Cancel
                  </button>
                  <button
                    onClick={saveEditShift}
                    disabled={!canSaveEdit}
                    style={{
                      ...toggleBtn(false),
                      background: canSaveEdit ? "#1b6858" : "#a7c3b5",
                      border: "none",
                      color: "#fff",
                      cursor: canSaveEdit ? "pointer" : "not-allowed",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 900,
                    }}
                  >
                    <FaPen /> {busy ? "Saving..." : "Save changes"}
                  </button>
                </div>

                {!canSaveEdit ? (
                  <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>End time must be after start time.</div>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

