// src/components/ChecklistSection.jsx
import React, { useState, useEffect, useRef } from "react";
import {
  collection,
  addDoc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  Timestamp,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { captureChecklistEvidence } from "./haccpEvidence";
import {
  FiClipboard,
  FiCheck,
  FiArrowRight,
  FiArrowLeft,
  FiSettings,
  FiClock,
  FiTruck,
  FiSave,
  FiRefreshCw,
} from "react-icons/fi";

// ---------- Helpers ----------
const formatTimestamp = (ts) => {
  if (!ts) return "";
  const d = ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null;
  return d ? d.toLocaleString() : "";
};

const makeId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `q_${Math.random().toString(16).slice(2)}_${Date.now()}`;
  }
};

const toLocalDateInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getPreviousDateDetails = () => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - 1);

  return {
    value: toLocalDateInput(date),
    dayOfWeek: date.getDay(),
    label: date.toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  };
};

const formatDeliveryDate = (value) => {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;

  return new Date(year, month - 1, day, 12, 0, 0).toLocaleDateString(
    undefined,
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    },
  );
};

const normaliseSupplierName = (name) =>
  (name || "").toString().trim().toLowerCase().replace(/\s+/g, " ");

const reconciliationDocumentId = (site, deliveryDate) =>
  `${site || "site"}_${deliveryDate || "date"}`.replace(/\//g, "_");

// Stable local IDs for objects that don't yet have an id (prevents input remount / focus loss)
const __localIdMap = new WeakMap();

const getStableId = (q) => {
  if (q?.id) return q.id;
  if (!q || typeof q !== "object") return makeId();

  const existing = __localIdMap.get(q);
  if (existing) return existing;

  const id = makeId();
  __localIdMap.set(q, id);
  return id;
};

const freqChip = (f) => {
  const base = {
    display: "inline-flex",
    alignItems: "center",
    padding: "4px 10px",
    borderRadius: "999px",
    fontSize: 12,
    fontWeight: 800,
    marginLeft: 8,
  };

  switch ((f || "Ad hoc").toLowerCase()) {
    case "daily":
      return { ...base, background: "#ecfeff", color: "#075985" };
    case "weekly":
      return { ...base, background: "#f5f3ff", color: "#5b21b6" };
    case "monthly":
      return { ...base, background: "#fef3c7", color: "#92400e" };
    default:
      return { ...base, background: "#f1f5f9", color: "#334155" };
  }
};

const inputStyle = {
  padding: "12px 14px",
  fontSize: 15,
  borderRadius: 12,
  border: "1px solid #e5e7eb",
  outline: "none",
  background: "#fff",
  color: "#0f172a",
  boxSizing: "border-box",
};

const mutedText = {
  color: "#64748b",
  fontSize: 13,
};

// NEW: Utilities for new schema with sensible defaults (backward-compatible)
const withQuestionDefaults = (q) => {
  return {
    id: getStableId(q),
    text: q?.text ?? "",
    enabled: q?.enabled ?? true,
    answer: q?.answer ?? null,
    corrective: q?.corrective ?? "",
    correctiveResolved: q?.correctiveResolved ?? null,
    correctiveOn: q?.correctiveOn ?? "no",
    followUps: {
      yes: {
        enabled: q?.followUps?.yes?.enabled ?? false,
        text: q?.followUps?.yes?.text ?? "",
        correctiveOn: q?.followUps?.yes?.correctiveOn ?? "no",
      },
      no: {
        enabled: q?.followUps?.no?.enabled ?? false,
        text: q?.followUps?.no?.text ?? "",
        correctiveOn: q?.followUps?.no?.correctiveOn ?? "no",
      },
    },
    followUpAnswers: {
      yes: {
        answer: q?.followUpAnswers?.yes?.answer ?? null,
        corrective: q?.followUpAnswers?.yes?.corrective ?? "",
        resolved: q?.followUpAnswers?.yes?.resolved ?? null,
      },
      no: {
        answer: q?.followUpAnswers?.no?.answer ?? null,
        corrective: q?.followUpAnswers?.no?.corrective ?? "",
        resolved: q?.followUpAnswers?.no?.resolved ?? null,
      },
    },
  };
};

const needsCorrective = (rule, ans) => {
  if (!ans) return false;
  switch (rule) {
    case "yes":
      return ans === "Yes";
    case "no":
      return ans === "No";
    case "both":
      return ans === "Yes" || ans === "No";
    default:
      return false;
  }
};

const QUESTIONS_PER_PAGE = 4;
const asDate = (value) => {
  if (!value) return null;
  const date = value?.toDate
    ? value.toDate()
    : value instanceof Date
      ? new Date(value)
      : value.seconds !== undefined
        ? new Date(value.seconds * 1000)
        : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
const recordTime = (record) =>
  asDate(record?.completedAt || record?.createdAt)?.getTime() || 0;
const normaliseTitle = (title) =>
  String(title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const recordMatchesChecklist = (record, checklist) => {
  const id =
    checklist._source === "template"
      ? record.templateId
      : record.checklistId || record.checklistRef || record.checklist_id;
  if (id) return id === checklist.id;
  return (
    normaliseTitle(record.title || record.checklistTitle) ===
    normaliseTitle(checklist.title)
  );
};
const inCurrentPeriod = (record, frequency, today = new Date()) => {
  const date = asDate(record?.completedAt || record?.createdAt);
  if (!date || date.getTime() > Date.now() + 1000) return false;
  const period = String(frequency || "Ad hoc").toLowerCase();
  if (period === "daily")
    return toLocalDateInput(date) === toLocalDateInput(today);
  if (period === "weekly") {
    const from = new Date(today);
    from.setDate(from.getDate() - 6);
    from.setHours(0, 0, 0, 0);
    return date >= from;
  }
  if (period === "monthly")
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth()
    );
  return false;
};
const questionError = (question) => {
  const item = withQuestionDefaults(question);
  if (!["Yes", "No", "N/A"].includes(item.answer))
    return "Choose Yes, No or N/A.";
  if (
    needsCorrective(item.correctiveOn, item.answer) &&
    !String(item.corrective).trim()
  )
    return "Record the required corrective action.";
  const branch =
    item.answer === "Yes" ? "yes" : item.answer === "No" ? "no" : null;
  if (branch && item.followUps[branch].enabled && item.followUps[branch].text) {
    const followUp = item.followUpAnswers[branch];
    if (!["Yes", "No", "N/A"].includes(followUp.answer))
      return "Answer the follow-up question.";
    if (
      needsCorrective(item.followUps[branch].correctiveOn, followUp.answer) &&
      !String(followUp.corrective).trim()
    )
      return "Record the follow-up corrective action.";
  }
  return "";
};
const questionProgress = (questions = []) => {
  const active = questions.filter((question) => question.enabled !== false);
  return {
    total: active.length,
    ready: active.filter((question) => !questionError(question)).length,
  };
};
const savedOutstandingActions = (record) => {
  if (typeof record?.outstandingActions === "number")
    return record.outstandingActions;
  return (record?.questions || []).reduce((total, question) => {
    const branch =
      question.answer === "Yes"
        ? "yes"
        : question.answer === "No"
          ? "no"
          : null;
    const main =
      needsCorrective(question.correctiveOn || "no", question.answer) &&
      question.correctiveResolved === false
        ? 1
        : 0;
    const followUp =
      branch &&
      question.followUps?.[branch]?.enabled &&
      needsCorrective(
        question.followUps[branch].correctiveOn || "no",
        question.followUpAnswers?.[branch]?.answer,
      ) &&
      question.followUpAnswers?.[branch]?.resolved === false
        ? 1
        : 0;
    return total + main + followUp;
  }, 0);
};
const venueName = (site) =>
  ({
    micklegate: "50 Micklegate",
    newgate: "12 Newgate",
    thorganby: "Thorganby Site",
    trailer: "Street Food Trailer",
    newsholme: "Newsholme Site",
    popups: "Pop up Locations",
  })[site] ||
  site ||
  "Your venue";

const Button = ({
  children,
  onClick,
  kind = "neutral",
  style = {},
  type = "button",
  disabled = false,
  ...rest
}) => (
  <button
    type={type}
    onClick={onClick}
    disabled={disabled}
    className={`sc-button sc-button--${kind}`}
    style={style}
    {...rest}
  >
    {children}
  </button>
);
const Card = ({
  children,
  onClick,
  hoverable = true,
  style = {},
  className = "",
}) => (
  <div
    onClick={onClick}
    className={`checklist-card ${hoverable ? "hoverable" : ""} ${className}`}
    style={style}
  >
    {children}
  </div>
);
const SectionTitle = ({ children, style = {} }) => (
  <h2 className="sc-section-title" style={style}>
    {children}
  </h2>
);
const CorrectiveRuleSelect = ({ value, onChange, disabled = false }) => (
  <select
    value={value}
    onChange={(event) => onChange(event.target.value)}
    disabled={disabled}
    style={{ ...inputStyle, padding: "9px 12px", fontSize: 13 }}
    aria-label="When corrective action is required"
  >
    <option value="none">Corrective: None</option>
    <option value="yes">Corrective: On Yes</option>
    <option value="no">Corrective: On No</option>
    <option value="both">Corrective: Yes or No</option>
  </select>
);
const AnswerButtons = ({
  active,
  onPick,
  disabled = false,
  label = "Answer",
}) => (
  <div className="sc-answer-buttons" role="group" aria-label={label}>
    {["Yes", "No", "N/A"].map((answer) => (
      <Button
        key={answer}
        kind={
          active === answer
            ? answer === "No"
              ? "danger"
              : answer === "Yes"
                ? "success"
                : "selected"
            : "neutral"
        }
        onClick={() => onPick(answer)}
        disabled={disabled}
        aria-pressed={active === answer}
      >
        {answer}
      </Button>
    ))}
  </div>
);

const CHECKLIST_STYLES = `
.sc-workspace{--sc-ink:#243b33;--sc-muted:#607066;--sc-green:#1b604e;--sc-line:#dfe6dc;--sc-soft:#eef3e9;--sc-bg:#f6f7f3;color:var(--sc-ink);font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.sc-workspace *{box-sizing:border-box}.sc-workspace .checklist-shell{max-width:1120px;margin:0 auto;padding:0}.sc-workspace h1{font-size:30px;letter-spacing:-.8px;margin:0 0 8px;font-weight:650;line-height:1.25}.sc-workspace h2,.sc-workspace h3{color:var(--sc-ink)}.sc-workspace .sc-muted{font-size:13px;line-height:1.6;color:var(--sc-muted);margin:0}.sc-workspace .sc-eyebrow{font-size:10px;letter-spacing:1.5px;font-weight:650;color:#66745f;margin:0 0 10px}
.sc-workspace .sc-heading{display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;margin-bottom:25px}.sc-workspace .sc-heading-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.sc-workspace .sc-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:41px;padding:10px 14px;border:1px solid var(--sc-line);border-radius:8px;background:#fff;color:var(--sc-ink);font:inherit;font-size:12px;font-weight:600;cursor:pointer;line-height:1.4}.sc-workspace .sc-button svg{width:15px;height:15px;flex-shrink:0}.sc-workspace .sc-button:hover:not(:disabled){background:#f0f4eb;border-color:#b8cbb0}.sc-workspace .sc-button--primary,.sc-workspace .sc-button--success{background:var(--sc-green);border-color:var(--sc-green);color:#fff}.sc-workspace .sc-button--primary:hover:not(:disabled),.sc-workspace .sc-button--success:hover:not(:disabled){background:#134c3d;border-color:#134c3d}.sc-workspace .sc-button--subtle,.sc-workspace .sc-button--selected{background:var(--sc-soft);color:var(--sc-green)}.sc-workspace .sc-button--danger{background:#fcf0eb;border-color:#efcfc3;color:#9b432e}.sc-workspace .sc-button--warn{background:#faf1dc;color:#806020;border-color:#ecdcba}.sc-workspace .sc-button:disabled{opacity:.5;cursor:not-allowed}.sc-workspace :is(button,input,select,textarea,summary):focus-visible{outline:3px solid #428b75!important;outline-offset:3px}
.sc-workspace .sc-tabs{display:flex;gap:23px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--sc-line);margin:0 0 25px}.sc-workspace .sc-tab{padding:0 0 12px;min-height:40px;border:0;border-bottom:2px solid transparent!important;border-radius:0!important;background:transparent;color:var(--sc-muted);font:inherit;font-size:13px;cursor:pointer}.sc-workspace .sc-tab[aria-pressed=true]{border-bottom-color:var(--sc-green)!important;color:var(--sc-green);font-weight:600}.sc-workspace .sc-list-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 15px}.sc-workspace .sc-list-heading h2{font-size:19px;margin:0;font-weight:650}.sc-workspace .sc-task-list{display:grid;gap:13px}.sc-workspace .sc-task{display:grid;grid-template-columns:39px minmax(0,1fr) auto;gap:15px;align-items:start;background:#fff;border:1px solid var(--sc-line);border-radius:11px;padding:20px}.sc-workspace .sc-task h3{font-size:15px;font-weight:650;margin:0}.sc-workspace .sc-task-title{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin-bottom:5px}.sc-workspace .sc-task-icon{display:grid;place-items:center;width:38px;height:38px;background:var(--sc-soft);color:var(--sc-green);border-radius:10px;font-size:18px}.sc-workspace .sc-tag{display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border-radius:5px;background:var(--sc-bg);color:var(--sc-muted);font-size:11px;line-height:1.4}.sc-workspace .sc-tag--done{color:var(--sc-green);background:#eaf2e6}.sc-workspace .sc-tag--draft,.sc-workspace .sc-tag--action{background:#faf1dc;color:#806020}.sc-workspace .sc-task-progress{max-width:280px;margin-top:12px}.sc-workspace .sc-track{height:5px;background:#e7ede2;border:0;border-radius:4px;overflow:hidden}.sc-workspace .sc-track>span{display:block;height:100%;background:#267a66}.sc-workspace .sc-notice{padding:13px 16px;border:1px solid #dce6d8;border-radius:8px;background:#eff4eb;color:#3b6547;font-size:13px;margin:0 0 18px}.sc-workspace .sc-error{color:#9b432e;background:#fcf0eb;border-color:#efcfc3}.sc-workspace .sc-warning{color:#806020;background:#faf1dc;border-color:#ecdcba}.sc-workspace .sc-empty{background:#fff;border:1px dashed #cad7c2;border-radius:10px;padding:25px;color:var(--sc-muted);font-size:13px}.sc-workspace .sc-history-filter{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;margin-bottom:18px}.sc-workspace input,.sc-workspace select,.sc-workspace textarea{max-width:100%;min-width:0;font:inherit;font-size:14px;border:1px solid var(--sc-line);border-radius:8px;padding:11px 12px;background:#fff;color:var(--sc-ink)}.sc-workspace .sc-history-filter input{width:100%}
.sc-workspace .sc-run-top{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-bottom:20px}.sc-workspace .sc-run-top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.sc-workspace .sc-progress-label{display:flex;justify-content:space-between;gap:15px;font-size:12px;color:var(--sc-muted);margin-bottom:9px}.sc-workspace .sc-run-progress{margin:20px 0}.sc-workspace .sc-stage-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:22px 0}.sc-workspace .sc-stage-tabs button{padding:8px 10px;border:1px solid var(--sc-line);border-radius:7px;background:transparent;color:var(--sc-muted);font:inherit;font-size:12px;cursor:pointer}.sc-workspace .sc-stage-tabs button[aria-current=step]{background:var(--sc-soft);color:var(--sc-green);border-color:#b9cbb0}.sc-workspace .sc-stage-title{font-size:18px;font-weight:650;margin:0 0 6px}.sc-workspace .sc-run-footer{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:21px}.sc-workspace .sc-section-title{font-size:18px;font-weight:650;margin:18px 0 12px;letter-spacing:-.2px}.sc-workspace .checklist-card{background:#fff;border:1px solid var(--sc-line);border-radius:11px;padding:20px;text-align:left;box-shadow:none;position:relative}.sc-workspace .checklist-card.hoverable:hover{transform:none;box-shadow:none;border-color:#b9cbb0}.sc-workspace .checklist-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:15px}.sc-workspace .sc-question{margin:13px 0}.sc-workspace .sc-question-head{display:flex;gap:15px;justify-content:space-between;align-items:flex-start}.sc-workspace .sc-question-label{display:flex;gap:12px;align-items:flex-start;min-width:0;flex:1}.sc-workspace .sc-question-number{width:24px;height:24px;background:var(--sc-bg);border-radius:50%;display:grid;place-items:center;color:var(--sc-muted);font-size:11px;flex-shrink:0}.sc-workspace .sc-question-label h3{font-size:14px;font-weight:600;margin:0;line-height:1.6}.sc-workspace .sc-answer-buttons{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.sc-workspace .sc-answer-buttons button{min-width:49px;padding:9px 11px}.sc-workspace .sc-corrective{margin-top:15px;padding:15px;background:#fcf4ec;border-radius:8px}.sc-workspace .sc-corrective label{font-size:12px;display:block;margin-bottom:7px;color:#805431;font-weight:600}.sc-workspace .sc-corrective textarea{width:100%;min-height:75px;resize:vertical}.sc-workspace .sc-follow-up{margin:15px 0 0 12px;padding:0 0 0 14px;border-left:3px solid #dfe6dc}.sc-workspace .sc-follow-up-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.sc-workspace .sc-follow-up-head p{font-size:14px;color:var(--sc-ink);margin:0}.sc-workspace .sc-review-item{padding:15px 0;border-bottom:1px solid var(--sc-line)}.sc-workspace .sc-review-item:last-child{border-bottom:0}.sc-workspace .sc-review-main{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}.sc-workspace .sc-review-main strong{font-size:14px;font-weight:600}.sc-workspace .sc-review-note{font-size:13px;color:#805431;white-space:pre-wrap;margin:9px 0 0}.sc-workspace .sc-review-follow-up{padding-left:15px;margin-top:10px;font-size:13px;color:var(--sc-muted)}.sc-workspace .sc-deliveries{background:#fff;border:1px solid var(--sc-line);border-radius:11px;padding:20px}.sc-workspace .sc-delivery-header{display:flex;justify-content:space-between;gap:15px;flex-wrap:wrap;align-items:flex-start;margin-bottom:20px}.sc-workspace .sc-delivery-row{border:1px solid var(--sc-line);padding:16px;border-radius:9px;margin-top:11px}.sc-workspace .sc-delivery-row.is-recorded{background:#f3f7ef}.sc-workspace .sc-delivery-row.is-missing{border-color:#ead8b4}.sc-workspace .sc-delivery-row.is-accounted{background:#fbf8ef}.sc-workspace .sc-delivery-row-head{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}.sc-workspace .sc-delivery-row h3{font-size:14px;margin:0;font-weight:650}.sc-workspace .sc-delivery-tools{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:14px}.sc-workspace .sc-exception-form{display:grid;grid-template-columns:minmax(170px,1fr) minmax(190px,1.5fr) auto;gap:10px;align-items:end;margin-top:15px}.sc-workspace .sc-exception-form label{display:grid;gap:6px;font-size:12px;color:var(--sc-muted)}.sc-workspace .sc-exception-form input,.sc-workspace .sc-exception-form select{width:100%}.sc-workspace .sc-more-deliveries{margin-top:22px;border-top:1px solid var(--sc-line);padding-top:20px}.sc-workspace .sc-manager-toolbar{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:20px}.sc-workspace .sc-definition{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;padding:17px 0;border-bottom:1px solid var(--sc-line)}.sc-workspace .sc-definition:last-child{border-bottom:0}.sc-workspace .sc-definition-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.sc-workspace .sc-success{padding:30px;text-align:center;background:#fff;border:1px solid var(--sc-line);border-radius:11px}.sc-workspace .sc-success .sc-task-icon{margin:0 auto 18px;width:52px;height:52px}.sc-workspace .sc-success h2{font-size:25px;letter-spacing:-.6px;margin:0 0 9px}.sc-workspace .sc-success .sc-heading-actions{justify-content:center;margin-top:22px}.sc-workspace .sc-record-meta{display:flex;flex-wrap:wrap;gap:8px 22px;font-size:13px;color:var(--sc-muted);margin:12px 0 20px}.sc-workspace .sc-loading{padding:25px 0;color:var(--sc-muted);font-size:14px}.sc-workspace .followup-grid input{width:100%}.sc-workspace .followup-grid{min-width:0}.sc-workspace .sc-note{color:var(--sc-muted);font-size:12px;margin:20px 0 0}
@media(max-width:780px){.sc-workspace .sc-exception-form{grid-template-columns:1fr}.sc-workspace .sc-question-head{flex-direction:column}.sc-workspace .sc-answer-buttons{margin-left:0}.sc-workspace .sc-follow-up-head{flex-wrap:wrap}.sc-workspace .sc-run-top{flex-direction:column}.sc-workspace .sc-heading{align-items:flex-start}.sc-workspace .followup-grid{grid-template-columns:1fr!important}.sc-workspace .followup-grid>div,.sc-workspace .followup-grid>label,.sc-workspace .followup-grid input{grid-column:auto!important}.sc-workspace .sc-history-filter{grid-template-columns:1fr}.sc-workspace .sc-question-label{width:100%}}
@media(max-width:520px){.sc-workspace .sc-task{grid-template-columns:31px minmax(0,1fr);gap:12px;padding:17px}.sc-workspace .sc-task>.sc-button{grid-column:2;justify-self:start}.sc-workspace .sc-task-icon{width:31px;height:33px}.sc-workspace .sc-heading-actions{width:100%}.sc-workspace .sc-run-footer>.sc-muted{order:3;width:100%}.sc-workspace .sc-stage-tabs{gap:6px}.sc-workspace .sc-stage-tabs button{font-size:11px}.sc-workspace .checklist-card,.sc-workspace .sc-deliveries{padding:16px}.sc-workspace .sc-button{min-height:44px}.sc-workspace input,.sc-workspace select,.sc-workspace textarea{font-size:16px!important;min-width:0!important}.sc-workspace .sc-task-title{gap:6px}.sc-workspace .sc-heading h1{font-size:28px}.sc-workspace .sc-tabs{gap:17px}.sc-workspace .sc-tab{font-size:12px}.sc-workspace .sc-question-head .sc-answer-buttons{padding-left:36px}.sc-workspace .sc-review-main{gap:10px}.sc-workspace .sc-follow-up{margin-left:0}.sc-workspace .sc-success{padding:25px 18px}}
@media print{.sc-workspace .sc-heading-actions,.sc-workspace .sc-tabs,.sc-workspace .sc-run-top-actions,.sc-workspace .sc-run-footer{display:none}.sc-workspace .checklist-card,.sc-workspace .sc-task{break-inside:avoid}}
`;

// ---------- Component ----------
const ChecklistSection = ({
  goBack,
  site,
  user,
  onOpeningComplete,
  onOpenGoodsIn,
  preOpeningMode = false,
  initialChecklistId = "",
  initialChecklistSource = "",
  onInitialChecklistOpened,
  returnToHaccp = false,
}) => {
  const [checklists, setChecklists] = useState([]);
  const [definitionsBuilt,setDefinitionsBuilt]=useState(false);
  const initialChecklistOpened = useRef("");
  const [templates, setTemplates] = useState([]);
  const [siteTemplates, setSiteTemplates] = useState([]);
  const [viewingTemplates, setViewingTemplates] = useState(false);
  const [completed, setCompleted] = useState([]);
  const [legacyChecklists, setLegacyChecklists] = useState([]);
  const [listView, setListView] = useState("today");
  const [historySearch, setHistorySearch] = useState("");
  const [runStep, setRunStep] = useState(0);
  const [runError, setRunError] = useState("");
  const [runDirty, setRunDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [definitionWarning, setDefinitionWarning] = useState("");
  const [templateReadAvailable, setTemplateReadAvailable] = useState(true);
  const [draftReadError, setDraftReadError] = useState("");
  const [lastRecorded, setLastRecorded] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const draftSavePromise = useRef(null);
  const submitInFlight = useRef(false);
  const deliveryInFlight = useRef(false);
  const restoredDeliveryDrafts = useRef({});
  const autoOpened = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  // DRAFTS
  const [drafts, setDrafts] = useState([]);
  const [draftMap, setDraftMap] = useState({});

  // Authoring state (Create)
  const [adding, setAdding] = useState(false);
  const [createTarget, setCreateTarget] = useState("checklists");
  const [titleSet, setTitleSet] = useState(false);
  const [checklistTitle, setChecklistTitle] = useState("");
  const [newFrequency, setNewFrequency] = useState("Daily");
  const [authorQuestions, setAuthorQuestions] = useState([]);

  // Running / Viewing
  const [runQuestions, setRunQuestions] = useState([]);
  const [viewQuestions, setViewQuestions] = useState([]);
  const [newItem, setNewItem] = useState("");

  // Editing state
  const [editingId, setEditingId] = useState(null);
  const [editingSiteTemplate, setEditingSiteTemplate] = useState(null);
  const [editingSource, setEditingSource] = useState("checklists");
  const [editTitle, setEditTitle] = useState("");
  const [editFrequency, setEditFrequency] = useState("Ad hoc");
  const [editItems, setEditItems] = useState([]);
  const [editNewItem, setEditNewItem] = useState("");

  const newItemRef = useRef(null);
  const editNewItemRef = useRef(null);

  const [selectedChecklist, setSelectedChecklist] = useState(null);
  const [viewingCompleted, setViewingCompleted] = useState(null);
  const [viewingReconciliationLoading, setViewingReconciliationLoading] =
    useState(false);
  const [viewingReconciliationError, setViewingReconciliationError] =
    useState("");
  const [draftId, setDraftId] = useState(null);
  useEffect(() => {
    if (!selectedChecklist || !runDirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [selectedChecklist, runDirty]);

  const [deliverySuppliers, setDeliverySuppliers] = useState([]);
  const [deliveryRecords, setDeliveryRecords] = useState([]);
  const [deliveryExceptions, setDeliveryExceptions] = useState({});
  const [deliveryExceptionDrafts, setDeliveryExceptionDrafts] = useState({});
  const [otherDeliveriesConfirmed, setOtherDeliveriesConfirmed] =
    useState(false);
  const [deliveryReviewLoading, setDeliveryReviewLoading] = useState(false);
  const [deliveryReviewError, setDeliveryReviewError] = useState("");

  const [previousDateDetails] = useState(getPreviousDateDetails);

  const uid = user?.uid || null;

  const personName =
    typeof user === "string"
      ? user
      : user?.displayName || user?.name || user?.email || "Unknown";

  const [role, setRole] = useState(() =>
    (user?.role || "staff").toString().toLowerCase(),
  );

  const isManager =
    role === "manager" ||
    role === "admin" ||
    ["chris", "chloe"].includes(
      (user?.displayName || user?.name || "").toLowerCase(),
    ) ||
    ["christopher.wright@oaknsmkbbq.com"].includes(
      (user?.email || "").toLowerCase(),
    );

  useEffect(() => {
    let ignore = false;

    async function loadRole() {
      if (user?.role) return;

      if (!uid) {
        if (!ignore) setRole("staff");
        return;
      }

      try {
        const snap = await getDoc(doc(db, "users", uid));
        const data = snap.exists() ? snap.data() : null;
        const r = (data?.role || "staff").toString().toLowerCase();
        if (!ignore) setRole(r);
      } catch {
        if (!ignore) setRole("staff");
      }
    }

    loadRole();
    return () => {
      ignore = true;
    };
  }, [uid, user?.role]);

  // Firestore refs
  const checklistCollectionRef = collection(db, "checklists");
  const templatesCollectionRef = collection(db, "templates");
  const siteTemplatesCollectionRef = collection(db, "siteTemplates");
  const completedCollectionRef = collection(db, "completed");
  const draftsCollectionRef = collection(db, "checklistDrafts");
  const deliveryReconciliationRef = doc(
    db,
    "deliveryReconciliations",
    reconciliationDocumentId(site, previousDateDetails.value),
  );

  const isOpeningChecklist = (selectedChecklist?.title || "")
    .toLowerCase()
    .includes("opening");

  const loadDeliveryReview = async () => {
    if (!site) return;

    setDeliveryReviewLoading(true);
    setDeliveryReviewError("");

    try {
      const [supplierSnapshot, goodsInSnapshot, reconciliationSnapshot] =
        await Promise.all([
          getDocs(
            query(collection(db, "suppliers"), where("site", "==", site)),
          ),
          getDocs(query(collection(db, "goodsIn"), where("site", "==", site))),
          getDoc(deliveryReconciliationRef),
        ]);

      const supplierRows = supplierSnapshot.docs.map((supplierDoc) => ({
        id: supplierDoc.id,
        ...supplierDoc.data(),
      }));
      const deliveryRows = goodsInSnapshot.docs
        .map((deliveryDoc) => ({ id: deliveryDoc.id, ...deliveryDoc.data() }))
        .filter(
          (delivery) => delivery.deliveryDate === previousDateDetails.value,
        );
      const reconciliation = reconciliationSnapshot.exists()
        ? reconciliationSnapshot.data()
        : {};
      const savedExceptions = reconciliation.exceptions || {};

      setDeliverySuppliers(supplierRows);
      setDeliveryRecords(deliveryRows);
      setDeliveryExceptions(savedExceptions);
      setDeliveryExceptionDrafts({
        ...savedExceptions,
        ...restoredDeliveryDrafts.current,
      });
      setOtherDeliveriesConfirmed(
        reconciliation.otherDeliveriesConfirmed === true,
      );
    } catch (error) {
      console.error("Error loading delivery reconciliation:", error);
      setDeliveryReviewError(
        "The previous day's delivery records could not be checked.",
      );
      setDeliverySuppliers([]);
      setDeliveryRecords([]);
      setDeliveryExceptions({});
      setDeliveryExceptionDrafts({});
      setOtherDeliveriesConfirmed(false);
    } finally {
      setDeliveryReviewLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpeningChecklist) return;
    loadDeliveryReview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site, selectedChecklist?.id, isOpeningChecklist]);

  const updateDeliveryExceptionDraft = (supplierId, field, value) => {
    restoredDeliveryDrafts.current = {
      ...restoredDeliveryDrafts.current,
      [supplierId]: {
        ...(deliveryExceptionDrafts[supplierId] || {}),
        [field]: value,
      },
    };
    setRunDirty(true);
    setRunError("");
    setDeliveryExceptionDrafts((prev) => ({
      ...prev,
      [supplierId]: {
        ...prev[supplierId],
        [field]: value,
      },
    }));
  };

  const saveDeliveryException = async (supplierRow) => {
    if (deliveryInFlight.current || busy) return;
    const draft = deliveryExceptionDrafts[supplierRow.id] || {};
    const status = (draft.status || "").trim();
    const reason = (draft.reason || "").trim();

    if (!status || !reason) {
      alert("Choose an outcome and enter a reason for this missing delivery.");
      return;
    }

    const savedException = {
      supplierId: supplierRow.id,
      supplierName: supplierRow.name || "Unknown supplier",
      status,
      reason,
      recordedBy: personName,
      recordedByUid: uid,
      recordedAt: Timestamp.now(),
    };
    const nextExceptions = {
      ...deliveryExceptions,
      [supplierRow.id]: savedException,
    };

    deliveryInFlight.current = true;
    setBusy(true);
    try {
      await setDoc(
        deliveryReconciliationRef,
        {
          site,
          deliveryDate: previousDateDetails.value,
          exceptions: { [supplierRow.id]: savedException },
          status: "in-progress",
          updatedAt: Timestamp.now(),
        },
        { merge: true },
      );
      restoredDeliveryDrafts.current = {
        ...restoredDeliveryDrafts.current,
        [supplierRow.id]: savedException,
      };
      setDeliveryExceptions(nextExceptions);
      setDeliveryExceptionDrafts((prev) => ({
        ...prev,
        [supplierRow.id]: savedException,
      }));
    } catch (error) {
      console.error("Error saving delivery exception:", error);
      setRunError(
        "This delivery exception could not be saved. Please try again.",
      );
    } finally {
      deliveryInFlight.current = false;
      setBusy(false);
    }
  };

  const confirmNoOtherDeliveries = async () => {
    if (deliveryInFlight.current || busy) return;
    deliveryInFlight.current = true;
    setBusy(true);
    try {
      await setDoc(
        deliveryReconciliationRef,
        {
          site,
          deliveryDate: previousDateDetails.value,
          otherDeliveriesConfirmed: true,
          otherDeliveriesConfirmedBy: personName,
          otherDeliveriesConfirmedByUid: uid,
          otherDeliveriesConfirmedAt: Timestamp.now(),
          status: "in-progress",
          updatedAt: Timestamp.now(),
        },
        { merge: true },
      );
      setOtherDeliveriesConfirmed(true);
    } catch (error) {
      console.error("Error confirming other deliveries:", error);
      setRunError(
        "The additional-delivery confirmation could not be saved. Please try again.",
      );
    } finally {
      deliveryInFlight.current = false;
      setBusy(false);
    }
  };

  const openGoodsInForDelivery = async (
    supplierName = "",
    isAdditional = false,
  ) => {
    if (!onOpenGoodsIn) {
      alert("Goods In could not be opened from this checklist.");
      return;
    }

    if (isAdditional && otherDeliveriesConfirmed) {
      try {
        await setDoc(
          deliveryReconciliationRef,
          {
            otherDeliveriesConfirmed: false,
            status: "in-progress",
            updatedAt: Timestamp.now(),
          },
          { merge: true },
        );
        setOtherDeliveriesConfirmed(false);
      } catch (error) {
        console.error("Error reopening delivery reconciliation:", error);
        alert("Could not reopen the delivery confirmation.");
        return;
      }
    }

    const draftSaved = await saveDraft(false);
    if (!draftSaved) return;

    onOpenGoodsIn({
      supplier: supplierName,
      deliveryDate: previousDateDetails.value,
    });
  };

  // ---------- Build effective checklists from templates ----------
  const buildChecklistsFromTemplates = (siteTemplateRows, templatesRows) => {
    const tplMap = new Map(templatesRows.map((t) => [t.id, t]));
    const enabledLinks = siteTemplateRows.filter((st) => st.enabled !== false);

    return enabledLinks
      .map((st) => {
        const tpl = tplMap.get(st.templateId);
        if (!tpl) return null;

        const overrideTitle = st.overrides?.title;
        const qOverrides = st.overrides?.questions || {};

        const questions = (tpl.questions || []).map((q) => {
          const base = withQuestionDefaults(q);
          const o = qOverrides[base.id];
          return {
            ...base,
            enabled: o?.enabled ?? base.enabled ?? true,
          };
        });

        return {
          id: tpl.id,
          site,
          title: overrideTitle || tpl.title,
          frequency: tpl.frequency || "Ad hoc",
          questions,
          _source: "template",
          _templateId: tpl.id,
        };
      })
      .filter(Boolean);
  };

  const refreshDrafts = async () => {
    try {
      const qDrafts = query(
        draftsCollectionRef,
        where("site", "==", site),
        where("person", "==", personName),
      );
      const snap = await getDocs(qDrafts);
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => {
        const ta = a.updatedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
        const tb = b.updatedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setDrafts(list);
      const m = {};
      list.forEach((d) => {
        if (d.checklistId && !m[d.checklistId]) m[d.checklistId] = d;
      });
      setDraftMap(m);
    } catch (e) {
      console.warn("Error refreshing drafts:", e?.message);
      setDataError(
        "Saved drafts could not be loaded. Check your connection before starting another checklist.",
      );
    }
  };

  const loadDefinitions = async () => {
    setDefinitionsBuilt(false);
    const [linksResult, templatesResult, legacyResult] =
      await Promise.allSettled([
        getDocs(query(siteTemplatesCollectionRef, where("site", "==", site))),
        getDocs(templatesCollectionRef),
        getDocs(query(checklistCollectionRef, where("site", "==", site))),
      ]);
    if (linksResult.status !== "fulfilled") throw linksResult.reason;
    const links = linksResult.value.docs.map((row) => ({
      id: row.id,
      ...row.data(),
    }));
    if (links.length && templatesResult.status !== "fulfilled")
      throw templatesResult.reason;
    if (!links.length && legacyResult.status !== "fulfilled")
      throw legacyResult.reason;
    const templateRows =
      templatesResult.status === "fulfilled"
        ? templatesResult.value.docs.map((row) => ({
            id: row.id,
            ...row.data(),
          }))
        : [];
    const legacyRows =
      legacyResult.status === "fulfilled"
        ? legacyResult.value.docs.map((row) => ({ id: row.id, ...row.data() }))
        : [];
    legacyRows.sort((a, b) => recordTime(b) - recordTime(a));
    setTemplateReadAvailable(templatesResult.status === "fulfilled");
    setDefinitionWarning(
      templatesResult.status !== "fulfilled"
        ? "Template management could not load. The venue’s existing legacy checklists are available."
        : "",
    );
    setTemplates(templateRows);
    setSiteTemplates(links);
    setLegacyChecklists(legacyRows);
  };
  useEffect(() => {
    setChecklists(
      siteTemplates.length
        ? buildChecklistsFromTemplates(siteTemplates, templates)
        : legacyChecklists,
    );
    setDefinitionsBuilt(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteTemplates, templates, legacyChecklists, site]);
  useEffect(() => {
    if (!site) return;
    let cancelled = false;
    setDataLoading(true);
    setDataError("");
    autoOpened.current = false;
    const fetchData = async () => {
      try {
        await loadDefinitions();
        const snapshot = await getDocs(
          query(completedCollectionRef, where("site", "==", site)),
        );
        if (!cancelled)
          setCompleted(
            snapshot.docs
              .map((row) => ({ id: row.id, ...row.data() }))
              .sort((a, b) => recordTime(b) - recordTime(a)),
          );
        await refreshDrafts();
      } catch (error) {
        console.error("Error loading checklist workspace:", error);
        if (!cancelled)
          setDataError(
            "Some checklist records could not be loaded. Check your connection and reopen Checklists before continuing.",
          );
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    };
    resetView();
    fetchData();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site]);

  const siteChecklists = preOpeningMode
    ? checklists.filter((checklist) =>
        (checklist.title || "").toLowerCase().includes("opening"),
      )
    : checklists;
  const siteCompleted = completed;

  const expectedDeliverySuppliers = deliverySuppliers.filter((supplierRow) =>
    (Array.isArray(supplierRow.deliveryDays)
      ? supplierRow.deliveryDays.map(Number)
      : []
    ).includes(previousDateDetails.dayOfWeek),
  );

  const recordedSupplierNames = new Set(
    deliveryRecords.map((delivery) => normaliseSupplierName(delivery.supplier)),
  );

  const isSupplierDeliveryRecorded = (supplierRow) =>
    recordedSupplierNames.has(normaliseSupplierName(supplierRow.name));

  const unresolvedExpectedSuppliers = expectedDeliverySuppliers.filter(
    (supplierRow) => {
      if (isSupplierDeliveryRecorded(supplierRow)) return false;
      const exception = deliveryExceptions[supplierRow.id];
      const draft = deliveryExceptionDrafts[supplierRow.id] || {};
      return (
        !exception?.status ||
        !exception?.reason ||
        (draft.status || "") !== (exception.status || "") ||
        (draft.reason || "").trim() !== (exception.reason || "").trim()
      );
    },
  );

  const deliveryReconciliationComplete =
    isOpeningChecklist &&
    !deliveryReviewLoading &&
    !deliveryReviewError &&
    unresolvedExpectedSuppliers.length === 0 &&
    otherDeliveriesConfirmed;

  const buildDeliveryReconciliationSnapshot = (completedAt) => ({
    deliveryDate: previousDateDetails.value,
    deliveryDateLabel: previousDateDetails.label,
    status: "complete",
    recordedDeliveries: deliveryRecords.map((delivery) => ({
      id: delivery.id || "",
      supplier: delivery.supplier || "Unknown supplier",
      lineCount: Number(delivery.lineCount) || 0,
    })),
    expectedSuppliers: expectedDeliverySuppliers.map((supplierRow) => {
      const recorded = isSupplierDeliveryRecorded(supplierRow);
      const exception = deliveryExceptions[supplierRow.id] || {};

      return {
        id: supplierRow.id || "",
        name: supplierRow.name || "Unknown supplier",
        outcome: recorded ? "recorded" : exception.status || "not-recorded",
        reason: recorded ? "" : exception.reason || "",
        recordedBy: recorded ? "" : exception.recordedBy || "",
        recordedAt: recorded ? null : exception.recordedAt || null,
      };
    }),
    otherDeliveriesConfirmed: true,
    otherDeliveriesConfirmedBy: personName,
    otherDeliveriesConfirmedByUid: uid,
    otherDeliveriesConfirmedAt: completedAt,
    completedBy: personName,
    completedByUid: uid,
    completedAt,
  });

  const questionPages = Math.ceil(runQuestions.length / QUESTIONS_PER_PAGE);
  const deliveryStep = isOpeningChecklist ? questionPages : -1;
  const reviewStep = questionPages + (isOpeningChecklist ? 1 : 0);
  const currentStep = Math.min(runStep, reviewStep);
  const runProgress = questionProgress(runQuestions);
  const workflowSteps = [
    ...Array.from({ length: questionPages }, (_, index) => ({
      key: `questions-${index}`,
      label: `Checks ${index * QUESTIONS_PER_PAGE + 1}–${Math.min((index + 1) * QUESTIONS_PER_PAGE, runQuestions.length)}`,
    })),
    ...(isOpeningChecklist
      ? [{ key: "deliveries", label: "Previous day’s deliveries" }]
      : []),
    { key: "review", label: "Review & record" },
  ];
  const outstandingActions = (questions) =>
    questions.reduce((total, raw) => {
      const item = withQuestionDefaults(raw);
      const main =
        needsCorrective(item.correctiveOn, item.answer) &&
        !item.correctiveResolved
          ? 1
          : 0;
      const branch =
        item.answer === "Yes" ? "yes" : item.answer === "No" ? "no" : null;
      const followUp =
        branch &&
        item.followUps[branch].enabled &&
        item.followUps[branch].text &&
        needsCorrective(
          item.followUps[branch].correctiveOn,
          item.followUpAnswers[branch].answer,
        ) &&
        !item.followUpAnswers[branch].resolved
          ? 1
          : 0;
      return total + main + followUp;
    }, 0);
  const taskInfo = (checklist) => {
    const latest = siteCompleted
      .filter((record) => recordMatchesChecklist(record, checklist))
      .sort((a, b) => recordTime(b) - recordTime(a))[0];
    const draft = draftMap[checklist.id];
    const draftTime =
      asDate(draft?.updatedAt || draft?.createdAt)?.getTime() || 0;
    const complete =
      latest && inCurrentPeriod(latest, checklist.frequency, new Date(clock));
    if (draft && (!complete || draftTime > recordTime(latest)))
      return {
        status: "draft",
        draft,
        latest,
        progress: questionProgress(draft.questions || []),
        label: "In progress",
      };
    if (complete) return { status: "done", latest, label: "Completed" };
    return { status: "todo", latest, label: "To do" };
  };
  const firstIncompleteStep = (questions) => {
    const index = questions.findIndex((question) => questionError(question));
    return index >= 0
      ? Math.floor(index / QUESTIONS_PER_PAGE)
      : Math.ceil(questions.length / QUESTIONS_PER_PAGE);
  };
  const getStepError = (target) => {
    const questionEnd = Math.min(
      target * QUESTIONS_PER_PAGE,
      runQuestions.length,
    );
    for (let index = 0; index < questionEnd; index += 1) {
      const error = questionError(runQuestions[index]);
      if (error)
        return {
          step: Math.floor(index / QUESTIONS_PER_PAGE),
          message: `Check ${index + 1}: ${error}`,
        };
    }
    if (
      isOpeningChecklist &&
      target > deliveryStep &&
      !deliveryReconciliationComplete
    )
      return {
        step: deliveryStep,
        message:
          deliveryReviewError ||
          "Account for each expected delivery and confirm that no other deliveries remain outstanding.",
      };
    return null;
  };
  const goToStep = (target) => {
    if (busy) return;
    const next = Math.max(0, Math.min(target, reviewStep));
    if (next > currentStep) {
      const error = getStepError(next);
      if (error) {
        setRunStep(error.step);
        setRunError(error.message);
        return;
      }
    }
    setRunError("");
    setRunStep(next);
  };
  const saveAndExit = async () => {
    if (busy) return;
    if (await saveDraft(false)) {
      setNotice(
        `${selectedChecklist.title} saved as a draft. Select Continue to pick up where you left off.`,
      );
      if (preOpeningMode || returnToHaccp) goBack();
      else resetView();
    }
  };
  const startSiteConfiguration = (template) => {
    const link = siteTemplates.find((row) => row.templateId === template.id);
    if (!link) return;
    setEditingSiteTemplate({ ...template, _siteTemplate: link });
    setEditingId(template.id);
    setEditTitle(link.overrides?.title || template.title || "");
    setEditFrequency(template.frequency || "Ad hoc");
    setEditItems(
      (template.questions || []).map((question) => ({
        ...withQuestionDefaults(question),
        enabled:
          link.overrides?.questions?.[question.id]?.enabled ??
          question.enabled ??
          true,
      })),
    );
    setSelectedChecklist(null);
    setAdding(false);
    setViewingCompleted(null);
  };
  const renderTask = (checklist) => {
    const info = taskInfo(checklist);
    const frequency = checklist.frequency || "Ad hoc";
    const activeCount = (checklist.questions || []).filter(
      (question) => question.enabled !== false,
    ).length;
    return (
      <article className="sc-task" key={checklist.id}>
        <span className="sc-task-icon" aria-hidden="true">
          {info.status === "done" ? (
            <FiCheck />
          ) : info.status === "draft" ? (
            <FiClock />
          ) : (
            <FiClipboard />
          )}
        </span>
        <div>
          <div className="sc-task-title">
            <h3>{checklist.title}</h3>
            <span
              className={`sc-tag ${info.status === "done" ? "sc-tag--done" : info.status === "draft" ? "sc-tag--draft" : ""}`}
            >
              {info.label}
            </span>
          </div>
          <p className="sc-muted">
            {info.status === "done"
              ? `${info.latest.person || info.latest.completedBy || "Staff"} · ${formatTimestamp(info.latest.completedAt || info.latest.createdAt)}`
              : info.status === "draft"
                ? `${info.progress.ready} of ${info.progress.total} checks complete · Saved ${formatTimestamp(info.draft.updatedAt || info.draft.createdAt)}`
                : `${activeCount} checks · ${frequency}`}
          </p>
          {info.status === "draft" && (
            <div className="sc-task-progress">
              <div
                className="sc-track"
                role="progressbar"
                aria-label={`${checklist.title} progress`}
                aria-valuemin={0}
                aria-valuemax={Math.max(1, info.progress.total)}
                aria-valuenow={info.progress.ready}
              >
                <span
                  style={{
                    width: `${info.progress.total ? (info.progress.ready / info.progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}
          {info.status === "done" &&
            savedOutstandingActions(info.latest) > 0 && (
              <p className="sc-muted" style={{ marginTop: 8 }}>
                {savedOutstandingActions(info.latest)} action(s) need follow-up
                in the saved record.
              </p>
            )}
          {(checklist.title || "").toLowerCase().includes("opening") &&
            info.status !== "done" && (
              <p className="sc-muted" style={{ marginTop: 8 }}>
                Includes the previous day’s delivery reconciliation.
              </p>
            )}
        </div>
        <Button
          kind={info.status === "done" ? "neutral" : "primary"}
          disabled={busy}
          onClick={() =>
            info.status === "done"
              ? viewCompleted(info.latest)
              : info.status === "draft"
                ? resumeDraft(info.draft)
                : openChecklist(checklist)
          }
        >
          {info.status === "done"
            ? "View record"
            : info.status === "draft"
              ? "Continue"
              : "Start checks"}
          <FiArrowRight />
        </Button>
      </article>
    );
  };
  const renderChecklistWorkspace = () => {
    const definitions = siteChecklists.filter((checklist) =>
      listView === "periodic"
        ? ["weekly", "monthly"].includes(
            String(checklist.frequency || "").toLowerCase(),
          )
        : !["weekly", "monthly"].includes(
            String(checklist.frequency || "").toLowerCase(),
          ),
    );
    const sorted = [...definitions].sort((a, b) => {
      const rank = { draft: 0, todo: 1, done: 2 };
      return rank[taskInfo(a).status] - rank[taskInfo(b).status];
    });
    const history = [...siteCompleted]
      .sort((a, b) => recordTime(b) - recordTime(a))
      .filter(
        (record) =>
          !historySearch.trim() ||
          `${record.title || ""} ${record.person || record.completedBy || ""}`
            .toLowerCase()
            .includes(historySearch.trim().toLowerCase()),
      );
    const orphanDrafts = drafts.filter(
      (draft) =>
        !siteChecklists.some((checklist) => checklist.id === draft.checklistId),
    );
    return (
      <>
        <div className="sc-tabs" aria-label="Checklist views">
          {[
            ["today", "Today"],
            ["periodic", "Weekly & monthly"],
            ["history", "History"],
          ].map(([key, label]) => (
            <button
              type="button"
              className="sc-tab"
              key={key}
              aria-pressed={listView === key}
              onClick={() => {
                setListView(key);
                setNotice("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {notice && (
          <p className="sc-notice" role="status">
            {notice}
          </p>
        )}
        {listView === "history" ? (
          <>
            <div className="sc-history-filter">
              <label>
                <span
                  className="sc-muted"
                  style={{ display: "block", marginBottom: 7 }}
                >
                  Search completed records
                </span>
                <input
                  type="search"
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Checklist or staff name"
                />
              </label>
              <Button
                onClick={exportAllCompletedToPDF}
                disabled={!siteCompleted.length}
              >
                Export all completed
              </Button>
            </div>
            <div className="sc-list-heading">
              <h2>Completed records</h2>
              <span className="sc-muted">{history.length} records</span>
            </div>
            <div className="sc-task-list">
              {history.length ? (
                history.map((record) => (
                  <article className="sc-task" key={record.id}>
                    <span className="sc-task-icon" aria-hidden="true">
                      <FiCheck />
                    </span>
                    <div>
                      <div className="sc-task-title">
                        <h3>{record.title || "Checklist"}</h3>
                        <span className="sc-tag sc-tag--done">Recorded</span>
                      </div>
                      <p className="sc-muted">
                        {record.person || record.completedBy || "Staff"} ·{" "}
                        {formatTimestamp(
                          record.completedAt || record.createdAt,
                        )}
                      </p>
                      {record.deliveryReconciliationDate && (
                        <p className="sc-muted" style={{ marginTop: 6 }}>
                          Deliveries reviewed for{" "}
                          {formatDeliveryDate(
                            record.deliveryReconciliationDate,
                          )}
                          .
                        </p>
                      )}
                      {savedOutstandingActions(record) > 0 && (
                        <p className="sc-muted" style={{ marginTop: 6 }}>
                          {savedOutstandingActions(record)} action(s) need
                          follow-up.
                        </p>
                      )}
                    </div>
                    <Button onClick={() => viewCompleted(record)}>
                      View record
                      <FiArrowRight />
                    </Button>
                  </article>
                ))
              ) : (
                <div className="sc-empty">
                  No completed records match this view.
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="sc-list-heading">
              <h2>
                {listView === "periodic"
                  ? "The wider routine"
                  : "Today’s routine"}
              </h2>
              <span className="sc-muted">
                {
                  definitions.filter(
                    (checklist) => taskInfo(checklist).status === "done",
                  ).length
                }{" "}
                of {definitions.length} complete
              </span>
            </div>
            <div className="sc-task-list">
              {sorted.length ? (
                sorted.map(renderTask)
              ) : (
                <div className="sc-empty">
                  {listView === "periodic"
                    ? "No weekly or monthly checklists are configured for this venue."
                    : "No daily or ad hoc checklists are configured for this venue."}
                  {isManager && (
                    <p style={{ marginBottom: 0 }}>
                      <Button onClick={() => setListView("manage")}>
                        Manage checklists
                      </Button>
                    </p>
                  )}
                </div>
              )}
            </div>
            {listView === "today" && orphanDrafts.length > 0 && (
              <>
                <SectionTitle>Other saved drafts</SectionTitle>
                <div className="sc-task-list">
                  {orphanDrafts.map((draft) => (
                    <article className="sc-task" key={draft.id}>
                      <span className="sc-task-icon" aria-hidden="true">
                        <FiClock />
                      </span>
                      <div>
                        <h3>{draft.title || "Saved draft"}</h3>
                        <p className="sc-muted">
                          Saved{" "}
                          {formatTimestamp(draft.updatedAt || draft.createdAt)}
                        </p>
                      </div>
                      <Button onClick={() => resumeDraft(draft)}>
                        Continue
                        <FiArrowRight />
                      </Button>
                    </article>
                  ))}
                </div>
              </>
            )}
            <p className="sc-note">
              Weekly checks use the existing rolling seven-day window. Monthly
              checks use the current calendar month.
            </p>
          </>
        )}
      </>
    );
  };
  const renderReviewQuestions = (questions) => (
    <Card hoverable={false}>
      {questions.map((raw, index) => {
        const item = withQuestionDefaults(raw);
        const branch =
          item.answer === "Yes" ? "yes" : item.answer === "No" ? "no" : null;
        const followUp = branch ? item.followUps[branch] : null;
        const followUpAnswer = branch ? item.followUpAnswers[branch] : null;
        return (
          <div className="sc-review-item" key={item.id || index}>
            <div className="sc-review-main">
              <strong>
                {index + 1}. {item.text}
              </strong>
              <span
                className={`sc-tag ${item.answer === "No" ? "sc-tag--action" : ""}`}
              >
                {item.answer || "Not answered"}
              </span>
            </div>
            {needsCorrective(item.correctiveOn, item.answer) && (
              <>
                <p className="sc-review-note">
                  Action: {item.corrective || "Not recorded"}
                </p>
                <span
                  className={`sc-tag ${item.correctiveResolved ? "sc-tag--done" : "sc-tag--action"}`}
                  style={{ marginTop: 8 }}
                >
                  {item.correctiveResolved === null
                    ? "Completion status not recorded"
                    : item.correctiveResolved
                      ? "Action complete"
                      : "Follow-up needed"}
                </span>
              </>
            )}
            {followUp?.enabled && followUp.text && (
              <div className="sc-review-follow-up">
                <strong>{followUp.text}</strong> —{" "}
                {followUpAnswer.answer || "Not answered"}
                {needsCorrective(
                  followUp.correctiveOn,
                  followUpAnswer.answer,
                ) && (
                  <>
                    <p className="sc-review-note">
                      Action: {followUpAnswer.corrective || "Not recorded"}
                    </p>
                    <span
                      className={`sc-tag ${followUpAnswer.resolved ? "sc-tag--done" : "sc-tag--action"}`}
                    >
                      {followUpAnswer.resolved === null
                        ? "Completion status not recorded"
                        : followUpAnswer.resolved
                          ? "Action complete"
                          : "Follow-up needed"}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
  const renderRunWorkspace = () => (
    <div>
      <div className="sc-run-top">
        <div>
          <p className="sc-eyebrow">
            {selectedChecklist.frequency || "Ad hoc"} checks
          </p>
          <h1>{selectedChecklist.title}</h1>
          <p className="sc-muted">
            {venueName(site)} · {personName}
          </p>
        </div>
        <div className="sc-run-top-actions">
          <Button onClick={saveAndExit} disabled={busy}>
            <FiSave />
            {busy ? "Saving…" : "Save for later"}
          </Button>
        </div>
      </div>
      {draftReadError && (
        <p className="sc-notice sc-error" role="alert">
          {draftReadError}
        </p>
      )}
      <div className="sc-run-progress">
        <div className="sc-progress-label">
          <span>
            Step {currentStep + 1} of {workflowSteps.length}
          </span>
          <span>
            {runProgress.ready} / {runProgress.total} checks complete
          </span>
        </div>
        <div
          className="sc-track"
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, runProgress.total)}
          aria-valuenow={runProgress.ready}
        >
          <span
            style={{
              width: `${runProgress.total ? (runProgress.ready / runProgress.total) * 100 : 0}%`,
            }}
          />
        </div>
      </div>
      <nav className="sc-stage-tabs" aria-label="Checklist steps">
        {workflowSteps.map((stage, index) => (
          <button
            key={stage.key}
            type="button"
            disabled={busy}
            aria-current={index === currentStep ? "step" : undefined}
            onClick={() => goToStep(index)}
          >
            {index + 1}. {stage.label}
          </button>
        ))}
      </nav>
      {runError && (
        <p className="sc-notice sc-error" role="alert">
          {runError}
        </p>
      )}
      {currentStep < questionPages ? (
        <>
          <h2 className="sc-stage-title">{workflowSteps[currentStep].label}</h2>
          <p className="sc-muted">
            Complete each answer and any required follow-up or corrective
            action.
          </p>
          {renderChecklistItemsRun(
            true,
            currentStep * QUESTIONS_PER_PAGE,
            (currentStep + 1) * QUESTIONS_PER_PAGE,
          )}
        </>
      ) : currentStep === deliveryStep ? (
        renderDeliveryReconciliation()
      ) : (
        <>
          <h2 className="sc-stage-title">Review before recording</h2>
          <p className="sc-muted" style={{ marginBottom: 17 }}>
            Check the answers and any actions below. Recording a checklist keeps
            outstanding actions visible.
          </p>
          {outstandingActions(runQuestions) > 0 && (
            <p className="sc-notice sc-warning">
              {outstandingActions(runQuestions)} action(s) still need follow-up.
            </p>
          )}
          {renderReviewQuestions(runQuestions)}
          {isOpeningChecklist && (
            <div style={{ marginTop: 18 }}>
              <div
                className={`sc-notice ${deliveryReconciliationComplete ? "" : "sc-warning"}`}
              >
                {deliveryReconciliationComplete
                  ? "Previous day’s deliveries are accounted for."
                  : "Delivery reconciliation is incomplete."}
                <Button
                  style={{ marginLeft: 12 }}
                  onClick={() => goToStep(deliveryStep)}
                >
                  Review deliveries
                </Button>
              </div>
              {deliveryReconciliationComplete &&
                renderCompletedDeliveryReconciliation(
                  buildDeliveryReconciliationSnapshot(null),
                )}
            </div>
          )}
        </>
      )}
      <div className="sc-run-footer">
        <Button
          onClick={() => goToStep(currentStep - 1)}
          disabled={busy || currentStep === 0}
        >
          <FiArrowLeft />
          Previous
        </Button>
        <span className="sc-muted">
          {runDirty
            ? "Unsaved changes · use Save for later to leave."
            : draftId
              ? "Draft loaded. Save any changes before leaving."
              : "Save for later keeps your place."}
        </span>
        {currentStep === reviewStep ? (
          <Button
            kind="primary"
            onClick={saveAnswers}
            disabled={busy || Boolean(draftReadError)}
          >
            {busy ? "Recording…" : "Record checklist"}
            <FiCheck />
          </Button>
        ) : (
          <Button
            kind="primary"
            onClick={() => goToStep(currentStep + 1)}
            disabled={busy}
          >
            {currentStep + 1 === reviewStep ? "Review checklist" : "Next step"}
            <FiArrowRight />
          </Button>
        )}
      </div>
      <div className="sc-heading-actions" style={{ marginTop: 16 }}>
        <Button onClick={saveAndExit} disabled={busy}>
          {returnToHaccp ? "Save and return to HACCP" : "Save and return"}
        </Button>
        {draftId && (
          <Button kind="danger" onClick={discardDraft} disabled={busy}>
            Discard draft
          </Button>
        )}
      </div>
    </div>
  );

  // ---------- Focus helpers ----------
  useEffect(() => {
    if (adding && titleSet) {
      requestAnimationFrame(() => newItemRef.current?.focus());
    }
  }, [adding, titleSet]);

  useEffect(() => {
    if (editingId) {
      requestAnimationFrame(() => editNewItemRef.current?.focus());
    }
  }, [editingId]);

  // ---------- Authoring ----------
  const newQuestion = (text = "") =>
    withQuestionDefaults({
      id: makeId(),
      text,
      enabled: true,
      answer: null,
      corrective: "",
      correctiveOn: "no",
      followUps: {
        yes: { enabled: false, text: "", correctiveOn: "no" },
        no: { enabled: false, text: "", correctiveOn: "no" },
      },
      followUpAnswers: {
        yes: { answer: null, corrective: "" },
        no: { answer: null, corrective: "" },
      },
    });

  const addItemAuthor = () => {
    if (!newItem.trim()) return;
    setAuthorQuestions((prev) => [...prev, newQuestion(newItem.trim())]);
    setNewItem("");
    requestAnimationFrame(() => newItemRef.current?.focus());
  };

  const updateItemAuthor = (index, updater) => {
    const updated = [...authorQuestions];
    const current = withQuestionDefaults(updated[index]);
    updated[index] = typeof updater === "function" ? updater(current) : updater;
    setAuthorQuestions(updated);
  };

  const removeItemAuthor = (index) => {
    const updated = [...authorQuestions];
    updated.splice(index, 1);
    setAuthorQuestions(updated);
  };

  const saveChecklist = async () => {
    if (!checklistTitle.trim() || authorQuestions.length === 0) {
      alert("Checklist must have a title and at least one question");
      return;
    }

    const record = {
      site,
      title: checklistTitle.trim(),
      frequency: newFrequency || "Ad hoc",
      questions: authorQuestions.map(withQuestionDefaults),
      createdAt: Timestamp.now(),
      person: personName,
    };

    try {
      const docRef = await addDoc(
        createTarget === "templates"
          ? templatesCollectionRef
          : checklistCollectionRef,
        record,
      );

      if (createTarget === "templates") {
        setTemplates((prev) => [{ id: docRef.id, ...record }, ...prev]);
      } else {
        setLegacyChecklists((prev) => [{ id: docRef.id, ...record }, ...prev]);
      }

      setChecklistTitle("");
      setNewFrequency("Daily");
      setAuthorQuestions([]);
      setTitleSet(false);
      setAdding(false);
    } catch (error) {
      console.error("Error adding checklist:", error);
    }
  };

  // ---------- Editing ----------
  const startEditChecklist = (cl) => {
    setLastRecorded(null);
    setListView("manage");
    setEditingSiteTemplate(null);
    setEditingId(cl.id);
    setEditingSource(cl._source === "template" ? "templates" : "checklists");
    setEditTitle(cl.title || "");
    setEditFrequency(cl.frequency || "Ad hoc");
    setEditItems(
      (Array.isArray(cl.questions) ? cl.questions : []).map(
        withQuestionDefaults,
      ),
    );
    setAdding(false);
    setTitleSet(false);
    setSelectedChecklist(null);
    setViewingCompleted(null);
    setDraftId(null);
  };

  const addEditItem = () => {
    if (!editNewItem.trim()) return;
    setEditItems((prev) => [...prev, newQuestion(editNewItem.trim())]);
    setEditNewItem("");
    requestAnimationFrame(() => editNewItemRef.current?.focus());
  };

  const updateEditItem = (index, updater) => {
    const updated = [...editItems];
    const current = withQuestionDefaults(updated[index]);
    updated[index] = typeof updater === "function" ? updater(current) : updater;
    setEditItems(updated);
  };

  const removeEditItem = (index) => {
    const updated = [...editItems];
    updated.splice(index, 1);
    setEditItems(updated);
  };

  const saveEditChecklist = async () => {
    if (!editingId && !editingSiteTemplate) return;

    if (editingSiteTemplate) {
      try {
        const overrides = {
          ...(editingSiteTemplate._siteTemplate.overrides || {}),
          questions: {
            ...(editingSiteTemplate._siteTemplate.overrides?.questions || {}),
          },
        };

        editItems.forEach((q) => {
          overrides.questions[q.id] = {
            ...(overrides.questions[q.id] || {}),
            enabled: q.enabled !== false,
          };
        });

        await updateDoc(
          doc(db, "siteTemplates", editingSiteTemplate._siteTemplate.id),
          { overrides },
        );

        setSiteTemplates((rows) =>
          rows.map((row) =>
            row.id === editingSiteTemplate._siteTemplate.id
              ? { ...row, overrides }
              : row,
          ),
        );
        setEditingSiteTemplate(null);
        setEditingId(null);
        return;
      } catch (err) {
        console.error("Error saving site overrides:", err);
        alert("Could not save site overrides.");
        return;
      }
    }

    if (!editTitle.trim() || editItems.length === 0) {
      alert("Checklist must have a title and at least one question");
      return;
    }

    try {
      await updateDoc(
        doc(
          db,
          editingSource === "templates" ? "templates" : "checklists",
          editingId,
        ),
        {
          title: editTitle.trim(),
          frequency: editFrequency || "Ad hoc",
          questions: editItems.map(withQuestionDefaults),
          updatedAt: Timestamp.now(),
          updatedBy: personName,
        },
      );

      const updateRows = (prev) =>
        prev.map((c) =>
          c.id === editingId
            ? {
                ...c,
                title: editTitle.trim(),
                frequency: editFrequency || "Ad hoc",
                questions: editItems.map(withQuestionDefaults),
              }
            : c,
        );
      if (editingSource === "templates") setTemplates(updateRows);
      else setLegacyChecklists(updateRows);
      setEditingId(null);
      setEditTitle("");
      setEditFrequency("Ad hoc");
      setEditItems([]);
      setEditNewItem("");
    } catch (err) {
      console.error("Error saving checklist/template edits:", err);
      alert("Could not save changes.");
    }
  };

  const cancelEdit = () => {
    setEditingSiteTemplate(null);
    setEditingId(null);
    setEditTitle("");
    setEditFrequency("Ad hoc");
    setEditItems([]);
    setEditNewItem("");
  };

  // ---------- Site template helpers ----------
  const isTemplateEnabledForSite = (templateId) =>
    siteTemplates.some(
      (st) => st.templateId === templateId && st.enabled !== false,
    );

  const addTemplateToSite = async (templateId) => {
    try {
      await addDoc(siteTemplatesCollectionRef, {
        site,
        templateId,
        enabled: true,
        createdAt: Timestamp.now(),
        createdBy: personName,
      });

      const snap = await getDocs(
        query(siteTemplatesCollectionRef, where("site", "==", site)),
      );
      setSiteTemplates(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      await loadDefinitions();
    } catch (e) {
      console.error("Error adding template to site:", e);
      setDataError(
        "The template assignment could not be refreshed. Reopen Checklists before continuing.",
      );
    }
  };

  const removeTemplateFromSite = async (templateId) => {
    try {
      const match = siteTemplates.find((st) => st.templateId === templateId);
      if (!match) return;

      await deleteDoc(doc(db, "siteTemplates", match.id));

      setSiteTemplates((prev) =>
        prev.filter((st) => st.templateId !== templateId),
      );
      await loadDefinitions();
    } catch (e) {
      console.error("Error removing template from site:", e);
      setDataError(
        "The template assignment could not be refreshed. Reopen Checklists before continuing.",
      );
    }
  };

  // ---------- Draft helpers ----------
  const refreshDraftsForPerson = async () => {
    await refreshDrafts();
  };

  const loadLatestDraft = async (cl) => {
    setDraftReadError("");
    try {
      const snapshot = await getDocs(
        query(
          draftsCollectionRef,
          where("site", "==", site),
          where("checklistId", "==", cl.id),
          where("person", "==", personName),
        ),
      );
      const rows = snapshot.docs
        .map((row) => ({ id: row.id, ...row.data() }))
        .sort(
          (a, b) =>
            (asDate(b.updatedAt || b.createdAt)?.getTime() || 0) -
            (asDate(a.updatedAt || a.createdAt)?.getTime() || 0),
        );
      if (rows.length && Array.isArray(rows[0].questions)) {
        const draft = rows[0];
        restoredDeliveryDrafts.current = draft.deliveryExceptionDrafts || {};
        setDeliveryExceptionDrafts((previous) => ({
          ...previous,
          ...restoredDeliveryDrafts.current,
        }));
        const questions = draft.questions
          .filter((question) => question.enabled !== false)
          .map(withQuestionDefaults);
        setRunQuestions(questions);
        setDraftId(draft.id);
        setRunStep(
          Number.isInteger(draft.workflowStep)
            ? Math.max(0, draft.workflowStep)
            : firstIncompleteStep(questions),
        );
      } else setDraftId(null);
      return true;
    } catch (error) {
      console.error("Could not load checklist draft:", error);
      setDraftReadError(
        "Your saved draft could not be checked. Reopen this checklist when the connection is available; recording is disabled to protect the existing draft.",
      );
      return false;
    }
  };
  const saveDraft = (showConfirmation = true) => {
    if (!selectedChecklist || draftReadError) return Promise.resolve(false);
    if (draftSavePromise.current) return draftSavePromise.current;
    const save = async () => {
      setBusy(true);
      const base = {
        site,
        checklistId: selectedChecklist.id,
        title: selectedChecklist.title,
        person: personName,
        questions: runQuestions.map(withQuestionDefaults),
        frequency: selectedChecklist.frequency || "Ad hoc",
        source:
          selectedChecklist._source === "template" ? "template" : "checklist",
        status: "draft",
        workflowStep: currentStep,
        deliveryExceptionDrafts,
      };
      try {
        if (draftId)
          await updateDoc(doc(db, "checklistDrafts", draftId), {
            ...base,
            updatedAt: Timestamp.now(),
          });
        else {
          const ref = await addDoc(draftsCollectionRef, {
            ...base,
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now(),
          });
          setDraftId(ref.id);
        }
        setRunDirty(false);
        await refreshDraftsForPerson();
        if (showConfirmation) setNotice("Draft saved.");
        return true;
      } catch (error) {
        console.error("Error saving draft:", error);
        setRunError(
          "Your draft could not be saved. Keep this screen open and try again.",
        );
        return false;
      } finally {
        setBusy(false);
      }
    };
    const pending = save();
    draftSavePromise.current = pending;
    pending.finally(() => {
      if (draftSavePromise.current === pending) draftSavePromise.current = null;
    });
    return pending;
  };

  const discardDraft = async () => {
    if (busy || !window.confirm("Discard this draft and its answers?")) return;
    setBusy(true);
    try {
      if (draftId) await deleteDoc(doc(db, "checklistDrafts", draftId));
      await refreshDraftsForPerson();
      setRunDirty(false);
      if (preOpeningMode) goBack();
      else resetView();
    } catch (error) {
      console.error("Error discarding draft:", error);
      setRunError("The draft could not be discarded. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  // ---------- Running ----------
  const openChecklist = async (cl) => {
    restoredDeliveryDrafts.current = {};
    if (busy) return;
    setBusy(true);
    setRunStep(0);
    setRunError("");
    setRunDirty(false);
    setNotice("");
    setLastRecorded(null);
    const freshQuestions = (cl.questions || [])
      .filter((q) => q.enabled !== false)
      .map((q) =>
        withQuestionDefaults({
          ...q,
          answer: null,
          corrective: "",
          correctiveResolved: false,
          followUpAnswers: {
            yes: { answer: null, corrective: "" },
            no: { answer: null, corrective: "" },
          },
        }),
      );

    setSelectedChecklist(cl);
    setRunQuestions(freshQuestions);
    setAdding(false);
    setTitleSet(false);
    setEditingId(null);
    setViewingCompleted(null);
    setDraftId(null);

    await loadLatestDraft(cl);
    setBusy(false);
  };

  useEffect(() => {
    if(!initialChecklistId || preOpeningMode || dataLoading || !definitionsBuilt || dataError || selectedChecklist || initialChecklistOpened.current===`${site}:${initialChecklistSource}:${initialChecklistId}`)return;
    const checklist=checklists.find(c=>c.id===initialChecklistId&&(c._source==="template"?"template":"checklist")===(initialChecklistSource || "checklist"));
    initialChecklistOpened.current=`${site}:${initialChecklistSource}:${initialChecklistId}`;
    if(checklist)openChecklist(checklist);
    else setNotice("The linked checklist is no longer enabled at this venue. Ask a manager to review the evidence connection.");
    onInitialChecklistOpened?.();
    // The ref consumes the navigation request once; openChecklist is an event handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[initialChecklistId,initialChecklistSource,site,checklists,preOpeningMode,dataLoading,definitionsBuilt,dataError,selectedChecklist,onInitialChecklistOpened]);

  useEffect(() => {
    if (
      !preOpeningMode ||
      selectedChecklist ||
      autoOpened.current ||
      dataLoading ||
      dataError ||
      listView === "manage" ||
      lastRecorded
    )
      return;

    const openingChecklist = checklists.find((checklist) =>
      (checklist.title || "").toLowerCase().includes("opening"),
    );

    if (openingChecklist) {
      autoOpened.current = true;
      openChecklist(openingChecklist);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    preOpeningMode,
    checklists,
    selectedChecklist,
    dataLoading,
    dataError,
    listView,
    lastRecorded,
  ]);

  const resumeDraft = async (draft) => {
    restoredDeliveryDrafts.current = draft.deliveryExceptionDrafts || {};
    setDeliveryExceptionDrafts((previous) => ({
      ...previous,
      ...restoredDeliveryDrafts.current,
    }));
    setRunError("");
    setRunDirty(false);
    setDraftReadError("");
    setNotice("");
    setLastRecorded(null);
    const restored = (draft.questions || [])
      .filter((question) => question.enabled !== false)
      .map(withQuestionDefaults);
    setRunStep(
      Number.isInteger(draft.workflowStep)
        ? Math.max(0, draft.workflowStep)
        : firstIncompleteStep(restored),
    );
    const cl = siteChecklists.find((c) => c.id === draft.checklistId);
    if (cl) {
      setSelectedChecklist(cl);
    } else {
      setSelectedChecklist({
        id: draft.checklistId,
        title: draft.title || "Checklist",
        frequency: draft.frequency || "Ad hoc",
        _source: draft.source === "template" ? "template" : "checklists",
      });
    }
    setRunQuestions(restored);
    setAdding(false);
    setTitleSet(false);
    setEditingId(null);
    setViewingCompleted(null);
    setDraftId(draft.id);
  };

  const handleAnswerChange = (index, value) => {
    setRunDirty(true);
    setRunError("");
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    if (item.answer !== value) item.correctiveResolved = false;
    item.answer = value;

    if (value === "Yes") {
      item.followUpAnswers.no = { answer: null, corrective: "" };
    } else if (value === "No") {
      item.followUpAnswers.yes = { answer: null, corrective: "" };
    } else if (value === "N/A") {
      item.followUpAnswers.yes = { answer: null, corrective: "" };
      item.followUpAnswers.no = { answer: null, corrective: "" };
    }

    if (!needsCorrective(item.correctiveOn, value)) {
      item.corrective = "";
      item.correctiveResolved = false;
    }
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleCorrectiveChange = (index, value) => {
    setRunDirty(true);
    setRunError("");
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    item.corrective = value;
    item.correctiveResolved = false;
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleFollowUpAnswer = (index, branch, value) => {
    setRunDirty(true);
    setRunError("");
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    const fa = {
      ...(item.followUpAnswers?.[branch] ?? { answer: null, corrective: "" }),
    };
    if (fa.answer !== value) fa.resolved = false;
    fa.answer = value;
    if (!needsCorrective(item.followUps[branch].correctiveOn, value)) {
      fa.corrective = "";
    }
    item.followUpAnswers = { ...item.followUpAnswers, [branch]: fa };
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleFollowUpCorrective = (index, branch, value) => {
    setRunDirty(true);
    setRunError("");
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    const fa = {
      ...(item.followUpAnswers?.[branch] ?? { answer: null, corrective: "" }),
    };
    fa.corrective = value;
    fa.resolved = false;
    item.followUpAnswers = { ...item.followUpAnswers, [branch]: fa };
    updated[index] = item;
    setRunQuestions(updated);
  };

  const saveAnswers = async () => {
    if (!selectedChecklist || submitInFlight.current || busy || draftReadError)
      return;
    const invalid = getStepError(reviewStep + 1);
    if (invalid) {
      setRunStep(invalid.step);
      setRunError(invalid.message);
      return;
    }
    if (!runQuestions.length && !isOpeningChecklist) {
      setRunError(
        "This checklist has no enabled questions. Ask a manager to configure it before recording.",
      );
      return;
    }
    submitInFlight.current = true;
    setBusy(true);
    setRunError("");
    try {
      const now = Timestamp.now();
      const deliverySnapshot = isOpeningChecklist
        ? buildDeliveryReconciliationSnapshot(now)
        : null;
      const recordedQuestions = runQuestions.map((raw) => {
        const question = withQuestionDefaults(raw);
        if (
          needsCorrective(question.correctiveOn, question.answer) &&
          question.correctiveResolved !== true
        )
          question.correctiveResolved = false;
        const branch =
          question.answer === "Yes"
            ? "yes"
            : question.answer === "No"
              ? "no"
              : null;
        if (
          branch &&
          question.followUps[branch].enabled &&
          needsCorrective(
            question.followUps[branch].correctiveOn,
            question.followUpAnswers[branch].answer,
          ) &&
          question.followUpAnswers[branch].resolved !== true
        )
          question.followUpAnswers[branch].resolved = false;
        return question;
      });
      const entry = {
        site,
        createdAt: now,
        completedAt: now,
        person: personName,
        title: selectedChecklist.title,
        frequency: selectedChecklist.frequency || "Ad hoc",
        questions: recordedQuestions,
        source:
          selectedChecklist._source === "template" ? "template" : "checklist",
        templateId:
          selectedChecklist._source === "template"
            ? selectedChecklist.id
            : null,
        checklistId:
          selectedChecklist._source === "template"
            ? null
            : selectedChecklist.id,
        outstandingActions: outstandingActions(runQuestions),
        ...(isOpeningChecklist
          ? {
              deliveryReconciliationDate: previousDateDetails.value,
              deliveryReconciliationId: reconciliationDocumentId(
                site,
                previousDateDetails.value,
              ),
              deliveryReconciliation: deliverySnapshot,
            }
          : {}),
      };
      const completedRef = doc(completedCollectionRef);
      // Preserve the original answers and their manager-approved HACCP links together.
      let haccpCaptureWarning="";
      try {
        const controls=await getDocs(query(collection(db,"haccpPoints"),where("site","==",site)));
        const methods=controls.docs.map(d=>({...d.data(),id:d.id}));
        entry.haccpEvidence=captureChecklistEvidence(methods,{...entry,id:completedRef.id},{...selectedChecklist,source:selectedChecklist._source==="template"?"template":"checklist"},now);
        entry.haccpLinkCapture="captured";
      } catch {
        entry.haccpEvidence=null;
        entry.haccpLinkCapture="unavailable";
        haccpCaptureWarning="The checklist was saved, but HACCP link snapshots could not be captured. A manager should check HACCP source permissions.";
      }
      const batch = writeBatch(db);
      batch.set(completedRef, entry);
      if (isOpeningChecklist)
        batch.set(
          deliveryReconciliationRef,
          {
            site,
            deliveryDate: previousDateDetails.value,
            expectedSupplierIds: expectedDeliverySuppliers.map((row) => row.id),
            expectedSupplierNames: expectedDeliverySuppliers.map(
              (row) => row.name || "Unknown supplier",
            ),
            recordedDeliveryIds: deliveryRecords.map((row) => row.id),
            exceptions: deliveryExceptions,
            otherDeliveriesConfirmed: true,
            status: "complete",
            completedChecklistId: completedRef.id,
            completedBy: personName,
            completedByUid: uid,
            completedAt: now,
            updatedAt: now,
          },
          { merge: true },
        );
      if (draftId) batch.delete(doc(db, "checklistDrafts", draftId));
      await batch.commit();
      if(haccpCaptureWarning)setNotice(haccpCaptureWarning);
      const saved = { id: completedRef.id, ...entry };
      setCompleted((rows) => [saved, ...rows]);
      setLastRecorded(saved);
      setRunDirty(false);
      setDraftId(null);
      setSelectedChecklist(null);
      setRunQuestions([]);
      setRunStep(0);
      await refreshDraftsForPerson();
      if (
        !selectedChecklist._source ||
        selectedChecklist._source !== "template"
      )
        updateDoc(doc(db, "checklists", selectedChecklist.id), {
          lastCompletedAt: now,
          lastCompletedBy: personName,
        }).catch((error) =>
          console.warn("Could not update checklist summary:", error),
        );
      if (isOpeningChecklist) onOpeningComplete?.();
    } catch (error) {
      console.error("Error recording checklist:", error);
      setRunError(
        "The checklist could not be recorded. Your answers are still here; please try again.",
      );
    } finally {
      submitInFlight.current = false;
      setBusy(false);
    }
  };

  const deleteChecklist = async (cl) => {
    if (
      !window.confirm(`Delete checklist "${cl.title}"? This cannot be undone.`)
    )
      return;
    try {
      await deleteDoc(doc(db, "checklists", cl.id));
      setLegacyChecklists((prev) => prev.filter((c) => c.id !== cl.id));

      if (draftMap[cl.id]) {
        try {
          await deleteDoc(doc(db, "checklistDrafts", draftMap[cl.id].id));
        } catch {
          /* Checklist deletion can continue if its draft is already absent. */
        }
        const updatedDrafts = drafts.filter((d) => d.checklistId !== cl.id);
        setDrafts(updatedDrafts);
        const m = {};
        updatedDrafts.forEach((d) => (m[d.checklistId] = d));
        setDraftMap(m);
      }
    } catch (error) {
      console.error("Error deleting checklist:", error);
    }
  };

  const deleteCompleted = async (entry) => {
    if (
      !window.confirm(
        `Delete completed checklist "${entry.title}"? This cannot be undone.`,
      )
    )
      return;
    try {
      await deleteDoc(doc(db, "completed", entry.id));
      setCompleted((prev) => prev.filter((c) => c.id !== entry.id));
    } catch (error) {
      console.error("Error deleting completed:", error);
    }
  };

  const viewCompleted = async (c) => {
    setViewingCompleted(c);
    setViewQuestions((c.questions || []).map(withQuestionDefaults));
    setSelectedChecklist(null);
    setDraftId(null);
    setViewingReconciliationError("");

    if (c.deliveryReconciliation || !c.deliveryReconciliationDate) {
      setViewingReconciliationLoading(false);
      return;
    }

    setViewingReconciliationLoading(true);

    try {
      const reconciliationId =
        c.deliveryReconciliationId ||
        reconciliationDocumentId(site, c.deliveryReconciliationDate);
      const [reconciliationSnapshot, goodsInSnapshot] = await Promise.all([
        getDoc(doc(db, "deliveryReconciliations", reconciliationId)),
        getDocs(query(collection(db, "goodsIn"), where("site", "==", site))),
      ]);
      const reconciliation = reconciliationSnapshot.exists()
        ? reconciliationSnapshot.data()
        : {};
      const recordedDeliveryIds = new Set(
        Array.isArray(reconciliation.recordedDeliveryIds)
          ? reconciliation.recordedDeliveryIds
          : [],
      );
      const recordedDeliveries = goodsInSnapshot.docs
        .map((goodsInDoc) => ({ id: goodsInDoc.id, ...goodsInDoc.data() }))
        .filter(
          (delivery) =>
            delivery.deliveryDate === c.deliveryReconciliationDate ||
            recordedDeliveryIds.has(delivery.id),
        )
        .map((delivery) => ({
          id: delivery.id,
          supplier: delivery.supplier || "Unknown supplier",
          lineCount: Number(delivery.lineCount) || 0,
        }));
      const recordedNames = new Set(
        recordedDeliveries.map((delivery) =>
          normaliseSupplierName(delivery.supplier),
        ),
      );
      const expectedSupplierNames = Array.isArray(
        reconciliation.expectedSupplierNames,
      )
        ? reconciliation.expectedSupplierNames
        : [];
      const expectedSupplierIds = Array.isArray(
        reconciliation.expectedSupplierIds,
      )
        ? reconciliation.expectedSupplierIds
        : [];
      const savedExceptions = reconciliation.exceptions || {};

      const expectedSuppliers = expectedSupplierNames.map((name, index) => {
        const supplierId = expectedSupplierIds[index] || "";
        const exception =
          savedExceptions[supplierId] ||
          Object.values(savedExceptions).find(
            (item) =>
              normaliseSupplierName(item?.supplierName) ===
              normaliseSupplierName(name),
          ) ||
          {};
        const recorded = recordedNames.has(normaliseSupplierName(name));

        return {
          id: supplierId,
          name: name || "Unknown supplier",
          outcome: recorded ? "recorded" : exception.status || "not-recorded",
          reason: recorded ? "" : exception.reason || "",
          recordedBy: recorded ? "" : exception.recordedBy || "",
          recordedAt: recorded ? null : exception.recordedAt || null,
        };
      });

      const deliveryReconciliation = {
        deliveryDate: c.deliveryReconciliationDate,
        deliveryDateLabel: formatDeliveryDate(c.deliveryReconciliationDate),
        status: reconciliation.status || "complete",
        recordedDeliveries,
        expectedSuppliers,
        otherDeliveriesConfirmed:
          reconciliation.otherDeliveriesConfirmed === true,
        otherDeliveriesConfirmedBy:
          reconciliation.otherDeliveriesConfirmedBy ||
          reconciliation.completedBy ||
          c.person ||
          "",
        otherDeliveriesConfirmedByUid:
          reconciliation.otherDeliveriesConfirmedByUid ||
          reconciliation.completedByUid ||
          null,
        otherDeliveriesConfirmedAt:
          reconciliation.otherDeliveriesConfirmedAt ||
          reconciliation.completedAt ||
          c.createdAt ||
          null,
        completedBy: reconciliation.completedBy || c.person || "",
        completedByUid: reconciliation.completedByUid || null,
        completedAt: reconciliation.completedAt || c.createdAt || null,
      };

      setViewingCompleted((current) =>
        current?.id === c.id ? { ...current, deliveryReconciliation } : current,
      );
      setCompleted((current) =>
        current.map((entry) =>
          entry.id === c.id ? { ...entry, deliveryReconciliation } : entry,
        ),
      );
    } catch (error) {
      console.error("Error loading completed delivery reconciliation:", error);
      setViewingReconciliationError(
        "The saved delivery reconciliation could not be loaded.",
      );
    } finally {
      setViewingReconciliationLoading(false);
    }
  };

  const resetView = () => {
    setRunStep(0);
    setRunError("");
    setRunDirty(false);
    setDraftReadError("");
    setLastRecorded(null);
    setEditingSiteTemplate(null);
    setAdding(false);
    setTitleSet(false);
    setChecklistTitle("");
    setNewFrequency("Daily");
    setAuthorQuestions([]);
    setRunQuestions([]);
    setViewQuestions([]);
    setNewItem("");
    setSelectedChecklist(null);
    setViewingCompleted(null);
    setViewingReconciliationLoading(false);
    setViewingReconciliationError("");
    setDraftId(null);
    setEditingId(null);
    setEditTitle("");
    setEditFrequency("Ad hoc");
    setEditItems([]);
    setEditNewItem("");
  };

  // ---------- Export ----------
  const writeQuestionBlock = (container, q, idx) => {
    const qEl = document.createElement("p");
    qEl.style.margin = "0 0 8px 0";
    const ans = q.answer || "N/A";
    const corrMain =
      needsCorrective(q.correctiveOn, q.answer) && q.corrective
        ? ` — Corrective: ${q.corrective}`
        : "";
    qEl.innerText = `${idx + 1}. ${q.text} — Answer: ${ans}${corrMain}`;
    container.appendChild(qEl);

    if (
      q.answer === "Yes" &&
      q.followUps?.yes?.enabled &&
      q.followUps.yes.text
    ) {
      const f = q.followUps.yes;
      const fa = q.followUpAnswers?.yes ?? {};
      const sub = document.createElement("p");
      sub.style.margin = "0 0 6px 18px";
      const fCorr =
        needsCorrective(f.correctiveOn, fa.answer) && fa.corrective
          ? ` — Corrective: ${fa.corrective}`
          : "";
      sub.innerText = `↳ ${f.text} — Answer: ${fa.answer || "N/A"}${fCorr}`;
      container.appendChild(sub);
    } else if (
      q.answer === "No" &&
      q.followUps?.no?.enabled &&
      q.followUps.no.text
    ) {
      const f = q.followUps.no;
      const fa = q.followUpAnswers?.no ?? {};
      const sub = document.createElement("p");
      sub.style.margin = "0 0 6px 18px";
      const fCorr =
        needsCorrective(f.correctiveOn, fa.answer) && fa.corrective
          ? ` — Corrective: ${fa.corrective}`
          : "";
      sub.innerText = `↳ ${f.text} — Answer: ${fa.answer || "N/A"}${fCorr}`;
      container.appendChild(sub);
    }
  };

  const writeDeliveryReconciliationBlock = (container, reconciliation) => {
    if (!reconciliation) return;

    const heading = document.createElement("h3");
    heading.innerText = "Delivery reconciliation";
    heading.style.margin = "16px 0 6px 0";
    container.appendChild(heading);

    const dateLine = document.createElement("p");
    dateLine.style.margin = "0 0 8px 0";
    dateLine.innerText = `Delivery date: ${
      reconciliation.deliveryDateLabel ||
      formatDeliveryDate(reconciliation.deliveryDate) ||
      "Not recorded"
    }`;
    container.appendChild(dateLine);

    const recordedDeliveries = Array.isArray(reconciliation.recordedDeliveries)
      ? reconciliation.recordedDeliveries
      : [];
    const recordedHeading = document.createElement("p");
    recordedHeading.style.margin = "0 0 4px 0";
    recordedHeading.style.fontWeight = "700";
    recordedHeading.innerText = "Goods In records:";
    container.appendChild(recordedHeading);

    if (recordedDeliveries.length === 0) {
      const emptyLine = document.createElement("p");
      emptyLine.style.margin = "0 0 6px 16px";
      emptyLine.innerText = "No deliveries recorded.";
      container.appendChild(emptyLine);
    } else {
      recordedDeliveries.forEach((delivery) => {
        const line = document.createElement("p");
        line.style.margin = "0 0 4px 16px";
        line.innerText = `• ${delivery.supplier || "Unknown supplier"} — ${
          Number(delivery.lineCount) || 0
        } line${Number(delivery.lineCount) === 1 ? "" : "s"}`;
        container.appendChild(line);
      });
    }

    const expectedSuppliers = Array.isArray(reconciliation.expectedSuppliers)
      ? reconciliation.expectedSuppliers
      : [];
    if (expectedSuppliers.length > 0) {
      const expectedHeading = document.createElement("p");
      expectedHeading.style.margin = "8px 0 4px 0";
      expectedHeading.style.fontWeight = "700";
      expectedHeading.innerText = "Expected suppliers:";
      container.appendChild(expectedHeading);

      expectedSuppliers.forEach((supplier) => {
        const line = document.createElement("p");
        line.style.margin = "0 0 4px 16px";
        const outcome = (supplier.outcome || "not-recorded").replace(/-/g, " ");
        line.innerText = `• ${supplier.name || "Unknown supplier"} — ${outcome}${
          supplier.reason ? ` (${supplier.reason})` : ""
        }`;
        container.appendChild(line);
      });
    }

    const confirmation = document.createElement("p");
    confirmation.style.margin = "8px 0 16px 0";
    confirmation.innerText = reconciliation.otherDeliveriesConfirmed
      ? `No other deliveries confirmed by ${
          reconciliation.otherDeliveriesConfirmedBy || "Unknown"
        } — ${formatTimestamp(reconciliation.otherDeliveriesConfirmedAt)}`
      : "No-other-deliveries confirmation was not recorded.";
    container.appendChild(confirmation);
  };

  const exportChecklistToPDF = async (
    title,
    questions,
    completedBy = personName,
    ts = Timestamp.now(),
    deliveryReconciliation = null,
  ) => {
    const element = document.createElement("div");
    element.style.padding = "24px";
    element.style.backgroundColor = "#fff";
    element.style.color = "#111827";
    element.style.width = "600px";
    element.style.fontFamily = "Inter, system-ui, -apple-system, Arial";

    const titleEl = document.createElement("h2");
    titleEl.innerText = title;
    titleEl.style.margin = "0 0 8px 0";
    element.appendChild(titleEl);

    const subTitleEl = document.createElement("p");
    subTitleEl.innerText = `Completed by: ${completedBy} — ${formatTimestamp(ts)}`;
    subTitleEl.style.margin = "0 0 16px 0";
    element.appendChild(subTitleEl);

    writeDeliveryReconciliationBlock(element, deliveryReconciliation);

    questions.forEach((q, idx) => {
      writeQuestionBlock(element, withQuestionDefaults(q), idx);
    });

    document.body.appendChild(element);

    const canvas = await html2canvas(element, { scale: 2 });
    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const imgProps = pdf.getImageProperties(imgData);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight);
    pdf.save(`${title}.pdf`);

    document.body.removeChild(element);
  };

  const exportAllCompletedToPDF = async () => {
    if (siteCompleted.length === 0) {
      alert("No completed checklists to export");
      return;
    }

    const element = document.createElement("div");
    element.style.padding = "24px";
    element.style.backgroundColor = "#fff";
    element.style.color = "#111827";
    element.style.width = "600px";
    element.style.fontFamily = "Inter, system-ui, -apple-system, Arial";

    const titleEl = document.createElement("h2");
    titleEl.innerText = `${site} — All Completed Checklists`;
    titleEl.style.margin = "0 0 16px 0";
    element.appendChild(titleEl);

    siteCompleted.forEach((c, cIdx) => {
      const subTitle = document.createElement("h3");
      subTitle.innerText = `${cIdx + 1}. ${c.title} (Completed by ${c.person} at ${formatTimestamp(c.createdAt)})`;
      subTitle.style.margin = "16px 0 8px 0";
      element.appendChild(subTitle);

      writeDeliveryReconciliationBlock(element, c.deliveryReconciliation);

      (c.questions || []).forEach((q, idx) => {
        writeQuestionBlock(element, withQuestionDefaults(q), idx);
      });

      element.appendChild(document.createElement("hr"));
    });

    document.body.appendChild(element);

    const canvas = await html2canvas(element, { scale: 2 });
    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const imgProps = pdf.getImageProperties(imgData);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight);
    pdf.save(`${site}-all-completed-checklists.pdf`);

    document.body.removeChild(element);
  };

  const isSiteOverrideMode = !!editingSiteTemplate;

  // ---------- Render helpers ----------
  const renderFollowUpRun = (item, index, branch, editable) => {
    const cfg = item.followUps?.[branch];
    if (!cfg?.enabled || !cfg.text) return null;
    const answer = item.followUpAnswers[branch];
    return (
      <div className="sc-follow-up">
        <div className="sc-follow-up-head">
          <p>{cfg.text}</p>
          <AnswerButtons
            active={answer.answer}
            disabled={!editable || busy}
            label={`Follow-up: ${cfg.text}`}
            onPick={(value) => handleFollowUpAnswer(index, branch, value)}
          />
        </div>
        {needsCorrective(cfg.correctiveOn, answer.answer) && (
          <div className="sc-corrective">
            <label htmlFor={`follow-up-action-${item.id}-${branch}`}>
              Follow-up corrective action
            </label>
            <textarea
              id={`follow-up-action-${item.id}-${branch}`}
              value={answer.corrective}
              readOnly={!editable}
              onChange={(event) =>
                handleFollowUpCorrective(index, branch, event.target.value)
              }
            />
            <label
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginTop: 10,
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(answer.resolved)}
                disabled={!editable || busy}
                onChange={(event) => {
                  setRunDirty(true);
                  setRunQuestions((questions) =>
                    questions.map((question, rowIndex) =>
                      rowIndex === index
                        ? {
                            ...question,
                            followUpAnswers: {
                              ...question.followUpAnswers,
                              [branch]: {
                                ...question.followUpAnswers[branch],
                                resolved: event.target.checked,
                              },
                            },
                          }
                        : question,
                    ),
                  );
                }}
              />
              Action is complete
            </label>
          </div>
        )}
      </div>
    );
  };
  const renderChecklistItemsRun = (
    editable = true,
    start = 0,
    end = runQuestions.length,
  ) =>
    runQuestions.slice(start, end).map((item, offset) => {
      const index = start + offset;
      const branch =
        item.answer === "Yes" ? "yes" : item.answer === "No" ? "no" : null;
      return (
        <Card key={item.id} hoverable={false} className="sc-question">
          <div className="sc-question-head">
            <div className="sc-question-label">
              <span className="sc-question-number">{index + 1}</span>
              <h3>{item.text}</h3>
            </div>
            <AnswerButtons
              active={item.answer}
              disabled={!editable || busy}
              label={`Check ${index + 1}: ${item.text}`}
              onPick={(value) => handleAnswerChange(index, value)}
            />
          </div>
          {needsCorrective(item.correctiveOn, item.answer) && (
            <div className="sc-corrective">
              <label htmlFor={`corrective-${item.id}`}>
                Corrective action or issue to hand over
              </label>
              <textarea
                id={`corrective-${item.id}`}
                value={item.corrective}
                readOnly={!editable}
                onChange={(event) =>
                  handleCorrectiveChange(index, event.target.value)
                }
                placeholder="Record what happened and what was done or needs doing."
              />
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginTop: 10,
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(item.correctiveResolved)}
                  disabled={!editable || busy}
                  onChange={(event) => {
                    setRunDirty(true);
                    setRunQuestions((questions) =>
                      questions.map((question, rowIndex) =>
                        rowIndex === index
                          ? {
                              ...question,
                              correctiveResolved: event.target.checked,
                            }
                          : question,
                      ),
                    );
                  }}
                />
                Action is complete
              </label>
            </div>
          )}
          {branch && renderFollowUpRun(item, index, branch, editable)}
        </Card>
      );
    });

  const renderDeliveryReconciliation = () => {
    if (!isOpeningChecklist) return null;
    const booked = expectedDeliverySuppliers.filter(
      isSupplierDeliveryRecorded,
    ).length;
    const accountedFor =
      expectedDeliverySuppliers.length - unresolvedExpectedSuppliers.length;
    return (
      <section
        className="sc-deliveries"
        aria-label="Previous day’s delivery reconciliation"
      >
        <div className="sc-delivery-header">
          <div>
            <p className="sc-eyebrow">LINKED TO GOODS IN</p>
            <h2 className="sc-stage-title">Previous day’s deliveries</h2>
            <p className="sc-muted">{previousDateDetails.label}</p>
          </div>
          <Button
            onClick={loadDeliveryReview}
            disabled={busy || deliveryReviewLoading}
          >
            <FiRefreshCw />
            Refresh booking statuses
          </Button>
        </div>
        <p className="sc-muted" style={{ marginBottom: 18 }}>
          Each expected supplier must have a Goods In record or a saved
          non-delivery outcome with a reason.
        </p>
        {deliveryReviewLoading ? (
          <p className="sc-notice" role="status">
            Checking the supplier schedule and Goods In records…
          </p>
        ) : deliveryReviewError ? (
          <p className="sc-notice sc-error" role="alert">
            {deliveryReviewError} Refresh booking statuses to try again. This
            stage cannot be completed until the records load.
          </p>
        ) : (
          <>
            <div className="sc-list-heading">
              <h3 style={{ margin: 0, fontSize: 15 }}>Expected suppliers</h3>
              <span className="sc-muted">
                {accountedFor} / {expectedDeliverySuppliers.length} accounted
                for · {booked} booked in
              </span>
            </div>
            {!expectedDeliverySuppliers.length && (
              <p className="sc-muted">
                No suppliers are scheduled for this date. Check for unscheduled
                deliveries below. Managers can set supplier delivery days in
                Goods In.
              </p>
            )}
            {expectedDeliverySuppliers.map((supplier) => {
              const recorded = isSupplierDeliveryRecorded(supplier);
              const saved = deliveryExceptions[supplier.id];
              const draft = deliveryExceptionDrafts[supplier.id] || {};
              const matchesSaved = Boolean(
                saved?.status &&
                saved?.reason &&
                draft.status === saved.status &&
                String(draft.reason || "").trim() ===
                  String(saved.reason || "").trim(),
              );
              const outcomeNames = {
                "not-delivered": "Supplier did not deliver",
                cancelled: "Delivery was cancelled",
                delayed: "Delivery was delayed",
              };
              return (
                <article
                  className={`sc-delivery-row ${recorded ? "is-recorded" : matchesSaved ? "is-accounted" : "is-missing"}`}
                  key={supplier.id}
                >
                  <div className="sc-delivery-row-head">
                    <h3>{supplier.name || "Unknown supplier"}</h3>
                    <span
                      className={`sc-tag ${recorded || matchesSaved ? "sc-tag--done" : "sc-tag--action"}`}
                    >
                      {recorded
                        ? "Booked in"
                        : matchesSaved
                          ? "Exception saved"
                          : "Expected · not booked in"}
                    </span>
                  </div>
                  {recorded ? (
                    <p className="sc-muted" style={{ marginTop: 8 }}>
                      Matched to the Goods In records for this date.
                    </p>
                  ) : (
                    <>
                      <div className="sc-delivery-tools">
                        <Button
                          kind="primary"
                          disabled={busy}
                          onClick={() =>
                            openGoodsInForDelivery(supplier.name || "")
                          }
                        >
                          <FiTruck />
                          Book delivery in
                        </Button>
                        <span className="sc-muted">
                          Your checklist draft, supplier and delivery date are
                          carried across.
                        </span>
                      </div>
                      <div className="sc-exception-form">
                        <label>
                          Non-delivery outcome
                          <select
                            value={draft.status || ""}
                            onChange={(event) =>
                              updateDeliveryExceptionDraft(
                                supplier.id,
                                "status",
                                event.target.value,
                              )
                            }
                            disabled={busy}
                          >
                            <option value="">Choose outcome…</option>
                            <option value="not-delivered">
                              Supplier did not deliver
                            </option>
                            <option value="cancelled">
                              Delivery was cancelled
                            </option>
                            <option value="delayed">
                              Delivery was delayed
                            </option>
                          </select>
                        </label>
                        <label>
                          Reason required
                          <input
                            value={draft.reason || ""}
                            onChange={(event) =>
                              updateDeliveryExceptionDraft(
                                supplier.id,
                                "reason",
                                event.target.value,
                              )
                            }
                            placeholder="Explain what happened"
                            disabled={busy}
                          />
                        </label>
                        <Button
                          kind={matchesSaved ? "subtle" : "warn"}
                          disabled={
                            busy ||
                            !draft.status ||
                            !String(draft.reason || "").trim()
                          }
                          onClick={() => saveDeliveryException(supplier)}
                        >
                          Save exception
                        </Button>
                      </div>
                      {saved?.status && saved?.reason && (
                        <p className="sc-muted" style={{ marginTop: 12 }}>
                          Saved: {outcomeNames[saved.status] || saved.status} —{" "}
                          {saved.reason}
                          {saved.recordedBy ? ` · ${saved.recordedBy}` : ""}
                          {saved.recordedAt
                            ? ` · ${formatTimestamp(saved.recordedAt)}`
                            : ""}
                          {!matchesSaved ? " · Unsaved changes above" : ""}
                        </p>
                      )}
                    </>
                  )}
                </article>
              );
            })}
            <details style={{ marginTop: 22 }}>
              <summary
                style={{ cursor: "pointer", fontWeight: 600, fontSize: 13 }}
              >
                Goods In records for this date ({deliveryRecords.length})
              </summary>
              <div className="sc-task-list" style={{ marginTop: 12 }}>
                {deliveryRecords.length ? (
                  deliveryRecords.map((delivery) => (
                    <div
                      key={delivery.id}
                      className="sc-delivery-row is-recorded"
                      style={{ marginTop: 0 }}
                    >
                      <h3>{delivery.supplier || "Unknown supplier"}</h3>
                      <p className="sc-muted">
                        {Number(delivery.lineCount) || 0} line(s) · Booked in
                        for {formatDeliveryDate(delivery.deliveryDate)}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="sc-muted">
                    No deliveries have been booked in for this date.
                  </p>
                )}
              </div>
            </details>
            <div className="sc-more-deliveries">
              <h3 className="sc-stage-title" style={{ fontSize: 15 }}>
                Any other unscheduled deliveries?
              </h3>
              <p className="sc-muted">
                Book in any additional deliveries, then confirm that none remain
                outstanding. Your name and time are saved.
              </p>
              <div className="sc-delivery-tools">
                <Button
                  onClick={() => openGoodsInForDelivery("", true)}
                  disabled={busy}
                >
                  <FiTruck />
                  Book another delivery
                </Button>
                <Button
                  kind={otherDeliveriesConfirmed ? "success" : "neutral"}
                  onClick={confirmNoOtherDeliveries}
                  disabled={busy || otherDeliveriesConfirmed}
                >
                  {otherDeliveriesConfirmed ? (
                    <>
                      <FiCheck />
                      No other deliveries confirmed
                    </>
                  ) : (
                    "Confirm no other deliveries"
                  )}
                </Button>
              </div>
            </div>
            <p
              className={`sc-notice ${deliveryReconciliationComplete ? "" : "sc-warning"}`}
              role="status"
              style={{ margin: "20px 0 0" }}
            >
              {deliveryReconciliationComplete
                ? "Delivery reconciliation complete. You can continue to the final review."
                : "Opening checks cannot be recorded until every expected delivery is accounted for and the additional-delivery check is confirmed."}
            </p>
          </>
        )}
      </section>
    );
  };

  const renderCompletedDeliveryReconciliation = (reconciliation) => {
    if (!reconciliation) return null;

    const recordedDeliveries = Array.isArray(reconciliation.recordedDeliveries)
      ? reconciliation.recordedDeliveries
      : [];
    const expectedSuppliers = Array.isArray(reconciliation.expectedSuppliers)
      ? reconciliation.expectedSuppliers
      : [];
    const groupedDeliveries = Array.from(
      recordedDeliveries
        .reduce((groups, delivery) => {
          const supplier = delivery.supplier || "Unknown supplier";
          const key = normaliseSupplierName(supplier) || "unknown";
          const current = groups.get(key) || {
            supplier,
            records: 0,
            lineCount: 0,
          };
          current.records += 1;
          current.lineCount += Number(delivery.lineCount) || 0;
          groups.set(key, current);
          return groups;
        }, new Map())
        .values(),
    );

    const outcomeLabel = (outcome) => {
      switch (outcome) {
        case "recorded":
          return "Recorded in Goods In";
        case "not-delivered":
          return "Supplier did not deliver";
        case "cancelled":
          return "Delivery was cancelled";
        case "delayed":
          return "Delivery was delayed";
        default:
          return (outcome || "Not recorded").replace(/-/g, " ");
      }
    };

    return (
      <div
        style={{
          margin: "12px 0 20px",
          padding: 16,
          borderRadius: 16,
          border: "1px solid #bfdbfe",
          background: "#eff6ff",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: 18, fontWeight: 900, color: "#1e3a8a" }}>
              Delivery reconciliation
            </div>
            <div style={{ ...mutedText, color: "#1e40af", marginTop: 4 }}>
              Deliveries for{" "}
              {reconciliation.deliveryDateLabel ||
                formatDeliveryDate(reconciliation.deliveryDate) ||
                "the previous day"}
            </div>
          </div>
          <span
            style={{
              padding: "5px 10px",
              borderRadius: 999,
              background: "#dcfce7",
              color: "#166534",
              fontSize: 12,
              fontWeight: 900,
            }}
          >
            ✓ Complete
          </span>
        </div>

        <div style={{ marginTop: 16, fontWeight: 800, color: "#0f172a" }}>
          Goods In records
        </div>
        {groupedDeliveries.length === 0 ? (
          <div style={{ ...mutedText, marginTop: 6 }}>
            No deliveries were recorded for this date.
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
              gap: 8,
              marginTop: 8,
            }}
          >
            {groupedDeliveries.map((delivery) => (
              <div
                key={normaliseSupplierName(delivery.supplier)}
                style={{
                  padding: "10px 12px",
                  borderRadius: 11,
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  color: "#166534",
                }}
              >
                <div style={{ fontWeight: 800 }}>✓ {delivery.supplier}</div>
                <div style={{ fontSize: 12, marginTop: 3 }}>
                  {delivery.records} record{delivery.records === 1 ? "" : "s"} ·{" "}
                  {delivery.lineCount} line{delivery.lineCount === 1 ? "" : "s"}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 16, fontWeight: 800, color: "#0f172a" }}>
          Expected suppliers
        </div>
        {expectedSuppliers.length === 0 ? (
          <div style={{ ...mutedText, marginTop: 6 }}>
            No suppliers were scheduled for this date.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
            {expectedSuppliers.map((supplier, index) => {
              const recorded = supplier.outcome === "recorded";
              return (
                <div
                  key={supplier.id || `${supplier.name}-${index}`}
                  style={{
                    padding: "10px 12px",
                    borderRadius: 11,
                    background: recorded ? "#ecfdf5" : "#fffbeb",
                    border: recorded
                      ? "1px solid #a7f3d0"
                      : "1px solid #fde68a",
                  }}
                >
                  <div style={{ fontWeight: 800, color: "#0f172a" }}>
                    {supplier.name || "Unknown supplier"}
                  </div>
                  <div
                    style={{
                      marginTop: 3,
                      color: recorded ? "#166534" : "#92400e",
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    {recorded ? "✓ " : ""}
                    {outcomeLabel(supplier.outcome)}
                    {supplier.reason ? ` — ${supplier.reason}` : ""}
                  </div>
                  {!recorded && supplier.recordedBy && (
                    <div style={{ ...mutedText, marginTop: 3 }}>
                      Recorded by {supplier.recordedBy}
                      {supplier.recordedAt
                        ? ` · ${formatTimestamp(supplier.recordedAt)}`
                        : ""}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div
          style={{
            marginTop: 14,
            padding: 11,
            borderRadius: 11,
            background: reconciliation.otherDeliveriesConfirmed
              ? "#dcfce7"
              : "#fef3c7",
            color: reconciliation.otherDeliveriesConfirmed
              ? "#166534"
              : "#92400e",
            fontWeight: 800,
          }}
        >
          {reconciliation.otherDeliveriesConfirmed
            ? `✓ No other deliveries confirmed by ${
                reconciliation.otherDeliveriesConfirmedBy || "Unknown"
              }${
                reconciliation.otherDeliveriesConfirmedAt
                  ? ` · ${formatTimestamp(
                      reconciliation.otherDeliveriesConfirmedAt,
                    )}`
                  : ""
              }`
            : "No-other-deliveries confirmation was not recorded."}
        </div>
      </div>
    );
  };

  const renderAuthoringItems = (list, onUpdate, onRemove) =>
    list.map((item, index) => {
      return (
        <Card
          key={item.id || index}
          hoverable={false}
          style={{ margin: "12px 0" }}
        >
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <input
              type="text"
              value={item.text}
              disabled={isSiteOverrideMode}
              onChange={(e) =>
                onUpdate(index, { ...item, text: e.target.value })
              }
              placeholder={`Question ${index + 1}`}
              style={{
                ...inputStyle,
                flex: 1,
                minWidth: 240,
                background: isSiteOverrideMode ? "#f8fafc" : "#fff",
              }}
            />
            {!isSiteOverrideMode && (
              <CorrectiveRuleSelect
                value={item.correctiveOn}
                onChange={(val) =>
                  onUpdate(index, { ...item, correctiveOn: val })
                }
              />
            )}
            {!isSiteOverrideMode && (
              <Button
                kind="danger"
                onClick={() => onRemove(index)}
                style={{ padding: "9px 12px" }}
              >
                Remove
              </Button>
            )}

            {isSiteOverrideMode && (
              <label
                style={{ fontSize: 13, color: "#334155", fontWeight: 700 }}
              >
                <input
                  type="checkbox"
                  checked={item.enabled !== false}
                  onChange={(e) =>
                    onUpdate(index, {
                      ...item,
                      enabled: e.target.checked,
                    })
                  }
                />{" "}
                Enabled for this site
              </label>
            )}
          </div>

          {!isSiteOverrideMode && (
            <div
              style={{
                marginTop: 12,
                padding: 12,
                background: "#f8fafc",
                border: "1px solid #e5e7eb",
                borderRadius: 14,
              }}
            >
              <div
                style={{
                  fontSize: 13,
                  color: "#334155",
                  fontWeight: 800,
                  marginBottom: 10,
                }}
              >
                Follow-up optional
              </div>

              <div
                className="followup-grid"
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto",
                  gap: 8,
                  alignItems: "center",
                  marginBottom: 10,
                }}
              >
                <label
                  style={{
                    fontSize: 13,
                    color: "#0f172a",
                    minWidth: 80,
                    fontWeight: 700,
                  }}
                >
                  On Yes:
                </label>
                <input
                  type="text"
                  value={item.followUps.yes.text}
                  onChange={(e) =>
                    onUpdate(index, {
                      ...item,
                      followUps: {
                        ...item.followUps,
                        yes: { ...item.followUps.yes, text: e.target.value },
                      },
                    })
                  }
                  placeholder="Follow-up question to ask when answer is Yes"
                  style={inputStyle}
                />
                <label
                  style={{
                    display: "flex",
                    gap: 6,
                    alignItems: "center",
                    fontSize: 12,
                    color: "#334155",
                    fontWeight: 700,
                  }}
                >
                  <input
                    id={`yes-enabled-${index}`}
                    type="checkbox"
                    checked={item.followUps.yes.enabled}
                    onChange={(e) =>
                      onUpdate(index, {
                        ...item,
                        followUps: {
                          ...item.followUps,
                          yes: {
                            ...item.followUps.yes,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                  />
                  Enable
                </label>
                <div />
                <div style={{ gridColumn: "2 / span 2" }}>
                  <CorrectiveRuleSelect
                    value={item.followUps.yes.correctiveOn}
                    onChange={(val) =>
                      onUpdate(index, {
                        ...item,
                        followUps: {
                          ...item.followUps,
                          yes: { ...item.followUps.yes, correctiveOn: val },
                        },
                      })
                    }
                  />
                </div>
              </div>

              <div
                className="followup-grid"
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto",
                  gap: 8,
                  alignItems: "center",
                }}
              >
                <label
                  style={{
                    fontSize: 13,
                    color: "#0f172a",
                    minWidth: 80,
                    fontWeight: 700,
                  }}
                >
                  On No:
                </label>
                <input
                  type="text"
                  value={item.followUps.no.text}
                  onChange={(e) =>
                    onUpdate(index, {
                      ...item,
                      followUps: {
                        ...item.followUps,
                        no: { ...item.followUps.no, text: e.target.value },
                      },
                    })
                  }
                  placeholder="Follow-up question to ask when answer is No"
                  style={inputStyle}
                />
                <label
                  style={{
                    display: "flex",
                    gap: 6,
                    alignItems: "center",
                    fontSize: 12,
                    color: "#334155",
                    fontWeight: 700,
                  }}
                >
                  <input
                    id={`no-enabled-${index}`}
                    type="checkbox"
                    checked={item.followUps.no.enabled}
                    onChange={(e) =>
                      onUpdate(index, {
                        ...item,
                        followUps: {
                          ...item.followUps,
                          no: {
                            ...item.followUps.no,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                  />
                  Enable
                </label>
                <div />
                <div style={{ gridColumn: "2 / span 2" }}>
                  <CorrectiveRuleSelect
                    value={item.followUps.no.correctiveOn}
                    onChange={(val) =>
                      onUpdate(index, {
                        ...item,
                        followUps: {
                          ...item.followUps,
                          no: { ...item.followUps.no, correctiveOn: val },
                        },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </Card>
      );
    });

  // ---------- Main Render ----------
  const isList =
    !adding &&
    !editingId &&
    !editingSiteTemplate &&
    !selectedChecklist &&
    !viewingCompleted &&
    !lastRecorded;
  return (
    <div className="sc-workspace">
      <style>{CHECKLIST_STYLES}</style>
      <div className="checklist-shell">
        {!selectedChecklist && !lastRecorded && (
          <header className="sc-heading">
            <div>
              <p className="sc-eyebrow">
                {viewingCompleted
                  ? "SAVED RECORD"
                  : listView === "manage" || adding || editingId
                    ? "MANAGER TOOLS"
                    : "YOUR DAILY ROUTINE"}
              </p>
              <h1>
                {viewingCompleted
                  ? viewingCompleted.title
                  : listView === "manage" || adding || editingId
                    ? "Checklist setup"
                    : "Checklists"}
              </h1>
              <p className="sc-muted">
                {venueName(site)} ·{" "}
                {viewingCompleted
                  ? "Recorded answers and delivery reconciliation"
                  : "Your checks, records and follow-up actions"}
              </p>
            </div>
            <div className="sc-heading-actions">
              <Button
                onClick={
                  viewingCompleted ||
                  listView === "manage" ||
                  adding ||
                  editingId
                    ? () => {
                        resetView();
                        setListView(viewingCompleted ? "history" : "today");
                      }
                    : goBack
                }
              >
                <FiArrowLeft />
                {viewingCompleted
                  ? "Back to history"
                  : listView === "manage" || adding || editingId
                    ? "Back to checklists"
                    : "Back"}
              </Button>
              {isManager && isList && listView !== "manage" && (
                <Button
                  onClick={() => {
                    setListView("manage");
                    setViewingTemplates(false);
                    setNotice("");
                  }}
                >
                  <FiSettings />
                  Manage checklists
                </Button>
              )}
            </div>
          </header>
        )}
        {dataError && (
          <p className="sc-notice sc-error" role="alert">
            {dataError}
          </p>
        )}
        {definitionWarning && (
          <p className="sc-notice sc-warning" role="status">
            {definitionWarning}
          </p>
        )}
        {dataLoading && (
          <div className="sc-loading" role="status">
            Loading your checklists and saved records…
          </div>
        )}
        {!dataLoading &&
          !dataError &&
          isList &&
          listView !== "manage" &&
          renderChecklistWorkspace()}
        {!dataLoading &&
          !dataError &&
          isList &&
          listView === "manage" &&
          isManager && (
            <>
              <div className="sc-manager-toolbar">
                <Button
                  kind={!viewingTemplates ? "subtle" : "neutral"}
                  onClick={() => setViewingTemplates(false)}
                >
                  Venue checklists
                </Button>
                <Button
                  kind={viewingTemplates ? "subtle" : "neutral"}
                  onClick={() => setViewingTemplates(true)}
                  disabled={!templateReadAvailable}
                >
                  Templates
                </Button>
                <Button
                  kind="primary"
                  onClick={() => {
                    setCreateTarget(
                      viewingTemplates ? "templates" : "checklists",
                    );
                    setAdding(true);
                  }}
                >
                  + Add {viewingTemplates ? "template" : "checklist"}
                </Button>
              </div>
              {/* TEMPLATES VIEW */}
              {viewingTemplates &&
                !adding &&
                !editingId &&
                !selectedChecklist &&
                !viewingCompleted && (
                  <>
                    <SectionTitle>Templates</SectionTitle>

                    {templates.length === 0 && (
                      <Card hoverable={false}>
                        <div style={mutedText}>No templates yet.</div>
                      </Card>
                    )}

                    <div className="checklist-grid">
                      {templates.map((tpl) => (
                        <Card key={tpl.id}>
                          <div
                            style={{
                              fontWeight: 800,
                              color: "#0f172a",
                              marginBottom: 6,
                            }}
                          >
                            {tpl.title}
                            <span style={freqChip(tpl.frequency)}>
                              {tpl.frequency || "Ad hoc"}
                            </span>
                          </div>

                          <div style={mutedText}>
                            {Array.isArray(tpl.questions)
                              ? tpl.questions.length
                              : 0}{" "}
                            question
                            {Array.isArray(tpl.questions) &&
                            tpl.questions.length !== 1
                              ? "s"
                              : ""}
                          </div>

                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              flexWrap: "wrap",
                              marginTop: 12,
                            }}
                          >
                            <Button
                              kind="subtle"
                              onClick={() => {
                                startEditChecklist({
                                  ...tpl,
                                  _source: "template",
                                });
                                setViewingTemplates(true);
                              }}
                            >
                              Edit Template
                            </Button>

                            {isTemplateEnabledForSite(tpl.id) && (
                              <Button
                                kind="neutral"
                                onClick={() => {
                                  startSiteConfiguration(tpl);
                                }}
                              >
                                Configure for site
                              </Button>
                            )}

                            {isTemplateEnabledForSite(tpl.id) ? (
                              <Button
                                kind="warn"
                                onClick={() => removeTemplateFromSite(tpl.id)}
                              >
                                Remove from site
                              </Button>
                            ) : (
                              <Button
                                kind="success"
                                onClick={() => addTemplateToSite(tpl.id)}
                              >
                                Add to site
                              </Button>
                            )}
                          </div>
                        </Card>
                      ))}
                    </div>
                  </>
                )}

              {!viewingTemplates && (
                <Card hoverable={false}>
                  {checklists.length ? (
                    checklists.map((checklist) => (
                      <div className="sc-definition" key={checklist.id}>
                        <div>
                          <h3 style={{ margin: 0, fontSize: 15 }}>
                            {checklist.title}
                          </h3>
                          <p className="sc-muted">
                            {checklist.frequency || "Ad hoc"} ·{" "}
                            {
                              (checklist.questions || []).filter(
                                (question) => question.enabled !== false,
                              ).length
                            }{" "}
                            enabled checks
                            {checklist._source === "template"
                              ? " · Linked template"
                              : ""}
                          </p>
                        </div>
                        <div className="sc-definition-actions">
                          {checklist._source === "template" ? (
                            <Button
                              onClick={() => {
                                const template = templates.find(
                                  (row) => row.id === checklist.id,
                                );
                                if (template) startSiteConfiguration(template);
                              }}
                            >
                              Configure for venue
                            </Button>
                          ) : (
                            <>
                              <Button
                                onClick={() => startEditChecklist(checklist)}
                              >
                                Edit
                              </Button>
                              <Button
                                kind="danger"
                                onClick={() => deleteChecklist(checklist)}
                              >
                                Delete
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="sc-muted">
                      No checklists are configured for this venue. Add one or
                      enable a template.
                    </p>
                  )}
                </Card>
              )}
            </>
          )}
        {lastRecorded && (
          <section className="sc-success" role="status">
            <span className="sc-task-icon" aria-hidden="true">
              <FiCheck />
            </span>
            <p className="sc-eyebrow">CHECKLIST RECORDED</p>
            <h2>{lastRecorded.title} complete.</h2>
            {lastRecorded.haccpLinkCapture==="unavailable"&&<p className="sc-notice sc-warning" role="alert">The checklist was saved, but its HACCP link snapshots could not be captured. A manager should review the source permissions; your answers are retained.</p>}
            <p className="sc-muted">
              {lastRecorded.person} · {formatTimestamp(lastRecorded.createdAt)}
            </p>
            {lastRecorded.outstandingActions > 0 && (
              <p className="sc-review-note">
                {lastRecorded.outstandingActions} action(s) still need
                follow-up.
              </p>
            )}
            <div className="sc-heading-actions">
              <Button
                kind="primary"
                onClick={() => {
                  if(returnToHaccp)goBack();
                  else {setLastRecorded(null);setListView("today");}
                }}
              >
                {returnToHaccp ? "Return to HACCP" : "Back to today"}
                <FiArrowRight />
              </Button>
              <Button
                onClick={() => {
                  const record = lastRecorded;
                  setLastRecorded(null);
                  viewCompleted(record);
                }}
              >
                View record
              </Button>
            </div>
          </section>
        )}
        {/* ADD CHECKLIST — TITLE STEP */}
        {adding && !titleSet && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>
              {createTarget === "templates" ? "New Template" : "New Checklist"}
            </SectionTitle>
            <div style={{ ...mutedText, marginBottom: 12 }}>
              Give it a clear, descriptive title and frequency.
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <input
                type="text"
                value={checklistTitle}
                onChange={(e) => setChecklistTitle(e.target.value)}
                placeholder="e.g. Opening Checks"
                style={{ ...inputStyle, flex: 2, minWidth: 260 }}
              />
              <select
                value={newFrequency}
                onChange={(e) => setNewFrequency(e.target.value)}
                style={{ ...inputStyle, flex: 1, minWidth: 180 }}
              >
                <option>Daily</option>
                <option>Weekly</option>
                <option>Monthly</option>
                <option>Ad hoc</option>
              </select>
            </div>
            <div
              style={{
                display: "flex",
                gap: 10,
                marginTop: 14,
                flexWrap: "wrap",
              }}
            >
              <Button
                kind="primary"
                onClick={() =>
                  checklistTitle.trim() !== "" && setTitleSet(true)
                }
              >
                Start Adding Questions
              </Button>
              <Button onClick={resetView}>Cancel</Button>
            </div>
          </Card>
        )}

        {/* ADD CHECKLIST — QUESTIONS STEP */}
        {adding && titleSet && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>
              {checklistTitle}
              <span style={freqChip(newFrequency)}>{newFrequency}</span>
            </SectionTitle>
            <div style={{ ...mutedText, marginBottom: 12 }}>
              Add your questions, set corrective rules and optional follow-ups.
            </div>

            {renderAuthoringItems(
              authorQuestions,
              updateItemAuthor,
              removeItemAuthor,
            )}

            <div
              style={{
                display: "flex",
                gap: 10,
                marginTop: 10,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <input
                ref={newItemRef}
                type="text"
                autoFocus={adding && titleSet}
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addItemAuthor();
                  }
                }}
                placeholder="New question"
                style={{ ...inputStyle, flex: 1, minWidth: 240 }}
              />
              <Button kind="subtle" onClick={addItemAuthor}>
                + Add Question
              </Button>
            </div>

            <div
              style={{
                display: "flex",
                gap: 10,
                marginTop: 16,
                flexWrap: "wrap",
              }}
            >
              <Button kind="success" onClick={saveChecklist}>
                Save {createTarget === "templates" ? "Template" : "Checklist"}
              </Button>
              <Button onClick={resetView}>Cancel</Button>
            </div>
          </Card>
        )}

        {/* EDIT CHECKLIST / SITE OVERRIDES */}
        {(editingId || editingSiteTemplate) &&
          !adding &&
          !selectedChecklist &&
          !viewingCompleted && (
            <Card hoverable={false}>
              <SectionTitle>
                {isSiteOverrideMode
                  ? "Configure Checklist for Site"
                  : "Edit Checklist"}
              </SectionTitle>
              <div style={{ ...mutedText, marginBottom: 12 }}>
                {isSiteOverrideMode
                  ? "Choose which template questions are enabled for this site."
                  : "Update the title, frequency, questions, corrective rules and follow-ups."}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  marginBottom: 10,
                }}
              >
                <input
                  type="text"
                  value={editTitle}
                  disabled={isSiteOverrideMode}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Checklist title"
                  style={{
                    ...inputStyle,
                    flex: 2,
                    minWidth: 260,
                    background: isSiteOverrideMode ? "#f8fafc" : "#fff",
                  }}
                />
                <select
                  value={editFrequency}
                  disabled={isSiteOverrideMode}
                  onChange={(e) => setEditFrequency(e.target.value)}
                  style={{
                    ...inputStyle,
                    flex: 1,
                    minWidth: 180,
                    background: isSiteOverrideMode ? "#f8fafc" : "#fff",
                  }}
                >
                  <option>Daily</option>
                  <option>Weekly</option>
                  <option>Monthly</option>
                  <option>Ad hoc</option>
                </select>
              </div>

              {renderAuthoringItems(editItems, updateEditItem, removeEditItem)}

              {!isSiteOverrideMode && (
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    marginTop: 10,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <input
                    ref={editNewItemRef}
                    type="text"
                    value={editNewItem}
                    onChange={(e) => setEditNewItem(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addEditItem();
                      }
                    }}
                    placeholder="New question"
                    style={{ ...inputStyle, flex: 1, minWidth: 240 }}
                  />
                  <Button kind="subtle" onClick={addEditItem}>
                    + Add Question
                  </Button>
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  gap: 10,
                  marginTop: 16,
                  flexWrap: "wrap",
                }}
              >
                <Button kind="success" onClick={saveEditChecklist}>
                  Save Changes
                </Button>
                <Button onClick={cancelEdit}>Cancel</Button>
              </div>
            </Card>
          )}

        {/* RUN CHECKLIST */}
        {selectedChecklist && !adding && !editingId && renderRunWorkspace()}

        {/* VIEW COMPLETED */}
        {viewingCompleted && !adding && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>
              {viewingCompleted.title}{" "}
              {viewingCompleted.frequency && (
                <span style={freqChip(viewingCompleted.frequency)}>
                  {viewingCompleted.frequency}
                </span>
              )}
              <span
                style={{ color: "#64748b", fontWeight: 600, marginLeft: 8 }}
              >
                Completed by {viewingCompleted.person}
              </span>
            </SectionTitle>

            {viewingReconciliationLoading && (
              <div
                style={{
                  margin: "12px 0 18px",
                  padding: 14,
                  borderRadius: 14,
                  background: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  color: "#1e40af",
                  fontWeight: 700,
                }}
              >
                Loading the saved delivery reconciliation…
              </div>
            )}

            {viewingReconciliationError && (
              <div
                style={{
                  margin: "12px 0 18px",
                  padding: 14,
                  borderRadius: 14,
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#991b1b",
                  fontWeight: 700,
                }}
              >
                {viewingReconciliationError}
              </div>
            )}

            {!viewingReconciliationLoading &&
              !viewingReconciliationError &&
              renderCompletedDeliveryReconciliation(
                viewingCompleted.deliveryReconciliation,
              )}

            <div className="sc-record-meta">
              <span>
                Completed by{" "}
                {viewingCompleted.person ||
                  viewingCompleted.completedBy ||
                  "Staff"}
              </span>
              <span>
                {formatTimestamp(
                  viewingCompleted.completedAt || viewingCompleted.createdAt,
                )}
              </span>
            </div>
            {renderReviewQuestions(viewQuestions)}

            <div
              style={{
                display: "flex",
                gap: 10,
                marginTop: 16,
                flexWrap: "wrap",
              }}
            >
              <Button
                onClick={() => {
                  resetView();
                  setListView("history");
                }}
              >
                Back to history
              </Button>
              {isManager && (
                <Button
                  kind="danger"
                  onClick={async () => {
                    await deleteCompleted(viewingCompleted);
                    resetView();
                    setListView("history");
                  }}
                >
                  Delete record
                </Button>
              )}
              {checklists.some((checklist) =>
                recordMatchesChecklist(viewingCompleted, checklist),
              ) && (
                <Button
                  onClick={() =>
                    openChecklist(
                      checklists.find((checklist) =>
                        recordMatchesChecklist(viewingCompleted, checklist),
                      ),
                    )
                  }
                >
                  Open checklist
                </Button>
              )}
              <Button
                kind="warn"
                onClick={() =>
                  exportChecklistToPDF(
                    viewingCompleted.title,
                    viewingCompleted.questions,
                    viewingCompleted.person,
                    viewingCompleted.createdAt,
                    viewingCompleted.deliveryReconciliation,
                  )
                }
              >
                Export PDF
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};

export default ChecklistSection;
