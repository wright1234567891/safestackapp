// src/components/StockSection.jsx
import React, { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  increment,
  serverTimestamp,
  runTransaction,
  query,
  where,
} from "firebase/firestore";
import Select from "react-select";
import Tesseract from "tesseract.js";
import {
  FaUpload,
  FaReceipt,
  FaPlus,
  FaCheckCircle,
  FaTimes,
  FaTruckLoading,
  FaUtensils,
  FaBoxOpen,
  FaIndustry,
  FaExclamationTriangle,
  FaChevronDown,
  FaChevronUp,
} from "react-icons/fa";

const StockSection = ({ site, goBack, user }) => {
  const today = new Date().toISOString().split("T")[0];

  const [stockItems, setStockItems] = useState([]);
  const [stockBatches, setStockBatches] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [haccpPoints, setHaccpPoints] = useState([]);
  const [measurements, setMeasurements] = useState([]);

const [locations, setLocations] = useState([]);

const [wasteReasons, setWasteReasons] = useState([]);

  const [newItemName, setNewItemName] = useState("");
  const [newItemQty, setNewItemQty] = useState(0);
  const [newMeasurement, setNewMeasurement] = useState("unit");
  const [newLocation, setNewLocation] = useState("Ambient");
  const [newDateReceived, setNewDateReceived] = useState(today);
  const [newUseByDate, setNewUseByDate] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [newHACCP, setNewHACCP] = useState([]);

  const [selectedItem, setSelectedItem] = useState(null);
  const [movementType, setMovementType] = useState("delivery");
  const [movementQty, setMovementQty] = useState(0);
  const [movementDateReceived, setMovementDateReceived] = useState(today);
  const [movementUseByDate, setMovementUseByDate] = useState("");
  const [wasteReason, setWasteReason] = useState("Out of date");

  const [editBuffer, setEditBuffer] = useState({});
  const [stockSearch, setStockSearch] = useState("");
  const [expandedBatches, setExpandedBatches] = useState({});
  const [batchEditBuffer, setBatchEditBuffer] = useState({});

  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState("");
  const [ocrItems, setOcrItems] = useState([]);
  const [ocrImageName, setOcrImageName] = useState("");

  const wrap = {
    maxWidth: "1100px",
    margin: "0 auto",
    padding: "40px 20px",
    fontFamily: "'Inter', sans-serif",
    color: "#111",
  };

  const title = {
    fontSize: "28px",
    fontWeight: 700,
    marginBottom: "22px",
    textAlign: "center",
  };

  const card = {
    background: "#fff",
    borderRadius: "14px",
    padding: "18px",
    boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
    marginBottom: "18px",
  };

  const sectionHeader = {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    fontWeight: 700,
    fontSize: "16px",
    marginBottom: "14px",
  };

  const row = {
    display: "flex",
    gap: "10px",
    flexWrap: "wrap",
  };

  const fieldWrap = {
    display: "flex",
    flexDirection: "column",
    gap: "5px",
  };

  const label = {
    fontSize: "12px",
    fontWeight: 700,
    color: "#374151",
  };

  const input = {
    padding: "10px 12px",
    border: "1px solid #e5e7eb",
    borderRadius: "10px",
    fontSize: "14px",
    outline: "none",
    minWidth: "180px",
    background: "#fff",
  };

  const selectInput = { ...input };

  const button = (bg = "#f3f4f6", fg = "#111") => ({
    padding: "10px 14px",
    borderRadius: "10px",
    border: "none",
    cursor: "pointer",
    backgroundColor: bg,
    color: fg,
    fontWeight: 600,
  });

  const primaryBtn = button("#267a66", "#fff");
  const blueBtn = button("#1b6858", "#fff");
  const orangeBtn = button("#f97316", "#fff");
  const redBtn = button("#ef4444", "#fff");
  const grayBtn = button();

  const subtle = { fontSize: "13px", color: "#6b7280" };

  const tableWrap = {
    borderRadius: "12px",
    border: "1px solid #e5e7eb",
    overflow: "hidden",
  };

  const table = {
    width: "100%",
    borderCollapse: "separate",
    borderSpacing: 0,
    fontSize: "14px",
  };

  const th = {
    textAlign: "left",
    padding: "10px 12px",
    background: "#f9fafb",
    position: "sticky",
    top: 0,
    zIndex: 1,
    borderBottom: "1px solid #e5e7eb",
    whiteSpace: "nowrap",
  };

  const td = {
    padding: "10px 12px",
    borderBottom: "1px solid #f1f5f9",
    verticalAlign: "middle",
  };

  const smallInput = {
    ...input,
    padding: "6px 8px",
    borderRadius: "8px",
    minWidth: "90px",
  };

  const smallSelect = { ...smallInput };

  const chip = (bg = "#eef2ff", fg = "#4338ca") => ({
    padding: "4px 8px",
    borderRadius: "999px",
    background: bg,
    color: fg,
    fontSize: "12px",
    fontWeight: 600,
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
  });

  const sectionDivider = {
    margin: "16px 0 10px",
    height: "1px",
    background: "#f1f5f9",
  };

  const selectStyles = {
    control: (provided) => ({
      ...provided,
      minHeight: 42,
      borderRadius: 10,
      borderColor: "#e5e7eb",
      boxShadow: "none",
      ":hover": { borderColor: "#d1d5db" },
      fontSize: 14,
    }),
    menu: (provided) => ({ ...provided, fontSize: 14, color: "#333" }),
    option: (provided, state) => ({
      ...provided,
      color: "#333",
      backgroundColor: state.isFocused ? "#f3f4f6" : "#fff",
    }),
    multiValueLabel: (p) => ({ ...p, color: "#111" }),
    multiValue: (p) => ({ ...p, backgroundColor: "#e5e7eb", borderRadius: 8 }),
  };

  useEffect(() => {
    if (!site) return;
    const q = query(collection(db, "stockItems"), where("site", "==", site));
    const unsub = onSnapshot(q, (snapshot) => {
      setStockItems(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsub();
  }, [site]);

  useEffect(() => {
    if (!site) return;
    const q = query(collection(db, "stockBatches"), where("site", "==", site));
    const unsub = onSnapshot(q, (snapshot) => {
      setStockBatches(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsub();
  }, [site]);

  useEffect(() => {
    if (!site) return;
    const q = query(collection(db, "equipment"), where("site", "==", site));
    const unsub = onSnapshot(q, (snapshot) => {
      const eq = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      setEquipment(
        eq.filter(
          (e) =>
            e.type?.toLowerCase().includes("fridge") ||
            e.type?.toLowerCase().includes("freezer")
        )
      );
    });
    return () => unsub();
  }, [site]);

  useEffect(() => {
    if (!site) return;
    const q = query(collection(db, "suppliers"), where("site", "==", site));
    const unsub = onSnapshot(q, (snapshot) => {
      setSuppliers(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsub();
  }, [site]);

  useEffect(() => {
    if (!site) return;
    const q = query(collection(db, "haccpPoints"), where("site", "==", site));
    const unsub = onSnapshot(q, (snapshot) => {
      setHaccpPoints(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });
    return () => unsub();
  }, [site]);

  const filteredHACCP = haccpPoints.map((ccp) => ({
    value: ccp.id,
    label: ccp.name,
  }));

  useEffect(() => {
  if (!site) return;

  const qOptions = query(collection(db, "adminOptions"), where("site", "==", site));

  const unsub = onSnapshot(qOptions, (snapshot) => {
    const rows = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));

    setMeasurements(rows.filter((r) => r.type === "measurements"));
    setLocations(rows.filter((r) => r.type === "locations"));
    setWasteReasons(rows.filter((r) => r.type === "wasteReasons"));
  });

  return () => unsub();
}, [site]);

  const normaliseStockName = (name) =>
    (name || "").toString().trim().toLowerCase().replace(/\s+/g, " ");

  const findExistingStockItem = (name) => {
    const target = normaliseStockName(name);
    return stockItems.find((item) => normaliseStockName(item.name) === target);
  };

  const filteredStockItems = stockItems.filter((item) => {
    const search = stockSearch.toLowerCase().trim();

    if (!search) return true;

    return (
      item.name?.toLowerCase().includes(search) ||
      item.supplier?.toLowerCase().includes(search) ||
      item.location?.toLowerCase().includes(search) ||
      item.measurement?.toLowerCase().includes(search)
    );
  });

  const getActiveBatchesForItem = (stockItemId) => {
    return stockBatches
      .filter(
        (batch) =>
          batch.stockItemId === stockItemId &&
          Number(batch.quantityRemaining || 0) > 0 &&
          batch.status !== "closed"
      )
      .sort((a, b) => {
        if (!a.useByDate && !b.useByDate) return 0;
        if (!a.useByDate) return 1;
        if (!b.useByDate) return -1;
        return a.useByDate.localeCompare(b.useByDate);
      });
  };

  const getOldestUseByForItem = (stockItemId) => {
    const batches = getActiveBatchesForItem(stockItemId);
    return batches[0]?.useByDate || "";
  };

  const toggleBatches = (itemId) => {
    setExpandedBatches((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const createStockBatch = async ({
    stockItemId,
    stockItemName,
    quantity,
    measurement,
    supplier,
    location,
    dateReceived,
    useByDate,
    price = null,
    source = "manual",
  }) => {
    await addDoc(collection(db, "stockBatches"), {
      stockItemId,
      stockItemName,
      quantityReceived: Number(quantity),
      quantityRemaining: Number(quantity),
      measurement: measurement || "unit",
      supplier: supplier || null,
      location: location || null,
      dateReceived: dateReceived || today,
      useByDate: useByDate || null,
      needsUseByReview: !useByDate,
      price: price !== null && price !== "" ? Number(price) : null,
      source,
      site,
      status: "active",
      createdAt: serverTimestamp(),
      createdBy: user?.uid || null,
    });
  };

  const updateBatchUseByDate = async (batchId, useByDate) => {
    try {
      await updateDoc(doc(db, "stockBatches", batchId), {
        useByDate: useByDate || null,
        needsUseByReview: !useByDate,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error("Error updating batch use-by date:", error);
      alert("Failed to update batch use-by date.");
    }
  };

  const handleBatchEdit = (batchId, field, value) => {
    setBatchEditBuffer((prev) => ({
      ...prev,
      [batchId]: {
        ...prev[batchId],
        [field]: value,
      },
    }));
  };

  const saveBatchChanges = async (item, batch) => {
    const edits = batchEditBuffer[batch.id] || {};
    const nextQuantity = Number(
      edits.quantityRemaining ?? batch.quantityRemaining
    );
    const nextQuantityReceived = Number(
      edits.quantityReceived ?? batch.quantityReceived ?? nextQuantity
    );
    const nextMeasurement = (
      edits.measurement ??
      batch.measurement ??
      item.measurement ??
      "unit"
    )
      .toString()
      .trim();

    if (!Number.isFinite(nextQuantity) || nextQuantity < 0) {
      alert("Please enter a valid remaining batch quantity.");
      return;
    }

    if (!Number.isFinite(nextQuantityReceived) || nextQuantityReceived < 0) {
      alert("Please enter a valid received batch quantity.");
      return;
    }

    if (nextQuantity > nextQuantityReceived) {
      alert("The remaining quantity cannot be greater than the quantity received.");
      return;
    }

    if (!nextMeasurement) {
      alert("Please select a measurement for this batch.");
      return;
    }

    try {
      const linkedBatches = stockBatches.filter(
        (linkedBatch) => linkedBatch.stockItemId === item.id
      );
      const linkedBatchIds = Array.from(
        new Set([...linkedBatches.map((linkedBatch) => linkedBatch.id), batch.id])
      );

      let hasMixedMeasurements = false;

      await runTransaction(db, async (transaction) => {
        const batchRefs = linkedBatchIds.map((batchId) =>
          doc(db, "stockBatches", batchId)
        );
        const batchSnapshots = await Promise.all(
          batchRefs.map((batchRef) => transaction.get(batchRef))
        );

        const nextActiveBatches = batchSnapshots
          .filter((batchSnapshot) => batchSnapshot.exists())
          .map((batchSnapshot) => {
            const batchData = batchSnapshot.data();

            if (batchSnapshot.id === batch.id) {
              return {
                ...batchData,
                id: batchSnapshot.id,
                quantityReceived: nextQuantityReceived,
                quantityRemaining: nextQuantity,
                measurement: nextMeasurement,
                status: nextQuantity <= 0 ? "closed" : "active",
              };
            }

            return { id: batchSnapshot.id, ...batchData };
          })
          .filter(
            (activeBatch) =>
              Number(activeBatch.quantityRemaining || 0) > 0 &&
              activeBatch.status !== "closed"
          );

        const measurementsInUse = new Set(
          nextActiveBatches.map(
            (activeBatch) =>
              activeBatch.measurement || item.measurement || "unit"
          )
        );

        hasMixedMeasurements = measurementsInUse.size > 1;

        transaction.update(doc(db, "stockBatches", batch.id), {
          quantityReceived: nextQuantityReceived,
          quantityRemaining: nextQuantity,
          measurement: nextMeasurement,
          status: nextQuantity <= 0 ? "closed" : "active",
          updatedAt: serverTimestamp(),
        });

        if (!hasMixedMeasurements) {
          const recalculatedQuantity = nextActiveBatches.reduce(
            (total, activeBatch) =>
              total + Number(activeBatch.quantityRemaining || 0),
            0
          );
          const commonMeasurement =
            [...measurementsInUse][0] || nextMeasurement;

          transaction.update(doc(db, "stockItems", item.id), {
            quantity: recalculatedQuantity,
            measurement: commonMeasurement,
            updatedAt: serverTimestamp(),
          });
        }
      });

      setBatchEditBuffer((prev) => {
        const next = { ...prev };
        delete next[batch.id];
        return next;
      });

      if (hasMixedMeasurements) {
        alert(
          "Batch saved. Update the other active batches to the same measurement, then the main stock total will recalculate automatically."
        );
      }
    } catch (error) {
      console.error("Error updating stock batch:", error);
      alert("Failed to update this stock batch.");
    }
  };

  const reduceBatchesOldestFirst = async (item, qty) => {
    const quantityToReduce = Number(qty);
    if (!item || quantityToReduce <= 0) return;

    const batches = getActiveBatchesForItem(item.id);

    if (!batches.length) return;

    let remainingToReduce = quantityToReduce;

    for (const batch of batches) {
      if (remainingToReduce <= 0) break;

      const currentRemaining = Number(batch.quantityRemaining || 0);
      if (currentRemaining <= 0) continue;

      const reduction = Math.min(currentRemaining, remainingToReduce);
      const newRemaining = currentRemaining - reduction;

      await updateDoc(doc(db, "stockBatches", batch.id), {
        quantityRemaining: newRemaining,
        status: newRemaining <= 0 ? "closed" : "active",
        updatedAt: serverTimestamp(),
      });

      remainingToReduce -= reduction;
    }

    if (remainingToReduce > 0) {
      console.warn(
        `Stock reduced by ${quantityToReduce}, but ${remainingToReduce} could not be matched to batches.`
      );
    }
  };

  const resetMovementForm = () => {
    setMovementQty(0);
    setMovementDateReceived(today);
    setMovementUseByDate("");
    setWasteReason("Out of date");
    setSelectedItem(null);
    setMovementType("delivery");
  };

  const addMovementRecord = async ({
    stockItemId,
    stockItemName,
    type,
    quantity,
    measurement,
    supplier,
    location,
    dateReceived = null,
    useByDate = null,
    price = null,
    source = "manual",
    wasteReason = null,
  }) => {
    await addDoc(collection(db, "stockMovements"), {
      stockItemId,
      stockItemName,
      type,
      quantity: Number(quantity),
      measurement: measurement || "unit",
      supplier: supplier || null,
      location: location || null,
      dateReceived: dateReceived || null,
      useByDate: useByDate || null,
      needsUseByReview: type === "delivery" && !useByDate,
      price: price !== null && price !== "" ? Number(price) : null,
      wasteReason: wasteReason || null,
      source,
      site,
      createdAt: serverTimestamp(),
      createdBy: user?.name || user?.displayName || user?.email || "Unknown",
      createdByUid: user?.uid || user?.id || null,
    });
  };

  const addStockItem = async () => {
    if (!newItemName || Number(newItemQty) <= 0 || !newSupplier || !newDateReceived) {
      alert("Please enter item name, quantity, supplier and date received.");
      return;
    }

    try {
      const existingItem = findExistingStockItem(newItemName);
      const qtyToAdd = Number(newItemQty);

      let stockItemId = existingItem?.id;
      let stockItemName = existingItem?.name || newItemName;

      const measurementToUse = existingItem?.measurement || newMeasurement;
      const supplierToUse = existingItem?.supplier || newSupplier;
      const locationToUse = existingItem?.location || newLocation;

      if (existingItem) {
        await updateDoc(doc(db, "stockItems", existingItem.id), {
          quantity: increment(qtyToAdd),
          lastReceivedDate: newDateReceived,
          updatedAt: serverTimestamp(),
        });
      } else {
        const docRef = await addDoc(collection(db, "stockItems"), {
          name: newItemName,
          quantity: qtyToAdd,
          measurement: newMeasurement,
          location: newLocation,
          supplier: newSupplier,
          haccpPoints: newHACCP || [],
          site,
          createdAt: serverTimestamp(),
          createdBy: user?.uid || null,
        });

        stockItemId = docRef.id;
      }

      await createStockBatch({
        stockItemId,
        stockItemName,
        quantity: qtyToAdd,
        measurement: measurementToUse,
        supplier: supplierToUse,
        location: locationToUse,
        dateReceived: newDateReceived,
        useByDate: newUseByDate || null,
        source: existingItem ? "manual-existing-item" : "manual-add",
      });

      await addMovementRecord({
        stockItemId,
        stockItemName,
        type: "delivery",
        quantity: qtyToAdd,
        measurement: measurementToUse,
        supplier: supplierToUse,
        location: locationToUse,
        dateReceived: newDateReceived,
        useByDate: newUseByDate || null,
        source: existingItem ? "manual-existing-item" : "manual-add",
      });

      setNewItemName("");
      setNewItemQty(0);
      setNewMeasurement("unit");
      setNewLocation("Ambient");
      setNewDateReceived(today);
      setNewUseByDate("");
      setNewSupplier("");
      setNewHACCP([]);
    } catch (error) {
      console.error("Error adding stock item:", error);
      alert("Failed to add stock item.");
    }
  };

  const recordDelivery = async (item, qty, dateReceived, useByDate = null) => {
    if (!item || Number(qty) <= 0) return;

    const ref = doc(db, "stockItems", item.id);

    await updateDoc(ref, {
      quantity: increment(Number(qty)),
      lastReceivedDate: dateReceived || today,
      updatedAt: serverTimestamp(),
    });

    await createStockBatch({
      stockItemId: item.id,
      stockItemName: item.name,
      quantity: Number(qty),
      measurement: item.measurement,
      supplier: item.supplier,
      location: item.location,
      dateReceived: dateReceived || today,
      useByDate: useByDate || null,
      price: item.price ?? null,
      source: "delivery-button",
    });

    await addMovementRecord({
      stockItemId: item.id,
      stockItemName: item.name,
      type: "delivery",
      quantity: Number(qty),
      measurement: item.measurement,
      supplier: item.supplier,
      location: item.location,
      dateReceived: dateReceived || today,
      useByDate: useByDate || null,
      price: item.price ?? null,
      source: "delivery-button",
    });

    resetMovementForm();
  };

  const recordStockUsage = async (item, qty) => {
    if (!item || Number(qty) <= 0) return;

    const ref = doc(db, "stockItems", item.id);

    await reduceBatchesOldestFirst(item, qty);

    await updateDoc(ref, {
      quantity: increment(-Number(qty)),
      updatedAt: serverTimestamp(),
    });

    await addMovementRecord({
      stockItemId: item.id,
      stockItemName: item.name,
      type: "usage",
      quantity: Number(qty),
      measurement: item.measurement,
      supplier: item.supplier,
      location: item.location,
      source: "usage-button",
    });

    resetMovementForm();
  };

  const wasteStock = async (item, qty, reason) => {
    if (!item || Number(qty) <= 0) return;

    const ref = doc(db, "stockItems", item.id);

    await reduceBatchesOldestFirst(item, qty);

    await updateDoc(ref, {
      quantity: increment(-Number(qty)),
      updatedAt: serverTimestamp(),
    });

    await addMovementRecord({
      stockItemId: item.id,
      stockItemName: item.name,
      type: "waste",
      quantity: Number(qty),
      measurement: item.measurement,
      supplier: item.supplier,
      location: item.location,
      price: item.price ?? null,
      wasteReason: reason,
      source: "waste-button",
    });

    await addDoc(collection(db, "wasteLogs"), {
      site,
      item: item.name,
      qty: Number(qty),
      unit: item.measurement || "unit",
      reason: reason || "Other",
      notes: "Auto-created from stock waste button",
      estimatedCost:
        typeof item.price === "number" ? Number(item.price) * Number(qty) : null,
      stockItemId: item.id,
      source: "stock-section",
      createdAt: serverTimestamp(),
      createdBy: user?.name || user?.uid || "Unknown",
      createdByUid: user?.uid || null,
    });

    resetMovementForm();
  };

  const deleteStockItem = async (itemId) => {
    const confirmed = window.confirm("Delete this stock item?");
    if (!confirmed) return;
    await deleteDoc(doc(db, "stockItems", itemId));
  };

  useEffect(() => {
    const timeout = setTimeout(() => {
      Object.entries(editBuffer).forEach(([id, fields]) => {
        Object.entries(fields).forEach(([field, value]) => {
          const ref = doc(db, "stockItems", id);
          updateDoc(ref, { [field]: value, updatedAt: serverTimestamp() }).catch(
            console.error
          );
        });
      });
      setEditBuffer({});
    }, 500);

    return () => clearTimeout(timeout);
  }, [editBuffer]);

  const handleEdit = (itemId, field, value) => {
    setEditBuffer((prev) => ({
      ...prev,
      [itemId]: { ...prev[itemId], [field]: value },
    }));
  };

  const gramsToKg = (gNum) => {
    if (!gNum && gNum !== 0) return null;
    return Number(gNum) / 1000;
  };

  const parseMoney = (str) => {
    if (!str) return null;
    const m = String(str).match(/(\d+(?:[.,]\d{2})?)/);
    if (!m) return null;
    return Number(m[1].replace(",", "."));
  };

  const parseWeightToQtyAndMeasurement = (weightStr) => {
    if (!weightStr) return { qty: 1, measurement: "unit", rawWeight: "" };

    const s = weightStr.toLowerCase().replace(/\s/g, "");
    const m = s.match(/(\d+(?:[.,]\d+)?)(kg|g|l|ml)/i);

    if (!m) return { qty: 1, measurement: "unit", rawWeight: weightStr };

    const num = Number(m[1].replace(",", "."));
    const unit = m[2];

    if (unit === "kg") return { qty: num, measurement: "kg", rawWeight: weightStr };
    if (unit === "g") return { qty: gramsToKg(num), measurement: "kg", rawWeight: weightStr };
    if (unit === "l") return { qty: num, measurement: "unit", rawWeight: weightStr };
    if (unit === "ml") return { qty: num / 1000, measurement: "unit", rawWeight: weightStr };

    return { qty: 1, measurement: "unit", rawWeight: weightStr };
  };

  const parseReceiptText = (text) => {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .filter((l) => !/total|subtotal|vat|change|card|cash|balance/i.test(l));

    const items = [];

    for (const line of lines) {
      const priceMatch =
        line.match(/£\s*\d+(?:[.,]\d{2})?|\d+(?:[.,]\d{2})\s*£/i) ||
        line.match(/\b\d+(?:[.,]\d{2})\b/);

      const weightMatch = line.match(/(\d+(?:[.,]\d+)?)(kg|g|ml|l)\b/i);

      let name = line;

      if (priceMatch) name = name.replace(priceMatch[0], "");
      if (weightMatch) name = name.replace(weightMatch[0], "");

      name = name.replace(/\s{2,}/g, " ").trim();

      if (!name || name.length < 2) continue;

      const price = priceMatch ? parseMoney(priceMatch[0]) : null;
      const weightStr = weightMatch ? weightMatch[0] : "";
      const { qty, measurement, rawWeight } = parseWeightToQtyAndMeasurement(weightStr);

      items.push({
        id: `${line}-${Math.random().toString(36).slice(2, 7)}`,
        selected: true,
        name,
        quantity: qty || 1,
        measurement: measurement || "unit",
        price,
        rawWeight,
        location: "Ambient",
        dateReceived: today,
        useByDate: "",
        supplier: newSupplier || "",
      });
    }

    return items;
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setOcrImageName(file.name);
    setOcrLoading(true);
    setOcrError("");

    try {
      const {
        data: { text },
      } = await Tesseract.recognize(file, "eng");

      const parsed = parseReceiptText(text);

      if (!parsed.length) {
        setOcrItems([]);
        setOcrError("No items could be parsed from this image. Try a clearer, well-lit photo.");
      } else {
        setOcrItems(parsed);
      }
    } catch (err) {
      console.error("OCR error:", err);
      setOcrError("Failed to process receipt image.");
      setOcrItems([]);
    } finally {
      setOcrLoading(false);
      e.target.value = "";
    }
  };

  const updateOcrItem = (id, field, value) => {
    setOcrItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, [field]: value } : it))
    );
  };

  const addSelectedOcrItems = async () => {
    const selected = ocrItems.filter((i) => i.selected && i.name);

    if (!selected.length) {
      alert("Nothing selected to add.");
      return;
    }

    try {
      for (const it of selected) {
        const existingItem = findExistingStockItem(it.name);
        const qtyToAdd = Number(it.quantity) > 0 ? Number(it.quantity) : 1;

        let stockItemId = existingItem?.id;
        let stockItemName = existingItem?.name || it.name;

        const measurementToUse = existingItem?.measurement || it.measurement || "unit";
        const supplierToUse = existingItem?.supplier || it.supplier || newSupplier || "Unknown";
        const locationToUse = existingItem?.location || it.location || "Ambient";

        if (existingItem) {
          await updateDoc(doc(db, "stockItems", existingItem.id), {
            quantity: increment(qtyToAdd),
            lastReceivedDate: it.dateReceived || today,
            updatedAt: serverTimestamp(),
          });
        } else {
          const docRef = await addDoc(collection(db, "stockItems"), {
            name: it.name,
            quantity: qtyToAdd,
            measurement: measurementToUse,
            location: locationToUse,
            supplier: supplierToUse,
            haccpPoints: [],
            site,
            createdAt: serverTimestamp(),
            createdBy: user?.uid || null,
            ...(it.price != null ? { price: Number(it.price) } : {}),
            ...(it.rawWeight ? { parsedWeight: it.rawWeight } : {}),
            source: ocrImageName || "ocr",
          });

          stockItemId = docRef.id;
        }

        await createStockBatch({
          stockItemId,
          stockItemName,
          quantity: qtyToAdd,
          measurement: measurementToUse,
          supplier: supplierToUse,
          location: locationToUse,
          dateReceived: it.dateReceived || today,
          useByDate: it.useByDate || null,
          price: it.price ?? null,
          source: existingItem ? "ocr-existing-item" : ocrImageName || "ocr",
        });

        await addMovementRecord({
          stockItemId,
          stockItemName,
          type: "delivery",
          quantity: qtyToAdd,
          measurement: measurementToUse,
          supplier: supplierToUse,
          location: locationToUse,
          dateReceived: it.dateReceived || today,
          useByDate: it.useByDate || null,
          price: it.price ?? null,
          source: existingItem ? "ocr-existing-item" : ocrImageName || "ocr",
        });
      }

      alert(`${selected.length} item(s) added from receipt.`);
      setOcrItems([]);
      setOcrImageName("");
      setOcrError("");
    } catch (err) {
      console.error("Error adding OCR items:", err);
      alert("Failed to save one or more items.");
    }
  };

  const movementTitle =
    movementType === "delivery"
      ? "Record delivery"
      : movementType === "waste"
      ? "Record waste"
      : "Use stock";

  return (
    <div style={wrap}>
      <h2 style={title}>
        Stock Management — <span style={{ color: "#1b6858" }}>{site}</span>
      </h2>

      <div style={card}>
        <div style={sectionHeader}>
          <FaReceipt color="#111827" />
          Add from receipt photo
        </div>

        <div style={{ ...row, alignItems: "center" }}>
          <label
            htmlFor="receiptUpload"
            style={{
              ...button("#f3f4f6", "#111"),
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <FaUpload />
            Upload photo
          </label>

          <input
            id="receiptUpload"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoUpload}
            style={{ display: "none" }}
          />

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ ...chip("#ecfeff", "#0891b2") }}>
              <FaIndustry />
              Supplier
            </span>

            <select
              value={newSupplier}
              onChange={(e) => setNewSupplier(e.target.value)}
              style={selectInput}
              title="Supplier for OCR-added items"
            >
              <option value="">Select supplier optional</option>
              {suppliers.map((sup) => (
                <option key={sup.id} value={sup.name}>
                  {sup.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {ocrLoading && (
          <div style={{ marginTop: 10, ...subtle }}>
            Reading receipt… this can take a moment.
          </div>
        )}

        {ocrError && (
          <div style={{ marginTop: 10, color: "#dc2626", fontSize: 13 }}>
            {ocrError}
          </div>
        )}

        {ocrItems.length > 0 && (
          <>
            <div style={sectionDivider} />

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div style={{ fontWeight: 600 }}>
                Parsed items from{" "}
                <span style={{ fontStyle: "italic", color: "#6b7280" }}>
                  {ocrImageName || "image"}
                </span>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  onClick={() =>
                    setOcrItems((prev) => prev.map((i) => ({ ...i, selected: true })))
                  }
                  style={grayBtn}
                >
                  Select all
                </button>

                <button
                  onClick={() =>
                    setOcrItems((prev) => prev.map((i) => ({ ...i, selected: false })))
                  }
                  style={grayBtn}
                >
                  Deselect all
                </button>

                <button
                  onClick={() => {
                    setOcrItems([]);
                    setOcrError("");
                    setOcrImageName("");
                  }}
                  style={grayBtn}
                >
                  Clear
                </button>
              </div>
            </div>

            <div style={tableWrap}>
              <div style={{ overflowX: "auto", maxHeight: 420 }}>
                <table style={table}>
                  <thead>
                    <tr>
                      <th style={th}>Add</th>
                      <th style={th}>Name</th>
                      <th style={th}>Qty</th>
                      <th style={th}>Meas.</th>
                      <th style={th}>Supplier</th>
                      <th style={th}>Location</th>
                      <th style={th}>Date received</th>
                      <th style={th}>Use-by date</th>
                      <th style={th}>Price</th>
                      <th style={th}>Parsed weight</th>
                    </tr>
                  </thead>

                  <tbody>
                    {ocrItems.map((it, idx) => (
                      <tr
                        key={it.id}
                        style={{ background: idx % 2 === 0 ? "#fff" : "#fafafa" }}
                      >
                        <td style={td}>
                          <input
                            type="checkbox"
                            checked={!!it.selected}
                            onChange={(e) =>
                              updateOcrItem(it.id, "selected", e.target.checked)
                            }
                          />
                        </td>

                        <td style={td}>
                          <input
                            type="text"
                            value={it.name}
                            onChange={(e) => updateOcrItem(it.id, "name", e.target.value)}
                            style={{ ...smallInput, minWidth: 200 }}
                          />
                        </td>

                        <td style={td}>
                          <input
                            type="number"
                            step="0.01"
                            value={it.quantity}
                            onChange={(e) =>
                              updateOcrItem(it.id, "quantity", Number(e.target.value))
                            }
                            style={smallInput}
                          />
                        </td>

                        <td style={td}>
                          <select
                            value={it.measurement}
                            onChange={(e) =>
                              updateOcrItem(it.id, "measurement", e.target.value)
                            }
                            style={smallSelect}
                          >
{measurements.length === 0 ? (

  <>

    <option value="unit">Units</option>

    <option value="slice">Slices</option>

    <option value="portion">Portions</option>

    <option value="kg">Kilograms</option>

    <option value="ml">Milliliter</option>

  </>

) : (

  measurements.map((m) => (

    <option key={m.id} value={m.value}>

      {m.value}

    </option>

  ))

)}
                          </select>
                        </td>

                        <td style={td}>
                          <select
                            value={it.supplier || ""}
                            onChange={(e) =>
                              updateOcrItem(it.id, "supplier", e.target.value)
                            }
                            style={{ ...smallSelect, minWidth: 160 }}
                          >
                            <option value="">None</option>
                            {suppliers.map((sup) => (
                              <option key={sup.id} value={sup.name}>
                                {sup.name}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td style={td}>
                          <select
                            value={it.location}
                            onChange={(e) =>
                              updateOcrItem(it.id, "location", e.target.value)
                            }
                            style={{ ...smallSelect, minWidth: 170 }}
                          >
{locations.length === 0 ? (

  <>

    <option value="Ambient">Ambient</option>

    {equipment.map((eq) => (

      <option key={eq.id} value={eq.name || eq.id}>

        {eq.name || eq.type}

      </option>

    ))}

  </>

) : (

  locations.map((loc) => (

    <option key={loc.id} value={loc.value}>

      {loc.value}

    </option>

  ))

)}
                          </select>
                        </td>

                        <td style={td}>
                          <input
                            type="date"
                            value={it.dateReceived || today}
                            onChange={(e) =>
                              updateOcrItem(it.id, "dateReceived", e.target.value)
                            }
                            style={smallInput}
                          />
                        </td>

                        <td style={td}>
                          <input
                            type="date"
                            value={it.useByDate || ""}
                            onChange={(e) =>
                              updateOcrItem(it.id, "useByDate", e.target.value)
                            }
                            style={smallInput}
                          />
                        </td>

                        <td style={td}>
                          <input
                            type="number"
                            step="0.01"
                            value={it.price ?? ""}
                            onChange={(e) =>
                              updateOcrItem(
                                it.id,
                                "price",
                                e.target.value === "" ? null : Number(e.target.value)
                              )
                            }
                            placeholder="0.00"
                            style={smallInput}
                          />
                        </td>

                        <td style={{ ...td, color: "#6b7280" }}>
                          {it.rawWeight || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
              <button onClick={addSelectedOcrItems} style={primaryBtn}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <FaCheckCircle />
                  Add selected items
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      <div style={card}>
        <div style={sectionHeader}>
          <FaBoxOpen color="#0ea5e9" />
          Add stock item manually
        </div>

        <div style={row}>
          <div style={{ ...fieldWrap, flex: 1, minWidth: 220 }}>
            <label style={label}>Item name</label>
            <input
              type="text"
              placeholder="e.g. Whole Milk"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              style={{ ...input, minWidth: "100%" }}
            />
          </div>

          <div style={fieldWrap}>
            <label style={label}>Quantity</label>
            <input
              type="number"
              placeholder="Qty"
              value={newItemQty}
              onChange={(e) => setNewItemQty(e.target.value)}
              style={input}
            />
          </div>

          <div style={fieldWrap}>
            <label style={label}>Measurement</label>
            <select
              value={newMeasurement}
              onChange={(e) => setNewMeasurement(e.target.value)}
              style={selectInput}
            >
{measurements.length === 0 ? (
  <>
    <option value="unit">Units</option>
    <option value="slice">Slices</option>
    <option value="portion">Portions</option>
    <option value="kg">Kilograms</option>
    <option value="ml">Milliliter</option>
  </>
) : (
  measurements.map((m) => (
    <option key={m.id} value={m.value}>
      {m.value}
    </option>
  ))
)}
            </select>
          </div>

          <div style={fieldWrap}>
            <label style={label}>Location</label>
            <select
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              style={{ ...selectInput, minWidth: 200 }}
            >
              <option value="Ambient">Ambient</option>
              {equipment.map((eq) => (
                <option key={eq.id} value={eq.name || eq.id}>
                  {eq.name || eq.type}
                </option>
              ))}
            </select>
          </div>

          <div style={fieldWrap}>
            <label style={label}>Date received</label>
            <input
              type="date"
              value={newDateReceived}
              onChange={(e) => setNewDateReceived(e.target.value)}
              style={input}
            />
          </div>

          <div style={fieldWrap}>
            <label style={label}>Use-by date if shown</label>
            <input
              type="date"
              value={newUseByDate}
              onChange={(e) => setNewUseByDate(e.target.value)}
              style={input}
            />
          </div>

          <div style={fieldWrap}>
            <label style={label}>Supplier</label>
            <select
              value={newSupplier}
              onChange={(e) => setNewSupplier(e.target.value)}
              style={{ ...selectInput, minWidth: 220 }}
            >
              <option value="">Select supplier</option>
              {suppliers.map((sup) => (
                <option key={sup.id} value={sup.name}>
                  {sup.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ ...fieldWrap, flex: 1, minWidth: 240 }}>
            <label style={label}>HACCP points</label>
            <Select
              styles={selectStyles}
              isMulti
              options={filteredHACCP}
              value={filteredHACCP.filter((ccp) => newHACCP.includes(ccp.value))}
              onChange={(selected) =>
                setNewHACCP(selected ? selected.map((s) => s.value) : [])
              }
              placeholder="HACCP points"
            />
          </div>
        </div>

        {!newUseByDate && (
          <div style={{ marginTop: 10, color: "#92400e", fontSize: 13 }}>
            <FaExclamationTriangle /> No use-by date entered. This batch will be flagged
            for management review.
          </div>
        )}

        <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
          <button onClick={addStockItem} style={primaryBtn}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <FaPlus />
              Add Item
            </span>
          </button>
        </div>
      </div>

      <div style={card}>
        <div style={sectionHeader}>
          <FaBoxOpen color="#4f46e5" />
          Current stock
        </div>

        <input
          type="text"
          placeholder="Search stock by item, supplier, location or measurement..."
          value={stockSearch}
          onChange={(e) => setStockSearch(e.target.value)}
          style={{
            ...input,
            width: "100%",
            marginBottom: "10px",
            boxSizing: "border-box",
          }}
        />

        <div style={{ ...subtle, marginBottom: "10px" }}>
          Showing {filteredStockItems.length} of {stockItems.length} stock items
        </div>

        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {filteredStockItems.map((item) => {
            const currentHaccpIds =
              editBuffer[item.id]?.haccpPoints ?? item.haccpPoints ?? [];

            const currentHaccpOptions = filteredHACCP.filter((opt) =>
              currentHaccpIds.includes(opt.value)
            );

            const activeBatches = getActiveBatchesForItem(item.id);
            const oldestUseBy = getOldestUseByForItem(item.id);
            const isExpanded = !!expandedBatches[item.id];

            return (
              <li
                key={item.id}
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderBottom: "1px solid #f1f5f9",
                  padding: "12px 0",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    alignItems: "center",
                    flex: 1,
                  }}
                >
                  <input
                    type="text"
                    value={editBuffer[item.id]?.name ?? item.name}
                    onChange={(e) => handleEdit(item.id, "name", e.target.value)}
                    style={{ ...smallInput, minWidth: 180 }}
                  />

                  <input
                    type="number"
                    value={editBuffer[item.id]?.quantity ?? item.quantity}
                    onChange={(e) =>
                      handleEdit(item.id, "quantity", Number(e.target.value))
                    }
                    style={{ ...smallInput, minWidth: 90 }}
                  />

                  <select
                    value={editBuffer[item.id]?.measurement ?? item.measurement}
                    onChange={(e) => handleEdit(item.id, "measurement", e.target.value)}
                    style={smallSelect}
                  >
{measurements.length === 0 ? (

  <>

    <option value="unit">Units</option>

    <option value="slice">Slices</option>

    <option value="portion">Portions</option>

    <option value="kg">Kilograms</option>

    <option value="ml">Milliliter</option>

  </>

) : (

  measurements.map((m) => (

    <option key={m.id} value={m.value}>

      {m.value}

    </option>

  ))

)}
                  </select>

                  <select
                    value={editBuffer[item.id]?.location ?? item.location}
                    onChange={(e) => handleEdit(item.id, "location", e.target.value)}
                    style={{ ...smallSelect, minWidth: 160 }}
                  >
{locations.length === 0 ? (

  <>

{locations.length === 0 ? (

  <>

    <option value="Ambient">Ambient</option>

    {equipment.map((eq) => (

      <option key={eq.id} value={eq.name || eq.id}>

        {eq.name || eq.type}

      </option>

    ))}

  </>

) : (

  locations.map((loc) => (

    <option key={loc.id} value={loc.value}>

      {loc.value}

    </option>

  ))

)}

  </>

) : (

  locations.map((loc) => (

    <option key={loc.id} value={loc.value}>

      {loc.value}

    </option>

  ))

)}
                  </select>

                  <select
                    value={(editBuffer[item.id]?.supplier ?? item.supplier) || ""}
                    onChange={(e) => handleEdit(item.id, "supplier", e.target.value)}
                    style={{ ...smallSelect, minWidth: 180 }}
                  >
                    <option value="">Select supplier</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.name}>
                        {sup.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    step="0.01"
                    value={(editBuffer[item.id]?.price ?? item.price) ?? ""}
                    onChange={(e) =>
                      handleEdit(
                        item.id,
                        "price",
                        e.target.value === "" ? null : Number(e.target.value)
                      )
                    }
                    placeholder="£"
                    title="Item price optional"
                    style={{ ...smallInput, minWidth: 110 }}
                  />

                  <div style={{ minWidth: 240, flex: 1 }}>
                    <Select
                      styles={selectStyles}
                      isMulti
                      options={filteredHACCP}
                      value={currentHaccpOptions}
                      onChange={(selected) =>
                        handleEdit(
                          item.id,
                          "haccpPoints",
                          selected ? selected.map((s) => s.value) : []
                        )
                      }
                      placeholder="HACCP points"
                    />
                  </div>

                  <button
                    onClick={() => toggleBatches(item.id)}
                    style={{
                      ...button("#f3f4f6", "#111827"),
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                    title="Show batch details"
                  >
                    {isExpanded ? <FaChevronUp /> : <FaChevronDown />}
                    {activeBatches.length} batch
                    {activeBatches.length === 1 ? "" : "es"}
                  </button>

                  {activeBatches.length === 0 ? (
                    <span style={chip("#f3f4f6", "#374151")}>No active batches</span>
                  ) : oldestUseBy ? (
                    <span style={chip("#ecfeff", "#075985")}>
                      Oldest use-by: {oldestUseBy}
                    </span>
                  ) : (
                    <span style={chip("#fef3c7", "#92400e")}>
                      <FaExclamationTriangle />
                      No batch use-by
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    onClick={() => {
                      setSelectedItem(item);
                      setMovementType("delivery");
                      setMovementDateReceived(today);
                      setMovementUseByDate("");
                    }}
                    style={blueBtn}
                    title="Record delivery increase qty"
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <FaTruckLoading />
                      Delivery
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setSelectedItem(item);
                      setMovementType("usage");
                    }}
                    style={orangeBtn}
                    title="Use stock decrease qty"
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <FaUtensils />
                      Use
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setSelectedItem(item);
                      setMovementType("waste");
                      setWasteReason("Out of date");
                    }}
                    style={redBtn}
                    title="Record waste decrease qty"
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <FaExclamationTriangle />
                      Waste
                    </span>
                  </button>

                  <button
                    onClick={() => deleteStockItem(item.id)}
                    style={redBtn}
                    title="Delete item"
                  >
                    <FaTimes />
                  </button>
                </div>

                {isExpanded && activeBatches.length > 0 && (
                  <div
                    style={{
                      width: "100%",
                      marginTop: 10,
                      padding: 12,
                      borderRadius: 12,
                      background: "#f9fafb",
                      border: "1px solid #e5e7eb",
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 8 }}>
                      Batches for {item.name}
                    </div>

                    {activeBatches.map((batch, index) => (
                      <div
                        key={batch.id}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                          gap: 8,
                          padding: "10px 0",
                          borderBottom:
                            index === activeBatches.length - 1
                              ? "none"
                              : "1px solid #e5e7eb",
                          fontSize: 13,
                        }}
                      >
                        <div>
                          <strong>Remaining</strong>
                          <br />
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            value={
                              batchEditBuffer[batch.id]?.quantityRemaining ??
                              batch.quantityRemaining
                            }
                            onChange={(e) =>
                              handleBatchEdit(
                                batch.id,
                                "quantityRemaining",
                                e.target.value
                              )
                            }
                            style={{
                              ...smallInput,
                              minWidth: 110,
                              marginTop: 4,
                            }}
                          />
                        </div>

                        <div>
                          <strong>Quantity received</strong>
                          <br />
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            value={
                              batchEditBuffer[batch.id]?.quantityReceived ??
                              batch.quantityReceived ??
                              batch.quantityRemaining
                            }
                            onChange={(e) =>
                              handleBatchEdit(
                                batch.id,
                                "quantityReceived",
                                e.target.value
                              )
                            }
                            style={{
                              ...smallInput,
                              minWidth: 110,
                              marginTop: 4,
                            }}
                          />
                        </div>

                        <div>
                          <strong>Measurement</strong>
                          <br />
                          <select
                            value={
                              batchEditBuffer[batch.id]?.measurement ??
                              batch.measurement ??
                              item.measurement ??
                              "unit"
                            }
                            onChange={(e) =>
                              handleBatchEdit(
                                batch.id,
                                "measurement",
                                e.target.value
                              )
                            }
                            style={{
                              ...smallSelect,
                              minWidth: 130,
                              marginTop: 4,
                            }}
                          >
                            {measurements.length === 0 ? (
                              <>
                                <option value="unit">Units</option>
                                <option value="slice">Slices</option>
                                <option value="portion">Portions</option>
                                <option value="kg">Kilograms</option>
                                <option value="ml">Milliliter</option>
                              </>
                            ) : (
                              measurements.map((measurement) => (
                                <option
                                  key={measurement.id}
                                  value={measurement.value}
                                >
                                  {measurement.value}
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div>
                          <strong>Date received</strong>
                          <br />
                          {batch.dateReceived || "—"}
                        </div>

                        <div>
                          <strong>Use-by</strong>
                          <br />
                          <input
                            type="date"
                            value={batch.useByDate || ""}
                            onChange={(e) =>
                              updateBatchUseByDate(batch.id, e.target.value)
                            }
                            style={{
                              ...smallInput,
                              minWidth: 130,
                              marginTop: 4,
                              borderColor: batch.useByDate ? "#e5e7eb" : "#f59e0b",
                              background: batch.useByDate ? "#fff" : "#fffbeb",
                            }}
                          />
                        </div>

                        <div>
                          <strong>Supplier</strong>
                          <br />
                          {batch.supplier || "—"}
                        </div>

                        <div>
                          <strong>Location</strong>
                          <br />
                          {batch.location || "—"}
                        </div>

                        <div>
                          <strong>Source</strong>
                          <br />
                          {batch.source || "—"}
                        </div>

                        {batch.price !== null && batch.price !== undefined && (
                          <div>
                            <strong>Price</strong>
                            <br />£{Number(batch.price).toFixed(2)}
                          </div>
                        )}

                        <div>
                          <strong>Changes</strong>
                          <br />
                          <button
                            onClick={() => saveBatchChanges(item, batch)}
                            disabled={!batchEditBuffer[batch.id]}
                            style={{
                              ...primaryBtn,
                              marginTop: 4,
                              opacity: batchEditBuffer[batch.id] ? 1 : 0.55,
                              cursor: batchEditBuffer[batch.id]
                                ? "pointer"
                                : "not-allowed",
                            }}
                          >
                            Save batch
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {selectedItem && (
        <div style={card}>
          <div style={sectionHeader}>
            <FaBoxOpen color="#1d6d58" />
            {movementTitle} —{" "}
            <span style={{ color: "#1d6d58" }}>{selectedItem.name}</span>
          </div>

          <div style={{ ...row, alignItems: "flex-end" }}>
            <div style={fieldWrap}>
              <label style={label}>Quantity</label>
              <input
                type="number"
step={selectedItem.measurement === "kg" ? "0.1" : "1"}
                value={movementQty}
                onChange={(e) => setMovementQty(Number(e.target.value))}
                style={{ ...input, minWidth: 140 }}
              />
            </div>

            {movementType === "delivery" && (
              <>
                <div style={fieldWrap}>
                  <label style={label}>Date received</label>
                  <input
                    type="date"
                    value={movementDateReceived}
                    onChange={(e) => setMovementDateReceived(e.target.value)}
                    style={input}
                  />
                </div>

                <div style={fieldWrap}>
                  <label style={label}>Use-by date for this batch</label>
                  <input
                    type="date"
                    value={movementUseByDate}
                    onChange={(e) => setMovementUseByDate(e.target.value)}
                    style={input}
                  />
                </div>
              </>
            )}

            {movementType === "waste" && (
              <div style={fieldWrap}>
                <label style={label}>Waste reason</label>
                <select
                  value={wasteReason}
                  onChange={(e) => setWasteReason(e.target.value)}
                  style={input}
                >
{wasteReasons.length === 0 ? (

  <>

    <option value="Out of date">Out of date</option>

    <option value="Spoiled">Spoiled</option>

    <option value="Damaged">Damaged</option>

    <option value="Overproduction">Overproduction</option>

    <option value="Dropped/spillage">Dropped/spillage</option>

    <option value="Temperature issue">Temperature issue</option>

    <option value="Customer return">Customer return</option>

    <option value="Other">Other</option>

  </>

) : (

  wasteReasons.map((reason) => (

    <option key={reason.id} value={reason.value}>

      {reason.value}

    </option>

  ))

)}
                </select>
              </div>
            )}

            {movementType === "delivery" ? (
              <button
                onClick={() =>
                  recordDelivery(
                    selectedItem,
                    movementQty,
                    movementDateReceived,
                    movementUseByDate
                  )
                }
                style={blueBtn}
              >
                + Confirm delivery
              </button>
            ) : movementType === "waste" ? (
              <button
                onClick={() => wasteStock(selectedItem, movementQty, wasteReason)}
                style={redBtn}
              >
                - Confirm waste
              </button>
            ) : (
              <button onClick={() => recordStockUsage(selectedItem, movementQty)} style={orangeBtn}>
                - Confirm usage
              </button>
            )}

            <button onClick={resetMovementForm} style={grayBtn}>
              Cancel
            </button>
          </div>

          {movementType === "delivery" && !movementUseByDate && (
            <div style={{ marginTop: 10, color: "#92400e", fontSize: 13 }}>
              <FaExclamationTriangle /> No use-by date entered. This batch will be flagged
              for review.
            </div>
          )}

          {(movementType === "usage" || movementType === "waste") && (
            <div style={{ marginTop: 10, ...subtle }}>
              This will reduce the oldest use-by batch first.
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "center", marginTop: 18 }}>
        <button onClick={goBack} style={grayBtn}>
          Back
        </button>
      </div>
    </div>
  );
};

export default StockSection;
