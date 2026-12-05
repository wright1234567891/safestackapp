import {
  collection,
  doc,
  query,
  where,
  getDocs,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";
import {
  canManageGoods,
  cleanText,
  goodsDay,
  goodsNumber,
  normaliseName,
  validGoodsDay,
} from "./goodsInModel.js";

export async function toggleGoodsSupplierDay({ site, supplierId, day, user }) {
  if (!canManageGoods(user))
    throw Error("Only a manager can change delivery days.");
  if (!Number.isInteger(day) || day < 0 || day > 6)
    throw Error("Choose a valid delivery day.");
  const ref = doc(db, "suppliers", supplierId);
  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists() || snap.data().site !== site)
      throw Error("This supplier is no longer available at this venue.");
    const days = [
      ...new Set((snap.data().deliveryDays || []).map(Number)),
    ].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
    transaction.update(ref, {
      deliveryDays: days.includes(day)
        ? days.filter((value) => value !== day)
        : [...days, day].sort((a, b) => a - b),
      updatedAt: serverTimestamp(),
      updatedBy: user?.uid || user?.id || null,
    });
  });
}

export async function postGoodsDelivery({ id, prepared, user }) {
  if (!id || !prepared?.site || !prepared.lines?.length)
    throw Error("Prepare the delivery before saving.");
  const deliveryRef = doc(db, "goodsIn", id),
    newItems = new Map();
  const planned = prepared.lines.map((line) => {
    let stockItemId = line.stockItemId;
    if (line.outcome === "ACCEPT" && !stockItemId) {
      const key = normaliseName(line.stockItemName);
      if (!newItems.has(key))
        newItems.set(key, doc(collection(db, "stockItems")).id);
      stockItemId = newItems.get(key);
    }
    return { ...line, stockItemId };
  });
  const person = user?.name || user?.displayName || user?.email || "Unknown",
    uid = user?.uid || user?.id || null;
  return runTransaction(db, async (transaction) => {
    const previous = await transaction.get(deliveryRef);
    if (previous.exists()) {
      const saved = previous.data();
      if (
        saved.site !== prepared.site ||
        saved.requestFingerprint !== prepared.requestFingerprint
      )
        throw Error(
          "This receipt was already saved with different details. Open delivery history before starting another receipt.",
        );
      return {
        id,
        supplier: saved.supplier,
        deliveryDate: saved.deliveryDate,
        alreadySaved: true,
      };
    }
    const accepted = planned.filter((line) => line.outcome === "ACCEPT"),
      groups = new Map();
    for (const line of accepted) {
      if (!groups.has(line.stockItemId)) groups.set(line.stockItemId, []);
      groups.get(line.stockItemId).push(line);
    }
    const snapshots = await Promise.all(
      [...groups.keys()].map((stockId) =>
        transaction.get(doc(db, "stockItems", stockId)),
      ),
    );
    const writes = [];
    [...groups.entries()].forEach(([stockId, rows], index) => {
      const snap = snapshots[index],
        item = snap.exists() ? snap.data() : null;
      if (item && item.site !== prepared.site)
        throw Error(
          "A selected product belongs to another venue. Reload the products.",
        );
      if (
        !item &&
        rows.some(
          (line) =>
            line.stockItemId &&
            ![...newItems.values()].includes(line.stockItemId),
        )
      )
        throw Error("A selected product was removed. Reload the products.");
      const first = rows[0],
        measurement = item?.measurement || first.measurement;
      if (rows.some((line) => line.measurement !== measurement))
        throw Error(
          `The unit for ${first.stockItemName} changed or differs between rows. Reload the product and check quantities.`,
        );
      const quantity = rows.reduce((sum, line) => sum + line.quantity, 0),
        current = item ? goodsNumber(item.quantity ?? 0) : 0;
      if (current === null || !Number.isFinite(current + quantity))
        throw Error(
          `The stock quantity for ${first.stockItemName} needs manager review.`,
        );
      const shared = {
        quantity: current + quantity,
        lastReceivedDate:
          item?.lastReceivedDate > prepared.deliveryDate
            ? item.lastReceivedDate
            : prepared.deliveryDate,
        updatedAt: serverTimestamp(),
      };
      writes.push(
        item
          ? [
              "update",
              doc(db, "stockItems", stockId),
              { ...shared, supplier: item.supplier || prepared.supplier },
            ]
          : [
              "set",
              doc(db, "stockItems", stockId),
              {
                ...shared,
                site: prepared.site,
                name: first.stockItemName,
                measurement,
                location: first.location,
                supplier: prepared.supplier,
                haccpPoints: [],
                source: "goods-in",
                createdAt: serverTimestamp(),
                createdBy: uid,
                ...(first.price !== null ? { price: first.price } : {}),
              },
            ],
      );
    });
    const items = planned.map((line) => ({ ...line }));
    const { lines: _lines, ...header } = prepared;
    void _lines;
    transaction.set(deliveryRef, {
      ...header,
      schemaVersion: 2,
      items,
      createdAt: serverTimestamp(),
      createdBy: person,
      createdByUid: uid,
    });
    writes.forEach(([type, ref, data]) => transaction[type](ref, data));
    for (const line of planned) {
      const { id: rowId, ...details } = line,
        linkedId = `${id}_${rowId}`;
      const shared = {
        ...details,
        site: prepared.site,
        deliveryId: id,
        supplier: prepared.supplier,
        deliveryDate: prepared.deliveryDate,
        createdAt: serverTimestamp(),
      };
      transaction.set(doc(db, "goodsInLines", linkedId), shared);
      if (line.outcome !== "ACCEPT") continue;
      const { quantity, ...batchDetails } = details;
      transaction.set(doc(db, "stockBatches", linkedId), {
        ...batchDetails,
        quantityReceived: quantity,
        quantityRemaining: quantity,
        deliveryId: id,
        site: prepared.site,
        supplier: prepared.supplier,
        dateReceived: prepared.deliveryDate,
        source: "goods-in",
        status: "active",
        createdAt: serverTimestamp(),
        createdBy: uid,
      });
      transaction.set(doc(db, "stockMovements", linkedId), {
        ...details,
        deliveryId: id,
        site: prepared.site,
        supplier: prepared.supplier,
        dateReceived: prepared.deliveryDate,
        type: "delivery",
        source: "goods-in",
        createdAt: serverTimestamp(),
        createdBy: person,
        createdByUid: uid,
      });
    }
    return {
      id,
      supplier: prepared.supplier,
      deliveryDate: prepared.deliveryDate,
      alreadySaved: false,
    };
  });
}

