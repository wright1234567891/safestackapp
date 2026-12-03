// src/components/SitePage.jsx
import React, {
  useEffect,
  useMemo,
  useState,
  useRef,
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
  runTransaction,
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
import {
  recordDate,
  londonDay,
  labelDate,
  checklistOverview,
  stockOverview,
  equipmentOverview,
  recentOverviewRecords,
} from "./dashboardOverview";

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

const toDate = recordDate;
const isSameDay = (a, b) => Boolean(a && b && londonDay(a) === londonDay(b));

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
  disabled = false,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sec.key, disabled: !editMode || disabled });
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
            disabled={disabled}
            {...attributes}
            {...listeners}
            aria-label={"Move " + sec.label}
          >
            <FaGripVertical />
          </button>
          <button
            className="ss-tool-visibility"
            disabled={disabled}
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
  const [overviewClock, setOverviewClock] = useState(() => Date.now());
  const todayKey = londonDay(new Date(Math.max(overviewClock, Date.now())));
  useEffect(() => {
    const timer = window.setInterval(() => setOverviewClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const [activeSection, setActiveSection] = useState(null);
  const [goodsInContext, setGoodsInContext] = useState(null);
  const [checklistContext, setChecklistContext] = useState(null);
  const [cookingContext, setCookingContext] = useState(null);
  useEffect(() => {
    if (
      checklistContext &&
      !checklistContext.id &&
      !["checklists", "goodsIn"].includes(activeSection)
    )
      setChecklistContext(null);
  }, [activeSection, checklistContext]);

  const [templates, setTemplates] = useState([]);
  const [siteTemplates, setSiteTemplates] = useState([]);
  const [legacyChecklists, setLegacyChecklists] = useState([]);
  const [completed, setCompleted] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [cleanLogs, setCleanLogs] = useState([]);
  const [stockBatches, setStockBatches] = useState([]);
  const [stockItems, setStockItems] = useState([]);
  const [goodsInRecords, setGoodsInRecords] = useState([]);
  const [checklists, setChecklists] = useState([]);
  const [customReports, setCustomReports] = useState([]);

  const [tempChecks, setTempChecks] = useState([]);
  const [cleaningRecords, setCleaningRecords] = useState([]);

  const [overviewMode, setOverviewMode] = useState("DAILY");
  const [editDashboard, setEditDashboard] = useState(false);
  const [dashboardConfig, setDashboardConfig] = useState(null);
  const [stockUseByDrafts, setStockUseByDrafts] = useState({});
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [preferencesAttempt, setPreferencesAttempt] = useState(0);
  const [dashboardSaving, setDashboardSaving] = useState(false);
  const dashboardSaveInFlight = useRef(false);
  const preferenceVenue = useRef(selectedSite);
  useEffect(() => {
    preferenceVenue.current = selectedSite;
  }, [selectedSite]);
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
    let active = true;
    const subscribe = (key, source, onValue, onError) =>
      onSnapshot(
        source,
        (snapshot) => {
          if (!active) return;
          onValue(snapshot);
          setDataState((previous) => ({ ...previous, [key]: "ready" }));
        },
        (error) => {
          if (!active) return;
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

    const unsubStockItems = subscribe(
      "stockItems",
      collection(db, "stockItems"),
      (snap) =>
        setStockItems(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(filterForSelectedSite),
        ),
      () => setStockItems([]),
    );
    const unsubGoodsIn = subscribe(
      "goodsIn",
      collection(db, "goodsIn"),
      (snap) =>
        setGoodsInRecords(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(filterForSelectedSite),
        ),
      () => setGoodsInRecords([]),
    );

    const unsubCustomReports = subscribe(
      "reports",

      query(collection(db, "customReports"), where("site", "==", selectedSite)),

      (snap) =>
        setCustomReports(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),

      () => setCustomReports([]),
    );

    return () => {
      active = false;
      unsubStockItems();
      unsubGoodsIn();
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

  const overview = useMemo(
    () =>
      checklistOverview(
        checklists,
        completed,
        overviewMode,
        new Date(Math.max(overviewClock, Date.now())),
      ),
    [checklists, completed, overviewMode, overviewClock],
  );

  useEffect(() => {
    if (!selectedSite) return;

    const openingDoneToday = completed.some((c) => {
      const title = (c.title || c.checklistTitle || "").toLowerCase();
      const isOpening = title.includes("opening");

      const d = toDate(c.completedAt || c.createdAt);
      const doneToday = d
        ? d.getTime() <= Date.now() + 1000 && isSameDay(d, new Date())
        : false;

      return isOpening && doneToday;
    });

    setOpeningComplete(openingDoneToday);
  }, [selectedSite, completed, todayKey]);

  const temperatureSummary = useMemo(
    () =>
      equipmentOverview(
        equipment,
        new Date(Math.max(overviewClock, Date.now())),
      ),
    [equipment, overviewClock],
  );
  const failedTempAlerts = temperatureSummary.failed;
  const stockSummary = useMemo(
    () =>
      stockOverview(
        stockBatches,
        stockItems,
        new Date(Math.max(overviewClock, Date.now())),
      ),
    [stockBatches, stockItems, overviewClock],
  );
  const stockAlerts = stockSummary.alerts;
  const recentRecords = useMemo(
    () =>
      recentOverviewRecords(
        completed,
        cleanLogs,
        temperatureSummary.logs,
        goodsInRecords,
        new Date(Math.max(overviewClock, Date.now())),
      ),
    [
      completed,
      cleanLogs,
      temperatureSummary.logs,
      goodsInRecords,
      overviewClock,
    ],
  );

  const updateStockBatchUseBy = async (batchId, value) => {
    const confirmed = labelDate(value);
    if (!confirmed)
      throw new Error("Enter the confirmed date shown on this batch's label.");
    const batchRef = doc(db, "stockBatches", batchId);
    const movementRef = doc(collection(db, "stockMovements"));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(batchRef);
      if (!snapshot.exists())
        throw new Error(
          "This batch has been removed. Reopen Stock to review its records.",
        );
      const batch = snapshot.data();
      if (!filterForSelectedSite(batch) || !batch.stockItemId)
        throw new Error(
          "This batch is not linked to a stock item at this venue.",
        );
      const itemSnapshot = await transaction.get(
        doc(db, "stockItems", batch.stockItemId),
      );
      if (!itemSnapshot.exists() || !filterForSelectedSite(itemSnapshot.data()))
        throw new Error(
          "The linked stock item is no longer available at this venue.",
        );
      if (
        String(batch.status || "active").toLowerCase() === "closed" ||
        !Number.isFinite(Number(batch.quantityRemaining ?? batch.quantity)) ||
        !(Number(batch.quantityRemaining ?? batch.quantity) > 0)
      )
        throw new Error(
          "This batch no longer has active stock. Review it in Stock.",
        );
      const item = itemSnapshot.data();
      transaction.update(batchRef, {
        useByDate: confirmed,
        useBy: confirmed,
        expiryDate: confirmed,
        needsUseByReview: false,
        acknowledgedUseByRisk: false,
        updatedAt: serverTimestamp(),
        updatedBy: user?.name || "Staff",
      });
      transaction.set(movementRef, {
        site: selectedSite,
        stockItemId: batch.stockItemId,
        stockItemName: item.name || batch.stockItemName || "Stock item",
        measurement: batch.measurement || item.measurement || "unit",
        type: "date-review",
        quantity: 0,
        batchId,
        previousUseByDate: batch.useByDate || null,
        useByDate: confirmed,
        notes: "Confirmed batch label date reviewed from Overview",
        source: "dashboard-overview",
        createdAt: serverTimestamp(),
        createdBy: user?.name || user?.displayName || "Staff",
        createdByUid: user?.uid || user?.id || null,
      });
    });
    setStockUseByDrafts((previous) => {
      const next = { ...previous };
      delete next[batchId];
      return next;
    });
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
    setStockItems([]);
    setGoodsInRecords([]);
    setCustomReports([]);
    setStockUseByDrafts({});
    setOverviewMode("DAILY");
    setPreferencesReady(false);
    setPreferencesLoading(true);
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
        helper:
          dataState.stock === "ready" && dataState.stockItems === "ready"
            ? `${stockAlerts.length} batch date issue${stockAlerts.length === 1 ? "" : "s"}`
            : "Stock records unavailable",
      },
      {
        label: "Failed Temps",
        key: "shortcutFailedTemps",
        icon: <FaThermometerHalf size={17} />,
        color: "#dc2626",
        shortcutTo: "temp",
        helper:
          dataState.equipment === "ready"
            ? `${failedTempAlerts.length} latest reading${failedTempAlerts.length === 1 ? "" : "s"} outside limits`
            : "Temperature records unavailable",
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
      failedTempAlerts.length,
      customReports,
      dataState.stock,
      dataState.stockItems,
      dataState.equipment,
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

  const coreDashboardSections = dashboardSections.filter((section) =>
    sections.some(
      (tool) => tool.key === section.key && tool.key !== "dashboard",
    ),
  );
  const widgetSections = dashboardSections.filter(
    (section) => !sections.some((tool) => tool.key === section.key),
  );
  const favouriteDashboardKeys = (() => {
    const valid = new Set(coreDashboardSections.map((section) => section.key));
    if (Array.isArray(dashboardConfig?.favouriteKeys))
      return [...new Set(dashboardConfig.favouriteKeys)]
        .filter((key) => valid.has(key) && enabledDashboardKeys.includes(key))
        .slice(0, 6);
    if (dashboardConfig?.order?.length)
      return coreDashboardSections
        .filter((section) => enabledDashboardKeys.includes(section.key))
        .slice(0, 6)
        .map((section) => section.key);
    return [
      "checklists",
      "temp",
      "goodsIn",
      "stock",
      "cleaning",
      "reports",
    ].filter((key) => valid.has(key) && enabledDashboardKeys.includes(key));
  })();

  const saveDashboardConfig = async (nextConfig) => {
    if (
      !dashboardConfigRef ||
      dashboardSaveInFlight.current ||
      !preferencesReady
    )
      return;
    dashboardSaveInFlight.current = true;
    setDashboardSaving(true);
    const previous = dashboardConfig;
    const merged = { ...dashboardConfig, ...nextConfig };
    setDashboardConfig(merged);
    try {
      await setDoc(
        dashboardConfigRef,
        {
          ...merged,
          site: selectedSite,
          userId: user?.uid || user?.email || user?.name || "default",
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
      if (preferenceVenue.current === selectedSite) setDashboardError("");
    } catch {
      if (preferenceVenue.current !== selectedSite) return;
      setDashboardConfig(previous);
      setDashboardError(
        "Your dashboard preferences couldn't be saved. The previous settings have been restored. Please try again.",
      );
    } finally {
      dashboardSaveInFlight.current = false;
      setDashboardSaving(false);
    }
  };
  const toggleFavourite = async (key) => {
    if (!coreDashboardSections.some((section) => section.key === key)) return;
    const exists = favouriteDashboardKeys.includes(key);
    if (!exists && favouriteDashboardKeys.length >= 6) {
      setDashboardError(
        "Choose up to six shortcuts. Remove a star before adding another tool.",
      );
      return;
    }
    await saveDashboardConfig({
      order: dashboardSections.map((section) => section.key),
      enabledKeys: exists
        ? enabledDashboardKeys
        : [...new Set([...enabledDashboardKeys, key])],
      favouriteKeys: exists
        ? favouriteDashboardKeys.filter((id) => id !== key)
        : [...favouriteDashboardKeys, key],
    });
  };
  const moveFavourite = async (key, direction) => {
    const index = favouriteDashboardKeys.indexOf(key),
      next = index + direction;
    if (index < 0 || next < 0 || next >= favouriteDashboardKeys.length) return;
    await saveDashboardConfig({
      favouriteKeys: arrayMove(favouriteDashboardKeys, index, next),
    });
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
    setPreferencesLoading(true);
    setPreferencesReady(false);
    setDashboardError("");
    getDoc(doc(db, "dashboardConfigs", dashboardConfigId))
      .then((snap) => {
        if (cancelled) return;
        setPreferencesReady(true);
        if (!snap.exists()) {
          setDashboardConfig(null);
          return;
        }
        const saved = snap.data();
        const keys = dashboardKeysSignature.split("|");
        const order = Array.isArray(saved.order)
          ? [...new Set(saved.order)]
          : [];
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
            "Saved dashboard preferences could not load. Default tools are shown; retry before changing your shortcuts.",
          );
      })
      .finally(() => {
        if (!cancelled) setPreferencesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dashboardConfigId, dashboardKeysSignature, preferencesAttempt]);

  const requiredDashboardSources = [
    "siteTemplates",
    "templates",
    "legacy",
    "completed",
    "equipment",
    "cleaning",
    "stock",
    "stockItems",
  ];
  const loading = requiredDashboardSources.some((key) => !dataState[key]);
  const recordsError = requiredDashboardSources.some(
    (key) => dataState[key] === "error",
  );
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
                  goBack={() => {
                    setActiveSection(checklistContext?.returnTo || null);
                    setChecklistContext(null);
                  }}
                  initialChecklistId={checklistContext?.id || ""}
                  initialChecklistSource={checklistContext?.source || ""}
                  returnToHaccp={
                    checklistContext?.returnTo === "haccpDashboard"
                  }
                  onInitialChecklistOpened={() =>
                    setChecklistContext((old) =>
                      old ? { ...old, id: "" } : null,
                    )
                  }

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
                  goBack={() => {
                    setActiveSection(cookingContext?.returnTo || null);
                    setCookingContext(null);
                  }}
                  initialProcessType={cookingContext?.processType || ""}
                  returnToHaccp={cookingContext?.returnTo === "haccpDashboard"}
                  onInitialProcessOpened={() =>
                    setCookingContext((old) =>
                      old ? { ...old, processType: "" } : null,
                    )
                  }
                  onOpenHaccp={() => {
                    setActiveSection("haccpDashboard");
                    setCookingContext(null);
                  }}
                  onOpenCcp={() => {
                    setActiveSection("ccp");
                    setCookingContext(null);
                  }}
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
                  key={selectedSite}
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  onOpenHaccp={() => setActiveSection("haccpDashboard")}
                  onOpenCcp={() => setActiveSection("ccp")}
                />
              ) : activeSection === "ccp" ? (
                <CCPSection
                  key={selectedSite}
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  canManage={isManager}
                  onOpenHaccp={() => setActiveSection("haccpDashboard")}
                  onOpenReports={() => setActiveSection("reports")}
                />
              ) : activeSection === "haccpDashboard" ? (
                <HaccpDashboard
                  key={selectedSite}
                  goBack={() => setActiveSection(null)}
                  site={selectedSite}
                  user={user}
                  canManage={isManager}
                  onOpenCcp={() => setActiveSection("ccp")}
                  onOpenReports={() => setActiveSection("reports")}
                  onOpenCooking={(processType) => {
                    setCookingContext({
                      processType,
                      returnTo: "haccpDashboard",
                    });
                    setActiveSection("cooking");
                  }}
                  onOpenChecklists={(ref) => {
                    setChecklistContext({ ...ref, returnTo: "haccpDashboard" });
                    setActiveSection("checklists");
                  }}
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
                  temperatureSummary={temperatureSummary}
                  failedTemps={failedTempAlerts}
                  retainedStockBatches={stockSummary.retained}
                  invalidStockBalances={stockSummary.invalidBalances}
                  recentRecords={recentRecords}
                  recentRecordsIncomplete={
                    dataState.goodsIn === "error" || !dataState.goodsIn
                  }
                  tools={coreDashboardSections.map((section) => ({
                    ...section,
                    description: toolDescriptions[section.key],
                  }))}
                  favouriteKeys={favouriteDashboardKeys}
                  toggleFavourite={toggleFavourite}
                  moveFavourite={moveFavourite}
                  preferencesLoading={preferencesLoading}
                  preferencesReady={preferencesReady}
                  preferencesSaving={dashboardSaving}
                  preferencesError={dashboardError}
                  retryPreferences={() =>
                    setPreferencesAttempt((attempt) => attempt + 1)
                  }
                  widgetsError={dataState.reports === "error"}
                  hasSavedReports={widgetSections.some(
                    (section) =>
                      section.type === "customReport" &&
                      enabledDashboardKeys.includes(section.key) &&
                      section.report?.previewData?.length > 0,
                  )}
                  stockAlerts={stockAlerts}
                  stockUseByDrafts={stockUseByDrafts}
                  setStockUseByDrafts={setStockUseByDrafts}
                  updateUseBy={updateStockBatchUseBy}
                  onOpen={openSection}
                  editDashboard={editDashboard}
                  setEditDashboard={setEditDashboard}
                  error={recordsError}
                  loading={loading}
                >
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDashboardDragEnd}
                  >
                    <SortableContext
                      items={widgetSections.map((section) => section.key)}
                      strategy={rectSortingStrategy}
                    >
                      <div className="ss-tools-grid">
                        {widgetSections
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
                              disabled={dashboardSaving || !preferencesReady}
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
