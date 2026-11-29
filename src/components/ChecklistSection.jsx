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
  orderBy,
  where,
  limit,
} from "firebase/firestore";
import { db } from "../firebase";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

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
    }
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

const tinyDraftChip = {
  marginLeft: 6,
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 800,
  background: "#fff7ed",
  color: "#9a3412",
  border: "1px solid #fed7aa",
  display: "inline-flex",
  alignItems: "center",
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
      },
      no: {
        answer: q?.followUpAnswers?.no?.answer ?? null,
        corrective: q?.followUpAnswers?.no?.corrective ?? "",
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

// ---------- Component ----------
const ChecklistSection = ({
  goBack,
  site,
  user,
  onOpeningComplete,
  onOpenGoodsIn,
  preOpeningMode = false,
}) => {
  const [checklists, setChecklists] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [siteTemplates, setSiteTemplates] = useState([]);
  const [viewingTemplates, setViewingTemplates] = useState(false);
  const [completed, setCompleted] = useState([]);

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

  const [deliverySuppliers, setDeliverySuppliers] = useState([]);
  const [deliveryRecords, setDeliveryRecords] = useState([]);
  const [deliveryExceptions, setDeliveryExceptions] = useState({});
  const [deliveryExceptionDrafts, setDeliveryExceptionDrafts] = useState({});
  const [otherDeliveriesConfirmed, setOtherDeliveriesConfirmed] = useState(false);
  const [deliveryReviewLoading, setDeliveryReviewLoading] = useState(false);
  const [deliveryReviewError, setDeliveryReviewError] = useState("");

  const previousDateDetails = getPreviousDateDetails();

  const uid = user?.uid || null;

  const personName =
    typeof user === "string"
      ? user
      : user?.displayName || user?.name || user?.email || "Unknown";

  const [role, setRole] = useState(() =>
    (user?.role || "staff").toString().toLowerCase()
  );

  const isManager =
    role === "manager" ||
    role === "admin" ||
    ["chris", "chloe"].includes((user?.displayName || user?.name || "").toLowerCase()) ||
    ["christopher.wright@oaknsmkbbq.com"].includes((user?.email || "").toLowerCase());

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
    reconciliationDocumentId(site, previousDateDetails.value)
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
          getDocs(query(collection(db, "suppliers"), where("site", "==", site))),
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
          (delivery) => delivery.deliveryDate === previousDateDetails.value
        );
      const reconciliation = reconciliationSnapshot.exists()
        ? reconciliationSnapshot.data()
        : {};
      const savedExceptions = reconciliation.exceptions || {};

      setDeliverySuppliers(supplierRows);
      setDeliveryRecords(deliveryRows);
      setDeliveryExceptions(savedExceptions);
      setDeliveryExceptionDrafts(savedExceptions);
      setOtherDeliveriesConfirmed(
        reconciliation.otherDeliveriesConfirmed === true
      );
    } catch (error) {
      console.error("Error loading delivery reconciliation:", error);
      setDeliveryReviewError(
        "The previous day's delivery records could not be checked."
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
    setDeliveryExceptionDrafts((prev) => ({
      ...prev,
      [supplierId]: {
        ...prev[supplierId],
        [field]: value,
      },
    }));
  };

  const saveDeliveryException = async (supplierRow) => {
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

    try {
      await setDoc(
        deliveryReconciliationRef,
        {
          site,
          deliveryDate: previousDateDetails.value,
          exceptions: nextExceptions,
          status: "in-progress",
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );
      setDeliveryExceptions(nextExceptions);
      setDeliveryExceptionDrafts((prev) => ({
        ...prev,
        [supplierRow.id]: savedException,
      }));
    } catch (error) {
      console.error("Error saving delivery exception:", error);
      alert("Could not save this delivery exception.");
    }
  };

  const confirmNoOtherDeliveries = async () => {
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
        { merge: true }
      );
      setOtherDeliveriesConfirmed(true);
    } catch (error) {
      console.error("Error confirming other deliveries:", error);
      alert("Could not save the delivery confirmation.");
    }
  };

  const openGoodsInForDelivery = async (supplierName = "", isAdditional = false) => {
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
          { merge: true }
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
        where("person", "==", personName)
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
        if (d.checklistId) m[d.checklistId] = d;
      });
      setDraftMap(m);
    } catch (e) {
      console.warn("Error refreshing drafts:", e?.message);
      setDrafts([]);
      setDraftMap({});
    }
  };

  // ---------- Fetch ----------
  useEffect(() => {
    if (!site) return;

    const fetchData = async () => {
      try {
        const qSiteTemplates = query(
          siteTemplatesCollectionRef,
          where("site", "==", site)
        );
        const stSnap = await getDocs(qSiteTemplates);
        const siteTemplateRows = stSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setSiteTemplates(siteTemplateRows);

        if (siteTemplateRows.length > 0) {
          const tplSnap = await getDocs(templatesCollectionRef);
          const templatesRows = tplSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          const effective = buildChecklistsFromTemplates(siteTemplateRows, templatesRows);
          setChecklists(effective);
        } else {
          const qChecklist = query(
            checklistCollectionRef,
            where("site", "==", site),
            orderBy("createdAt", "desc")
          );
          const checklistSnapshot = await getDocs(qChecklist);
          setChecklists(
            checklistSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }))
          );
        }
      } catch (err) {
        console.error("Error fetching checklists/templates:", err);

        try {
          const qChecklistFallback = query(
            checklistCollectionRef,
            where("site", "==", site)
          );
          const snap = await getDocs(qChecklistFallback);
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setChecklists(rows);
        } catch (err2) {
          console.error("Error fetching checklists fallback:", err2);
          setChecklists([]);
        }
      }

      try {
        const qCompleted = query(
          completedCollectionRef,
          where("site", "==", site),
          orderBy("createdAt", "desc")
        );
        const completedSnapshot = await getDocs(qCompleted);
        setCompleted(
          completedSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }))
        );
      } catch {
        try {
          const qCompletedFallback = query(
            completedCollectionRef,
            where("site", "==", site)
          );
          const snap = await getDocs(qCompletedFallback);
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          rows.sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? 0;
            const tb = b.createdAt?.toMillis?.() ?? 0;
            return tb - ta;
          });
          setCompleted(rows);
        } catch (err2) {
          console.error("Error fetching completed:", err2);
          setCompleted([]);
        }
      }

      try {
        const tplSnap = await getDocs(templatesCollectionRef);
        setTemplates(tplSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        console.error("Error fetching templates:", err);
        setTemplates([]);
      }

      await refreshDrafts();
    };

    fetchData();
    resetView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site]);

  const siteChecklists = preOpeningMode
    ? checklists.filter((checklist) =>
        (checklist.title || "").toLowerCase().includes("opening")
      )
    : checklists;
  const siteCompleted = completed;

  const expectedDeliverySuppliers = deliverySuppliers.filter((supplierRow) =>
    (Array.isArray(supplierRow.deliveryDays)
      ? supplierRow.deliveryDays.map(Number)
      : []
    ).includes(previousDateDetails.dayOfWeek)
  );

  const recordedSupplierNames = new Set(
    deliveryRecords.map((delivery) =>
      normaliseSupplierName(delivery.supplier)
    )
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
    }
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
        createTarget === "templates" ? templatesCollectionRef : checklistCollectionRef,
        record
      );

      if (createTarget === "templates") {
        setTemplates((prev) => [{ id: docRef.id, ...record }, ...prev]);
      } else {
        setChecklists((prev) => [{ id: docRef.id, ...record }, ...prev]);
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
    setEditingId(cl.id);
    setEditingSource(cl._source === "template" ? "templates" : "checklists");
    setEditTitle(cl.title || "");
    setEditFrequency(cl.frequency || "Ad hoc");
    setEditItems(
      (Array.isArray(cl.questions) ? cl.questions : []).map(withQuestionDefaults)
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
        const overrides = { questions: {} };

        editItems.forEach((q) => {
          if (q.enabled === false) {
            overrides.questions[q.id] = { enabled: false };
          }
        });

        await updateDoc(
          doc(db, "siteTemplates", editingSiteTemplate._siteTemplate.id),
          { overrides }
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
        doc(db, editingSource === "templates" ? "templates" : "checklists", editingId),
        {
          title: editTitle.trim(),
          frequency: editFrequency || "Ad hoc",
          questions: editItems.map(withQuestionDefaults),
          updatedAt: Timestamp.now(),
          updatedBy: personName,
        }
      );

      setChecklists((prev) =>
        prev.map((c) =>
          c.id === editingId
            ? {
                ...c,
                title: editTitle.trim(),
                frequency: editFrequency || "Ad hoc",
                questions: editItems.map(withQuestionDefaults),
              }
            : c
        )
      );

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
      (st) => st.templateId === templateId && st.enabled !== false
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
        query(siteTemplatesCollectionRef, where("site", "==", site))
      );
      setSiteTemplates(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (e) {
      console.error("Error adding template to site:", e);
    }
  };

  const removeTemplateFromSite = async (templateId) => {
    try {
      const match = siteTemplates.find((st) => st.templateId === templateId);
      if (!match) return;

      await deleteDoc(doc(db, "siteTemplates", match.id));

      setSiteTemplates((prev) =>
        prev.filter((st) => st.templateId !== templateId)
      );
    } catch (e) {
      console.error("Error removing template from site:", e);
    }
  };

  // ---------- Draft helpers ----------
  const refreshDraftsForPerson = async () => {
    await refreshDrafts();
  };

  const loadLatestDraft = async (cl) => {
    try {
      const qDraft = query(
        draftsCollectionRef,
        where("site", "==", site),
        where("checklistId", "==", cl.id),
        where("person", "==", personName),
        orderBy("updatedAt", "desc"),
        limit(1)
      );
      const snap = await getDocs(qDraft);
      if (!snap.empty) {
        const d = snap.docs[0];
        const data = d.data();
        if (Array.isArray(data.questions)) {
          setRunQuestions(data.questions.map(withQuestionDefaults));
          setDraftId(d.id);
        } else {
          setDraftId(null);
        }
      } else {
        setDraftId(null);
      }
    } catch (e) {
      console.warn("Could not load draft:", e?.message);
      setDraftId(null);
    }
  };

  const saveDraft = async (showConfirmation = true) => {
    if (!selectedChecklist) return false;

    const base = {
      site,
      checklistId: selectedChecklist.id,
      title: selectedChecklist.title,
      person: personName,
      questions: runQuestions.map(withQuestionDefaults),
      frequency: selectedChecklist.frequency || "Ad hoc",
      status: "draft",
    };

    try {
      if (draftId) {
        await updateDoc(doc(db, "checklistDrafts", draftId), {
          ...base,
          updatedAt: Timestamp.now(),
        });
      } else {
        const ref = await addDoc(draftsCollectionRef, {
          ...base,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        setDraftId(ref.id);
      }
      await refreshDraftsForPerson();
      if (showConfirmation) alert("Draft saved.");
      return true;
    } catch (e) {
      console.error("Error saving draft:", e);
      alert("Could not save draft.");
      return false;
    }
  };

  const discardDraft = async () => {
    try {
      if (draftId) {
        await deleteDoc(doc(db, "checklistDrafts", draftId));
        setDraftId(null);
      }
      await refreshDraftsForPerson();
    } catch (e) {
      console.error("Error discarding draft:", e);
    }
  };

  // ---------- Running ----------
  const openChecklist = async (cl) => {
    const freshQuestions = (cl.questions || [])
      .filter((q) => q.enabled !== false)
      .map((q) =>
        withQuestionDefaults({
          ...q,
          answer: null,
          corrective: "",
          followUpAnswers: {
            yes: { answer: null, corrective: "" },
            no: { answer: null, corrective: "" },
          },
        })
      );

    setSelectedChecklist(cl);
    setRunQuestions(freshQuestions);
    setAdding(false);
    setTitleSet(false);
    setEditingId(null);
    setViewingCompleted(null);
    setDraftId(null);

    await loadLatestDraft(cl);
  };

  useEffect(() => {
    if (!preOpeningMode || selectedChecklist) return;

    const openingChecklist = checklists.find((checklist) =>
      (checklist.title || "").toLowerCase().includes("opening")
    );

    if (openingChecklist) openChecklist(openingChecklist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preOpeningMode, checklists, selectedChecklist]);

  const resumeDraft = async (draft) => {
    const cl = siteChecklists.find((c) => c.id === draft.checklistId);
    if (cl) {
      setSelectedChecklist(cl);
    } else {
      setSelectedChecklist({
        id: draft.checklistId,
        title: draft.title || "Checklist",
        frequency: draft.frequency || "Ad hoc",
      });
    }
    setRunQuestions((draft.questions || []).map(withQuestionDefaults));
    setAdding(false);
    setTitleSet(false);
    setEditingId(null);
    setViewingCompleted(null);
    setDraftId(draft.id);
  };

  const handleAnswerChange = (index, value) => {
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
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
    }
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleCorrectiveChange = (index, value) => {
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    item.corrective = value;
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleFollowUpAnswer = (index, branch, value) => {
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    const fa = { ...(item.followUpAnswers?.[branch] ?? { answer: null, corrective: "" }) };
    fa.answer = value;
    if (!needsCorrective(item.followUps[branch].correctiveOn, value)) {
      fa.corrective = "";
    }
    item.followUpAnswers = { ...item.followUpAnswers, [branch]: fa };
    updated[index] = item;
    setRunQuestions(updated);
  };

  const handleFollowUpCorrective = (index, branch, value) => {
    const updated = [...runQuestions];
    const item = withQuestionDefaults(updated[index]);
    const fa = { ...(item.followUpAnswers?.[branch] ?? { answer: null, corrective: "" }) };
    fa.corrective = value;
    item.followUpAnswers = { ...item.followUpAnswers, [branch]: fa };
    updated[index] = item;
    setRunQuestions(updated);
  };

  const saveAnswers = async () => {
    if (!selectedChecklist) return;

    if (isOpeningChecklist && !deliveryReconciliationComplete) {
      alert(
        deliveryReviewError ||
          "Complete yesterday's delivery reconciliation before submitting the opening checklist."
      );
      return;
    }

    try {
      const now = Timestamp.now();
      const deliveryReconciliationSnapshot = isOpeningChecklist
        ? buildDeliveryReconciliationSnapshot(now)
        : null;

      if (!selectedChecklist._source || selectedChecklist._source !== "template") {
        try {
          await updateDoc(doc(db, "checklists", selectedChecklist.id), {
            lastCompletedAt: now,
            lastCompletedBy: personName,
          });
        } catch (e) {
          console.warn("Skipping lastCompleted stamp (checklists doc missing?):", e?.message);
        }
      }

      const completedEntry = {
        site,
        createdAt: now,
        person: personName,
        title: selectedChecklist.title,
        frequency: selectedChecklist.frequency || "Ad hoc",
        questions: runQuestions.map(withQuestionDefaults),
        source: selectedChecklist._source === "template" ? "template" : "checklist",
        templateId: selectedChecklist._source === "template" ? selectedChecklist.id : null,
        checklistId: selectedChecklist._source === "template" ? null : selectedChecklist.id,
        ...(isOpeningChecklist
          ? {
              deliveryReconciliationDate: previousDateDetails.value,
              deliveryReconciliationId: reconciliationDocumentId(
                site,
                previousDateDetails.value
              ),
              deliveryReconciliation: deliveryReconciliationSnapshot,
            }
          : {}),
      };

      const docRef = await addDoc(completedCollectionRef, completedEntry);
      setCompleted((prev) => [{ id: docRef.id, ...completedEntry }, ...prev]);
      const titleLower = (selectedChecklist.title || "").toLowerCase();

      if (titleLower.includes("opening")) {
        await setDoc(
          deliveryReconciliationRef,
          {
            site,
            deliveryDate: previousDateDetails.value,
            expectedSupplierIds: expectedDeliverySuppliers.map(
              (supplierRow) => supplierRow.id
            ),
            expectedSupplierNames: expectedDeliverySuppliers.map(
              (supplierRow) => supplierRow.name || "Unknown supplier"
            ),
            recordedDeliveryIds: deliveryRecords.map((delivery) => delivery.id),
            exceptions: deliveryExceptions,
            otherDeliveriesConfirmed: true,
            status: "complete",
            completedChecklistId: docRef.id,
            completedBy: personName,
            completedByUid: uid,
            completedAt: now,
            updatedAt: now,
          },
          { merge: true }
        );

        onOpeningComplete?.();
      }

      if (draftId) {
        await deleteDoc(doc(db, "checklistDrafts", draftId));
        setDraftId(null);
      }
      await refreshDraftsForPerson();

      setSelectedChecklist(null);
      setRunQuestions([]);
    } catch (error) {
      console.error("Error saving answers:", error);
      alert("Could not submit answers. Please try again.");
    }
  };

  const deleteChecklist = async (cl) => {
    if (!window.confirm(`Delete checklist "${cl.title}"? This cannot be undone.`)) return;
    try {
      await deleteDoc(doc(db, "checklists", cl.id));
      setChecklists((prev) => prev.filter((c) => c.id !== cl.id));

      if (draftMap[cl.id]) {
        try {
          await deleteDoc(doc(db, "checklistDrafts", draftMap[cl.id].id));
        } catch { /* Checklist deletion can continue if its draft is already absent. */ }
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
    if (!window.confirm(`Delete completed checklist "${entry.title}"? This cannot be undone.`)) return;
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
          : []
      );
      const recordedDeliveries = goodsInSnapshot.docs
        .map((goodsInDoc) => ({ id: goodsInDoc.id, ...goodsInDoc.data() }))
        .filter(
          (delivery) =>
            delivery.deliveryDate === c.deliveryReconciliationDate ||
            recordedDeliveryIds.has(delivery.id)
        )
        .map((delivery) => ({
          id: delivery.id,
          supplier: delivery.supplier || "Unknown supplier",
          lineCount: Number(delivery.lineCount) || 0,
        }));
      const recordedNames = new Set(
        recordedDeliveries.map((delivery) =>
          normaliseSupplierName(delivery.supplier)
        )
      );
      const expectedSupplierNames = Array.isArray(
        reconciliation.expectedSupplierNames
      )
        ? reconciliation.expectedSupplierNames
        : [];
      const expectedSupplierIds = Array.isArray(
        reconciliation.expectedSupplierIds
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
              normaliseSupplierName(name)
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
        current?.id === c.id
          ? { ...current, deliveryReconciliation }
          : current
      );
      setCompleted((current) =>
        current.map((entry) =>
          entry.id === c.id ? { ...entry, deliveryReconciliation } : entry
        )
      );
    } catch (error) {
      console.error("Error loading completed delivery reconciliation:", error);
      setViewingReconciliationError(
        "The saved delivery reconciliation could not be loaded."
      );
    } finally {
      setViewingReconciliationLoading(false);
    }
  };

  const resetView = () => {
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

    if (q.answer === "Yes" && q.followUps?.yes?.enabled && q.followUps.yes.text) {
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
    } else if (q.answer === "No" && q.followUps?.no?.enabled && q.followUps.no.text) {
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
    deliveryReconciliation = null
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

  // ---------- UI primitives ----------
  const Button = ({
    children,
    onClick,
    kind = "neutral",
    style = {},
    tabIndex = 0,
    type = "button",
  }) => {
    const palette = {
      neutral: { bg: "#fff", hover: "#f8fafc", color: "#0f172a", border: "#e5e7eb" },
      primary: { bg: "#1b604e", hover: "#166534", color: "#fff", border: "#1b604e" },
      success: { bg: "#1b604e", hover: "#166534", color: "#fff", border: "#1b604e" },
      warn: { bg: "#f59e0b", hover: "#d97706", color: "#fff", border: "#f59e0b" },
      danger: { bg: "#dc2626", hover: "#b91c1c", color: "#fff", border: "#dc2626" },
      subtle: { bg: "#f8fafc", hover: "#f1f5f9", color: "#0f172a", border: "#e5e7eb" },
    };

    const p = palette[kind] || palette.neutral;

    return (
      <button
        type={type}
        onClick={onClick}
        style={{
          border: `1px solid ${p.border}`,
          background: p.bg,
          color: p.color,
          borderRadius: 999,
          padding: "9px 14px",
          fontWeight: 800,
          fontSize: 13,
          cursor: "pointer",
          transition: "all 0.18s ease",
          boxShadow: "0 1px 3px rgba(15,23,42,0.06)",
          ...style,
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = p.hover)}
        onMouseLeave={(e) => (e.currentTarget.style.background = p.bg)}
        tabIndex={tabIndex}
      >
        {children}
      </button>
    );
  };

  const Card = ({ children, onClick, hoverable = true, style = {} }) => (
    <div
      onClick={onClick}
      className={hoverable ? "checklist-card hoverable" : "checklist-card"}
      style={style}
    >
      {children}
    </div>
  );

  const SectionTitle = ({ children, style = {} }) => (
    <h2
      style={{
        fontSize: 18,
        color: "#0f172a",
        fontWeight: 800,
        margin: "18px 0 12px",
        letterSpacing: -0.2,
        ...style,
      }}
    >
      {children}
    </h2>
  );

  // ---------- Small UI helpers ----------
  const CorrectiveRuleSelect = ({ value, onChange }) => (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        ...inputStyle,
        padding: "9px 12px",
        fontSize: 13,
        minWidth: 170,
      }}
    >
      <option value="none">Corrective: None</option>
      <option value="yes">Corrective: On Yes</option>
      <option value="no">Corrective: On No</option>
      <option value="both">Corrective: Yes or No</option>
    </select>
  );

  const AnswerButtons = ({ active, onPick }) => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <Button
        kind={active === "Yes" ? "success" : "subtle"}
        onClick={() => onPick("Yes")}
        style={{ border: active === "Yes" ? "1px solid #1b604e" : "1px solid #e5e7eb" }}
      >
        Yes
      </Button>
      <Button
        kind={active === "No" ? "danger" : "subtle"}
        onClick={() => onPick("No")}
        style={{ border: active === "No" ? "1px solid #dc2626" : "1px solid #e5e7eb" }}
      >
        No
      </Button>
      <Button
        kind={active === "N/A" ? "neutral" : "subtle"}
        onClick={() => onPick("N/A")}
        style={{ border: active === "N/A" ? "1px solid #94a3b8" : "1px solid #e5e7eb" }}
      >
        N/A
      </Button>
    </div>
  );

  const isSiteOverrideMode = !!editingSiteTemplate;

  // ---------- Render helpers ----------
  const renderFollowUpRun = (item, index, branch, editable) => {
    const cfg = item.followUps?.[branch];
    if (!cfg?.enabled || !cfg?.text) return null;

    const ans = item.followUpAnswers?.[branch]?.answer ?? null;
    const correctiveVal = item.followUpAnswers?.[branch]?.corrective ?? "";

    return (
      <div style={{ marginTop: 12, paddingLeft: 14, borderLeft: "3px solid #e5e7eb" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, color: "#0f172a", minWidth: 240 }}>↳ {cfg.text}</div>
          <AnswerButtons
            active={ans}
            onPick={editable ? (value) => handleFollowUpAnswer(index, branch, value) : () => {}}
          />
        </div>
        {needsCorrective(cfg.correctiveOn, ans) && (
          <input
            type="text"
            placeholder="Corrective action"
            value={correctiveVal}
            onChange={
              editable ? (e) => handleFollowUpCorrective(index, branch, e.target.value) : undefined
            }
            readOnly={!editable}
            style={{
              ...inputStyle,
              marginTop: 10,
              width: "100%",
            }}
          />
        )}
      </div>
    );
  };

  const renderChecklistItemsRun = (editable = true) =>
    runQuestions.map((item, index) => {
      const ans = item.answer;
      return (
        <Card key={item.id || index} hoverable={false} style={{ margin: "12px 0" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, color: "#0f172a", fontWeight: 700, minWidth: 240 }}>{item.text}</div>
            <AnswerButtons active={ans} onPick={editable ? (v) => handleAnswerChange(index, v) : () => {}} />
          </div>

          {needsCorrective(item.correctiveOn, ans) && (
            <input
              type="text"
              placeholder="Corrective action"
              value={item.corrective}
              onChange={editable ? (e) => handleCorrectiveChange(index, e.target.value) : undefined}
              readOnly={!editable}
              style={{
                ...inputStyle,
                marginTop: 12,
                width: "100%",
              }}
            />
          )}

          {ans === "Yes" && renderFollowUpRun(item, index, "yes", editable)}
          {ans === "No" && renderFollowUpRun(item, index, "no", editable)}
        </Card>
      );
    });

  const renderDeliveryReconciliation = () => {
    if (!isOpeningChecklist) return null;

    return (
      <div
        style={{
          margin: "12px 0 18px",
          padding: 16,
          borderRadius: 16,
          border: "1px solid #bfdbfe",
          background: "#eff6ff",
        }}
      >
        <div style={{ fontSize: 18, fontWeight: 900, color: "#1e3a8a" }}>
          Previous day's deliveries
        </div>
        <div style={{ ...mutedText, color: "#1e40af", marginTop: 5 }}>
          Reconcile deliveries for {previousDateDetails.label}. Expected deliveries
          must be recorded or given a reason before the opening checklist can be
          submitted.
        </div>

        {deliveryReviewLoading && (
          <div style={{ marginTop: 14, color: "#1e40af", fontWeight: 700 }}>
            Checking Goods In records…
          </div>
        )}

        {deliveryReviewError && (
          <div
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 12,
              background: "#fef2f2",
              color: "#991b1b",
              fontWeight: 700,
            }}
          >
            {deliveryReviewError}
            <div style={{ marginTop: 9 }}>
              <Button kind="danger" onClick={loadDeliveryReview}>
                Try again
              </Button>
            </div>
          </div>
        )}

        {!deliveryReviewLoading && !deliveryReviewError && (
          <>
            <div style={{ marginTop: 16, fontWeight: 800, color: "#0f172a" }}>
              Goods In records found
            </div>

            {deliveryRecords.length === 0 ? (
              <div style={{ ...mutedText, marginTop: 6 }}>
                No deliveries have been recorded for this date.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 7, marginTop: 8 }}>
                {deliveryRecords.map((delivery) => (
                  <div
                    key={delivery.id}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 10,
                      background: "#ecfdf5",
                      border: "1px solid #a7f3d0",
                      color: "#166534",
                      fontWeight: 700,
                    }}
                  >
                    ✓ {delivery.supplier || "Unknown supplier"} · {delivery.lineCount || 0}{" "}
                    line{delivery.lineCount === 1 ? "" : "s"}
                  </div>
                ))}
              </div>
            )}

            <div style={{ marginTop: 18, fontWeight: 800, color: "#0f172a" }}>
              Expected suppliers
            </div>

            {expectedDeliverySuppliers.length === 0 ? (
              <div style={{ ...mutedText, marginTop: 6 }}>
                No suppliers are scheduled for this day. Managers can configure
                delivery days in Goods In.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
                {expectedDeliverySuppliers.map((supplierRow) => {
                  const recorded = isSupplierDeliveryRecorded(supplierRow);
                  const savedException = deliveryExceptions[supplierRow.id];
                  const draft = deliveryExceptionDrafts[supplierRow.id] || {};

                  return (
                    <div
                      key={supplierRow.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        background: recorded ? "#ecfdf5" : "#fff",
                        border: recorded
                          ? "1px solid #a7f3d0"
                          : "1px solid #f59e0b",
                      }}
                    >
                      <div style={{ fontWeight: 900, color: "#0f172a" }}>
                        {supplierRow.name || "Unknown supplier"}
                      </div>

                      {recorded ? (
                        <div style={{ marginTop: 5, color: "#166534", fontWeight: 700 }}>
                          ✓ Recorded in Goods In
                        </div>
                      ) : (
                        <>
                          <div style={{ marginTop: 5, color: "#92400e", fontWeight: 700 }}>
                            Expected but not recorded
                          </div>
                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              flexWrap: "wrap",
                              alignItems: "center",
                              marginTop: 10,
                            }}
                          >
                            <Button
                              kind="primary"
                              onClick={() =>
                                openGoodsInForDelivery(supplierRow.name || "")
                              }
                            >
                              Record delivery now
                            </Button>
                            <select
                              value={draft.status || ""}
                              onChange={(event) =>
                                updateDeliveryExceptionDraft(
                                  supplierRow.id,
                                  "status",
                                  event.target.value
                                )
                              }
                              style={{ ...inputStyle, padding: "9px 11px" }}
                            >
                              <option value="">Choose non-delivery outcome</option>
                              <option value="not-delivered">Supplier did not deliver</option>
                              <option value="cancelled">Delivery was cancelled</option>
                              <option value="delayed">Delivery was delayed</option>
                            </select>
                            <input
                              type="text"
                              value={draft.reason || ""}
                              onChange={(event) =>
                                updateDeliveryExceptionDraft(
                                  supplierRow.id,
                                  "reason",
                                  event.target.value
                                )
                              }
                              placeholder="Reason required"
                              style={{ ...inputStyle, flex: 1, minWidth: 220 }}
                            />
                            <Button
                              kind="warn"
                              onClick={() => saveDeliveryException(supplierRow)}
                            >
                              Save exception
                            </Button>
                          </div>

                          {savedException?.status && savedException?.reason && (
                            <div style={{ marginTop: 8, color: "#92400e", fontSize: 13 }}>
                              Saved: {savedException.status.replace(/-/g, " ")} —{" "}
                              {savedException.reason}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div
              style={{
                marginTop: 18,
                padding: 12,
                borderRadius: 12,
                background: "#fff",
                border: "1px solid #cbd5e1",
              }}
            >
              <div style={{ fontWeight: 800, color: "#0f172a" }}>
                Were there any other unscheduled deliveries?
              </div>
              <div style={{ ...mutedText, marginTop: 4 }}>
                Record each additional delivery, then confirm when there are no
                others outstanding. Your name and time are saved.
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <Button
                  kind="primary"
                  onClick={() => openGoodsInForDelivery("", true)}
                >
                  Record another delivery
                </Button>
                <Button
                  kind={otherDeliveriesConfirmed ? "success" : "subtle"}
                  onClick={confirmNoOtherDeliveries}
                >
                  {otherDeliveriesConfirmed
                    ? "✓ No other deliveries confirmed"
                    : "Confirm no other deliveries"}
                </Button>
              </div>
            </div>

            {deliveryReconciliationComplete ? (
              <div
                style={{
                  marginTop: 14,
                  padding: 11,
                  borderRadius: 11,
                  background: "#dcfce7",
                  color: "#166534",
                  fontWeight: 800,
                }}
              >
                ✓ Delivery reconciliation complete
              </div>
            ) : (
              <div
                style={{
                  marginTop: 14,
                  padding: 11,
                  borderRadius: 11,
                  background: "#fef3c7",
                  color: "#92400e",
                  fontWeight: 800,
                }}
              >
                Complete every delivery item above before submitting the opening
                checklist.
              </div>
            )}
          </>
        )}
      </div>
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
      recordedDeliveries.reduce((groups, delivery) => {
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
      }, new Map()).values()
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
              Deliveries for {reconciliation.deliveryDateLabel ||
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
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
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
                      reconciliation.otherDeliveriesConfirmedAt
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
        <Card key={item.id || index} hoverable={false} style={{ margin: "12px 0" }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="text"
              value={item.text}
              disabled={isSiteOverrideMode}
              onChange={(e) => onUpdate(index, { ...item, text: e.target.value })}
              placeholder={`Question ${index + 1}`}
              style={{
                ...inputStyle,
                flex: 1,
                minWidth: 240,
                background: isSiteOverrideMode ? "#f8fafc" : "#fff",
              }}
            />
            <CorrectiveRuleSelect
              value={item.correctiveOn}
              onChange={(val) => onUpdate(index, { ...item, correctiveOn: val })}
            />
            <Button kind="danger" onClick={() => onRemove(index)} style={{ padding: "9px 12px" }}>
              Remove
            </Button>

            {isSiteOverrideMode && (
              <label style={{ fontSize: 13, color: "#334155", fontWeight: 700 }}>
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

          <div
            style={{
              marginTop: 12,
              padding: 12,
              background: "#f8fafc",
              border: "1px solid #e5e7eb",
              borderRadius: 14,
            }}
          >
            <div style={{ fontSize: 13, color: "#334155", fontWeight: 800, marginBottom: 10 }}>
              Follow-up optional
            </div>

            <div className="followup-grid" style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <label style={{ fontSize: 13, color: "#0f172a", minWidth: 80, fontWeight: 700 }}>On Yes:</label>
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
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "#334155", fontWeight: 700 }}>
                <input
                  id={`yes-enabled-${index}`}
                  type="checkbox"
                  checked={item.followUps.yes.enabled}
                  onChange={(e) =>
                    onUpdate(index, {
                      ...item,
                      followUps: {
                        ...item.followUps,
                        yes: { ...item.followUps.yes, enabled: e.target.checked },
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

            <div className="followup-grid" style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 8, alignItems: "center" }}>
              <label style={{ fontSize: 13, color: "#0f172a", minWidth: 80, fontWeight: 700 }}>On No:</label>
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
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "#334155", fontWeight: 700 }}>
                <input
                  id={`no-enabled-${index}`}
                  type="checkbox"
                  checked={item.followUps.no.enabled}
                  onChange={(e) =>
                    onUpdate(index, {
                      ...item,
                      followUps: {
                        ...item.followUps,
                        no: { ...item.followUps.no, enabled: e.target.checked },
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
        </Card>
      );
    });

  // ---------- Main Render ----------
  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", fontFamily: "'Inter', system-ui, -apple-system, Arial" }}>
      <style>{`
        .checklist-shell {
          max-width: 1120px;
          margin: 0 auto;
          padding: 28px;
        }

        .checklist-card {
          background: rgba(255,255,255,0.97);
          border: 1px solid #e5e7eb;
          border-radius: 18px;
          padding: 18px;
          box-shadow: 0 4px 14px rgba(15,23,42,0.06);
          transition: all 0.18s ease;
          text-align: left;
          position: relative;
        }

        .checklist-card.hoverable:hover {
          transform: translateY(-2px);
          box-shadow: 0 8px 20px rgba(15,23,42,0.08);
          background: #fff;
        }

        .checklist-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 16px;
        }

        .toolbar-wrap {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
          align-items: center;
          justify-content: flex-end;
        }

        @media (max-width: 820px) {
          .checklist-shell {
            padding: 16px;
          }

          .checklist-header {
            align-items: flex-start !important;
          }

          .toolbar-wrap {
            justify-content: flex-start;
            width: 100%;
          }

          .followup-grid {
            grid-template-columns: 1fr !important;
          }

          .followup-grid > div,
          .followup-grid > label,
          .followup-grid input {
            grid-column: auto !important;
          }
        }
      `}</style>

      <div className="checklist-shell">
        {/* Header / Toolbar */}
        <div
          className="checklist-header"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            justifyContent: "space-between",
            marginBottom: 22,
            flexWrap: "wrap",
          }}
        >
          <div style={{ textAlign: "left" }}>
            <h1
              style={{
                fontSize: 34,
                color: "#0f172a",
                fontWeight: 800,
                margin: 0,
                letterSpacing: -0.7,
              }}
            >
              Checklists
            </h1>
            <div style={{ ...mutedText, marginTop: 5 }}>
              {site} · Create, complete, edit and export venue checklists
            </div>
          </div>

          <div className="toolbar-wrap">
            <Button onClick={goBack}>Back</Button>
            {isManager && (
              <Button
                kind={viewingTemplates ? "primary" : "subtle"}
                onClick={() => {
                  resetView();
                  setViewingTemplates((v) => !v);
                }}
              >
                Templates
              </Button>
            )}
            {isManager && !editingId && (
              <Button
                kind="primary"
                onClick={() => {
                  setCreateTarget(viewingTemplates ? "templates" : "checklists");
                  setAdding(true);
                  setSelectedChecklist(null);
                  setViewingCompleted(null);
                  setEditingId(null);
                  setDraftId(null);
                }}
              >
                {viewingTemplates ? "+ Add Template" : "+ Add Checklist"}
              </Button>
            )}
            {siteCompleted.length > 0 && (
              <Button kind="warn" onClick={exportAllCompletedToPDF}>
                Export All Completed
              </Button>
            )}
          </div>
        </div>

        {/* TEMPLATES VIEW */}
        {viewingTemplates && !adding && !editingId && !selectedChecklist && !viewingCompleted && (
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
                  <div style={{ fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>
                    {tpl.title}
                    <span style={freqChip(tpl.frequency)}>{tpl.frequency || "Ad hoc"}</span>
                  </div>

                  <div style={mutedText}>
                    {Array.isArray(tpl.questions) ? tpl.questions.length : 0} question
                    {Array.isArray(tpl.questions) && tpl.questions.length !== 1 ? "s" : ""}
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <Button
                      kind="subtle"
                      onClick={() => {
                        startEditChecklist({ ...tpl, _source: "template" });
                        setViewingTemplates(false);
                      }}
                    >
                      Edit Template
                    </Button>

                    {isTemplateEnabledForSite(tpl.id) && (
                      <Button
                        kind="neutral"
                        onClick={() => {
                          const st = siteTemplates.find((x) => x.templateId === tpl.id);
                          if (!st) return;
                          setEditingSiteTemplate({ ...tpl, _siteTemplate: st });
                          setViewingTemplates(false);
                        }}
                      >
                        Configure for site
                      </Button>
                    )}

                    {isTemplateEnabledForSite(tpl.id) ? (
                      <Button kind="warn" onClick={() => removeTemplateFromSite(tpl.id)}>
                        Remove from site
                      </Button>
                    ) : (
                      <Button kind="success" onClick={() => addTemplateToSite(tpl.id)}>
                        Add to site
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}

        {!viewingTemplates && !adding && !selectedChecklist && !viewingCompleted && !editingId && (
          <>
            {/* Drafts */}
            {drafts.length > 0 && (
              <>
                <SectionTitle>Your Drafts</SectionTitle>
                <div className="checklist-grid">
                  {drafts.map((d) => (
                    <Card key={d.id}>
                      <div style={{ paddingRight: 0 }}>
                        <div style={{ fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>
                          {d.title || "Checklist draft"}
                          <span style={{ ...tinyDraftChip, marginLeft: 8 }}>Draft</span>
                        </div>
                        <div style={mutedText}>Updated: {formatTimestamp(d.updatedAt)}</div>
                      </div>

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                        <Button
                          kind="subtle"
                          onClick={(e) => {
                            e.stopPropagation();
                            resumeDraft(d);
                          }}
                        >
                          Resume
                        </Button>
                        <Button
                          kind="danger"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!window.confirm("Delete this draft?")) return;
                            try {
                              await deleteDoc(doc(db, "checklistDrafts", d.id));
                              const updated = drafts.filter((x) => x.id !== d.id);
                              setDrafts(updated);
                              const m = {};
                              updated.forEach((x) => (m[x.checklistId] = x));
                              setDraftMap(m);
                            } catch (err) {
                              console.error("Error deleting draft:", err);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              </>
            )}

            <SectionTitle style={{ marginTop: drafts.length ? 24 : 0 }}>
              Your Checklists
            </SectionTitle>

            {siteChecklists.length === 0 && (
              <Card hoverable={false} style={{ textAlign: "center" }}>
                <div style={mutedText}>No checklists yet for this site.</div>
                {isManager && (
                  <Button kind="primary" onClick={() => setAdding(true)} style={{ marginTop: 12 }}>
                    Create your first checklist
                  </Button>
                )}
              </Card>
            )}

            <div className="checklist-grid">
              {siteChecklists.map((cl) => {
                const hasDraft = !!draftMap[cl.id];
                return (
                  <Card key={cl.id} onClick={() => openChecklist(cl)}>
                    <div>
                      <div
                        style={{
                          fontWeight: 800,
                          color: "#0f172a",
                          marginBottom: 6,
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        {cl.title}
                        <span style={freqChip(cl.frequency)}>{cl.frequency || "Ad hoc"}</span>
                        {hasDraft && <span style={tinyDraftChip}>Draft</span>}
                      </div>
                      <div style={mutedText}>
                        {Array.isArray(cl.questions) ? cl.questions.filter((q) => q.enabled !== false).length : 0} question
                        {Array.isArray(cl.questions) && cl.questions.filter((q) => q.enabled !== false).length !== 1 ? "s" : ""}
                      </div>
                      {hasDraft && (
                        <div style={{ fontSize: 12, color: "#9a3412", marginTop: 6 }}>
                          Last draft update: {formatTimestamp(draftMap[cl.id]?.updatedAt)}
                        </div>
                      )}
                    </div>

                    {isManager && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                        <Button
                          kind="subtle"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEditChecklist(cl);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          kind="danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteChecklist(cl);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>

            {siteCompleted.length > 0 && (
              <>
                <SectionTitle style={{ marginTop: 24 }}>Completed Checklists</SectionTitle>
                <div className="checklist-grid">
                  {siteCompleted.map((c) => (
                    <Card key={c.id} onClick={() => viewCompleted(c)}>
                      <div>
                        <div
                          style={{
                            fontWeight: 800,
                            color: "#0f172a",
                            marginBottom: 4,
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                          }}
                        >
                          {c.title}
                          {c.frequency && <span style={freqChip(c.frequency)}>{c.frequency}</span>}
                        </div>
                        <div style={mutedText}>
                          By {c.person} · {formatTimestamp(c.createdAt)}
                        </div>
                      </div>

                      {isManager && (
                        <div style={{ marginTop: 12 }}>
                          <Button
                            kind="danger"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteCompleted(c);
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* ADD CHECKLIST — TITLE STEP */}
        {adding && !titleSet && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>{createTarget === "templates" ? "New Template" : "New Checklist"}</SectionTitle>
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
            <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
              <Button kind="primary" onClick={() => checklistTitle.trim() !== "" && setTitleSet(true)}>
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

            {renderAuthoringItems(authorQuestions, updateItemAuthor, removeItemAuthor)}

            <div style={{ display: "flex", gap: 10, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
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

            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <Button kind="success" onClick={saveChecklist}>
                Save {createTarget === "templates" ? "Template" : "Checklist"}
              </Button>
              <Button onClick={resetView}>Cancel</Button>
            </div>
          </Card>
        )}

        {/* EDIT CHECKLIST / SITE OVERRIDES */}
        {(editingId || editingSiteTemplate) && !adding && !selectedChecklist && !viewingCompleted && (
          <Card hoverable={false}>
            <SectionTitle>{isSiteOverrideMode ? "Configure Checklist for Site" : "Edit Checklist"}</SectionTitle>
            <div style={{ ...mutedText, marginBottom: 12 }}>
              {isSiteOverrideMode
                ? "Choose which template questions are enabled for this site."
                : "Update the title, frequency, questions, corrective rules and follow-ups."}
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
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
              <div style={{ display: "flex", gap: 10, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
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

            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <Button kind="success" onClick={saveEditChecklist}>
                Save Changes
              </Button>
              <Button onClick={cancelEdit}>Cancel</Button>
            </div>
          </Card>
        )}

        {/* RUN CHECKLIST */}
        {selectedChecklist && !adding && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>
              {selectedChecklist.title}
              <span style={freqChip(selectedChecklist.frequency)}>
                {selectedChecklist.frequency || "Ad hoc"}
              </span>
            </SectionTitle>
            {renderDeliveryReconciliation()}
            {renderChecklistItemsRun(true)}
            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <Button kind="success" onClick={saveAnswers}>
                Submit Answers
              </Button>
              <Button kind="warn" onClick={saveDraft}>
                Save Draft
              </Button>
              {draftId && (
                <Button kind="danger" onClick={discardDraft}>
                  Discard Draft
                </Button>
              )}
              <Button onClick={preOpeningMode ? goBack : resetView}>Back</Button>
            </div>
          </Card>
        )}

        {/* VIEW COMPLETED */}
        {viewingCompleted && !adding && !editingId && (
          <Card hoverable={false}>
            <SectionTitle>
              {viewingCompleted.title}{" "}
              {viewingCompleted.frequency && (
                <span style={freqChip(viewingCompleted.frequency)}>{viewingCompleted.frequency}</span>
              )}
              <span style={{ color: "#64748b", fontWeight: 600, marginLeft: 8 }}>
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
                viewingCompleted.deliveryReconciliation
              )}

            {viewQuestions.map((itemRaw, index) => {
              const item = withQuestionDefaults(itemRaw);
              const ans = item.answer;
              return (
                <Card key={item.id || index} hoverable={false} style={{ margin: "12px 0" }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ flex: 1, color: "#0f172a", fontWeight: 700, minWidth: 240 }}>{item.text}</div>
                    <AnswerButtons active={ans} onPick={() => {}} />
                  </div>

                  {needsCorrective(item.correctiveOn, ans) && (
                    <input
                      type="text"
                      value={item.corrective}
                      readOnly
                      style={{
                        ...inputStyle,
                        marginTop: 12,
                        width: "100%",
                        background: "#f8fafc",
                      }}
                    />
                  )}

                  {ans === "Yes" && renderFollowUpRun(item, index, "yes", false)}
                  {ans === "No" && renderFollowUpRun(item, index, "no", false)}
                </Card>
              );
            })}

            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <Button onClick={resetView}>Back</Button>
              <Button
                kind="warn"
                onClick={() =>
                  exportChecklistToPDF(
                    viewingCompleted.title,
                    viewingCompleted.questions,
                    viewingCompleted.person,
                    viewingCompleted.createdAt,
                    viewingCompleted.deliveryReconciliation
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