export async function correctGoodsDate({
  site,
  record,
  date,
  reason,
  user,
  today = goodsDay(),
}) {
  if (!canManageGoods(user))
    throw Error("Only a manager can correct a received date.");
  if (!site || record.site !== site)
    throw Error("Choose a delivery from this venue.");
  if (!validGoodsDay(date) || date > today)
    throw Error("Choose a valid received date, today or earlier.");
  if (!cleanText(reason))
    throw Error("Enter a reason for the date correction.");
  const configs = [
    { name: "goodsInLines", field: "deliveryDate" },
    { name: "stockBatches", field: "dateReceived" },
    { name: "stockMovements", field: "dateReceived" },
  ];
  const related = await Promise.all(
    configs.map((config) =>
      getDocs(
        query(
          collection(db, config.name),
          where("site", "==", site),
          where("deliveryId", "==", record.id),
        ),
      ),
    ),
  );
  const productIds = [
    ...new Set(
      related.flatMap((snap) =>
        snap.docs
          .filter((d) => d.data().outcome !== "REJECT")
          .map((d) => d.data().stockItemId)
          .filter(Boolean),
      ),
    ),
  ];
  const histories = await Promise.all(
    productIds.map((stockId) =>
      getDocs(
        query(
          collection(db, "goodsInLines"),
          where("site", "==", site),
          where("stockItemId", "==", stockId),
        ),
      ),
    ),
  );
  const linked = related.flatMap((snap, index) =>
    snap.docs.map((d) => ({
      ref: doc(db, configs[index].name, d.id),
      field: configs[index].field,
    })),
  );
  if (2 + linked.length + productIds.length > 450)
    throw Error(
      "This delivery is too large to correct in one operation. Ask your administrator to review it.",
    );
  const rootRef = doc(db, "goodsIn", record.id),
    auditRef = doc(collection(db, "goodsInDateChanges"));
  return runTransaction(db, async (transaction) => {
    const root = await transaction.get(rootRef);
    if (!root.exists() || root.data().site !== site)
      throw Error("This delivery is no longer available.");
    const current = root.data();
    if (current.deliveryDate === date) return;
    if (current.deliveryDate !== record.deliveryDate)
      throw Error(
        "Another manager changed this date. Reload the delivery before correcting it.",
      );
    const linkedDocs = await Promise.all(
      linked.map((row) => transaction.get(row.ref)),
    );
    const products = await Promise.all(
      productIds.map((id) => transaction.get(doc(db, "stockItems", id))),
    );
    if (linkedDocs.some((snap) => !snap.exists() || snap.data().site !== site))
      throw Error("A linked record changed. Reload the delivery.");
    const person = user?.name || user?.displayName || user?.email || "Unknown",
      uid = user?.uid || user?.id || null;
    transaction.update(rootRef, {
      deliveryDate: date,
      dateLastCorrectedFrom: current.deliveryDate || null,
      dateCorrectedAt: serverTimestamp(),
      dateCorrectedBy: person,
      dateCorrectedByUid: uid,
      dateCorrectionReason: cleanText(reason),
    });
    linked.forEach((row) => transaction.update(row.ref, { [row.field]: date }));
    products.forEach((snap, index) => {
      if (!snap.exists()) return;
      const item = snap.data();
      if (item.site !== site)
        throw Error("A linked product belongs to another venue.");
      const dates = histories[index].docs
        .filter((d) => d.data().outcome !== "REJECT")
        .map((d) =>
          d.data().deliveryId === record.id ? date : d.data().deliveryDate,
        )
        .filter(validGoodsDay);
      if (
        item.lastReceivedDate !== current.deliveryDate &&
        validGoodsDay(item.lastReceivedDate)
      )
        dates.push(item.lastReceivedDate);
      if (dates.length)
        transaction.update(doc(db, "stockItems", productIds[index]), {
          lastReceivedDate: dates.sort().at(-1),
          updatedAt: serverTimestamp(),
        });
    });
    transaction.set(auditRef, {
      site,
      deliveryId: record.id,
      supplier: current.supplier || null,
      fromDate: current.deliveryDate || null,
      toDate: date,
      reason: cleanText(reason),
      changedAt: serverTimestamp(),
      changedBy: person,
      changedByUid: uid,
    });
  });
}
