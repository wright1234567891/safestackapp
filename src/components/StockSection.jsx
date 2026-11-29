// Complete replacement for src/components/StockSection.jsx.
import React, {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { db } from "../firebase";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";
import Select from "react-select";
import {
  FiArrowLeft,
  FiArrowRight,
  FiCheck,
  FiClock,
  FiEdit2,
  FiLink,
  FiMinus,
  FiPackage,
  FiPlus,
  FiFileText as FiScan,
  FiSearch,
  FiSettings,
  FiTrash2,
  FiTruck,
  FiUpload,
  FiX,
  FiAlertTriangle,
} from "react-icons/fi";

const GoodsInSection = lazy(() => import("./GoodsInSection"));
const EPSILON = 0.000001;
const MAX_INVOICE_LINES = 80;
const MAX_BULK_ITEMS = 50;
const MAX_BULK_ALLOCATIONS = 100;
const localDay = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (name) => parts.find((value) => value.type === name)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const dateValue = (value) => {
  if (!value) return "";
  if (value?.toDate) return localDay(value.toDate());
  if (value instanceof Date) return localDay(value);
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const date = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === text
    ? text
    : "";
};
const dayDifference = (date, today) =>
  dateValue(date)
    ? Math.round(
        (Date.parse(`${dateValue(date)}T12:00:00Z`) -
          Date.parse(`${today}T12:00:00Z`)) /
          86400000,
      )
    : null;
const dateLabel = (date) =>
  dateValue(date)
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      }).format(new Date(`${dateValue(date)}T12:00:00Z`))
    : "Not recorded";
const asDate = (value) =>
  value?.toDate
    ? value.toDate()
    : value?.seconds !== undefined
      ? new Date(value.seconds * 1000)
      : value instanceof Date
        ? value
        : typeof value === "string"
          ? new Date(value)
          : null;
const timestampLabel = (value) => {
  const date = asDate(value);
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      }).format(date)
    : "";
};
const normaliseName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const normaliseUnit = (value) => {
  const unit = normaliseName(value || "unit");
  return (
    {
      units: "unit",
      portions: "portion",
      slices: "slice",
      litres: "l",
      litre: "l",
      liters: "l",
      liter: "l",
      kilograms: "kg",
      kilogram: "kg",
      grams: "g",
      gram: "g",
      millilitres: "ml",
      millilitre: "ml",
    }[unit] || unit
  );
};
const wholeUnits = (unit) =>
  ["unit", "slice", "portion", "pack", "box", "bottle", "tray"].includes(
    normaliseUnit(unit),
  );
const validQuantity = (value, unit, allowZero = false) =>
  value !== null &&
  value !== undefined &&
  String(value).trim() !== "" &&
  Number.isFinite(Number(value)) &&
  (allowZero ? Number(value) >= 0 : Number(value) > 0) &&
  (!wholeUnits(unit) || Number.isInteger(Number(value)));
const roundQuantity = (value) =>
  Math.round((value + Number.EPSILON) * 1000000) / 1000000;
const qtyLabel = (value) =>
  Number.isFinite(Number(value))
    ? Number(value).toLocaleString("en-GB", { maximumFractionDigits: 3 })
    : "—";
const activeBatch = (batch) =>
  String(batch.status || "active").toLowerCase() !== "closed" &&
  Number(batch.quantityRemaining ?? batch.quantity ?? 0) > 0;
const batchRemaining = (batch) =>
  Number(batch.quantityRemaining ?? batch.quantity ?? 0);
const batchSort = (a, b) =>
  (dateValue(a.useByDate) || "9999").localeCompare(
    dateValue(b.useByDate) || "9999",
  ) || String(a.dateReceived || "").localeCompare(String(b.dateReceived || ""));
const batchStatus = (batch, today) => {
  const date = dateValue(batch.useByDate),
    days = dayDifference(date, today);
  if (!date)
    return {
      key: "missing",
      label: batch.useByDate ? "Date needs review" : "Date missing",
      tone: "amber",
      rank: 1,
    };
  if (days < 0)
    return { key: "expired", label: "Past use-by", tone: "red", rank: 0 };
  if (batch.needsUseByReview === true)
    return {
      key: "review",
      label: "Confirm label date",
      tone: "amber",
      rank: 1,
    };
  if (days === 0)
    return { key: "today", label: "Use-by today", tone: "amber", rank: 2 };
  if (days <= 3)
    return {
      key: "soon",
      label: days === 1 ? "Use-by tomorrow" : `Use-by in ${days} days`,
      tone: "amber",
      rank: 3,
    };
  return { key: "dated", label: dateLabel(date), tone: "neutral", rank: 4 };
};
// Bulk movements keep each item's measurement and consume named batches in
// use-by order. Missing or unconfirmed dates are never eligible for usage.
const bulkAvailability = (
  item,
  linked,
  type,
  choice,
  today,
  hasRecords = linked.length > 0,
) => {
  if (!item)
    return {
      available: 0,
      eligible: [],
      issue: "This item is no longer available.",
    };
  const unit = item.measurement || "unit";
  if (!validQuantity(item.quantity, unit, true))
    return {
      available: 0,
      eligible: [],
      issue: "Review this item's stock balance first.",
    };
  if (!hasRecords) {
    if (choice && choice !== "__auto__")
      return {
        available: 0,
        eligible: [],
        issue: "The selected batch is no longer available for this movement.",
      };
    return {
      available: Number(item.quantity),
      eligible: [],
      legacy: true,
      issue: Number(item.quantity) > 0 ? "" : "No stock remains for this item.",
    };
  }
  const active = linked.filter(activeBatch);
  const eligible = active
    .filter(
      (batch) =>
        validQuantity(batchRemaining(batch), unit) &&
        normaliseUnit(batch.measurement || unit) === normaliseUnit(unit) &&
        (type === "waste" ||
          !["expired", "missing", "review"].includes(
            batchStatus(batch, today).key,
          )),
    )
    .sort(batchSort);
  const chosen =
    choice && choice !== "__auto__"
      ? eligible.filter((batch) => batch.id === choice)
      : eligible;
  const available = roundQuantity(
    Math.min(
      Number(item.quantity),
      chosen.reduce((sum, batch) => sum + batchRemaining(batch), 0),
    ),
  );
  return {
    available,
    eligible,
    chosen,
    legacy: false,
    excluded: active.length - eligible.length,
    issue:
      available > 0
        ? ""
        : choice && choice !== "__auto__"
          ? "The selected batch is no longer available for this movement."
          : type === "usage"
            ? "No available batch has a confirmed current date and matching measurement."
            : "No available batch matches this item's measurement.",
  };
};
const allocateBulkMovement = (
  item,
  linked,
  type,
  choice,
  rawQuantity,
  today,
  hasRecords = linked.length > 0,
) => {
  const unit = item?.measurement || "unit";
  if (
    !item ||
    !validQuantity(rawQuantity, unit) ||
    Number(rawQuantity) > Number.MAX_SAFE_INTEGER
  )
    throw new Error(
      `Enter a positive quantity for ${item?.name || "each item"}. Counted units must be whole numbers.`,
    );
  const quantity = roundQuantity(Number(rawQuantity));
  const availability = bulkAvailability(
    item,
    linked,
    type,
    choice,
    today,
    hasRecords,
  );
  if (availability.issue)
    throw new Error(`${item.name}: ${availability.issue}`);
  if (quantity <= 0 || quantity > availability.available)
    throw new Error(
      `${item.name}: the quantity exceeds the stock available from the chosen batches. Check the latest balance.`,
    );
  if (availability.legacy) return [{ batch: null, quantity }];
  let remaining = quantity;
  const allocations = [];
  for (const batch of availability.chosen) {
    if (remaining <= 0) break;
    const take = roundQuantity(Math.min(remaining, batchRemaining(batch)));
    if (take > 0) allocations.push({ batch, quantity: take });
    remaining = roundQuantity(remaining - take);
  }
  if (remaining > 0)
    throw new Error(
      `${item.name}: its batch balance changed. Review the quantity and try again.`,
    );
  return allocations;
};
const unitOptions = (settings, ...extra) =>
  Array.from(
    new Set([
      ...(settings.length
        ? settings.map((row) => row.value).filter(Boolean)
        : ["unit", "slice", "portion", "pack", "kg", "g", "l", "ml"]),
      ...extra.filter(Boolean),
    ]),
  );
const venueLabel = (site) =>
  ({
    micklegate: "50 Micklegate",
    newgate: "12 Newgate",
    thorganby: "Thorganby Site",
    trailer: "Street Food Trailer",
    newsholme: "Newsholme Site",
    popups: "Pop up Locations",
  })[site] || site;
const actorName = (user) =>
  user?.name ||
  user?.displayName ||
  user?.email ||
  (typeof user === "string" ? user : "Staff");
const actorId = (user) => user?.uid || user?.id || null;
const requireSite = (row, site, description) => {
  if (!row || row.site !== site)
    throw new Error(
      `${description} is not available for this venue. Refresh and try again.`,
    );
};
const Button = ({
  children,
  kind = "neutral",
  className = "",
  type = "button",
  ...props
}) => (
  <button
    type={type}
    className={`stk-button stk-button--${kind} ${className}`}
    {...props}
  >
    {children}
  </button>
);
const Badge = ({ children, tone = "neutral" }) => (
  <span className={`stk-badge stk-badge--${tone}`}>{children}</span>
);
const Empty = ({ children }) => <div className="stk-empty">{children}</div>;
const freshEntry = (today) => ({
  name: "",
  quantity: "",
  measurement: "unit",
  location: "Ambient",
  supplier: "",
  received: today,
  useBy: "",
  price: "",
  haccpPoints: [],
});
const selectStyles = {
  control: (base) => ({
    ...base,
    borderRadius: 8,
    minHeight: 43,
    borderColor: "#dfe6dc",
    boxShadow: "none",
    fontSize: 14,
  }),
  menu: (base) => ({ ...base, color: "#243b33", zIndex: 20 }),
  option: (base, state) => ({
    ...base,
    color: "#243b33",
    background: state.isFocused ? "#eef3e9" : "#fff",
  }),
  multiValue: (base) => ({ ...base, background: "#eaf1e6" }),
};

// OCR suggestions are reviewed by a person before any records are written.
const parseMoney = (value) => {
  const match = String(value || "").match(/\d+(?:[.,]\d{2})?/);
  return match ? Number(match[0].replace(",", ".")) : null;
};
const parseReceiptText = (text, today) =>
  String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter(
      (line) =>
        !/\b(total|subtotal|vat|change|card|cash|balance)\b/i.test(line),
    )
    .map((line) => {
      const priceMatch =
        line.match(/£\s*\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})\s*£/i) ||
        line.match(/\b\d+[.,]\d{2}\b/);
      const weightMatch = line.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
      let name = line
        .replace(priceMatch?.[0] || "", "")
        .replace(weightMatch?.[0] || "", "")
        .replace(/\s{2,}/g, " ")
        .trim();
      name = name.replace(/^[•*]+\s*/, "");
      let quantity = 1,
        measurement = "unit";
      if (weightMatch) {
        quantity = Number(weightMatch[1].replace(",", "."));
        measurement = weightMatch[2].toLowerCase();
        if (measurement === "g") {
          quantity /= 1000;
          measurement = "kg";
        }
      }
      return {
        id: crypto.randomUUID(),
        selected: true,
        name,
        quantity: String(quantity),
        measurement,
        price: priceMatch ? parseMoney(priceMatch[0]) : "",
        location: "Ambient",
        useByDate: "",
        dateReceived: today,
        rawWeight: weightMatch?.[0] || "",
      };
    })
    .filter((row) => row.name.length >= 2);

