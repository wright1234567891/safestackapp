// src/components/SitePage.jsx
import React, {
  useEffect,
  useMemo,
  useState,
  useCallback,
  lazy,
  Suspense,
} from "react";
import {
  FaChevronRight,
  FaClipboardCheck,
  FaThermometerHalf,
  FaBroom,
  FaDrumstickBite,
  FaBoxes,
  FaChartBar,
  FaExclamationTriangle,
  FaTools,
  FaUtensils,
  FaUserGraduate,
  FaUserCheck,
  FaTrashAlt,
  FaRegCalendarCheck,
  FaHome,
  FaGripVertical,
  FaTruckLoading,
  FaClock,
} from "react-icons/fa";

import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { db } from "../firebase";
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  where,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  increment,
  serverTimestamp,
} from "firebase/firestore";

const EquipmentManager = lazy(() => import("./EquipmentManager"));
const ChecklistSection = lazy(() => import("./ChecklistSection"));
const TempSection = lazy(() => import("./TempSection"));
const CleaningSection = lazy(() => import("./CleaningSection"));
const CookingSection = lazy(() => import("./CookingSection"));
const StockSection = lazy(() => import("./StockSection"));
const Reports = lazy(() => import("./Reports"));
const CCPSection = lazy(() => import("./CCPSection"));
const HaccpDashboard = lazy(() => import("./HaccpDashboard"));
const DishesSection = lazy(() => import("./DishesSection"));
const StaffTrainingSection = lazy(() => import("./StaffTrainingSection"));
const StaffManager = lazy(() => import("./StaffManager"));
const FridgeLogSection = lazy(() => import("./FridgeLogSection"));
const WasteLogSection = lazy(() => import("./WasteLogSection"));
const HowToSection = lazy(() => import("./HowToSection"));
const MyRota = lazy(() => import("./MyRota"));
const GoodsInSection = lazy(() => import("./GoodsInSection"));
const AdminSection = lazy(() => import("./AdminSection"));
const PreOrdersSection = lazy(() => import("./PreOrdersSection"));
const ProductionSection = lazy(() => import("./ProductionSection"));

import AppShell from "./AppShell";
import VenuePicker from "./VenuePicker";
import OpeningGate from "./OpeningGate";
import Dashboard from "./Dashboard";
import ModuleBoundary from "./ModuleBoundary";

const sites = [
  { id: "thorganby", label: "Thorganby Site" },
  { id: "trailer", label: "Street Food Trailer" },
  { id: "newsholme", label: "Newsholme Site" },
  { id: "popups", label: "Pop up Locations" },
  { id: "micklegate", label: "50 Micklegate" },
  { id: "newgate", label: "12 Newgate" },
];

const siteLabelForId = (id) => sites.find((s) => s.id === id)?.label ?? id;

const siteKeysForSelected = (selectedSite) => {
  if (!selectedSite) return [];
  const label = siteLabelForId(selectedSite);
  return Array.from(new Set([selectedSite, label].filter(Boolean)));
};

const COLLECTIONS = {
  completedChecklists: "completed",
  cleaningLogs: "cleaningRecords",
  stockBatches: "stockBatches",
};

const TEMP_LIMITS = {
  Fridge: { min: 0, max: 5 },
  Freezer: { max: -18 },
};

const toDate = (ts) =>
  ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null;

const isSameDay = (a, b) =>
  a &&
  b &&
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const withinLastDays = (d, days) => {
  const now = new Date();
  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999,
  );
  const from = new Date(end);
  from.setDate(end.getDate() - (days - 1));
  from.setHours(0, 0, 0, 0);
  const dd = toDate(d);
  return dd ? dd >= from && dd <= end : false;
};

const sameMonth = (a, b) =>
  a &&
  b &&
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth();

const isToday = (d) => {
  const dd = toDate(d);
  if (!dd) return false;
  const now = new Date();
  return isSameDay(dd, now);
};

const norm = (s = "") =>
  s
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s]/g, "");

const buildChecklistsFromTemplates = (
  siteId,
  siteTemplateRows,
  templatesRows,
) => {
  const tplMap = new Map(templatesRows.map((t) => [t.id, t]));
  const enabledLinks = siteTemplateRows.filter((st) => st.enabled !== false);

  return enabledLinks
    .map((st) => {
      const tpl = tplMap.get(st.templateId);
      if (!tpl) return null;

      const questions = (tpl.questions || []).map((q) => {
        const o = st.overrides?.questions?.[q.id];
        return { ...q, enabled: o?.enabled ?? q.enabled ?? true };
      });

      return {
        id: tpl.id,
        site: siteId,
        title: st.overrides?.title || tpl.title,
        frequency: tpl.frequency || "Ad hoc",
        questions,
        _source: "template",
        _templateId: tpl.id,
      };
    })
    .filter(Boolean);
};