export default function StockSection({ site, goBack, user }) {
  const [today, setToday] = useState(localDay);
  const [tab, setTab] = useState("inventory");
  const [view, setView] = useState("list");
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [batches, setBatches] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [haccpPoints, setHaccpPoints] = useState([]);
  const [adminOptions, setAdminOptions] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loadState, setLoadState] = useState({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [method, setMethod] = useState("goods");
  const [entry, setEntry] = useState(() => freshEntry(localDay()));
  const [movement, setMovement] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [editingBatch, setEditingBatch] = useState(null);
  const [dateEdit, setDateEdit] = useState(null);
  const [receiving, setReceiving] = useState(null);
  const [receivingLoading, setReceivingLoading] = useState(false);
  const [receivingError, setReceivingError] = useState("");
  const [sourceBatchId, setSourceBatchId] = useState(null);
  const sourceRequest = useRef(0);
  const ocrRequest = useRef(0);
  const [ocrRows, setOcrRows] = useState([]);
  const [ocrName, setOcrName] = useState("");
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState("");
  const [invoice, setInvoice] = useState(() => ({
    supplier: "",
    received: localDay(),
    reference: "",
  }));
  const [showClosed, setShowClosed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bulkSelection, setBulkSelection] = useState([]);
  const [bulk, setBulk] = useState(null);
  const stockFeedback = useRef(null);

  useEffect(() => {
    if (view === "bulk" && error) stockFeedback.current?.focus();
  }, [error, view]);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(localDay()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!site) return;
    setLoadState({});
    setItems([]);
    setBatches([]);
    setEquipment([]);
    setSuppliers([]);
    setHaccpPoints([]);
    setAdminOptions([]);
    setMovements([]);
    setView("list");
    setSelectedId(null);
    setError("");
    setNotice("");
    setMovement(null);
    setBulkSelection([]);
    setBulk(null);
    setEntry(freshEntry(localDay()));
    setOcrRows([]);
    setOcrName("");
    setOcrError("");
    setOcrLoading(false);
    setEditingItem(null);
    setEditingBatch(null);
    setDateEdit(null);
    setReceiving(null);
    setSourceBatchId(null);
    setReceivingError("");
    setReceivingLoading(false);
    setSearch("");
    setTab("inventory");
    setMethod("goods");
    setInvoice({ supplier: "", received: localDay(), reference: "" });
    let active = true;
    const requests = { source: sourceRequest, ocr: ocrRequest };
    const watch = (key, name, setter) =>
      onSnapshot(
        query(collection(db, name), where("site", "==", site)),
        (snapshot) => {
          if (!active) return;
          setter(snapshot.docs.map((row) => ({ id: row.id, ...row.data() })));
          setLoadState((state) => ({ ...state, [key]: "ready" }));
        },
        (failure) => {
          if (!active) return;
          console.error(`Could not load ${name}:`, failure);
          setLoadState((state) => ({ ...state, [key]: "error" }));
        },
      );
    const unsubscribers = [
      watch("items", "stockItems", setItems),
      watch("batches", "stockBatches", setBatches),
      watch("equipment", "equipment", setEquipment),
      watch("suppliers", "suppliers", setSuppliers),
      watch("haccp", "haccpPoints", setHaccpPoints),
      watch("options", "adminOptions", setAdminOptions),
      watch("movements", "stockMovements", setMovements),
    ];
    return () => {
      active = false;
      requests.source.current++;
      requests.ocr.current++;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [site]);
  const currentItem = items.find((item) => item.id === selectedId) || null;
  const currentBatches = useMemo(
    () =>
      batches
        .filter((batch) => batch.stockItemId === selectedId)
        .sort(batchSort),
    [batches, selectedId],
  );
  const activeForItem = currentBatches.filter(activeBatch);
  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );
  const measurements = adminOptions.filter(
    (row) => row.type === "measurements",
  );
  const locationSettings = adminOptions
    .filter((row) => row.type === "locations")
    .map((row) => row.value)
    .filter(Boolean);
  const locations = Array.from(
    new Set([
      "Ambient",
      ...locationSettings,
      ...equipment
        .filter((row) => /fridge|freezer/i.test(row.type || ""))
        .map((row) => row.name || row.id),
      ...items.map((row) => row.location).filter(Boolean),
    ]),
  );
  const wasteOptions = adminOptions
    .filter((row) => row.type === "wasteReasons")
    .map((row) => row.value)
    .filter(Boolean);
  const wasteReasons = wasteOptions.length
    ? wasteOptions
    : [
        "Out of date",
        "Spoiled",
        "Damaged",
        "Overproduction",
        "Dropped/spillage",
        "Temperature issue",
        "Customer return",
        "Other",
      ];
  const deliveryStatus =
    adminOptions.find((row) => row.type === "deliveryStatuses")?.value ||
    "posted-to-stock";
  const requiredLoading = !loadState.items || !loadState.batches;
  const requiredError =
    loadState.items === "error" || loadState.batches === "error";
  const canWrite = !busy && !requiredLoading && !requiredError;
  const attention = batches
    .filter(
      (batch) =>
        activeBatch(batch) &&
        itemMap.has(batch.stockItemId) &&
        batchStatus(batch, today).key !== "dated",
    )
    .sort(
      (a, b) =>
        batchStatus(a, today).rank - batchStatus(b, today).rank ||
        batchSort(a, b),
    );
  const filteredItems = items.filter((item) =>
    [item.name, item.supplier, item.location, item.measurement].some((value) =>
      normaliseName(value).includes(normaliseName(search)),
    ),
  );
  const haccpOptions = haccpPoints.map((row) => ({
    value: row.id,
    label: row.name || row.id,
  }));
  const selectedMovements = movements
    .filter((row) => row.stockItemId === selectedId)
    .sort(
      (a, b) =>
        (asDate(b.createdAt)?.getTime() || 0) -
        (asDate(a.createdAt)?.getTime() || 0),
    );
  const action = async (operation, success) => {
    if (inFlight.current || !canWrite) return false;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      if (success)
        setNotice(typeof success === "function" ? success() : success);
      return true;
    } catch (failure) {
      console.error("Stock action failed:", failure);
      setError(
        failure.message || "This change could not be saved. Please try again.",
      );
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const openItem = (id) => {
    setSelectedId(id);
    setView("item");
    setMovement(null);
    setEditingItem(null);
    setEditingBatch(null);
    setDateEdit(null);
    setNotice("");
    setError("");
    setShowClosed(false);
    setHistoryOpen(false);
  };
  const navigate = (next) => {
    if (busy) return;
    setTab(next);
    setView("list");
    setError("");
    setNotice("");
    setMovement(null);
    setEditingBatch(null);
    setEditingItem(null);
    setDateEdit(null);
  };
  const matchingItem = (name) =>
    items.find((item) => normaliseName(item.name) === normaliseName(name));
  const changeEntryName = (name) => {
    const existing = matchingItem(name);
    setEntry((old) => ({
      ...old,
      name,
      ...(existing
        ? {
            measurement: existing.measurement || "unit",
            location: existing.location || "Ambient",
            supplier: existing.supplier || old.supplier,
            haccpPoints: existing.haccpPoints || [],
          }
        : {}),
    }));
  };
  const baseMovement = (item, data) => ({
    site,
    stockItemId: item.id,
    stockItemName: item.name,
    measurement: item.measurement || "unit",
    supplier: item.supplier || null,
    location: item.location || null,
    createdAt: serverTimestamp(),
    createdBy: actorName(user),
    createdByUid: actorId(user),
    source: "stock-section",
    ...data,
  });

  const selectableBulkItems = filteredItems.filter(
    (item) =>
      validQuantity(item.quantity, item.measurement) &&
      Number(item.quantity) > 0,
  );
  const selectedVisibleCount = selectableBulkItems.filter((item) =>
    bulkSelection.includes(item.id),
  ).length;
  const changeBulkSelection = (ids) => {
    if (!canWrite) return;
    if (ids.length > MAX_BULK_ITEMS) {
      setError(`Choose up to ${MAX_BULK_ITEMS} items for one bulk movement.`);
      return;
    }
    setBulkSelection(ids);
    setError("");
  };
  const toggleVisibleSelection = () => {
    const ids = selectableBulkItems.map((item) => item.id);
    changeBulkSelection(
      selectedVisibleCount === ids.length
        ? bulkSelection.filter((id) => !ids.includes(id))
        : [...new Set([...bulkSelection, ...ids])],
    );
  };
  const startBulk = (type) => {
    if (!canWrite || !bulkSelection.length) return;
    const selected = bulkSelection.map((id) => itemMap.get(id));
    if (selected.some((item) => !item)) {
      setError(
        "A selected item was removed. Clear the selection and choose the current items.",
      );
      return;
    }
    const reason = wasteReasons[0] || "Other";
    setBulk({
      type,
      reason,
      notes: "",
      rows: selected.map((item) => ({
        itemId: item.id,
        name: item.name,
        measurement: item.measurement || "unit",
        quantity: "",
        batchId: "__auto__",
        reason,
        hadBatchRecords: batches.some((batch) => batch.stockItemId === item.id),
      })),
    });
    setView("bulk");
    setError("");
    setNotice("");
  };
  const bulkRowInfo = (row) => {
    const item = itemMap.get(row.itemId);
    if (
      item &&
      normaliseUnit(item.measurement) !== normaliseUnit(row.measurement)
    )
      return {
        available: 0,
        eligible: [],
        issue:
          "This item's measurement changed. Remove it and select it again to review the new unit.",
      };
    const linked = batches.filter((batch) => batch.stockItemId === row.itemId);
    return bulkAvailability(
      item,
      linked,
      bulk.type,
      row.batchId,
      today,
      row.hadBatchRecords || linked.length > 0,
    );
  };
  const updateBulkRow = (itemId, field, value) => {
    setBulk((old) => ({
      ...old,
      rows: old.rows.map((row) =>
        row.itemId === itemId
          ? {
              ...row,
              [field]: value,
              ...(field === "batchId" ? { quantity: "" } : {}),
            }
          : row,
      ),
    }));
    setError("");
  };
  const cancelBulk = () => {
    if (busy) return;
    setBulk(null);
    setView("list");
    setTab("inventory");
    setError("");
  };
  const removeBulkRow = (id) => {
    const rows = bulk.rows.filter((row) => row.itemId !== id);
    setBulkSelection((old) => old.filter((itemId) => itemId !== id));
    setError("");
    if (rows.length) setBulk((old) => ({ ...old, rows }));
    else cancelBulk();
  };
  const saveBulk = async (event) => {
    event.preventDefault();
    if (!bulk) return;
    const draft = { ...bulk, rows: bulk.rows.map((row) => ({ ...row })) };
    const operationId = crypto.randomUUID();
    const saved = await action(
      async () => {
        if (
          !["usage", "waste"].includes(draft.type) ||
          !draft.rows.length ||
          draft.rows.length > MAX_BULK_ITEMS ||
          new Set(draft.rows.map((row) => row.itemId)).size !==
            draft.rows.length
        )
          throw new Error(
            `Choose between 1 and ${MAX_BULK_ITEMS} different items.`,
          );
        const reviewed = draft.rows.map((row) => {
          const item = itemMap.get(row.itemId);
          if (
            !item ||
            normaliseUnit(item.measurement) !== normaliseUnit(row.measurement)
          )
            throw new Error(
              `${row.name}: this item's details changed. Remove it and select it again.`,
            );
          if (draft.type === "waste" && !row.reason.trim())
            throw new Error(`Choose a waste reason for ${item.name}.`);
          const linked = batches.filter(
            (batch) => batch.stockItemId === row.itemId,
          );
          allocateBulkMovement(
            item,
            linked,
            draft.type,
            row.batchId,
            row.quantity,
            localDay(),
            row.hadBatchRecords || linked.length > 0,
          );
          return {
            ...row,
            expectedQuantity: Number(item.quantity),
            ref: doc(db, "stockItems", row.itemId),
          };
        });
        // Refresh membership, then read item and batch balances in one transaction.
        // A concurrent receipt changes the item balance and requires a new review.
        const fresh = await getDocs(
          query(collection(db, "stockBatches"), where("site", "==", site)),
        );
        const selectedIds = new Set(reviewed.map((row) => row.itemId));
        const freshRecords = fresh.docs
          .map((row) => ({ id: row.id, ...row.data() }))
          .filter((batch) => selectedIds.has(batch.stockItemId));
        const batchRefs = freshRecords
          .filter(
            (batch) =>
              activeBatch(batch) ||
              reviewed.some((row) => row.batchId === batch.id),
          )
          .map((batch) => doc(db, "stockBatches", batch.id));
        if (reviewed.length + batchRefs.length > 400)
          throw new Error(
            "These items have too many active batches for one save. Choose fewer items and try again.",
          );
        await runTransaction(db, async (transaction) => {
          const [itemSnapshots, batchSnapshots] = await Promise.all([
            Promise.all(reviewed.map((row) => transaction.get(row.ref))),
            Promise.all(batchRefs.map((ref) => transaction.get(ref))),
          ]);
          const liveBatches = batchSnapshots
            .filter((snapshot) => snapshot.exists())
            .map((snapshot) => {
              const batch = { id: snapshot.id, ...snapshot.data() };
              requireSite(batch, site, "Stock batch");
              if (
                freshRecords.find((original) => original.id === batch.id)
                  ?.stockItemId !== batch.stockItemId
              )
                throw new Error(
                  "A batch was reassigned while you were reviewing. Reopen the bulk movement.",
                );
              return batch;
            });
          const plans = reviewed.map((row, index) => {
            const snapshot = itemSnapshots[index];
            if (!snapshot.exists())
              throw new Error(`${row.name}: this item has been removed.`);
            const item = { id: snapshot.id, ...snapshot.data() };
            requireSite(item, site, "Stock item");
            if (
              normaliseUnit(item.measurement) !== normaliseUnit(row.measurement)
            )
              throw new Error(
                `${item.name}: the measurement changed. Reopen the bulk movement and check its quantity.`,
              );
            if (Number(item.quantity) !== row.expectedQuantity)
              throw new Error(
                `${item.name}: the stock balance changed during this save. Review the latest quantities and try again.`,
              );
            const allocations = allocateBulkMovement(
              item,
              liveBatches.filter((batch) => batch.stockItemId === item.id),
              draft.type,
              row.batchId,
              row.quantity,
              localDay(),
              row.hadBatchRecords ||
                freshRecords.some((batch) => batch.stockItemId === item.id),
            );
            return { row, item, allocations };
          });
          if (
            plans.reduce((count, plan) => count + plan.allocations.length, 0) >
            MAX_BULK_ALLOCATIONS
          )
            throw new Error(
              `This selection spans more than ${MAX_BULK_ALLOCATIONS} batches. Choose fewer items or specific batches, then try again.`,
            );
          // Every row is validated before any writes are queued. All changes commit together.
          for (const { row, item, allocations } of plans) {
            transaction.update(row.ref, {
              quantity: Math.max(
                0,
                roundQuantity(Number(item.quantity) - Number(row.quantity)),
              ),
              updatedAt: serverTimestamp(),
            });
            for (const allocation of allocations) {
              const { batch, quantity } = allocation;
              if (batch) {
                const remaining = roundQuantity(
                  batchRemaining(batch) - quantity,
                );
                transaction.update(doc(db, "stockBatches", batch.id), {
                  quantityRemaining: Math.max(0, remaining),
                  status: remaining <= 0 ? "closed" : "active",
                  updatedAt: serverTimestamp(),
                });
              }
              const price = batch?.price ?? item.price ?? null;
              transaction.set(
                doc(collection(db, "stockMovements")),
                baseMovement(item, {
                  type: draft.type,
                  quantity,
                  batchId: batch?.id || null,
                  measurement: batch?.measurement || item.measurement || "unit",
                  supplier: batch?.supplier || item.supplier || null,
                  location: batch?.location || item.location || null,
                  wasteReason: draft.type === "waste" ? row.reason : null,
                  notes: draft.notes.trim() || null,
                  source: batch ? "stock-section" : "legacy-unbatched",
                  price,
                  bulkOperationId: operationId,
                  ...(batch?.deliveryId
                    ? { deliveryId: batch.deliveryId }
                    : {}),
                }),
              );
              if (draft.type === "waste")
                transaction.set(doc(collection(db, "wasteLogs")), {
                  site,
                  item: item.name,
                  qty: quantity,
                  unit: item.measurement || "unit",
                  reason: row.reason,
                  notes: draft.notes.trim() || "Recorded from bulk stock waste",
                  estimatedCost:
                    typeof price === "number" && Number.isFinite(price)
                      ? Math.round(price * quantity * 100) / 100
                      : null,
                  stockItemId: item.id,
                  stockBatchId: batch?.id || null,
                  source: "stock-section",
                  bulkOperationId: operationId,
                  createdAt: serverTimestamp(),
                  createdBy: actorName(user),
                  createdByUid: actorId(user),
                });
            }
          }
        });
      },
      `Recorded bulk ${draft.type === "waste" ? "waste" : "usage"} for ${draft.rows.length} ${draft.rows.length === 1 ? "item" : "items"}.`,
    );
    if (saved) {
      setBulk(null);
      setBulkSelection([]);
      setView("list");
      setTab("inventory");
      window.requestAnimationFrame(() =>
        stockFeedback.current?.scrollIntoView({ block: "start" }),
      );
    }
  };

  const postReceipts = async (receiptRows, goodsHeader = null) => {
    if (!receiptRows.length || receiptRows.length > MAX_INVOICE_LINES)
      throw new Error(`Choose between 1 and ${MAX_INVOICE_LINES} lines.`);
    const groups = new Map();
    const prepared = receiptRows.map((raw) => {
      const name = String(raw.name || "").trim(),
        measurement = raw.measurement || "unit",
        quantity = Number(raw.quantity),
        received = dateValue(raw.dateReceived),
        useBy = raw.useByDate ? dateValue(raw.useByDate) : "";
      if (!name || !validQuantity(raw.quantity, measurement))
        throw new Error(
          "Check each item name, quantity and measurement. Counted units must be whole numbers.",
        );
      if (!received || (raw.useByDate && !useBy))
        throw new Error(`Check the received and label dates for ${name}.`);
      if (
        raw.price !== "" &&
        raw.price !== null &&
        raw.price !== undefined &&
        (!Number.isFinite(Number(raw.price)) || Number(raw.price) < 0)
      )
        throw new Error(
          `Enter a valid unit cost for ${name}, or leave it blank.`,
        );
      const existing = matchingItem(name),
        key = existing
          ? `existing:${existing.id}`
          : `new:${normaliseName(name)}`;
      const unit = existing?.measurement || measurement;
      if (normaliseUnit(unit) !== normaliseUnit(measurement))
        throw new Error(
          `${name} is tracked in ${unit}. Correct the quantity and measurement before saving; units are never converted silently.`,
        );
      if (!groups.has(key))
        groups.set(key, {
          ref: existing
            ? doc(db, "stockItems", existing.id)
            : doc(collection(db, "stockItems")),
          existing,
          rows: [],
          quantity: 0,
        });
      const group = groups.get(key);
      if (
        group.rows.length &&
        normaliseUnit(group.rows[0].measurement) !== normaliseUnit(measurement)
      )
        throw new Error(`Use one measurement for all ${name} lines.`);
      const line = {
        ...raw,
        name: existing?.name || name,
        measurement: unit,
        quantity,
        dateReceived: received,
        useByDate: useBy || null,
        supplier: String(goodsHeader?.supplier || raw.supplier || "").trim(),
        location: raw.location || existing?.location || "Ambient",
        price: raw.price === "" || raw.price == null ? null : Number(raw.price),
        group,
        batchRef: doc(collection(db, "stockBatches")),
        movementRef: doc(collection(db, "stockMovements")),
        lineRef: goodsHeader ? doc(collection(db, "goodsInLines")) : null,
      };
      if (!line.supplier)
        throw new Error(`Choose or enter a supplier for ${name}.`);
      group.rows.push(line);
      group.quantity += quantity;
      if (!Number.isFinite(group.quantity))
        throw new Error("The quantity is too large to record.");
      return line;
    });
    const deliveryRef = goodsHeader ? doc(collection(db, "goodsIn")) : null;
    await runTransaction(db, async (transaction) => {
      const groupList = [...groups.values()];
      const snapshots = await Promise.all(
        groupList.map((group) => transaction.get(group.ref)),
      );
      groupList.forEach((group, index) => {
        const snapshot = snapshots[index];
        if (group.existing && !snapshot.exists())
          throw new Error(
            "An item was removed while you were editing. Refresh and review the lines.",
          );
        if (snapshot.exists()) {
          const live = snapshot.data();
          requireSite(live, site, "Stock item");
          if (!Number.isFinite(Number(live.quantity)))
            throw new Error(
              `Review the current quantity for ${live.name || "this item"}.`,
            );
          if (
            normaliseUnit(live.measurement) !==
            normaliseUnit(group.rows[0].measurement)
          )
            throw new Error(
              "A measurement changed while you were editing. Refresh and review the quantities.",
            );
          group.live = live;
        } else group.live = null;
      });
      if (deliveryRef)
        transaction.set(deliveryRef, {
          site,
          supplier: goodsHeader.supplier,
          deliveryRef: goodsHeader.reference || null,
          deliveryDate: goodsHeader.received,
          notes: goodsHeader.notes || "Added from reviewed invoice lines",
          lineCount: prepared.length,
          status: deliveryStatus,
          invoiceFileName: ocrName || null,
          createdAt: serverTimestamp(),
          createdBy: actorName(user),
          createdByUid: actorId(user),
        });
      groupList.forEach((group) => {
        const first = group.rows[0];
        if (group.live)
          transaction.update(group.ref, {
            quantity: roundQuantity(
              Number(group.live.quantity) + group.quantity,
            ),
            supplier: group.live.supplier || first.supplier,
            lastReceivedDate: first.dateReceived,
            updatedAt: serverTimestamp(),
          });
        else
          transaction.set(group.ref, {
            name: first.name,
            quantity: group.quantity,
            measurement: first.measurement,
            location: first.location,
            supplier: first.supplier,
            lastReceivedDate: first.dateReceived,
            haccpPoints: first.haccpPoints || [],
            price: first.price,
            site,
            source: deliveryRef ? "goods-in" : "manual-add",
            createdAt: serverTimestamp(),
            createdBy: actorId(user),
          });
      });
      prepared.forEach((line) => {
        const source = deliveryRef ? "goods-in" : line.source || "manual-add";
        const common = {
          site,
          stockItemId: line.group.ref.id,
          stockItemName: line.name,
          measurement: line.measurement,
          supplier: line.supplier,
          location: line.location,
          useByDate: line.useByDate,
          needsUseByReview: !line.useByDate,
          price: line.price,
          createdAt: serverTimestamp(),
          ...(deliveryRef ? { deliveryId: deliveryRef.id } : {}),
        };
        transaction.set(line.batchRef, {
          ...common,
          quantityReceived: line.quantity,
          quantityRemaining: line.quantity,
          dateReceived: line.dateReceived,
          source,
          status: "active",
          createdBy: actorId(user),
        });
        transaction.set(line.movementRef, {
          ...common,
          type: "delivery",
          quantity: line.quantity,
          dateReceived: line.dateReceived,
          batchId: line.batchRef.id,
          source,
          createdBy: actorName(user),
          createdByUid: actorId(user),
        });
        if (line.lineRef)
          transaction.set(line.lineRef, {
            ...common,
            quantity: line.quantity,
            deliveryDate: goodsHeader.received,
            stockBatchId: line.batchRef.id,
          });
      });
    });
    return {
      itemId: prepared[0].group.ref.id,
      deliveryId: deliveryRef?.id || null,
    };
  };

  const saveManualEntry = async (event) => {
    event.preventDefault();
    let result;
    const saved = await action(async () => {
      result = await postReceipts([
        {
          name: entry.name,
          quantity: entry.quantity,
          measurement: entry.measurement,
          supplier: entry.supplier,
          location: entry.location,
          dateReceived: entry.received,
          useByDate: entry.useBy,
          price: entry.price,
          haccpPoints: entry.haccpPoints,
          source: matchingItem(entry.name)
            ? "manual-existing-item"
            : "manual-add",
        },
      ]);
    }, "Stock added with its batch and movement record.");
    if (saved) {
      openItem(result.itemId);
      setNotice("Stock added with its batch and movement record.");
      setEntry(freshEntry(today));
    }
  };
  const startMovement = (type, chosenBatch = null) => {
    if (!currentItem || !canWrite) return;
    const eligible = activeForItem.filter(
      (batch) =>
        type === "waste" ||
        !["expired", "missing", "review"].includes(
          batchStatus(batch, today).key,
        ),
    );
    const legacy =
      currentBatches.length === 0 && Number(currentItem.quantity) > 0;
    if (!eligible.length && !legacy) {
      setError(
        type === "usage"
          ? "No batch with a confirmed current date is available. Review the batch dates before recording usage."
          : "There is no available batch stock to record as waste.",
      );
      return;
    }
    const selected =
      eligible.find((batch) => batch.id === chosenBatch?.id) || eligible[0];
    setMovement({
      type,
      batchId: selected?.id || "__legacy__",
      quantity: "",
      reason: wasteReasons[0] || "Other",
      notes: "",
    });
    setEditingItem(null);
    setEditingBatch(null);
    setError("");
    setNotice("");
  };
  const saveMovement = async (event) => {
    event.preventDefault();
    if (!currentItem || !movement) return;
    const draft = { ...movement },
      selected = currentItem,
      quantity = Number(draft.quantity),
      legacy = draft.batchId === "__legacy__";
    const movementRef = doc(collection(db, "stockMovements")),
      wasteRef =
        draft.type === "waste" ? doc(collection(db, "wasteLogs")) : null;
    const saved = await action(
      async () => {
        if (!validQuantity(draft.quantity, selected.measurement))
          throw new Error(
            "Enter a positive quantity using the item’s measurement. Counted units must be whole numbers.",
          );
        if (draft.type === "waste" && !draft.reason)
          throw new Error("Choose a waste reason.");
        await runTransaction(db, async (transaction) => {
          const itemRef = doc(db, "stockItems", selected.id),
            batchRef = legacy ? null : doc(db, "stockBatches", draft.batchId);
          const [itemSnapshot, batchSnapshot] = await Promise.all([
            transaction.get(itemRef),
            batchRef ? transaction.get(batchRef) : Promise.resolve(null),
          ]);
          if (!itemSnapshot.exists())
            throw new Error("This stock item has been removed.");
          const live = { id: selected.id, ...itemSnapshot.data() };
          requireSite(live, site, "Stock item");
          if (
            normaliseUnit(live.measurement) !==
            normaliseUnit(selected.measurement)
          )
            throw new Error(
              "The item measurement changed. Reopen the movement and check the quantity.",
            );
          const itemQuantity = Number(live.quantity);
          if (
            !Number.isFinite(itemQuantity) ||
            quantity > itemQuantity + EPSILON
          )
            throw new Error(
              "This quantity exceeds the stock currently available. Check the latest balance.",
            );
          let liveBatch = null;
          if (batchRef) {
            if (!batchSnapshot.exists())
              throw new Error(
                "This batch has been removed. Reopen the movement.",
              );
            liveBatch = { id: batchRef.id, ...batchSnapshot.data() };
            requireSite(liveBatch, site, "Stock batch");
            if (
              liveBatch.stockItemId !== selected.id ||
              !activeBatch(liveBatch)
            )
              throw new Error(
                "This batch is no longer available for this item.",
              );
            if (
              normaliseUnit(liveBatch.measurement || live.measurement) !==
              normaliseUnit(live.measurement)
            )
              throw new Error(
                "The batch and item measurements differ. Review them before recording this movement.",
              );
            if (quantity > batchRemaining(liveBatch) + EPSILON)
              throw new Error(
                "The batch balance has changed. Enter a quantity within its current remaining stock.",
              );
            if (
              draft.type === "usage" &&
              ["expired", "missing", "review"].includes(
                batchStatus(liveBatch, localDay()).key,
              )
            )
              throw new Error(
                "Review this batch’s label date before recording usage.",
              );
          } else if (currentBatches.length)
            throw new Error(
              "This item now has batch records. Choose a batch before continuing.",
            );
          const nextQuantity = roundQuantity(itemQuantity - quantity);
          transaction.update(itemRef, {
            quantity: Math.max(0, nextQuantity),
            updatedAt: serverTimestamp(),
          });
          if (batchRef) {
            const remaining = roundQuantity(
              batchRemaining(liveBatch) - quantity,
            );
            transaction.update(batchRef, {
              quantityRemaining: Math.max(0, remaining),
              status: remaining <= EPSILON ? "closed" : "active",
              updatedAt: serverTimestamp(),
            });
          }
          transaction.set(
            movementRef,
            baseMovement(live, {
              type: draft.type,
              quantity,
              batchId: batchRef?.id || null,
              measurement: liveBatch?.measurement || live.measurement || "unit",
              supplier: liveBatch?.supplier || live.supplier || null,
              location: liveBatch?.location || live.location || null,
              wasteReason: wasteRef ? draft.reason : null,
              notes: draft.notes || null,
              source: legacy ? "legacy-unbatched" : "stock-section",
              price: liveBatch?.price ?? live.price ?? null,
            }),
          );
          if (wasteRef) {
            const price = liveBatch?.price ?? live.price;
            transaction.set(wasteRef, {
              site,
              item: live.name,
              qty: quantity,
              unit: live.measurement || "unit",
              reason: draft.reason,
              notes: draft.notes || "Recorded from stock",
              estimatedCost:
                typeof price === "number" && Number.isFinite(price)
                  ? Math.round(price * quantity * 100) / 100
                  : null,
              stockItemId: selected.id,
              stockBatchId: batchRef?.id || null,
              source: "stock-section",
              createdAt: serverTimestamp(),
              createdBy: actorName(user),
              createdByUid: actorId(user),
            });
          }
        });
      },
      `Recorded ${qtyLabel(quantity)} ${selected.measurement || "unit"} ${draft.type === "waste" ? "waste" : "usage"}.`,
    );
    if (saved) setMovement(null);
  };

  const saveDate = async (event, batch) => {
    event.preventDefault();
    const confirmed = dateValue(dateEdit?.value);
    const movementRef = doc(collection(db, "stockMovements"));
    const saved = await action(async () => {
      if (!confirmed)
        throw new Error("Enter the confirmed label date for this batch.");
      await runTransaction(db, async (transaction) => {
        const batchRef = doc(db, "stockBatches", batch.id),
          itemRef = doc(db, "stockItems", batch.stockItemId);
        const [batchSnapshot, itemSnapshot] = await Promise.all([
          transaction.get(batchRef),
          transaction.get(itemRef),
        ]);
        if (!batchSnapshot.exists() || !itemSnapshot.exists())
          throw new Error("The item or batch has been removed.");
        const live = batchSnapshot.data(),
          parent = { id: itemRef.id, ...itemSnapshot.data() };
        requireSite(live, site, "Batch");
        requireSite(parent, site, "Stock item");
        transaction.update(batchRef, {
          useByDate: confirmed,
          useBy: confirmed,
          expiryDate: confirmed,
          needsUseByReview: false,
          acknowledgedUseByRisk: false,
          updatedAt: serverTimestamp(),
          updatedBy: actorName(user),
        });
        transaction.set(
          movementRef,
          baseMovement(parent, {
            type: "date-review",
            quantity: 0,
            batchId: batch.id,
            previousUseByDate: live.useByDate || null,
            useByDate: confirmed,
            notes: "Confirmed label date updated",
          }),
        );
      });
    }, "The confirmed batch date was saved.");
    if (saved) setDateEdit(null);
  };
  const beginBatchEdit = (batch) => {
    setEditingBatch({
      id: batch.id,
      quantityRemaining: String(batchRemaining(batch)),
      quantityReceived: String(batch.quantityReceived ?? batchRemaining(batch)),
      measurement: batch.measurement || currentItem?.measurement || "unit",
    });
    setMovement(null);
    setDateEdit(null);
    setError("");
  };
  const saveBatch = async (event) => {
    event.preventDefault();
    if (!editingBatch || !currentItem) return;
    const draft = { ...editingBatch },
      quantity = Number(draft.quantityRemaining),
      received = Number(draft.quantityReceived),
      adjustmentRef = doc(collection(db, "stockMovements"));
    let mixed = false;
    const saved = await action(
      async () => {
        if (
          !validQuantity(draft.quantityRemaining, draft.measurement, true) ||
          !validQuantity(draft.quantityReceived, draft.measurement, true) ||
          quantity > received + EPSILON
        )
          throw new Error(
            "Check the received and remaining quantities. Remaining cannot exceed received; counted units must be whole numbers.",
          );
        if (!String(draft.measurement).trim())
          throw new Error("Choose a measurement.");
        const ids = Array.from(
          new Set([...currentBatches.map((batch) => batch.id), draft.id]),
        );
        if (ids.length > 400)
          throw new Error(
            "This item has too many batch records for one adjustment. Review it with your administrator.",
          );
        await runTransaction(db, async (transaction) => {
          const refs = ids.map((id) => doc(db, "stockBatches", id)),
            itemRef = doc(db, "stockItems", currentItem.id);
          const [itemSnapshot, snapshots] = await Promise.all([
            transaction.get(itemRef),
            Promise.all(refs.map((ref) => transaction.get(ref))),
          ]);
          if (!itemSnapshot.exists())
            throw new Error("This item has been removed.");
          const parent = { id: itemRef.id, ...itemSnapshot.data() };
          requireSite(parent, site, "Stock item");
          const original = snapshots.find(
            (snapshot) => snapshot.id === draft.id,
          );
          if (!original?.exists())
            throw new Error("The selected batch has been removed.");
          const originalData = original.data();
          requireSite(originalData, site, "Batch");
          if (originalData.stockItemId !== itemRef.id)
            throw new Error("This batch belongs to another item.");
          const next = snapshots
            .filter((snapshot) => snapshot.exists())
            .map((snapshot) =>
              snapshot.id === draft.id
                ? {
                    id: snapshot.id,
                    ...snapshot.data(),
                    quantityRemaining: quantity,
                    measurement: draft.measurement,
                    status: quantity <= EPSILON ? "closed" : "active",
                  }
                : { id: snapshot.id, ...snapshot.data() },
            )
            .filter(
              (batch) =>
                batch.site === site &&
                batch.stockItemId === itemRef.id &&
                activeBatch(batch),
            );
          const units = new Set(
            next.map((batch) =>
              normaliseUnit(batch.measurement || parent.measurement),
            ),
          );
          mixed = units.size > 1;
          transaction.update(doc(db, "stockBatches", draft.id), {
            quantityReceived: received,
            quantityRemaining: quantity,
            measurement: draft.measurement,
            status: quantity <= EPSILON ? "closed" : "active",
            updatedAt: serverTimestamp(),
            updatedBy: actorName(user),
          });
          if (!mixed)
            transaction.update(itemRef, {
              quantity: roundQuantity(
                next.reduce((sum, batch) => sum + batchRemaining(batch), 0),
              ),
              measurement: next[0]?.measurement || draft.measurement,
              updatedAt: serverTimestamp(),
            });
          transaction.set(
            adjustmentRef,
            baseMovement(parent, {
              type: "adjustment",
              quantity: 0,
              batchId: draft.id,
              previousQuantity: batchRemaining(originalData),
              quantityRemaining: quantity,
              previousMeasurement:
                originalData.measurement || parent.measurement,
              measurement: draft.measurement,
              notes: "Batch quantities or measurement edited",
            }),
          );
        });
      },
      () =>
        mixed
          ? "Batch saved. Active batches still use different measurements, so the item total was left unchanged. Review their units."
          : "Batch saved and item total recalculated from active batches.",
    );
    if (saved) setEditingBatch(null);
  };
  const saveItem = async (event) => {
    event.preventDefault();
    if (!editingItem || !currentItem) return;
    const draft = { ...editingItem };
    const saved = await action(async () => {
      if (!draft.name.trim() || !draft.measurement.trim())
        throw new Error("Enter an item name and measurement.");
      if (
        draft.price !== "" &&
        (!Number.isFinite(Number(draft.price)) || Number(draft.price) < 0)
      )
        throw new Error("Enter a valid unit cost or leave it blank.");
      const duplicate = items.find(
        (row) =>
          row.id !== currentItem.id &&
          normaliseName(row.name) === normaliseName(draft.name),
      );
      if (duplicate)
        throw new Error(
          "Another stock item has this name. Use its existing record or choose a different name.",
        );
      await runTransaction(db, async (transaction) => {
        const ref = doc(db, "stockItems", currentItem.id),
          snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error("This item has been removed.");
        requireSite(snapshot.data(), site, "Stock item");
        transaction.update(ref, {
          name: draft.name.trim(),
          measurement: draft.measurement,
          location: draft.location || "Ambient",
          supplier: draft.supplier || null,
          price: draft.price === "" ? null : Number(draft.price),
          haccpPoints: draft.haccpPoints || [],
          updatedAt: serverTimestamp(),
        });
      });
    }, "Item details saved. Existing batch records retain their own recorded details.");
    if (saved) setEditingItem(null);
  };
  const deleteItem = async () => {
    if (
      !currentItem ||
      !window.confirm(
        `Delete the stock item “${currentItem.name}”? It will disappear from stock lists. Its existing batch, movement and Goods In records are retained.`,
      )
    )
      return;
    const saved = await action(
      () => deleteDoc(doc(db, "stockItems", currentItem.id)),
      "Stock item deleted.",
    );
    if (saved) {
      setView("list");
      setSelectedId(null);
      setEditingItem(null);
    }
  };
  const showReceiving = async (batch) => {
    const request = ++sourceRequest.current;
    setError("");
    setNotice("");
    setSourceBatchId(batch.id);
    setReceiving(null);
    setReceivingError("");
    setView("source");
    setReceivingLoading(true);
    try {
      if (!batch.deliveryId) {
        setReceiving({ manual: true, batch });
        return;
      }
      const [snapshot, lineSnapshot] = await Promise.all([
        getDoc(doc(db, "goodsIn", batch.deliveryId)),
        getDocs(
          query(
            collection(db, "goodsInLines"),
            where("site", "==", site),
            where("deliveryId", "==", batch.deliveryId),
          ),
        ),
      ]);
      if (!snapshot.exists())
        throw new Error(
          "The linked Goods In record could not be found. The batch record remains available.",
        );
      requireSite(snapshot.data(), site, "Goods In record");
      if (request === sourceRequest.current)
        setReceiving({
          id: snapshot.id,
          ...snapshot.data(),
          lines: lineSnapshot.docs.map((row) => ({
            id: row.id,
            ...row.data(),
          })),
        });
    } catch (failure) {
      if (request === sourceRequest.current)
        setReceivingError(
          failure.message || "This receiving record could not be loaded.",
        );
    } finally {
      if (request === sourceRequest.current) setReceivingLoading(false);
    }
  };
  const onPhoto = async (event) => {
    const input = event.currentTarget,
      file = input.files?.[0];
    if (!file || ocrLoading || busy) return;
    if (!file.type.startsWith("image/")) {
      setOcrError("Choose an invoice photograph or image.");
      return;
    }
    const request = ++ocrRequest.current;
    setOcrName(file.name);
    setOcrLoading(true);
    setOcrError("");
    setOcrRows([]);
    try {
      const { default: Tesseract } = await import("tesseract.js");
      const result = await Tesseract.recognize(file, "eng");
      if (request !== ocrRequest.current) return;
      const rows = parseReceiptText(result.data.text, today);
      if (!rows.length)
        setOcrError(
          "No item lines were recognised. Try a clearer image or use Goods In to enter the delivery.",
        );
      setOcrRows(rows);
    } catch (failure) {
      if (request !== ocrRequest.current) return;
      console.error("Invoice scan failed:", failure);
      setOcrError(
        "The image could not be scanned. Try again or enter the delivery in Goods In.",
      );
    } finally {
      if (request === ocrRequest.current) setOcrLoading(false);
      input.value = "";
    }
  };
  const updateOcrRow = (id, field, value) =>
    setOcrRows((rows) =>
      rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
  const saveInvoice = async (event) => {
    event.preventDefault();
    let result;
    const saved = await action(async () => {
      if (!invoice.supplier.trim() || !dateValue(invoice.received))
        throw new Error("Enter the invoice supplier and delivery date.");
      const selected = ocrRows.filter((row) => row.selected);
      result = await postReceipts(
        selected.map((row) => ({
          ...row,
          dateReceived: invoice.received,
          supplier: invoice.supplier,
        })),
        {
          supplier: invoice.supplier.trim(),
          received: invoice.received,
          reference: invoice.reference,
        },
      );
    }, "Invoice delivery booked in Goods In, with its stock batches and movements linked.");
    if (saved) {
      setOcrRows([]);
      setOcrName("");
      openItem(result.itemId);
      setNotice(
        "Invoice delivery booked in Goods In, with its stock batches and movements linked.",
      );
    }
  };

  const batchName = (batch) =>
    batch.batchCode ||
    batch.batchNumber ||
    `Batch ${String(batch.id || "")
      .slice(-8)
      .toUpperCase()}`;
  const itemBatches = (id) =>
    batches
      .filter((batch) => batch.stockItemId === id && activeBatch(batch))
      .sort(batchSort);
  const showStatus = (batch) => {
    const status = batchStatus(batch, today);
    return <Badge tone={status.tone}>{status.label}</Badge>;
  };
  const sourceBatch =
    batches.find((batch) => batch.id === sourceBatchId) || receiving?.batch;
  const unbatchedItems = items.filter(
    (item) =>
      Number(item.quantity) > 0 &&
      !batches.some((batch) => batch.stockItemId === item.id),
  );
  const optionsDatalists = (
    <>
      <datalist id="stk-suppliers">
        {suppliers
          .filter((row) => row.name)
          .map((row) => (
            <option key={row.id} value={row.name} />
          ))}
      </datalist>
      <datalist id="stk-locations">
        {locations.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="stk-item-names">
        {items.map((item) => (
          <option key={item.id} value={item.name} />
        ))}
      </datalist>
    </>
  );
  const inputChange = (setter, field) => (event) => {
    const value = event.target.value;
    setter((old) => ({ ...old, [field]: value }));
  };
  const renderInventory = () => (
    <>
      <label className="stk-search">
        <FiSearch aria-hidden="true" />
        <input
          type="search"
          aria-label="Search stock"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search items, suppliers or locations…"
        />
      </label>
      <section className="stk-bulk-toolbar" aria-label="Bulk stock actions">
        <div>
          <strong className="stk-bulk-count">
            {bulkSelection.length
              ? `${bulkSelection.length} selected`
              : "Select items for a bulk movement"}
          </strong>
          {bulkSelection.some(
            (id) => !filteredItems.some((item) => item.id === id),
          ) && (
            <p className="stk-small">
              Includes selections outside this search.
            </p>
          )}
          <label className="stk-check stk-select-visible">
            <input
              type="checkbox"
              aria-label="Select all visible in-stock items"
              disabled={!canWrite || !selectableBulkItems.length}
              checked={
                selectableBulkItems.length > 0 &&
                selectedVisibleCount === selectableBulkItems.length
              }
              ref={(node) => {
                if (node)
                  node.indeterminate =
                    selectedVisibleCount > 0 &&
                    selectedVisibleCount < selectableBulkItems.length;
              }}
              onChange={toggleVisibleSelection}
            />
            Select visible in-stock items
          </label>
        </div>
        <div className="stk-actions">
          <Button
            kind="primary"
            onClick={() => startBulk("usage")}
            disabled={!canWrite || !bulkSelection.length}
          >
            <FiMinus />
            Bulk use
          </Button>
          <Button
            kind="danger"
            onClick={() => startBulk("waste")}
            disabled={!canWrite || !bulkSelection.length}
          >
            <FiTrash2 />
            Bulk waste
          </Button>
          {bulkSelection.length > 0 && (
            <Button
              kind="quiet"
              onClick={() => changeBulkSelection([])}
              disabled={busy}
            >
              Clear selection
            </Button>
          )}
        </div>
      </section>
      <div className="stk-list-meta stk-small">
        <span>
          {filteredItems.length} {filteredItems.length === 1 ? "item" : "items"}
        </span>
        <span>Item totals with linked batch records</span>
      </div>
      {filteredItems.length ? (
        <div className="stk-table-wrap">
          <table className="stk-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>On hand</th>
                <th>Next use-by</th>
                <th>Location</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const rows = itemBatches(item.id),
                  earliest = [...rows].sort(
                    (a, b) =>
                      batchStatus(a, today).rank - batchStatus(b, today).rank ||
                      batchSort(a, b),
                  )[0];
                const rowLocations = Array.from(
                  new Set(rows.map((batch) => batch.location).filter(Boolean)),
                );
                return (
                  <tr
                    key={item.id}
                    className={
                      bulkSelection.includes(item.id) ? "stk-row-selected" : ""
                    }
                  >
                    <td>
                      <label className="stk-stock-select">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.name} for bulk movement`}
                          checked={bulkSelection.includes(item.id)}
                          disabled={
                            !canWrite ||
                            !validQuantity(item.quantity, item.measurement)
                          }
                          onChange={(event) =>
                            changeBulkSelection(
                              event.target.checked
                                ? [...new Set([...bulkSelection, item.id])]
                                : bulkSelection.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>
                          <strong>{item.name || "Unnamed item"}</strong>
                          <span className="stk-small">
                            {item.supplier || "Supplier not recorded"}
                          </span>
                        </span>
                      </label>
                    </td>
                    <td>
                      <span className="stk-qty">
                        {qtyLabel(item.quantity)}{" "}
                        <span className="stk-unit">
                          {item.measurement || "unit"}
                        </span>
                      </span>
                    </td>
                    <td>
                      {earliest ? (
                        <>
                          {showStatus(earliest)}
                          {dateValue(earliest.useByDate) &&
                            batchStatus(earliest, today).key !== "dated" && (
                              <span className="stk-small">
                                {dateLabel(earliest.useByDate)}
                              </span>
                            )}
                        </>
                      ) : (
                        <Badge>
                          {Number(item.quantity) > 0
                            ? "No batch record"
                            : "No active stock"}
                        </Badge>
                      )}
                    </td>
                    <td>
                      <span className="stk-small">
                        {rowLocations.length > 1
                          ? "Multiple locations"
                          : rowLocations[0] || item.location || "—"}
                      </span>
                    </td>
                    <td>
                      <Button
                        onClick={() => openItem(item.id)}
                        aria-label={`View ${item.name}`}
                      >
                        View
                        <FiArrowRight />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>
          {items.length
            ? "No stock matches your search."
            : "No stock items have been added for this venue. Use Receive stock to get started."}
        </Empty>
      )}
    </>
  );
  const renderBulk = () => {
    if (!bulk)
      return (
        <Empty>
          <Button onClick={() => navigate("inventory")}>Back to stock</Button>
        </Empty>
      );
    const isWaste = bulk.type === "waste";
    return (
      <>
        <Button kind="quiet" onClick={cancelBulk} disabled={busy}>
          <FiArrowLeft />
          Back to stock selection
        </Button>
        <header className="stk-heading stk-bulk-heading">
          <div>
            <p className="stk-eyebrow">REVIEW SELECTED ITEMS</p>
            <h1>{isWaste ? "Bulk waste" : "Bulk use"}</h1>
            <p className="stk-small">
              {bulk.rows.length} {bulk.rows.length === 1 ? "item" : "items"} ·{" "}
              {venueLabel(site)}
            </p>
          </div>
          <Button
            disabled={!canWrite}
            onClick={() => {
              setBulk((old) => ({
                ...old,
                rows: old.rows.map((row) => {
                  const info = bulkRowInfo(row);
                  return {
                    ...row,
                    quantity: info.available > 0 ? String(info.available) : "",
                  };
                }),
              }));
              setError("");
            }}
          >
            Fill available quantities
          </Button>
        </header>
        <p className="stk-notice">
          {isWaste
            ? "Enter the quantity to waste for each item. Choose a batch or let SafeStack take the earliest use-by dates first."
            : "Enter the quantity used for each item. SafeStack takes the earliest confirmed use-by dates first; expired or unconfirmed batches are excluded."}{" "}
          Each item keeps its own measurement.
        </p>
        <form onSubmit={saveBulk}>
          <section className="stk-panel stk-bulk-shared">
            <div className="stk-grid">
              {isWaste && (
                <div className="stk-field stk-full">
                  <label htmlFor="stk-bulk-reason">
                    Waste reason for all items
                  </label>
                  <div className="stk-bulk-apply">
                    <select
                      id="stk-bulk-reason"
                      value={bulk.reason}
                      disabled={busy}
                      onChange={(event) => {
                        const reason = event.target.value;
                        setBulk((old) => ({ ...old, reason }));
                      }}
                    >
                      {Array.from(new Set([bulk.reason, ...wasteReasons])).map(
                        (reason) => (
                          <option key={reason}>{reason}</option>
                        ),
                      )}
                    </select>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        setBulk((old) => ({
                          ...old,
                          rows: old.rows.map((row) => ({
                            ...row,
                            reason: old.reason,
                          })),
                        }))
                      }
                    >
                      Apply reason to all
                    </Button>
                  </div>
                  <span className="stk-small">
                    You can also choose a different reason on each item below.
                  </span>
                </div>
              )}
              <label className="stk-field stk-full">
                Note for these movements (optional)
                <textarea
                  value={bulk.notes}
                  disabled={busy}
                  onChange={(event) => {
                    const notes = event.target.value;
                    setBulk((old) => ({ ...old, notes }));
                  }}
                  placeholder={
                    isWaste
                      ? "For example, end-of-day waste"
                      : "For example, lunch service prep"
                  }
                />
              </label>
            </div>
          </section>
          <div className="stk-bulk-rows">
            {bulk.rows.map((row) => {
              const item = itemMap.get(row.itemId),
                info = bulkRowInfo(row),
                name = item?.name || row.name,
                unit = row.measurement;
              let preview = [],
                quantityError = "";
              if (String(row.quantity).trim() && !info.issue) {
                try {
                  preview = allocateBulkMovement(
                    item,
                    batches.filter((batch) => batch.stockItemId === row.itemId),
                    bulk.type,
                    row.batchId,
                    row.quantity,
                    today,
                    row.hadBatchRecords ||
                      batches.some((batch) => batch.stockItemId === row.itemId),
                  );
                } catch (failure) {
                  quantityError = failure.message;
                }
              }
              return (
                <article
                  className="stk-panel stk-bulk-row"
                  key={row.itemId}
                  aria-label={`Bulk movement for ${name}`}
                >
                  <div className="stk-bulk-row-heading">
                    <div>
                      <h2>{name}</h2>
                      <p className="stk-small">
                        On hand: {qtyLabel(item?.quantity)} {unit} · Available
                        for {isWaste ? "waste" : "usage"}:{" "}
                        {qtyLabel(info.available)} {unit}
                      </p>
                    </div>
                    <Button
                      kind="quiet"
                      aria-label={`Remove ${name} from bulk movement`}
                      disabled={busy}
                      onClick={() => removeBulkRow(row.itemId)}
                    >
                      <FiX />
                      Remove
                    </Button>
                  </div>
                  {info.issue && (
                    <p className="stk-notice stk-warning">
                      {info.issue} Remove this row or cancel to review its item
                      and batch records.
                    </p>
                  )}
                  {info.legacy && (
                    <p className="stk-notice stk-warning">
                      This existing item has no batch records. Its movement will
                      update the unbatched item balance.
                    </p>
                  )}
                  <div
                    className={`stk-bulk-fields ${isWaste ? "stk-bulk-fields--waste" : ""}`}
                  >
                    <label className="stk-field">
                      Batch
                      <select
                        aria-label={`Batch for ${name}`}
                        value={row.batchId}
                        disabled={busy || Boolean(info.legacy)}
                        onChange={(event) =>
                          updateBulkRow(
                            row.itemId,
                            "batchId",
                            event.target.value,
                          )
                        }
                      >
                        <option value="__auto__">
                          {info.legacy
                            ? "Existing unbatched balance"
                            : "Earliest eligible batches first"}
                        </option>
                        {info.eligible.map((batch) => (
                          <option key={batch.id} value={batch.id}>
                            {batchName(batch)} ·{" "}
                            {qtyLabel(batchRemaining(batch))}{" "}
                            {batch.measurement || unit} ·{" "}
                            {batchStatus(batch, today).label}
                          </option>
                        ))}
                        {row.batchId !== "__auto__" &&
                          !info.eligible.some(
                            (batch) => batch.id === row.batchId,
                          ) && (
                            <option value={row.batchId} disabled>
                              Selected batch unavailable
                            </option>
                          )}
                      </select>
                    </label>
                    <label className="stk-field">
                      Quantity ({unit})
                      <input
                        aria-label={`Quantity for ${name} (${unit})`}
                        type="number"
                        min={wholeUnits(unit) ? "1" : "0.001"}
                        step={wholeUnits(unit) ? "1" : "0.001"}
                        required
                        disabled={busy}
                        value={row.quantity}
                        onChange={(event) =>
                          updateBulkRow(
                            row.itemId,
                            "quantity",
                            event.target.value,
                          )
                        }
                      />
                    </label>
                    {isWaste && (
                      <label className="stk-field">
                        Waste reason
                        <select
                          aria-label={`Waste reason for ${name}`}
                          value={row.reason}
                          disabled={busy}
                          onChange={(event) =>
                            updateBulkRow(
                              row.itemId,
                              "reason",
                              event.target.value,
                            )
                          }
                        >
                          {Array.from(
                            new Set([row.reason, ...wasteReasons]),
                          ).map((reason) => (
                            <option key={reason}>{reason}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  {info.excluded > 0 && (
                    <p className="stk-note">
                      {info.excluded}{" "}
                      {info.excluded === 1 ? "batch is" : "batches are"}{" "}
                      excluded because{" "}
                      {isWaste
                        ? "the measurement or balance needs review"
                        : "the date, measurement or balance needs review"}
                      .
                    </p>
                  )}
                  {quantityError && (
                    <p className="stk-notice stk-warning stk-bulk-quantity-error">
                      {quantityError}
                    </p>
                  )}
                  {preview.length > 0 && (
                    <div className="stk-bulk-preview">
                      <strong>Will record:</strong>
                      <ul>
                        {preview.map((allocation) => (
                          <li key={allocation.batch?.id || "legacy"}>
                            {qtyLabel(allocation.quantity)} {unit} from{" "}
                            {allocation.batch
                              ? `${batchName(allocation.batch)} · ${batchStatus(allocation.batch, today).label}`
                              : "the existing unbatched balance"}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <p className="stk-note">
            All selected movements save together. If any quantity is
            unavailable, nothing is changed.
          </p>
          <div className="stk-form-actions">
            <Button
              type="submit"
              kind={isWaste ? "danger" : "primary"}
              disabled={!canWrite || !bulk.rows.length}
            >
              {busy
                ? "Saving…"
                : `Save bulk ${isWaste ? "waste" : "usage"} (${bulk.rows.length} ${bulk.rows.length === 1 ? "item" : "items"})`}
            </Button>
            <Button onClick={cancelBulk} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      </>
    );
  };
  const renderAttention = () => (
    <>
      <div className="stk-section-heading">
        <div>
          <h2>What needs attention</h2>
          <p className="stk-small" style={{ marginTop: 6 }}>
            Review the actual batches and label dates before recording a
            movement.
          </p>
        </div>
        <span className="stk-small">{attention.length} batches</span>
      </div>
      <div className="stk-alert-list">
        {attention.map((batch) => {
          const parent = itemMap.get(batch.stockItemId),
            status = batchStatus(batch, today),
            dateIssue = ["missing", "review"].includes(status.key);
          return (
            <article className="stk-alert" key={batch.id}>
              <span
                className={`stk-icon ${status.key === "expired" ? "stk-icon--red" : ""}`}
                aria-hidden="true"
              >
                <FiAlertTriangle />
              </span>
              <div>
                <div className="stk-alert-title">
                  <h3>{parent.name}</h3>
                  {showStatus(batch)}
                </div>
                <p className="stk-small">
                  {batchName(batch)} · {qtyLabel(batchRemaining(batch))}{" "}
                  {batch.measurement || parent.measurement || "unit"}
                </p>
                <p className="stk-small" style={{ marginTop: 6 }}>
                  {batch.location || parent.location || "Location not recorded"}
                  {batch.useByDate ? ` · ${dateLabel(batch.useByDate)}` : ""}
                </p>
              </div>
              <Button
                kind={status.key === "expired" ? "danger" : "neutral"}
                disabled={!canWrite}
                onClick={() => {
                  openItem(parent.id);
                  if (dateIssue)
                    setDateEdit({
                      id: batch.id,
                      value: dateValue(batch.useByDate),
                    });
                  else {
                    const eligible = itemBatches(parent.id).filter(
                      (row) =>
                        status.key === "expired" ||
                        !["expired", "missing", "review"].includes(
                          batchStatus(row, today).key,
                        ),
                    );
                    setMovement({
                      type: status.key === "expired" ? "waste" : "usage",
                      batchId: eligible.some((row) => row.id === batch.id)
                        ? batch.id
                        : eligible[0]?.id,
                      quantity: "",
                      reason: wasteReasons[0] || "Other",
                      notes: "",
                    });
                  }
                }}
              >
                {dateIssue
                  ? "Confirm date"
                  : status.key === "expired"
                    ? "Record waste"
                    : "Record usage"}
                <FiArrowRight />
              </Button>
            </article>
          );
        })}
      </div>
      {!attention.length && (
        <Empty>No batch-date alerts are present in the loaded records.</Empty>
      )}
      {unbatchedItems.length > 0 && (
        <div style={{ marginTop: 23 }}>
          <h2>Items without batch records</h2>
          <p className="stk-small" style={{ margin: "7px 0 13px" }}>
            These existing item balances predate, or have no linked batch
            tracking.
          </p>
          <div className="stk-alert-list">
            {unbatchedItems.map((item) => (
              <article className="stk-alert" key={item.id}>
                <span className="stk-icon" aria-hidden="true">
                  <FiPackage />
                </span>
                <div>
                  <h3>{item.name}</h3>
                  <p className="stk-small">
                    {qtyLabel(item.quantity)} {item.measurement || "unit"} · No
                    batch date available
                  </p>
                </div>
                <Button onClick={() => openItem(item.id)}>
                  Review item
                  <FiArrowRight />
                </Button>
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
  const renderMovement = () => {
    if (!movement || !currentItem) return null;
    const eligible = activeForItem.filter(
      (batch) =>
        movement.type === "waste" ||
        !["expired", "missing", "review"].includes(
          batchStatus(batch, today).key,
        ),
    );
    const batch = batches.find((row) => row.id === movement.batchId),
      legacy = movement.batchId === "__legacy__",
      unit = currentItem.measurement || "unit";
    const available = legacy
      ? Number(currentItem.quantity)
      : Math.min(
          batch ? batchRemaining(batch) : 0,
          Number(currentItem.quantity),
        );
    return (
      <form className="stk-panel stk-form" onSubmit={saveMovement}>
        <h2>{movement.type === "waste" ? "Record waste" : "Record usage"}</h2>
        {legacy && (
          <p className="stk-notice stk-warning">
            This item has no batch records. This movement updates its existing
            item balance and history.
          </p>
        )}
        <div className="stk-grid">
          <label className="stk-field stk-full">
            Batch
            <select
              aria-label="Batch"
              value={movement.batchId || ""}
              onChange={inputChange(setMovement, "batchId")}
              disabled={busy}
            >
              {eligible.map((row) => (
                <option key={row.id} value={row.id}>
                  {batchName(row)} · {qtyLabel(batchRemaining(row))}{" "}
                  {row.measurement || unit} · {batchStatus(row, today).label}
                </option>
              ))}
              {!currentBatches.length && Number(currentItem.quantity) > 0 && (
                <option value="__legacy__">Existing unbatched balance</option>
              )}
            </select>
          </label>
          <label className="stk-field">
            Quantity ({unit})
            <input
              type="number"
              min="0"
              step={wholeUnits(unit) ? "1" : "0.001"}
              value={movement.quantity}
              onChange={inputChange(setMovement, "quantity")}
              required
              disabled={busy}
            />
          </label>
          {movement.type === "waste" ? (
            <label className="stk-field">
              Waste reason
              <select
                aria-label="Waste reason"
                value={movement.reason}
                onChange={inputChange(setMovement, "reason")}
                disabled={busy}
              >
                {Array.from(new Set([movement.reason, ...wasteReasons])).map(
                  (reason) => (
                    <option key={reason}>{reason}</option>
                  ),
                )}
              </select>
            </label>
          ) : (
            <p
              className="stk-small"
              style={{ alignSelf: "end", paddingBottom: 12 }}
            >
              Available: {qtyLabel(available)} {unit}
            </p>
          )}
          <label className="stk-field stk-full">
            Notes (optional)
            <input
              value={movement.notes}
              onChange={inputChange(setMovement, "notes")}
              disabled={busy}
              placeholder="Add a note for the team"
            />
          </label>
        </div>
        <div className="stk-form-actions">
          <Button
            type="submit"
            kind={movement.type === "waste" ? "danger" : "primary"}
            disabled={!canWrite}
          >
            {busy ? "Saving…" : `Save ${movement.type}`}
          </Button>
          <Button onClick={() => setMovement(null)} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    );
  };
  const renderBatchEditor = (batch) =>
    editingBatch?.id === batch.id && (
      <form className="stk-panel stk-form" onSubmit={saveBatch}>
        <h2>Edit batch</h2>
        <div className="stk-grid">
          <label className="stk-field">
            Remaining quantity
            <input
              type="number"
              min="0"
              step="0.001"
              value={editingBatch.quantityRemaining}
              onChange={inputChange(setEditingBatch, "quantityRemaining")}
              disabled={busy}
              required
            />
          </label>
          <label className="stk-field">
            Quantity received
            <input
              type="number"
              min="0"
              step="0.001"
              value={editingBatch.quantityReceived}
              onChange={inputChange(setEditingBatch, "quantityReceived")}
              disabled={busy}
              required
            />
          </label>
          <label className="stk-field stk-full">
            Measurement
            <select
              aria-label="Measurement"
              value={editingBatch.measurement}
              onChange={inputChange(setEditingBatch, "measurement")}
              disabled={busy}
            >
              {unitOptions(measurements, editingBatch.measurement).map(
                (unit) => (
                  <option key={unit}>{unit}</option>
                ),
              )}
            </select>
          </label>
        </div>
        <p className="stk-note">
          Saving batch quantities recalculates the item total from active
          batches when their measurements match. Different measurements are not
          converted or added together.
        </p>
        <div className="stk-form-actions">
          <Button type="submit" kind="primary" disabled={!canWrite}>
            Save batch
          </Button>
          <Button onClick={() => setEditingBatch(null)} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    );
  const renderItemEditor = () =>
    editingItem && (
      <form className="stk-panel stk-form" onSubmit={saveItem}>
        <h2>Edit item details</h2>
        <div className="stk-grid">
          <label className="stk-field stk-full">
            Item name
            <input
              value={editingItem.name}
              onChange={inputChange(setEditingItem, "name")}
              required
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Measurement
            <select
              aria-label="Measurement"
              value={editingItem.measurement}
              onChange={inputChange(setEditingItem, "measurement")}
              disabled={busy}
            >
              {unitOptions(measurements, editingItem.measurement).map(
                (unit) => (
                  <option key={unit}>{unit}</option>
                ),
              )}
            </select>
          </label>
          <label className="stk-field">
            Default location
            <input
              list="stk-locations"
              value={editingItem.location}
              onChange={inputChange(setEditingItem, "location")}
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Default supplier
            <input
              list="stk-suppliers"
              value={editingItem.supplier}
              onChange={inputChange(setEditingItem, "supplier")}
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Unit cost (£), optional
            <input
              type="number"
              min="0"
              step="0.01"
              value={editingItem.price}
              onChange={inputChange(setEditingItem, "price")}
              disabled={busy}
            />
          </label>
          <div className="stk-field stk-full">
            <label htmlFor="stk-edit-haccp">Linked HACCP points</label>
            <Select
              inputId="stk-edit-haccp"
              styles={selectStyles}
              isMulti
              isDisabled={busy}
              options={haccpOptions}
              value={haccpOptions.filter((option) =>
                editingItem.haccpPoints.includes(option.value),
              )}
              onChange={(options) =>
                setEditingItem((old) => ({
                  ...old,
                  haccpPoints: (options || []).map((option) => option.value),
                }))
              }
            />
          </div>
        </div>
        <p className="stk-note">
          Existing batches keep their recorded supplier, location and
          measurement. Review batch measurements if you change the item’s unit.
        </p>
        <div className="stk-form-actions">
          <Button type="submit" kind="primary" disabled={!canWrite}>
            Save item
          </Button>
          <Button onClick={() => setEditingItem(null)} disabled={busy}>
            Cancel
          </Button>
          <Button kind="danger" onClick={deleteItem} disabled={!canWrite}>
            Delete item
          </Button>
        </div>
      </form>
    );
  const renderItem = () => {
    if (!currentItem)
      return (
        <Empty>
          This item is no longer available.{" "}
          <Button onClick={() => navigate("inventory")}>Back to stock</Button>
        </Empty>
      );
    const unit = currentItem.measurement || "unit",
      matching = activeForItem.filter(
        (batch) =>
          normaliseUnit(batch.measurement || unit) === normaliseUnit(unit),
      ),
      mixed = matching.length !== activeForItem.length;
    const batchTotal = matching.reduce(
        (sum, batch) => sum + batchRemaining(batch),
        0,
      ),
      balanceMismatch =
        !mixed &&
        activeForItem.length > 0 &&
        Math.abs(Number(currentItem.quantity) - batchTotal) > EPSILON;
    const shown = currentBatches.filter(
      (batch) => showClosed || activeBatch(batch),
    );
    return (
      <>
        <Button
          kind="quiet"
          onClick={() => {
            setView("list");
            setMovement(null);
            setError("");
            setNotice("");
          }}
        >
          <FiArrowLeft />
          Back to {tab === "first" ? "Use first" : "stock"}
        </Button>
        <div className="stk-item-heading">
          <div>
            <p className="stk-eyebrow">STOCK ITEM</p>
            <h1>{currentItem.name}</h1>
            <p className="stk-small">
              {currentItem.supplier || "Supplier not recorded"} ·{" "}
              {currentItem.location || "Location not recorded"}
            </p>
          </div>
          <div className="stk-on-hand">
            <strong>
              {qtyLabel(currentItem.quantity)}{" "}
              <span className="stk-unit">{unit}</span>
            </strong>
            <span className="stk-small">
              On hand · {activeForItem.length} active batches
            </span>
          </div>
        </div>
        {(mixed || balanceMismatch) && (
          <p className="stk-notice stk-warning">
            {mixed
              ? "Active batches use different measurements. Review their units; the displayed item total is not a sum of mixed units."
              : `The active batches total ${qtyLabel(batchTotal)} ${unit}, while the item balance is ${qtyLabel(currentItem.quantity)} ${unit}. Review the batch quantities before adjusting the total.`}
          </p>
        )}
        <div className="stk-item-actions">
          <Button
            kind="primary"
            onClick={() => startMovement("usage")}
            disabled={!canWrite || Number(currentItem.quantity) <= 0}
          >
            <FiMinus />
            Record usage
          </Button>
          <Button
            onClick={() => startMovement("waste")}
            disabled={!canWrite || Number(currentItem.quantity) <= 0}
          >
            <FiTrash2 />
            Record waste
          </Button>
          <Button
            onClick={() => {
              setInvoice((old) => ({
                ...old,
                supplier: currentItem.supplier || old.supplier,
              }));
              setView("list");
              setTab("receive");
              setMethod("goods");
              setNotice("");
              setError("");
            }}
            disabled={busy}
          >
            <FiPlus />
            Receive more
          </Button>
          <Button
            onClick={() => {
              setEditingItem({
                name: currentItem.name || "",
                measurement: unit,
                location: currentItem.location || "Ambient",
                supplier: currentItem.supplier || "",
                price: currentItem.price ?? "",
                haccpPoints: Array.isArray(currentItem.haccpPoints)
                  ? currentItem.haccpPoints
                  : [],
              });
              setMovement(null);
              setEditingBatch(null);
            }}
            disabled={!canWrite}
          >
            <FiSettings />
            Edit item
          </Button>
        </div>
        {renderItemEditor()}
        <div
          className="stk-section-heading"
          style={{ marginTop: editingItem ? 23 : 0 }}
        >
          <h2>Current batches</h2>
          <label className="stk-check">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(event) => setShowClosed(event.target.checked)}
            />
            Include closed
          </label>
        </div>
        {shown.length ? (
          <div className="stk-batches">
            {shown.map((batch) => (
              <article
                className={`stk-batch ${!activeBatch(batch) ? "stk-closed" : ""}`}
                key={batch.id}
              >
                <div className="stk-batch-top">
                  <div>
                    <h3>{batchName(batch)}</h3>
                    <p className="stk-small" style={{ marginTop: 5 }}>
                      Received {dateLabel(batch.dateReceived)}
                    </p>
                  </div>
                  <strong className="stk-qty">
                    {qtyLabel(batchRemaining(batch))}{" "}
                    <span className="stk-unit">
                      {batch.measurement || unit}
                    </span>
                  </strong>
                </div>
                <div className="stk-inline">
                  {activeBatch(batch) ? (
                    showStatus(batch)
                  ) : (
                    <Badge>Closed</Badge>
                  )}
                  {dateValue(batch.useByDate) && (
                    <span className="stk-small">
                      Use-by {dateLabel(batch.useByDate)}
                    </span>
                  )}
                  <span className="stk-small">
                    {batch.location || currentItem.location || "—"}
                  </span>
                </div>
                <p className="stk-small" style={{ marginTop: 7 }}>
                  {batch.supplier || "Supplier not recorded"}
                  {batch.price !== null && batch.price !== undefined
                    ? ` · Unit cost £${Number(batch.price).toFixed(2)}`
                    : ""}
                </p>
                <button
                  type="button"
                  className="stk-link-button"
                  onClick={() => showReceiving(batch)}
                >
                  <FiLink />
                  {batch.deliveryId
                    ? "View Goods In receiving record"
                    : "View stock entry"}
                </button>
                <div className="stk-batch-actions">
                  <Button
                    onClick={() =>
                      setDateEdit({
                        id: batch.id,
                        value: dateValue(batch.useByDate),
                      })
                    }
                    disabled={!canWrite}
                  >
                    {dateValue(batch.useByDate)
                      ? "Review label date"
                      : "Add confirmed date"}
                  </Button>
                  <Button
                    onClick={() => beginBatchEdit(batch)}
                    disabled={!canWrite}
                  >
                    <FiEdit2 />
                    Edit batch
                  </Button>
                </div>
                {dateEdit?.id === batch.id && (
                  <form
                    className="stk-date-form"
                    onSubmit={(event) => saveDate(event, batch)}
                  >
                    <label className="stk-field">
                      Confirmed label date
                      <input
                        type="date"
                        value={dateEdit.value}
                        onChange={inputChange(setDateEdit, "value")}
                        required
                        disabled={busy}
                      />
                    </label>
                    <Button type="submit" kind="primary" disabled={!canWrite}>
                      Save date
                    </Button>
                    <Button onClick={() => setDateEdit(null)} disabled={busy}>
                      Cancel
                    </Button>
                  </form>
                )}
                {renderBatchEditor(batch)}
              </article>
            ))}
          </div>
        ) : (
          <Empty>
            {Number(currentItem.quantity) > 0 && !currentBatches.length
              ? "This existing item balance has no batch records. Its stock movements are still recorded against the item total."
              : "No active batches remain for this item."}
          </Empty>
        )}
        {renderMovement()}
        <div className="stk-history">
          <Button
            kind="quiet"
            onClick={() => setHistoryOpen((open) => !open)}
            aria-expanded={historyOpen}
          >
            <FiClock />
            Recent movements {historyOpen ? "−" : "+"}
          </Button>
          {historyOpen &&
            (loadState.movements === "error" ? (
              <p className="stk-notice stk-warning">
                Movement history could not load. Check your connection and
                reopen this section.
              </p>
            ) : !loadState.movements ? (
              <p className="stk-small">Loading movement history…</p>
            ) : selectedMovements.length ? (
              <div className="stk-panel">
                {selectedMovements.slice(0, 30).map((row) => (
                  <div className="stk-history-row" key={row.id}>
                    <div>
                      <strong>
                        {{
                          delivery: "Stock received",
                          usage: "Recorded usage",
                          waste: "Recorded waste",
                          adjustment: "Batch adjustment",
                          "date-review": "Label date reviewed",
                        }[row.type] ||
                          row.type ||
                          "Stock movement"}
                      </strong>
                      <p className="stk-small">
                        {timestampLabel(row.createdAt)} ·{" "}
                        {row.createdBy || "Staff"}
                        {row.wasteReason ? ` · ${row.wasteReason}` : ""}
                      </p>
                      {row.notes && <p className="stk-small">{row.notes}</p>}
                    </div>
                    <span className="stk-small">
                      {row.type === "adjustment"
                        ? `${qtyLabel(row.previousQuantity)} ${row.previousMeasurement || ""} → ${qtyLabel(row.quantityRemaining)} ${row.measurement || ""}`
                        : row.type === "date-review"
                          ? `${dateLabel(row.previousUseByDate)} → ${dateLabel(row.useByDate)}`
                          : `${["usage", "waste"].includes(row.type) ? "−" : "+"}${qtyLabel(row.quantity)} ${row.measurement || unit}`}
                    </span>
                  </div>
                ))}
                {selectedMovements.length > 30 && (
                  <p className="stk-note">
                    Showing the latest 30 movements. Full records remain
                    available in reporting.
                  </p>
                )}
              </div>
            ) : (
              <Empty>No stock movements are recorded for this item.</Empty>
            ))}
        </div>
      </>
    );
  };
  const renderManualEntry = () => {
    const existing = matchingItem(entry.name);
    return (
      <form className="stk-panel" onSubmit={saveManualEntry}>
        <div className="stk-section-heading">
          <h2>Add stock manually</h2>
          {existing && <Badge tone="green">Existing item matched</Badge>}
        </div>
        <p className="stk-notice stk-warning">
          Use manual additions for initial balances or non-delivery stock. Book
          supplier deliveries through Goods In or confirm an invoice delivery.
        </p>
        <div className="stk-grid">
          <label className="stk-field stk-full">
            Item name
            <input
              list="stk-item-names"
              value={entry.name}
              onChange={(event) => changeEntryName(event.target.value)}
              required
              disabled={busy}
              placeholder="Choose an existing name or enter a new item"
            />
          </label>
          <label className="stk-field">
            Quantity
            <input
              type="number"
              min="0"
              step={wholeUnits(entry.measurement) ? "1" : "0.001"}
              value={entry.quantity}
              onChange={inputChange(setEntry, "quantity")}
              required
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Measurement
            <select
              aria-label="Measurement"
              value={entry.measurement}
              onChange={inputChange(setEntry, "measurement")}
              disabled={busy || Boolean(existing)}
            >
              {unitOptions(measurements, entry.measurement).map((unit) => (
                <option key={unit}>{unit}</option>
              ))}
            </select>
          </label>
          <label className="stk-field">
            Supplier
            <input
              list="stk-suppliers"
              value={entry.supplier}
              onChange={inputChange(setEntry, "supplier")}
              required
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Location
            <input
              list="stk-locations"
              value={entry.location}
              onChange={inputChange(setEntry, "location")}
              required
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Date received
            <input
              type="date"
              value={entry.received}
              onChange={inputChange(setEntry, "received")}
              required
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Confirmed label date, if available
            <input
              type="date"
              value={entry.useBy}
              onChange={inputChange(setEntry, "useBy")}
              disabled={busy}
            />
          </label>
          <label className="stk-field">
            Unit cost (£), optional
            <input
              type="number"
              min="0"
              step="0.01"
              value={entry.price}
              onChange={inputChange(setEntry, "price")}
              disabled={busy}
            />
          </label>
          <div className="stk-field stk-full">
            <label htmlFor="stk-new-haccp">Linked HACCP points</label>
            <Select
              inputId="stk-new-haccp"
              styles={selectStyles}
              isMulti
              options={haccpOptions}
              isDisabled={busy || Boolean(existing)}
              value={haccpOptions.filter((option) =>
                entry.haccpPoints.includes(option.value),
              )}
              onChange={(options) =>
                setEntry((old) => ({
                  ...old,
                  haccpPoints: (options || []).map((option) => option.value),
                }))
              }
            />
          </div>
        </div>
        {!entry.useBy && (
          <p className="stk-note">
            A missing label date keeps this batch in Use first for review.
          </p>
        )}
        <div className="stk-form-actions">
          <Button type="submit" kind="primary" disabled={!canWrite}>
            {busy ? "Saving…" : "Add stock"}
          </Button>
          <Button onClick={() => navigate("inventory")} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    );
  };
  const renderInvoice = () => (
    <>
      <section className="stk-panel">
        <h2>Scan an invoice image</h2>
        <p className="stk-small" style={{ marginTop: 8 }}>
          Review the names, quantities, measurements, unit costs and label dates
          before confirming the delivery. The image scan supplies suggestions.
        </p>
        <div className="stk-upload">
          <FiUpload aria-hidden="true" />
          <label className="stk-field">
            Invoice photograph
            <input
              type="file"
              accept="image/*"
              onChange={onPhoto}
              disabled={ocrLoading || busy}
            />
          </label>
          {ocrName && <span className="stk-small">{ocrName}</span>}
        </div>
        {ocrLoading && (
          <p className="stk-small" role="status">
            Reading the image…
          </p>
        )}
        {ocrError && (
          <p className="stk-notice stk-error" role="alert">
            {ocrError}
          </p>
        )}
      </section>
      {ocrRows.length > 0 && (
        <form onSubmit={saveInvoice} style={{ marginTop: 21 }}>
          <div className="stk-panel">
            <h2>Review invoice delivery</h2>
            <p className="stk-small" style={{ margin: "8px 0 18px" }}>
              Confirming these lines books one delivery in Goods In and links
              its stock batches and movements.
            </p>
            <div className="stk-grid">
              <label className="stk-field">
                Supplier
                <input
                  list="stk-suppliers"
                  value={invoice.supplier}
                  onChange={inputChange(setInvoice, "supplier")}
                  required
                  disabled={busy}
                />
              </label>
              <label className="stk-field">
                Delivery date
                <input
                  type="date"
                  value={invoice.received}
                  onChange={inputChange(setInvoice, "received")}
                  required
                  disabled={busy}
                />
              </label>
              <label className="stk-field stk-full">
                Invoice or delivery reference (optional)
                <input
                  value={invoice.reference}
                  onChange={inputChange(setInvoice, "reference")}
                  disabled={busy}
                />
              </label>
            </div>
            <div className="stk-actions" style={{ marginTop: 18 }}>
              <Button
                onClick={() =>
                  setOcrRows((rows) =>
                    rows.map((row) => ({ ...row, selected: true })),
                  )
                }
                disabled={busy}
              >
                Select all
              </Button>
              <Button
                onClick={() =>
                  setOcrRows((rows) =>
                    rows.map((row) => ({ ...row, selected: false })),
                  )
                }
                disabled={busy}
              >
                Clear selection
              </Button>
              <span className="stk-small">
                {ocrRows.filter((row) => row.selected).length} selected
              </span>
            </div>
          </div>
          <div className="stk-ocr-list">
            {ocrRows.map((row, index) => {
              const existing = matchingItem(row.name),
                mismatch =
                  existing &&
                  normaliseUnit(existing.measurement) !==
                    normaliseUnit(row.measurement);
              return (
                <article className="stk-ocr-row" key={row.id}>
                  <div className="stk-ocr-head">
                    <label className="stk-check">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(event) =>
                          updateOcrRow(row.id, "selected", event.target.checked)
                        }
                        disabled={busy}
                      />
                      Include line {index + 1}
                    </label>
                    <Button
                      kind="quiet"
                      onClick={() =>
                        setOcrRows((rows) =>
                          rows.filter((item) => item.id !== row.id),
                        )
                      }
                      disabled={busy}
                      aria-label={`Remove invoice line ${index + 1}`}
                    >
                      <FiX />
                      Remove
                    </Button>
                  </div>
                  <div className="stk-grid">
                    <label className="stk-field stk-full">
                      Item name
                      <input
                        list="stk-item-names"
                        value={row.name}
                        onChange={(event) =>
                          updateOcrRow(row.id, "name", event.target.value)
                        }
                        disabled={busy}
                        required={row.selected}
                      />
                    </label>
                    <label className="stk-field">
                      Quantity
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={row.quantity}
                        onChange={(event) =>
                          updateOcrRow(row.id, "quantity", event.target.value)
                        }
                        disabled={busy}
                        required={row.selected}
                      />
                    </label>
                    <label className="stk-field">
                      Measurement
                      <select
                        aria-label="Measurement"
                        value={row.measurement}
                        onChange={(event) =>
                          updateOcrRow(
                            row.id,
                            "measurement",
                            event.target.value,
                          )
                        }
                        disabled={busy}
                      >
                        {unitOptions(
                          measurements,
                          row.measurement,
                          existing?.measurement,
                        ).map((unit) => (
                          <option key={unit}>{unit}</option>
                        ))}
                      </select>
                    </label>
                    <label className="stk-field">
                      Location
                      <input
                        list="stk-locations"
                        value={row.location}
                        onChange={(event) =>
                          updateOcrRow(row.id, "location", event.target.value)
                        }
                        disabled={busy}
                      />
                    </label>
                    <label className="stk-field">
                      Confirmed label date, if available
                      <input
                        type="date"
                        value={row.useByDate}
                        onChange={(event) =>
                          updateOcrRow(row.id, "useByDate", event.target.value)
                        }
                        disabled={busy}
                      />
                    </label>
                    <label className="stk-field">
                      Unit cost (£), check before saving
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.price ?? ""}
                        onChange={(event) =>
                          updateOcrRow(row.id, "price", event.target.value)
                        }
                        disabled={busy}
                      />
                    </label>
                  </div>
                  {mismatch && (
                    <p
                      className="stk-notice stk-warning"
                      style={{ marginTop: 14 }}
                    >
                      This existing item is tracked in {existing.measurement}.
                      Correct the quantity and measurement; there is no
                      automatic conversion.
                    </p>
                  )}
                  {row.rawWeight && (
                    <p className="stk-note">
                      Weight or volume detected: {row.rawWeight}. Check this
                      against the ordered quantity.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
          <div className="stk-form-actions">
            <Button
              type="submit"
              kind="primary"
              disabled={!canWrite || !ocrRows.some((row) => row.selected)}
            >
              {busy ? "Saving…" : "Confirm invoice & book delivery"}
            </Button>
            <Button
              onClick={() => {
                setOcrRows([]);
                setOcrName("");
                setOcrError("");
              }}
              disabled={busy}
            >
              Discard scan
            </Button>
          </div>
        </form>
      )}
    </>
  );
  const renderReceive = () => (
    <>
      <div className="stk-section-heading">
        <div>
          <h2>Receive stock</h2>
          <p className="stk-small" style={{ marginTop: 6 }}>
            Choose how the stock is being received.
          </p>
        </div>
      </div>
      <div className="stk-methods">
        {[
          [
            "goods",
            FiTruck,
            "Goods In delivery",
            "Book deliveries and link their stock.",
          ],
          [
            "manual",
            FiPackage,
            "Manual addition",
            "Initial balances and non-delivery additions.",
          ],
          [
            "scan",
            FiScan,
            "Invoice scan",
            "Review invoice lines, then book the delivery.",
          ],
        ].map((methodOption) => {
          const [key, Icon, title, description] = methodOption;
          return (
            <button
              type="button"
              className="stk-method"
              key={key}
              disabled={busy || ocrLoading}
              aria-pressed={method === key}
              onClick={() => {
                setMethod(key);
                setError("");
                setNotice("");
              }}
            >
              <Icon aria-hidden="true" />
              <strong>{title}</strong>
              <small>{description}</small>
            </button>
          );
        })}
      </div>
      {method === "goods" ? (
        <section className="stk-panel">
          <div className="stk-help">
            <FiLink aria-hidden="true" />
            <div>
              <strong>Your existing Goods In workflow</strong>
              <p>
                Saving a delivery there creates its receiving record, stock
                batches and stock movements. Its booking also remains available
                to the opening checklist.
              </p>
            </div>
          </div>
          <label className="stk-field" style={{ marginBottom: 18 }}>
            Supplier to carry across (optional)
            <input
              list="stk-suppliers"
              value={invoice.supplier}
              onChange={inputChange(setInvoice, "supplier")}
              disabled={busy}
            />
          </label>
          <Button
            kind="primary"
            onClick={() => {
              setView("goods");
              setNotice("");
              setError("");
            }}
            disabled={!canWrite}
          >
            <FiTruck />
            Open Goods In
          </Button>
        </section>
      ) : method === "manual" ? (
        renderManualEntry()
      ) : (
        renderInvoice()
      )}
    </>
  );
  const renderSource = () => (
    <>
      <Button
        kind="quiet"
        onClick={() => {
          setView("item");
          setReceivingError("");
        }}
      >
        <FiArrowLeft />
        Back to item
      </Button>
      <div className="stk-heading" style={{ marginTop: 15 }}>
        <div>
          <p className="stk-eyebrow">LINKED RECEIVING RECORD</p>
          <h1>
            {receiving?.manual
              ? "Stock entry"
              : receiving?.deliveryRef || "Goods In record"}
          </h1>
          <p className="stk-small">
            {sourceBatch ? batchName(sourceBatch) : "Receiving details"}
          </p>
        </div>
      </div>
      {receivingLoading ? (
        <p className="stk-loading" role="status">
          Loading the receiving record…
        </p>
      ) : receivingError ? (
        <p className="stk-notice stk-error" role="alert">
          {receivingError}
        </p>
      ) : receiving?.manual ? (
        <section className="stk-panel">
          <div className="stk-source-grid">
            <div>
              <span className="stk-small">Supplier</span>
              <strong>{receiving.batch.supplier || "Not recorded"}</strong>
            </div>
            <div>
              <span className="stk-small">Received</span>
              <strong>{dateLabel(receiving.batch.dateReceived)}</strong>
            </div>
            <div>
              <span className="stk-small">Source</span>
              <strong>{receiving.batch.source || "Stock entry"}</strong>
            </div>
            <div>
              <span className="stk-small">Quantity received</span>
              <strong>
                {qtyLabel(receiving.batch.quantityReceived)}{" "}
                {receiving.batch.measurement || "unit"}
              </strong>
            </div>
          </div>
          <p className="stk-small">
            This batch has no linked Goods In delivery ID. Its stock entry and
            movement history remain available.
          </p>
        </section>
      ) : receiving ? (
        <section className="stk-panel">
          <div className="stk-source-grid">
            <div>
              <span className="stk-small">Supplier</span>
              <strong>{receiving.supplier || "Not recorded"}</strong>
            </div>
            <div>
              <span className="stk-small">Delivery date</span>
              <strong>{dateLabel(receiving.deliveryDate)}</strong>
            </div>
            <div>
              <span className="stk-small">Recorded by</span>
              <strong>{receiving.createdBy || "Not recorded"}</strong>
            </div>
            <div>
              <span className="stk-small">Reference</span>
              <strong>{receiving.deliveryRef || receiving.id}</strong>
            </div>
          </div>
          {receiving.notes && (
            <p className="stk-small" style={{ marginBottom: 17 }}>
              {receiving.notes}
            </p>
          )}
          <h2>Delivery lines</h2>
          {receiving.lines.length ? (
            receiving.lines.map((line) => (
              <div className="stk-source-line" key={line.id}>
                <h3>{line.stockItemName || "Stock item"}</h3>
                <p className="stk-small">
                  {qtyLabel(line.quantity)} {line.measurement || "unit"} · Label
                  date {dateLabel(line.useByDate)} ·{" "}
                  {line.location || "Location not recorded"}
                </p>
              </div>
            ))
          ) : (
            <p className="stk-note">
              No readable delivery lines were returned for this receiving
              record.
            </p>
          )}
        </section>
      ) : null}
    </>
  );

  return (
    <div className="stk-workspace">
      <style>{STOCK_STYLES + BULK_STYLES}</style>
      {optionsDatalists}
      {view === "goods" ? (
        <>
          <Button
            onClick={() => {
              setView("list");
              setTab("receive");
            }}
          >
            <FiArrowLeft />
            Back to stock receiving
          </Button>
          <div className="stk-goodsin">
            <Suspense
              fallback={
                <p className="stk-loading" role="status">
                  Loading Goods In…
                </p>
              }
            >
              <GoodsInSection
                site={site}
                user={user}
                initialSupplier={invoice.supplier}
                initialDeliveryDate={today}
                goBack={() => {
                  setView("list");
                  setTab("receive");
                }}
              />
            </Suspense>
          </div>
        </>
      ) : (
        <>
          {view === "list" && (
            <>
              <header className="stk-heading">
                <div>
                  <p className="stk-eyebrow">YOUR KITCHEN, IN ORDER</p>
                  <h1>Stock</h1>
                  <p className="stk-small">
                    {venueLabel(site)} · Stock and batches
                  </p>
                </div>
                <Button onClick={goBack} disabled={busy}>
                  <FiArrowLeft />
                  Back
                </Button>
              </header>
              <div className="stk-tabs" aria-label="Stock views">
                {[
                  ["inventory", "Current stock"],
                  ["first", "Use first"],
                  ["receive", "Receive stock"],
                ].map(([key, label]) => (
                  <button
                    type="button"
                    className="stk-tab"
                    key={key}
                    disabled={busy}
                    aria-pressed={tab === key}
                    onClick={() => navigate(key)}
                  >
                    {label}
                    {key === "first" && (
                      <span className="stk-count">
                        {requiredLoading || requiredError
                          ? "—"
                          : attention.length + unbatchedItems.length}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
          {notice && (
            <p className="stk-notice" role="status" ref={stockFeedback}>
              {notice}
            </p>
          )}
          {error && (
            <p
              className="stk-notice stk-error"
              role="alert"
              ref={stockFeedback}
              tabIndex={-1}
            >
              {error}
            </p>
          )}
          {requiredError ? (
            <p className="stk-notice stk-error" role="alert">
              Stock items or batches could not load. Balances may be incomplete.
              Check the connection and reopen Stock before saving changes.
            </p>
          ) : requiredLoading ? (
            <p className="stk-loading" role="status">
              Loading stock and batches…
            </p>
          ) : view === "bulk" ? (
            renderBulk()
          ) : view === "source" ? (
            renderSource()
          ) : view === "item" ? (
            renderItem()
          ) : tab === "inventory" ? (
            renderInventory()
          ) : tab === "first" ? (
            renderAttention()
          ) : (
            renderReceive()
          )}
          {["options", "suppliers", "equipment", "haccp"].some(
            (key) => loadState[key] === "error",
          ) && (
            <p
              className="stk-notice stk-warning"
              style={{ marginTop: 20 }}
              role="status"
            >
              Some supplier or setup options could not load. Existing item and
              batch details are shown; check the connection before changing
              setup values.
            </p>
          )}
        </>
      )}
    </div>
  );
}

const STOCK_STYLES =
  '.stk-workspace{--stk-ink:#243b33;--stk-muted:#60715d;--stk-green:#1b604e;--stk-line:#dfe6dc;--stk-soft:#eaf1e6;--stk-bg:#f6f7f3;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--stk-ink);min-width:0}.stk-workspace *{box-sizing:border-box}.stk-workspace h1{font-size:30px;line-height:1.2;letter-spacing:-.8px;font-weight:650;margin:0 0 8px}.stk-workspace h2{font-size:18px;font-weight:650;letter-spacing:-.3px;margin:0}.stk-workspace h3{font-size:15px;font-weight:650;margin:0}.stk-workspace p{margin:0}.stk-workspace .stk-small{font-size:12px;line-height:1.65;color:var(--stk-muted)}.stk-workspace .stk-eyebrow{font-size:10px;letter-spacing:1.4px;font-weight:650;color:#66745f;margin-bottom:10px}.stk-workspace .stk-heading{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:25px;flex-wrap:wrap}.stk-workspace .stk-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.stk-workspace .stk-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:41px;padding:10px 14px;border:1px solid var(--stk-line);border-radius:8px;background:#fff;color:var(--stk-ink);font:inherit;font-size:12px;font-weight:600;cursor:pointer;line-height:1.4}.stk-workspace .stk-button:hover:not(:disabled){background:#f0f4eb;border-color:#b8cbb0}.stk-workspace .stk-button--primary{background:var(--stk-green);color:#fff;border-color:var(--stk-green)}.stk-workspace .stk-button--primary:hover:not(:disabled){background:#134c3d;border-color:#134c3d}.stk-workspace .stk-button--danger{background:#fcf0eb;color:#9b432e;border-color:#efcfc3}.stk-workspace .stk-button--soft{background:var(--stk-soft);color:var(--stk-green)}.stk-workspace .stk-button--quiet{background:transparent;border-color:transparent;color:var(--stk-muted);padding-left:0}.stk-workspace .stk-button:disabled{opacity:.5;cursor:not-allowed}.stk-workspace .stk-button svg{width:15px;height:15px;flex-shrink:0}.stk-workspace :is(button,input,select,textarea,summary):focus-visible{outline:3px solid #428b75!important;outline-offset:3px}.stk-workspace .stk-tabs{display:flex;gap:24px;align-items:center;flex-wrap:wrap;margin-bottom:24px;border-bottom:1px solid var(--stk-line)}.stk-workspace .stk-tab{display:flex;align-items:center;gap:7px;background:transparent;color:var(--stk-muted);border:0;border-bottom:2px solid transparent!important;border-radius:0!important;padding:0 0 13px;min-height:41px;font:inherit;font-size:13px;cursor:pointer}.stk-workspace .stk-tab[aria-pressed=true]{border-bottom-color:var(--stk-green)!important;color:var(--stk-green);font-weight:600}.stk-workspace .stk-count{font-size:11px;background:#faf1dc;color:#806020;padding:1px 6px;border-radius:4px}.stk-workspace .stk-notice{padding:13px 16px;background:#eff4eb;color:#3b6547;border:1px solid #dce6d8;border-radius:8px;font-size:13px;line-height:1.6;margin-bottom:18px}.stk-workspace .stk-error{background:#fcf0eb;border-color:#efcfc3;color:#9b432e}.stk-workspace .stk-warning{background:#faf1dc;border-color:#ecdcba;color:#806020}.stk-workspace .stk-panel{background:#fff;border:1px solid var(--stk-line);border-radius:11px;padding:21px}.stk-workspace .stk-section-heading{display:flex;justify-content:space-between;align-items:center;gap:15px;margin:0 0 15px}.stk-workspace .stk-search{display:flex;gap:10px;align-items:center;border:1px solid var(--stk-line);background:#fff;border-radius:8px;padding:0 13px;margin-bottom:17px;color:var(--stk-muted)}.stk-workspace .stk-search input{width:100%;min-width:0;padding:12px 0;border:0!important;background:transparent;font:inherit;color:var(--stk-ink);font-size:14px}.stk-workspace .stk-search svg{width:16px;flex-shrink:0}.stk-workspace .stk-list-meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:13px}.stk-workspace .stk-table-wrap{background:#fff;border:1px solid var(--stk-line);border-radius:10px;overflow:hidden}.stk-workspace .stk-table{width:100%;border-collapse:collapse;font-size:13px;text-align:left}.stk-workspace .stk-table th{background:#f8faf5;color:var(--stk-muted);font-weight:600;font-size:11px;padding:13px 15px}.stk-workspace .stk-table td{padding:16px 15px;border-top:1px solid var(--stk-line);vertical-align:middle}.stk-workspace .stk-table td strong{display:block;font-weight:600;font-size:14px}.stk-workspace .stk-table .stk-small{display:block;font-size:11px;margin-top:4px}.stk-workspace .stk-qty{font-variant-numeric:tabular-nums;white-space:nowrap;font-size:15px}.stk-workspace .stk-unit{color:var(--stk-muted);font-size:12px}.stk-workspace .stk-badge{display:inline-flex;align-items:center;gap:5px;font-size:11px;line-height:1.45;padding:4px 8px;border-radius:5px;background:#f1f4ed;color:var(--stk-muted)}.stk-workspace .stk-badge--green{background:#eaf2e6;color:var(--stk-green)}.stk-workspace .stk-badge--amber{background:#faf1dc;color:#806020}.stk-workspace .stk-badge--red{background:#fcf0eb;color:#9b432e}.stk-workspace .stk-alert-list{display:grid;gap:13px}.stk-workspace .stk-alert{display:grid;grid-template-columns:35px minmax(0,1fr) auto;align-items:start;gap:14px;background:#fff;border:1px solid var(--stk-line);border-radius:10px;padding:19px}.stk-workspace .stk-icon{display:grid;place-items:center;width:35px;height:35px;background:#faf1dc;color:#806020;border-radius:9px;font-size:17px}.stk-workspace .stk-icon--red{background:#fcf0eb;color:#9b432e}.stk-workspace .stk-alert-title{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-bottom:6px}.stk-workspace .stk-item-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin:15px 0 23px}.stk-workspace .stk-on-hand{text-align:right;flex-shrink:0}.stk-workspace .stk-on-hand strong{font-size:28px;font-weight:600;letter-spacing:-.7px;display:block;line-height:1.3}.stk-workspace .stk-item-actions{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin-bottom:24px}.stk-workspace .stk-batches{background:#fff;border:1px solid var(--stk-line);border-radius:11px;padding:0 20px}.stk-workspace .stk-batch{padding:20px 0;border-bottom:1px solid var(--stk-line)}.stk-workspace .stk-batch:last-child{border-bottom:0}.stk-workspace .stk-batch-top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:10px}.stk-workspace .stk-inline{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.stk-workspace .stk-batch-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}.stk-workspace .stk-link-button{display:inline-flex;gap:6px;align-items:center;border:0;background:transparent;color:var(--stk-green);padding:7px 0;font:inherit;font-size:12px;cursor:pointer}.stk-workspace .stk-link-button svg{width:14px;flex-shrink:0}.stk-workspace .stk-field{display:grid;gap:7px;font-size:12px;color:var(--stk-ink);min-width:0}.stk-workspace input:not([type=checkbox]),.stk-workspace select,.stk-workspace textarea{max-width:100%;min-width:0;border:1px solid var(--stk-line);border-radius:8px;padding:11px 12px;background:#fff;color:var(--stk-ink);font:inherit;font-size:14px;min-height:43px}.stk-workspace .stk-field>input,.stk-workspace .stk-field>select,.stk-workspace .stk-field>textarea{width:100%}.stk-workspace textarea{resize:vertical;min-height:75px}.stk-workspace .stk-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:17px}.stk-workspace .stk-full{grid-column:1/-1}.stk-workspace .stk-form{margin:23px 0 0}.stk-workspace .stk-form h2{margin-bottom:19px}.stk-workspace .stk-form-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-top:20px}.stk-workspace .stk-date-form{display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin-top:15px}.stk-workspace .stk-date-form .stk-field{flex:1;min-width:150px}.stk-workspace .stk-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--stk-muted)}.stk-workspace .stk-check input{width:17px;height:17px;accent-color:var(--stk-green)}.stk-workspace .stk-methods{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:22px}.stk-workspace .stk-method{display:flex;flex-direction:column;align-items:flex-start;gap:9px;padding:18px;background:#fff;color:var(--stk-ink);border:1px solid var(--stk-line);border-radius:9px;text-align:left;font:inherit;cursor:pointer}.stk-workspace .stk-method[aria-pressed=true]{background:var(--stk-soft);border-color:#8caf85}.stk-workspace .stk-method svg{color:var(--stk-green);font-size:20px}.stk-workspace .stk-method strong{font-size:13px;font-weight:600}.stk-workspace .stk-method small{font-size:11px;color:var(--stk-muted);line-height:1.6}.stk-workspace .stk-help{display:flex;gap:12px;align-items:flex-start;padding:16px;border-radius:8px;background:var(--stk-soft);color:var(--stk-green);margin-bottom:20px}.stk-workspace .stk-help svg{width:20px;height:20px;flex-shrink:0}.stk-workspace .stk-help strong{display:block;font-size:14px;font-weight:600;margin-bottom:5px}.stk-workspace .stk-help p{font-size:12px;line-height:1.6}.stk-workspace .stk-note{font-size:12px;color:var(--stk-muted);line-height:1.6;margin-top:17px}.stk-workspace .stk-upload{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:18px 0}.stk-workspace .stk-upload input{max-width:100%}.stk-workspace .stk-ocr-list{display:grid;gap:13px;margin-top:20px}.stk-workspace .stk-ocr-row{background:#fff;border:1px solid var(--stk-line);border-radius:10px;padding:18px}.stk-workspace .stk-ocr-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}.stk-workspace .stk-history{margin-top:24px}.stk-workspace .stk-history-row{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding:14px 0;border-bottom:1px solid var(--stk-line);font-size:13px}.stk-workspace .stk-history-row:last-child{border-bottom:0}.stk-workspace .stk-source-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:19px;margin-bottom:22px}.stk-workspace .stk-source-grid strong{display:block;margin-top:5px;font-size:14px;font-weight:600}.stk-workspace .stk-source-line{padding:15px 0;border-top:1px solid var(--stk-line)}.stk-workspace .stk-empty{padding:28px;border:1px dashed #cad7c2;border-radius:10px;color:var(--stk-muted);font-size:13px;text-align:center}.stk-workspace .stk-loading{padding:30px 0;color:var(--stk-muted);font-size:14px}.stk-workspace .stk-goodsin{margin-top:20px}.stk-workspace .stk-goodsin>div{max-width:none!important;padding:0!important;margin:0!important;font-family:inherit!important}.stk-workspace .stk-goodsin :is(input,select,textarea){min-width:0!important}.stk-workspace .stk-goodsin h1,.stk-workspace .stk-goodsin h2{font-weight:650}.stk-workspace .stk-closed{opacity:.7}.stk-workspace .stk-fine{font-size:11px;color:var(--stk-muted);overflow-wrap:anywhere}\n@media(max-width:850px){.stk-workspace .stk-methods{grid-template-columns:1fr}.stk-workspace .stk-method{display:grid;grid-template-columns:24px minmax(0,1fr);gap:4px 12px;padding:15px 17px}.stk-workspace .stk-method svg{grid-row:1/3;grid-column:1}.stk-workspace .stk-method strong,.stk-workspace .stk-method small{grid-column:2}.stk-workspace .stk-alert{grid-template-columns:33px minmax(0,1fr)}.stk-workspace .stk-alert>.stk-button{grid-column:2;justify-self:start}}\n@media(max-width:600px){.stk-workspace .stk-heading{align-items:flex-start}.stk-workspace .stk-grid{grid-template-columns:1fr}.stk-workspace .stk-tabs{gap:16px}.stk-workspace .stk-tab{font-size:12px}.stk-workspace .stk-table thead{display:none}.stk-workspace .stk-table tbody,.stk-workspace .stk-table tr{display:block}.stk-workspace .stk-table tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:13px 12px;padding:16px;border-top:1px solid var(--stk-line)}.stk-workspace .stk-table tr:first-child{border-top:0}.stk-workspace .stk-table td{padding:0!important;border:0;min-width:0}.stk-workspace .stk-table td:nth-child(1){grid-column:1}.stk-workspace .stk-table td:nth-child(2){grid-column:2;text-align:right}.stk-workspace .stk-table td:nth-child(3){grid-column:1}.stk-workspace .stk-table td:nth-child(4){display:none}.stk-workspace .stk-table td:nth-child(5){grid-column:2;grid-row:2;text-align:right;align-self:end}.stk-workspace .stk-item-heading{flex-direction:column;gap:16px}.stk-workspace .stk-on-hand{display:flex;align-items:baseline;gap:10px;text-align:left}.stk-workspace .stk-on-hand strong{font-size:25px}.stk-workspace .stk-batches{padding:0 16px}.stk-workspace .stk-panel{padding:17px}.stk-workspace .stk-source-grid{grid-template-columns:1fr}.stk-workspace input:not([type=checkbox]),.stk-workspace select,.stk-workspace textarea{font-size:16px!important}.stk-workspace .stk-button{min-height:44px}.stk-workspace .stk-item-actions{gap:8px}.stk-workspace .stk-history-row{flex-direction:column;gap:8px}.stk-workspace .stk-batch-top{gap:10px}.stk-workspace .stk-goodsin [style*="grid-template-columns"]{grid-template-columns:1fr!important}.stk-workspace .stk-goodsin [style*="min-width"]{min-width:0!important;max-width:100%}.stk-workspace .stk-goodsin [style*="flex: 1 1"]{flex-basis:100%!important}}\n@media(max-width:360px){.stk-workspace .stk-tabs{gap:12px}.stk-workspace .stk-tab{font-size:11px}}\n@media print{.stk-workspace .stk-tabs,.stk-workspace .stk-actions,.stk-workspace .stk-item-actions,.stk-workspace .stk-form,.stk-workspace .stk-batch-actions{display:none}.stk-workspace .stk-batch,.stk-workspace .stk-panel{break-inside:avoid}}\n';

const BULK_STYLES = `
.stk-workspace .stk-bulk-toolbar{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;padding:16px 18px;border:1px solid var(--stk-line);border-radius:10px;background:#f4f7ef;margin-bottom:18px}
.stk-workspace .stk-bulk-count{font-size:13px;font-weight:600}
.stk-workspace .stk-select-visible{margin-top:10px}
.stk-workspace .stk-stock-select{display:flex;align-items:flex-start;gap:12px;cursor:pointer}
.stk-workspace .stk-stock-select>span{min-width:0}
.stk-workspace .stk-stock-select input{width:17px;height:17px;margin:2px 0 0;accent-color:var(--stk-green);flex-shrink:0;cursor:pointer}
.stk-workspace .stk-stock-select input:disabled{cursor:not-allowed}
.stk-workspace .stk-row-selected{background:#f2f7ee}
.stk-workspace .stk-bulk-heading{margin-top:18px}
.stk-workspace .stk-bulk-apply{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.stk-workspace .stk-bulk-apply select{flex:1;min-width:150px}
.stk-workspace .stk-bulk-rows{display:grid;gap:15px;margin-top:20px}
.stk-workspace .stk-bulk-row-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:18px}
.stk-workspace .stk-bulk-row-heading h2{overflow-wrap:anywhere}
.stk-workspace .stk-bulk-row-heading .stk-small{margin-top:7px}
.stk-workspace .stk-bulk-row-heading .stk-button{flex-shrink:0}
.stk-workspace .stk-bulk-fields{display:grid;grid-template-columns:minmax(0,2fr) minmax(120px,1fr);gap:16px}
.stk-workspace .stk-bulk-fields--waste{grid-template-columns:minmax(0,2fr) minmax(100px,1fr) minmax(140px,1fr)}
.stk-workspace .stk-bulk-quantity-error{margin-top:16px}
.stk-workspace .stk-bulk-preview{font-size:12px;color:var(--stk-muted);background:#f6f8f2;border-radius:8px;padding:12px 14px;margin-top:16px;line-height:1.6}
.stk-workspace .stk-bulk-preview strong{font-weight:600}
.stk-workspace .stk-bulk-preview ul{margin:6px 0 0;padding-left:18px}
@media(max-width:700px){.stk-workspace .stk-bulk-fields,.stk-workspace .stk-bulk-fields--waste{grid-template-columns:1fr}.stk-workspace .stk-bulk-toolbar{align-items:flex-start}.stk-workspace .stk-bulk-toolbar>.stk-actions{width:100%}.stk-workspace .stk-bulk-row-heading{gap:8px}.stk-workspace .stk-stock-select{gap:9px}}
@media print{.stk-workspace .stk-bulk-toolbar,.stk-workspace .stk-stock-select input{display:none}}
`;