const MiniCustomReportChart = ({ report }) => {
  const data = Array.isArray(report?.previewData) ? report.previewData : [];
  const metrics = Array.isArray(report?.metrics) ? report.metrics : [];

  const metricLabels = {
    tempExceptions: "Temp exceptions",
    stockRisks: "Stock risks",
    checklistIssues: "Checklist issues",
    wasteEntries: "Waste entries",
  };

  const colours = {
    tempExceptions: "#dc2626",
    stockRisks: "#f97316",
    checklistIssues: "#1b6858",
    wasteEntries: "#7c3aed",
  };

  const width = 900;
  const height = 320;
  const pad = 44;

  const max = Math.max(
    1,
    ...data.flatMap((d) => metrics.map((m) => Number(d[m] || 0))),
  );

  const x = (i) => pad + (i * (width - pad * 2)) / Math.max(data.length - 1, 1);
  const y = (v) => height - pad - (v / max) * (height - pad * 2);

  return (
    <div style={{ width: "100%" }}>
      <div style={{ fontWeight: 950, fontSize: 20, marginBottom: 4 }}>
        {report?.title || "Custom report"}
      </div>

      <div style={{ fontSize: 13, color: "#64748b", marginBottom: 18 }}>
        {report?.period || "week"} · {metrics.length} metric(s)
      </div>

      {data.length === 0 ? (
        <div style={{ color: "#64748b", fontSize: 14 }}>
          No saved graph data yet. Open Reports and save this graph again.
        </div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: "100%", height: 360 }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((p) => {
              const gy = pad + p * (height - pad * 2);
              return (
                <line
                  key={p}
                  x1={pad}
                  x2={width - pad}
                  y1={gy}
                  y2={gy}
                  stroke="#e5e7eb"
                />
              );
            })}

            {metrics.map((metric) =>
              report.chartType === "bar" ? (
                data.map((d, i) => {
                  const value = Number(d[metric] || 0);
                  return (
                    <rect
                      key={`${metric}-${i}`}
                      x={x(i) - 10}
                      y={y(value)}
                      width="20"
                      height={height - pad - y(value)}
                      rx="4"
                      fill={colours[metric] || "#9333ea"}
                    />
                  );
                })
              ) : (
                <polyline
                  key={metric}
                  points={data
                    .map((d, i) => `${x(i)},${y(Number(d[metric] || 0))}`)
                    .join(" ")}
                  fill="none"
                  stroke={colours[metric] || "#9333ea"}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ),
            )}

            {data.map((d, i) => (
              <text
                key={i}
                x={x(i)}
                y={height - 10}
                textAnchor="middle"
                fontSize="13"
                fill="#64748b"
              >
                {d.label}
              </text>
            ))}
          </svg>

          <div
            style={{
              display: "flex",
              gap: 12,
              flexWrap: "wrap",
              marginTop: 10,
            }}
          >
            {metrics.map((metric) => (
              <span
                key={metric}
                style={{
                  fontSize: 13,
                  fontWeight: 900,
                  color: colours[metric] || "#9333ea",
                }}
              >
                ● {metricLabels[metric] || metric}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const SortableDashboardTile = ({
  sec,
  openSection,
  editMode,
  enabled,
  toggleWidget,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sec.key, disabled: !editMode });
  const isGraph = sec.type === "customReport";
  return (
    <div
      ref={setNodeRef}
      className={
        "ss-tool-wrapper " +
        (isGraph ? "ss-tool-graph " : "") +
        (!enabled ? "is-hidden" : "")
      }
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 20 : "auto",
      }}
    >
      {editMode && (
        <div className="ss-tool-edit">
          <button
            className="ss-drag-handle"
            {...attributes}
            {...listeners}
            aria-label={"Move " + sec.label}
          >
            <FaGripVertical />
          </button>
          <button
            className="ss-tool-visibility"
            aria-label={(enabled ? "Hide " : "Show ") + sec.label}
            aria-pressed={enabled}
            onClick={() => toggleWidget(sec.key)}
          >
            {enabled ? "Visible" : "Hidden"}
          </button>
        </div>
      )}
      {isGraph ? (
        <div className="ss-tool-report">
          <MiniCustomReportChart report={sec.report} />
        </div>
      ) : (
        <button
          className="ss-tool-card"
          disabled={editMode}
          onClick={() => openSection(sec)}
        >
          <span className="ss-tool-icon" style={{ color: sec.color }}>
            {sec.icon}
          </span>
          <span>
            <strong>{sec.label}</strong>
            <small>
              {sec.helper || toolDescriptions[sec.key] || "Open workspace"}
            </small>
          </span>
          <FaChevronRight className="ss-tool-arrow" />
        </button>
      )}
    </div>
  );
};
const toolDescriptions = {
  checklists: "Your everyday safety routine",
  temp: "Record and review temperatures",
  fridgeLog: "Your fridge and freezer records",
  cleaning: "Keep your kitchen at its best",
  cooking: "From cooking to safe storage",
  goodsIn: "Check and record deliveries",
  stock: "Manage batches and use-by dates",
  wasteLog: "Track waste and spot patterns",
  production: "Plan the day’s kitchen jobs",
  preOrders: "See what’s coming up",
  myRota: "Your shifts, all in one place",
  reports: "Turn your records into insight",
  dishes: "Your dishes and ingredients",
  howto: "Guidance when you need it",
  training: "Build a confident team",
  staff: "Manage your people and rotas",
  haccpDashboard: "Your food safety plan",
  ccp: "Manage critical control points",
  equipment: "Manage your kitchen equipment",
  admin: "Venue settings and templates",
};
const SitePage = ({ user, onLogout }) => {
  const isManager =
    (user?.role || "").toLowerCase() === "manager" ||
    ["chris", "chloe"].includes((user?.name || "").toLowerCase());

  const [selectedSite, setSelectedSite] = useState(null);
  const [dataState, setDataState] = useState({});
  const [dashboardError, setDashboardError] = useState("");
  const [todayKey, setTodayKey] = useState(() => new Date().toDateString());
  useEffect(() => {
    const timer = window.setInterval(
      () => setTodayKey(new Date().toDateString()),
      30000,
    );
    return () => window.clearInterval(timer);
  }, []);
  const [activeSection, setActiveSection] = useState(null);
  const [goodsInContext, setGoodsInContext] = useState(null);

  const [templates, setTemplates] = useState([]);
  const [siteTemplates, setSiteTemplates] = useState([]);
  const [legacyChecklists, setLegacyChecklists] = useState([]);
  const [completed, setCompleted] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [cleanLogs, setCleanLogs] = useState([]);
  const [stockBatches, setStockBatches] = useState([]);
  const [checklists, setChecklists] = useState([]);
  const [customReports, setCustomReports] = useState([]);

  const [tempChecks, setTempChecks] = useState([]);
  const [cleaningRecords, setCleaningRecords] = useState([]);

  const [overviewMode, setOverviewMode] = useState("ALL");
  const [editDashboard, setEditDashboard] = useState(false);
  const [dashboardConfig, setDashboardConfig] = useState(null);
  const [stockUseByDrafts, setStockUseByDrafts] = useState({});
  const [stockActionDrafts, setStockActionDrafts] = useState({});
  const [openingComplete, setOpeningComplete] = useState(false);

  const [openingBypassed, setOpeningBypassed] = useState(false);
  useEffect(() => {
    setOpeningBypassed(false);
  }, [todayKey]);

  const openingLocked = Boolean(
    selectedSite && !openingComplete && !openingBypassed,
  );
  const allowedBeforeOpening = [
    "checklists",
    "myRota",
    "goodsIn",
    "production",
  ];

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const selectedSiteKeys = useMemo(
    () => siteKeysForSelected(selectedSite),
    [selectedSite],
  );
  const selectedSiteLabel = useMemo(
    () => (selectedSite ? siteLabelForId(selectedSite) : ""),
    [selectedSite],
  );

  const assumeMissingSiteAsThisVenue = selectedSite === "thorganby";

  const filterForSelectedSite = useMemo(() => {
    const keys = selectedSiteKeys;
    return (docData) => {
      const s = docData?.site;
      if (s && keys.includes(s)) return true;
      if (!s && assumeMissingSiteAsThisVenue) return true;
      return false;
    };
  }, [selectedSiteKeys, assumeMissingSiteAsThisVenue]);

  useEffect(() => {
    if (!selectedSite) return;

    setDataState({});
    const subscribe = (key, source, onValue, onError) =>
      onSnapshot(
        source,
        (snapshot) => {
          onValue(snapshot);
          setDataState((previous) => ({ ...previous, [key]: "ready" }));
        },
        (error) => {
          onError?.(error);
          setDataState((previous) => ({ ...previous, [key]: "error" }));
        },
      );
    const unsubSiteTemplates = subscribe(
      "siteTemplates",
      query(collection(db, "siteTemplates"), where("site", "==", selectedSite)),
      (snap) =>
        setSiteTemplates(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setSiteTemplates([]),
    );

    const unsubTemplates = subscribe(
      "templates",
      collection(db, "templates"),
      (snap) => setTemplates(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setTemplates([]),
    );

    const unsubLegacy = subscribe(
      "legacy",
      collection(db, "checklists"),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(filterForSelectedSite);
        rows.sort(
          (a, b) =>
            (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0),
        );
        setLegacyChecklists(rows);
      },
      () => setLegacyChecklists([]),
    );

    const unsubDone = subscribe(
      "completed",
      collection(db, COLLECTIONS.completedChecklists),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(filterForSelectedSite);
        rows.sort(
          (a, b) =>
            (b.completedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0) -
            (a.completedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0),
        );
        setCompleted(rows);
      },
      () => setCompleted([]),
    );

    const unsubEquip = subscribe(
      "equipment",
      collection(db, "equipment"),
      (snap) =>
        setEquipment(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(filterForSelectedSite),
        ),
      () => setEquipment([]),
    );

    const unsubClean = subscribe(
      "cleaning",
      collection(db, COLLECTIONS.cleaningLogs),
      (snap) =>
        setCleanLogs(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(filterForSelectedSite),
        ),
      () => setCleanLogs([]),
    );

    const unsubStockBatches = subscribe(
      "stock",
      collection(db, COLLECTIONS.stockBatches),
      (snap) =>
        setStockBatches(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(filterForSelectedSite),
        ),
      () => setStockBatches([]),
    );

    const unsubCustomReports = subscribe(
      "reports",

      query(collection(db, "customReports"), where("site", "==", selectedSite)),

      (snap) =>
        setCustomReports(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),

      () => setCustomReports([]),
    );

    return () => {
      unsubSiteTemplates();

      unsubTemplates();

      unsubLegacy();

      unsubDone();

      unsubEquip();

      unsubClean();

      unsubStockBatches();

      unsubCustomReports();
    };
  }, [selectedSite, filterForSelectedSite]);

  useEffect(() => {
    if (!selectedSite) return;
    setChecklists(
      siteTemplates.length > 0
        ? buildChecklistsFromTemplates(selectedSite, siteTemplates, templates)
        : legacyChecklists,
    );
  }, [selectedSite, siteTemplates, templates, legacyChecklists]);

  const overview = useMemo(() => {
    const today = new Date(todayKey);

    const getLatestForChecklist = (cl) => {
      const t = norm(cl.title || "");
      const matches = completed.filter((c) => {
        const cid = c.checklistId || c.checklistRef || c.checklist_id;
        const tid = c.templateId;

        if (cl._source === "template" && tid && tid === cl.id) return true;
        if (cl._source !== "template" && cid && cid === cl.id) return true;

        const ct = norm(c.title || c.checklistTitle || "");
        return t && ct && ct === t;
      });

      if (!matches.length) return null;

      matches.sort(
        (a, b) =>
          (b.completedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0) -
          (a.completedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0),
      );

      return matches[0]?.completedAt || matches[0]?.createdAt || null;
    };

    const buckets = {
      daily: { total: 0, done: 0 },
      weekly: { total: 0, done: 0 },
      monthly: { total: 0, done: 0 },
    };

    checklists.forEach((cl) => {
      const freq = (cl.frequency || "Ad hoc").toString().trim().toLowerCase();
      if (!["daily", "weekly", "monthly"].includes(freq)) return;

      const latest = getLatestForChecklist(cl);
      const latestDate = latest ? toDate(latest) : null;

      buckets[freq].total += 1;

      if (freq === "daily" && latestDate && isSameDay(latestDate, today))
        buckets.daily.done += 1;
      if (freq === "weekly" && latestDate && withinLastDays(latestDate, 7))
        buckets.weekly.done += 1;
      if (freq === "monthly" && latestDate && sameMonth(latestDate, today))
        buckets.monthly.done += 1;
    });

    let totalDue = 0;
    let totalDone = 0;
    let label = "";

    if (overviewMode === "DAILY") {
      totalDue = buckets.daily.total;
      totalDone = buckets.daily.done;
      label = totalDue ? `Daily ${totalDone}/${totalDue}` : "No daily due";
    } else if (overviewMode === "WEEKLY") {
      totalDue = buckets.weekly.total;
      totalDone = buckets.weekly.done;
      label = totalDue ? `Weekly ${totalDone}/${totalDue}` : "No weekly due";
    } else if (overviewMode === "MONTHLY") {
      totalDue = buckets.monthly.total;
      totalDone = buckets.monthly.done;
      label = totalDue ? `Monthly ${totalDone}/${totalDue}` : "No monthly due";
    } else {
      totalDue =
        buckets.daily.total + buckets.weekly.total + buckets.monthly.total;
      totalDone =
        buckets.daily.done + buckets.weekly.done + buckets.monthly.done;
      label = totalDue ? `${totalDone}/${totalDue} done` : "All clear";
    }

    const percent = totalDue ? (totalDone / totalDue) * 100 : 100;
    return { buckets, totalDue, totalDone, percent, label };
  }, [checklists, completed, overviewMode, todayKey]);

  useEffect(() => {
    if (!selectedSite) return;

    const openingDoneToday = completed.some((c) => {
      const title = (c.title || c.checklistTitle || "").toLowerCase();
      const isOpening = title.includes("opening");

      const d = toDate(c.completedAt || c.createdAt);
      const doneToday = d ? isSameDay(d, new Date()) : false;

      return isOpening && doneToday;
    });

    setOpeningComplete(openingDoneToday);
  }, [selectedSite, completed, todayKey]);

  const todayCompliance = useMemo(() => {
    let clPass = 0;
    let clTotal = 0;

    completed.forEach((run) => {
      const t = run.completedAt || run.createdAt;
      if (!isToday(t)) return;

      const qs = Array.isArray(run.questions) ? run.questions : [];
      qs.forEach((q) => {
        const hasAnswer = (q?.answer ?? "") !== "";
        if (!hasAnswer) return;

        const isPass = !(q?.corrective || "").toString().trim();
        if (isPass) clPass += 1;
        clTotal += 1;
      });
    });

    const todayStr = new Date(todayKey).toLocaleDateString();
    let tPass = 0;
    let tTotal = 0;

    equipment
      .filter((eq) => eq.type === "Fridge" || eq.type === "Freezer")
      .forEach((eq) => {
        const recs = Array.isArray(eq.records) ? eq.records : [];
        recs.forEach((r) => {
          if (r?.date !== todayStr) return;

          const temp = Number(r?.temp);
          if (Number.isNaN(temp)) return;

          const pass =
            eq.type === "Fridge"
              ? temp >= TEMP_LIMITS.Fridge.min && temp <= TEMP_LIMITS.Fridge.max
              : temp <= TEMP_LIMITS.Freezer.max;

          if (pass) tPass += 1;
          tTotal += 1;
        });
      });

    let cPass = 0;
    let cTotal = 0;

    cleanLogs.forEach((log) => {
      if (!isToday(log.createdAt)) return;
      cPass += 1;
      cTotal += 1;
    });

    const totalPass = clPass + tPass + cPass;
    const total = clTotal + tTotal + cTotal;
    const pct = total ? Math.round((totalPass / total) * 100) : 100;

    return {
      totalPass,
      total,
      pct,
      cl: { pass: clPass, total: clTotal },
      t: { pass: tPass, total: tTotal },
      c: { pass: cPass, total: cTotal },
    };
  }, [completed, equipment, cleanLogs, todayKey]);

  const daysUntil = useCallback(
    (value, referenceDay = todayKey) => {
      if (!value) return null;

      let d;

      if (value?.toDate) {
        d = value.toDate();
      } else if (value instanceof Date) {
        d = new Date(value);
      } else {
        d = new Date(value);
      }

      if (Number.isNaN(d.getTime())) return null;

      const today = new Date(referenceDay);
      today.setHours(0, 0, 0, 0);
      d.setHours(0, 0, 0, 0);

      return Math.ceil((d - today) / (1000 * 60 * 60 * 24));
    },
    [todayKey],
  );

  const stockAlerts = useMemo(() => {
    return stockBatches

      .filter((batch) => {
        const status = (batch.status || "active").toString().toLowerCase();

        const remaining = Number(
          batch.quantityRemaining ?? batch.quantity ?? 0,
        );

        if (status === "closed" || remaining <= 0) return false;

        if (!batch.useByDate || batch.needsUseByReview === true) return true;

        const days = daysUntil(batch.useByDate, todayKey);

        if (days === null) return false;

        if (days < 0) return true;

        const acknowledged =
          batch.acknowledgedUseByRisk === true &&
          batch.acknowledgedUseByDate === batch.useByDate;

        return days <= 3 && !acknowledged;
      })

      .sort((a, b) => {
        const aMissing = !a.useByDate || a.needsUseByReview === true;

        const bMissing = !b.useByDate || b.needsUseByReview === true;

        if (aMissing && !bMissing) return -1;

        if (!aMissing && bMissing) return 1;

        const aDays = daysUntil(a.useByDate, todayKey) ?? 999;

        const bDays = daysUntil(b.useByDate, todayKey) ?? 999;

        return aDays - bDays;
      });
  }, [stockBatches, todayKey, daysUntil]);

  const stockAlertLabel = (batch) => {
    if (!batch.useByDate || batch.needsUseByReview === true)
      return "Missing use-by date";

    const days = daysUntil(batch.useByDate);

    if (days < 0) return "Use-by date passed";
    if (days === 0) return "Use-by today";
    if (days === 1) return "Use-by tomorrow";
    return `Use-by in ${days} days`;
  };

  const failedTempAlerts = useMemo(() => {
    const todayStr = new Date(todayKey).toLocaleDateString();

    return equipment
      .filter((eq) => eq.type === "Fridge" || eq.type === "Freezer")
      .map((eq) => {
        const recs = Array.isArray(eq.records) ? eq.records : [];

        const todaysRecords = recs.filter((r) => r?.date === todayStr);

        if (!todaysRecords.length) return null;

        const latest = todaysRecords[todaysRecords.length - 1];

        const temp = Number(latest?.temp);

        if (Number.isNaN(temp)) return null;

        const failed =
          eq.type === "Fridge"
            ? temp < TEMP_LIMITS.Fridge.min || temp > TEMP_LIMITS.Fridge.max
            : temp > TEMP_LIMITS.Freezer.max;

        if (!failed) return null;

        return {
          id: `${eq.id}-${latest.date}`,
          equipmentName: eq.name || eq.type || "Equipment",
          equipmentType: eq.type,
          temp,
          corrective:
            latest.corrective ||
            latest.correctiveAction ||
            "Corrective action needed",
        };
      })
      .filter(Boolean);
  }, [equipment, todayKey]);

  const updateStockBatchUseBy = async (batchId, useByDate) => {
    if (!useByDate) {
      alert("Please choose a use-by date first.");
      return;
    }

    try {
      await updateDoc(doc(db, "stockBatches", batchId), {
        useByDate,
        useBy: useByDate,
        expiryDate: useByDate,
        needsUseByReview: false,
        updatedAt: serverTimestamp(),
      });

      setStockUseByDrafts((prev) => {
        const next = { ...prev };
        delete next[batchId];
        return next;
      });
    } catch (error) {
      console.error("Error updating stock batch use-by date:", error);
      alert("Failed to update use-by date.");
    }
  };

  const acknowledgeStockRisk = async (batch) => {
    if (!batch?.id || !batch.useByDate) return;

    try {
      await updateDoc(doc(db, "stockBatches", batch.id), {
        acknowledgedUseByRisk: true,

        acknowledgedUseByDate: batch.useByDate,

        acknowledgedAt: serverTimestamp(),

        acknowledgedBy:
          user?.name || user?.displayName || user?.email || "Unknown",

        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error("Error acknowledging stock risk:", error);

      alert("Failed to acknowledge stock risk.");
    }
  };

  const quickAdjustStockBatch = async (batch, type, qtyToAdjust) => {
    const availableQty = Number(batch.quantityRemaining ?? batch.quantity ?? 0);
    const qty = Number(qtyToAdjust);

    if (!batch?.id || !batch.stockItemId || !Number.isFinite(qty) || qty <= 0) {
      alert("Enter a valid quantity first.");
      return;
    }

    if (qty > availableQty) {
      alert(`Only ${availableQty} ${batch.measurement || "unit"} remaining.`);
      return;
    }

    try {
      const newRemaining = availableQty - qty;

      await updateDoc(doc(db, "stockBatches", batch.id), {
        quantityRemaining: newRemaining,
        status: newRemaining <= 0 ? "closed" : "active",
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, "stockItems", batch.stockItemId), {
        quantity: increment(-qty),
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, "stockMovements"), {
        stockItemId: batch.stockItemId,
        stockItemName: batch.stockItemName || batch.itemName || "Stock item",
        type,
        quantity: qty,
        measurement: batch.measurement || "unit",
        supplier: batch.supplier || null,
        location: batch.location || null,
        wasteReason: type === "waste" ? "Dashboard alert" : null,
        source: "dashboard-alert",
        site: selectedSite,
        createdAt: serverTimestamp(),
        createdBy: user?.name || user?.displayName || user?.email || "Unknown",
        createdByUid: user?.uid || user?.id || null,
      });

      if (type === "waste") {
        await addDoc(collection(db, "wasteLogs"), {
          site: selectedSite,
          item: batch.stockItemName || batch.itemName || "Stock item",
          qty,
          unit: batch.measurement || "unit",
          reason: "Dashboard alert",
          notes: "Auto-created from dashboard alert",
          stockItemId: batch.stockItemId,
          source: "dashboard-alert",
          createdAt: serverTimestamp(),
          createdBy: user?.name || user?.uid || "Unknown",
          createdByUid: user?.uid || null,
        });
      }

      setStockActionDrafts((prev) => ({ ...prev, [batch.id]: "" }));
    } catch (error) {
      console.error("Error adjusting stock batch:", error);
      alert("Failed to update stock batch.");
    }
  };

  const resetSite = () => {
    setSelectedSite(null);
    setDataState({});
    setDashboardError("");
    setActiveSection(null);
    setGoodsInContext(null);
    setEditDashboard(false);
    setDashboardConfig(null);
    setChecklists([]);
    setLegacyChecklists([]);
    setTemplates([]);
    setSiteTemplates([]);
    setCompleted([]);
    setEquipment([]);
    setCleanLogs([]);
    setStockBatches([]);
    setOpeningComplete(false);
    setOpeningBypassed(false);
  };

  const sections = useMemo(
    () => [
      { label: "Dashboard", key: "dashboard", icon: <FaHome size={17} /> },
      {
        label: "Checklists",
        key: "checklists",
        icon: <FaClipboardCheck size={17} />,
        color: "#267a66",
      },
      {
        label: "Temp Checks",
        key: "temp",
        icon: <FaThermometerHalf size={17} />,
        color: "#dc2626",
      },
      {
        label: "Fridge Log",
        key: "fridgeLog",
        icon: <FaThermometerHalf size={17} />,
        color: "#0284c7",
      },
      {
        label: "Waste Log",
        key: "wasteLog",
        icon: <FaTrashAlt size={17} />,
        color: "#111827",
      },
      {
        label: "My Rota",
        key: "myRota",
        icon: <FaRegCalendarCheck size={17} />,
        color: "#111827",
      },
      {
        label: "How To",
        key: "howto",
        icon: <FaUtensils size={17} />,
        color: "#111827",
      },
      {
        label: "Cleaning",
        key: "cleaning",
        icon: <FaBroom size={17} />,
        color: "#267a66",
      },
      {
        label: "Cooking & Cooling",
        key: "cooking",
        icon: <FaDrumstickBite size={17} />,
        color: "#f59e0b",
      },

      {
        label: "Goods In",
        key: "goodsIn",
        icon: <FaTruckLoading size={17} />,
        color: "#1b6858",
      },

      {
        label: "Pre Orders",
        key: "preOrders",
        icon: <FaClock size={17} />,
        color: "#1b604e",
      },
      {
        label: "Production Schedule",
        key: "production",
        icon: <FaClock size={17} />,
        color: "#1b604e",
      },

      {
        label: "Stock",
        key: "stock",
        icon: <FaBoxes size={17} />,
        color: "#7c3aed",
      },

      {
        label: "Reports",
        key: "reports",
        icon: <FaChartBar size={17} />,
        color: "#9333ea",
      },
      {
        label: "Dishes",
        key: "dishes",
        icon: <FaUtensils size={17} />,
        color: "#0284c7",
      },
      {
        label: "Staff Training",
        key: "training",
        icon: <FaUserGraduate size={17} />,
        color: "#0284c7",
      },
      ...(isManager
        ? [
            {
              label: "Staff",
              key: "staff",
              icon: <FaUserCheck size={17} />,
              color: "#111827",
            },
          ]
        : []),
      {
        label: "HACCP Dashboard",
        key: "haccpDashboard",
        icon: <FaExclamationTriangle size={17} />,
        color: "#267a66",
      },
      {
        label: "CCPs",
        key: "ccp",
        icon: <FaExclamationTriangle size={17} />,
        color: "#dc2626",
      },
      {
        label: "Add Equipment",
        key: "equipment",
        icon: <FaTools size={17} />,
        color: "#111827",
      },

      ...(isManager
        ? [
            {
              label: "Admin",
              key: "admin",
              icon: <FaTools size={17} />,
              color: "#111827",
            },
          ]
        : []),
    ],
    [isManager],
  );

  const defaultDashboardSections = useMemo(
    () => [
      ...sections.filter((s) => s.key !== "dashboard"),
      {
        label: "Opening Checklist",
        key: "shortcutOpeningChecklist",
        icon: <FaClipboardCheck size={17} />,
        color: "#1d6d58",
        shortcutTo: "checklists",
        helper: "Jump straight to checklists",
      },
      {
        label: "Use-by Issues",
        key: "shortcutUseByIssues",
        icon: <FaExclamationTriangle size={17} />,
        color: "#f59e0b",
        shortcutTo: "stock",
        helper: `${stockAlerts.length} issue${stockAlerts.length === 1 ? "" : "s"}`,
      },
      {
        label: "Failed Temps",
        key: "shortcutFailedTemps",
        icon: <FaThermometerHalf size={17} />,
        color: "#dc2626",
        shortcutTo: "temp",
        helper: `${todayCompliance.t.total - todayCompliance.t.pass} today`,
      },
      {
        label: "Fridge Log Today",
        key: "shortcutFridgeLogToday",
        icon: <FaThermometerHalf size={17} />,
        color: "#0284c7",
        shortcutTo: "fridgeLog",
        helper: "Open fridge records",
      },
      ...customReports.map((report) => ({
        label: report.title || "Custom Report",

        key: `customReport_${report.id}`,

        icon: <FaChartBar size={17} />,

        color: "#9333ea",

        shortcutTo: "reports",

        type: "customReport",
        report,
        helper: `${report.period || "Custom"} · ${(report.metrics || []).length} metric(s)`,
      })),
    ],
    [
      sections,
      stockAlerts.length,
      todayCompliance.t.total,
      todayCompliance.t.pass,
      customReports,
    ],
  );

  const dashboardConfigId = selectedSite
    ? `${selectedSite}_${user?.uid || user?.email || user?.name || "default"}`
    : null;

  const dashboardConfigRef = dashboardConfigId
    ? doc(db, "dashboardConfigs", dashboardConfigId)
    : null;

  const dashboardSections = useMemo(() => {
    if (!dashboardConfig) return defaultDashboardSections;

    const map = new Map(defaultDashboardSections.map((s) => [s.key, s]));

    const ordered = (dashboardConfig.order || [])
      .map((key) => map.get(key))
      .filter(Boolean);

    const missing = defaultDashboardSections.filter(
      (s) => !(dashboardConfig.order || []).includes(s.key),
    );

    return [...ordered, ...missing];
  }, [dashboardConfig, defaultDashboardSections]);

  const enabledDashboardKeys = useMemo(() => {
    const savedKeys = dashboardConfig?.enabledKeys;
    if (!savedKeys) return defaultDashboardSections.map((s) => s.key);
    // Show this new tile on older saved dashboards; later ON/OFF choices are respected.
    if (!(dashboardConfig.order || []).includes("production")) {
      return Array.from(new Set([...savedKeys, "production"]));
    }
    return savedKeys;
  }, [dashboardConfig, defaultDashboardSections]);

  const saveDashboardConfig = async (nextConfig) => {
    if (!dashboardConfigRef) return;

    setDashboardConfig(nextConfig);

    try {
      await setDoc(
        dashboardConfigRef,
        {
          ...nextConfig,
          site: selectedSite,
          userId: user?.uid || user?.email || user?.name || "default",
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
      setDashboardError("");
    } catch {
      setDashboardError(
        "Your dashboard changes couldn’t be saved. Please try again.",
      );
    }
  };

  const toggleWidget = async (key) => {
    const currentEnabled = enabledDashboardKeys;

    const nextEnabled = currentEnabled.includes(key)
      ? currentEnabled.filter((k) => k !== key)
      : [...currentEnabled, key];

    await saveDashboardConfig({
      order: dashboardSections.map((s) => s.key),
      enabledKeys: nextEnabled,
    });
  };

  const handleDashboardDragEnd = async (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = dashboardSections.findIndex((s) => s.key === active.id);
    const newIndex = dashboardSections.findIndex((s) => s.key === over.id);

    if (oldIndex < 0 || newIndex < 0) return;

    const newSections = arrayMove(dashboardSections, oldIndex, newIndex);

    await saveDashboardConfig({
      order: newSections.map((s) => s.key),
      enabledKeys: enabledDashboardKeys,
    });
  };

  const openSection = (sectionKey) => {
    if (sectionKey === "dashboard") return setActiveSection(null);
    if (openingLocked && !allowedBeforeOpening.includes(sectionKey)) {
      setActiveSection(null);
      return;
    }

    if (sectionKey === "goodsIn") setGoodsInContext(null);
    if (sectionKey === "dashboard") return setActiveSection(null);
    setActiveSection(sectionKey);
  };

  const openDashboardWidget = (sec) => {
    if (sec.shortcutTo) return openSection(sec.shortcutTo);
    return openSection(sec.key);
  };
  const bypassOpening = async () => {
    await addDoc(collection(db, "shiftLogs"), {
      site: selectedSite,

      userId: user?.uid || null,

      userName: user?.name || user?.email || "Unknown",

      role: user?.role || "Unknown",

      type: "opening-bypassed",

      createdAt: serverTimestamp(),
    });

    setOpeningBypassed(true);
  };

  const defaultDashboardKeys = useMemo(
    () => defaultDashboardSections.map((section) => section.key),
    [defaultDashboardSections],
  );
  const dashboardKeysSignature = defaultDashboardKeys.join("|");
  useEffect(() => {
    if (!dashboardConfigId) return;
    let cancelled = false;
    getDoc(doc(db, "dashboardConfigs", dashboardConfigId))
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setDashboardConfig(null);
          return;
        }
        const saved = snap.data();
        const keys = dashboardKeysSignature.split("|");
        const order = saved.order || [];
        setDashboardConfig({
          ...saved,
          order: [
            ...order.filter((key) => keys.includes(key)),
            ...keys.filter((key) => !order.includes(key)),
          ],
          enabledKeys: Array.isArray(saved.enabledKeys)
            ? saved.enabledKeys.filter((key) => keys.includes(key))
            : keys,
        });
      })
      .catch(() => {
        if (!cancelled)
          setDashboardError(
            "Saved dashboard preferences couldn’t load. Showing your default tools.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [dashboardConfigId, dashboardKeysSignature]);

  const loading = Object.keys(dataState).length < 8;
  const recordsError = Object.values(dataState).includes("error");
  const openingLoading =
    !dataState.completed ||
    !dataState.templates ||
    !dataState.siteTemplates ||
    !dataState.legacy;
  const openingError = [
    "completed",
    "templates",
    "siteTemplates",
    "legacy",
  ].some((key) => dataState[key] === "error");
  if (!selectedSite)
    return (
      <VenuePicker
        sites={sites}
        user={user}
        onSelect={setSelectedSite}
        onLogout={onLogout}
      />
    );

  return (
    <AppShell
      user={user}
      siteLabel={selectedSiteLabel}
      activeSection={activeSection}
      sections={sections}
      onNavigate={openSection}
      onChangeSite={resetSite}
      onLogout={onLogout}
      openingLocked={openingLocked}
      allowedBeforeOpening={allowedBeforeOpening}
    >
      {(openingLocked || openingLoading || openingError) &&
      !allowedBeforeOpening.includes(activeSection) ? (
        <OpeningGate
          siteLabel={selectedSiteLabel}
          isManager={isManager}
          onOpen={openSection}
          onOverride={bypassOpening}
          onChangeSite={resetSite}
          loading={openingLoading}
          error={openingError}
        />
      ) : (
        <ModuleBoundary
          key={activeSection || "dashboard"}
          onBack={() => setActiveSection(null)}
        >
          <Suspense
            fallback={
              <div className="ss-loading" role="status">
                <span className="ss-loading-dot" />
                Loading your workspace…
              </div>
            }
          >
            <div className={activeSection ? "ss-module" : "ss-dashboard-wrap"}>
              {activeSection === "checklists" ? (
                <ChecklistSection
                  goBack={() => setActiveSection(null)}

                  site={selectedSite}

                  user={user}

                  preOpeningMode={openingLocked}

                  onOpenGoodsIn={({ supplier, deliveryDate }) => {
                    setGoodsInContext({
                      fromOpening: true,

                      returnTo: "checklists",

                      supplier: supplier || "",

                      deliveryDate: deliveryDate || "",
                    });

                    setActiveSection("goodsIn");
                  }}

                  onOpeningComplete={() => {
                    setOpeningComplete(true);

                    setGoodsInContext(null);

                    setActiveSection(null);
                  }}
                />
              ) : activeSection === "equipment" ? (
                <EquipmentManager
                  goBack={() => setActiveSection(null)}
                  tempChecks={tempChecks}
                  setTempChecks={setTempChecks}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "temp" ? (
                <TempSection
                  goBack={() => setActiveSection(null)}
                  tempChecks={tempChecks.filter(
                    (e) =>
                      selectedSiteKeys.includes(e.site) &&
                      (e.type === "Fridge" || e.type === "Freezer"),
                  )}
                  setTempChecks={setTempChecks}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "fridgeLog" ? (
                <FridgeLogSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  equipment={equipment}
                />
              ) : activeSection === "wasteLog" ? (
                <WasteLogSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "howto" ? (
                <HowToSection
                  site={selectedSite}
                  user={user}
                  goBack={() => setActiveSection(null)}
                />
              ) : activeSection === "cleaning" ? (
                <CleaningSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  cleaningRecords={cleaningRecords}
                  setCleaningRecords={setCleaningRecords}
                />
              ) : activeSection === "cooking" ? (
                <CookingSection
                  goBack={() => setActiveSection(null)}
                  cookingEquipment={tempChecks.filter(
                    (e) =>
                      selectedSiteKeys.includes(e.site) && e.type === "Cooking",
                  )}
                  setTempChecks={setTempChecks}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "goodsIn" ? (
                <GoodsInSection
                  goBack={() => {
                    const returnTo = goodsInContext?.returnTo;

                    setGoodsInContext(null);

                    setActiveSection(
                      returnTo === "checklists" ? "checklists" : null,
                    );
                  }}

                  site={selectedSite}

                  user={user}

                  initialDeliveryDate={goodsInContext?.deliveryDate || ""}

                  initialSupplier={goodsInContext?.supplier || ""}

                  openingMode={goodsInContext?.fromOpening === true}

                  onDeliverySaved={() => {
                    setGoodsInContext(null);

                    setActiveSection("checklists");
                  }}
                />
              ) : activeSection === "production" ? (
                <ProductionSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  isManager={isManager}
                />
              ) : activeSection === "preOrders" ? (
                <PreOrdersSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "stock" ? (
                <StockSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "reports" ? (
                <Reports
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "ccp" ? (
                <CCPSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "haccpDashboard" ? (
                <HaccpDashboard
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                />
              ) : activeSection === "dishes" ? (
                <DishesSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "training" ? (
                <StaffTrainingSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : activeSection === "myRota" ? (
                <MyRota goBack={() => setActiveSection(null)} user={user} />
              ) : activeSection === "staff" ? (
                <StaffManager
                  goBack={() => setActiveSection(null)}
                  user={user}
                />
              ) : activeSection === "admin" ? (
                <AdminSection
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                />
              ) : (
                <Dashboard
                  user={user}
                  siteLabel={selectedSiteLabel}
                  overview={overview}
                  overviewMode={overviewMode}
                  setOverviewMode={setOverviewMode}
                  compliance={todayCompliance}
                  failedTemps={failedTempAlerts}
                  stockAlerts={stockAlerts}
                  stockAlertLabel={stockAlertLabel}
                  stockUseByDrafts={stockUseByDrafts}
                  setStockUseByDrafts={setStockUseByDrafts}
                  stockActionDrafts={stockActionDrafts}
                  setStockActionDrafts={setStockActionDrafts}
                  updateUseBy={updateStockBatchUseBy}
                  adjustStock={quickAdjustStockBatch}
                  acknowledgeStock={acknowledgeStockRisk}
                  daysUntil={daysUntil}
                  onOpen={openSection}
                  editDashboard={editDashboard}
                  setEditDashboard={setEditDashboard}
                  error={recordsError}
                  loading={loading}
                >
                  {dashboardError && (
                    <p className="ss-message ss-message-error" role="alert">
                      {dashboardError}
                    </p>
                  )}
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDashboardDragEnd}
                  >
                    <SortableContext
                      items={dashboardSections.map((section) => section.key)}
                      strategy={rectSortingStrategy}
                    >
                      <div className="ss-tools-grid">
                        {dashboardSections
                          .filter(
                            (section) =>
                              editDashboard ||
                              (enabledDashboardKeys.includes(section.key) &&
                                (section.type !== "customReport" ||
                                  section.report?.previewData?.length > 0)),
                          )
                          .map((section) => (
                            <SortableDashboardTile
                              key={section.key}
                              sec={section}
                              openSection={openDashboardWidget}
                              editMode={editDashboard}
                              enabled={enabledDashboardKeys.includes(
                                section.key,
                              )}
                              toggleWidget={toggleWidget}
                            />
                          ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                </Dashboard>
              )}
            </div>
          </Suspense>
        </ModuleBoundary>
      )}
    </AppShell>
  );
};
export default SitePage;
