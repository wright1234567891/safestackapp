export const DELIVERY_DAYS = [1, 2, 3, 4, 5, 6, 0].map((value, index) => ({
  value,
  label: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][index],
}));
export const MAX_DELIVERY_LINES = 60;
export const normaliseName = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
export const cleanText = (value) => String(value ?? "").trim();
export function goodsDay(date = new Date()) {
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
export function validGoodsDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export const goodsDateLabel = (value) =>
  validGoodsDay(value)
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      }).format(new Date(`${value}T12:00:00Z`))
    : "Date not recorded";
export function goodsNumber(value) {
  const text = cleanText(value);
  return text !== "" &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) &&
    Number.isFinite(Number(text))
    ? Number(text)
    : null;
}
export function canManageGoods(user) {
  return (
    ["manager", "admin"].includes(normaliseName(user?.role)) ||
    ["chris", "chloe"].includes(
      normaliseName(user?.name || user?.displayName),
    ) ||
    normaliseName(user?.email) === "christopher.wright@oaknsmkbbq.com"
  );
}
export function freshGoodsLine() {
  return {
    id: crypto.randomUUID(),
    mode: "existing",
    stockItemId: "",
    name: "",
    quantity: "",
    measurement: "unit",
    location: "Ambient",
    useByDate: "",
    price: "",
    supplierBatch: "",
    storage: "AMBIENT",
    temperature: "",
    temperatureAcceptable: "",
    outcome: "ACCEPT",
    rejectionReason: "",
  };
}
export function freshGoodsDraft(date = goodsDay(), supplier = "") {
  return {
    supplier,
    deliveryDate: date,
    deliveryRef: "",
    notes: "",
    packaging: "",
    quality: "",
    dates: "",
    correctiveAction: "",
    lines: [freshGoodsLine()],
  };
}
export function goodsError(error) {
  if (error?.code === "permission-denied")
    return "This could not be saved because your account does not have permission. Your entries are still here.";
  if (error?.code === "unavailable")
    return "The connection is unavailable. Your entries are still here; retry when connected.";
  if (error?.code === "resource-exhausted")
    return "Firebase has reached a usage limit. Your entries are still here; ask a manager to check usage and billing.";
  if (
    error?.code === "failed-precondition" &&
    /index/i.test(error?.message || "")
  )
    return "Delivery history needs a Firestore index. Ask a manager to add the goodsIn site + deliveryDate index included with this update.";
  return (
    error?.message ||
    "Something went wrong. Your entries are still here; please retry."
  );
}
export function prepareGoodsDelivery({
  site,
  user,
  draft,
  stockItems,
  suppliers,
  today = goodsDay(),
}) {
  if (!site) throw Error("Choose a venue first.");
  if (
    cleanText(draft.notes).length > 2000 ||
    cleanText(draft.correctiveAction).length > 2000 ||
    cleanText(draft.deliveryRef).length > 200
  )
    throw Error(
      "Keep delivery notes and actions under 2,000 characters and the reference under 200 characters.",
    );
  const supplier = cleanText(draft.supplier);
  const supplierRow = suppliers.find(
    (s) => s.site === site && normaliseName(s.name) === normaliseName(supplier),
  );
  if (!supplierRow) throw Error("Choose a supplier from this venue.");
  if (!validGoodsDay(draft.deliveryDate) || draft.deliveryDate > today)
    throw Error("Choose a valid received date, today or earlier.");
  if (
    !Array.isArray(draft.lines) ||
    !draft.lines.length ||
    draft.lines.length > MAX_DELIVERY_LINES
  )
    throw Error(`Add between 1 and ${MAX_DELIVERY_LINES} delivery items.`);
  const ids = new Set();
  const lines = draft.lines.map((raw, index) => {
    const fail = (message) => {
      throw Error(`Item ${index + 1}: ${message}`);
    };
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(raw.id || "") || ids.has(raw.id))
      fail("remove the duplicate row and add it again.");
    ids.add(raw.id);
    if (!["existing", "new"].includes(raw.mode))
      fail("choose an existing or new product.");
    const existing =
      raw.mode === "existing"
        ? stockItems.find((s) => s.id === raw.stockItemId && s.site === site)
        : stockItems.find(
            (s) =>
              s.site === site &&
              normaliseName(s.name) === normaliseName(raw.name),
          );
    if (raw.mode === "existing" && !existing)
      fail("choose a product from this venue.");
    const name = cleanText(existing?.name || raw.name),
      quantity = goodsNumber(raw.quantity),
      price = cleanText(raw.price) === "" ? null : goodsNumber(raw.price);
    if (!name) fail("enter a product name.");
    if (
      name.length > 200 ||
      cleanText(raw.rejectionReason).length > 1000 ||
      cleanText(raw.supplierBatch).length > 200 ||
      cleanText(raw.location).length > 200
    )
      fail(
        "shorten the product, batch, location or rejection note before saving.",
      );
    if (quantity === null || quantity <= 0 || quantity > 1e9)
      fail("enter a quantity greater than zero.");
    if (
      (price === null && cleanText(raw.price) !== "") ||
      (price !== null && (price < 0 || price > 1e9))
    )
      fail("enter a valid, non-negative unit price.");
    if (!["ACCEPT", "REJECT"].includes(raw.outcome))
      fail("choose accepted or rejected.");
    if (!["AMBIENT", "CHILLED", "FROZEN"].includes(raw.storage))
      fail("choose ambient, chilled or frozen.");
    const accepted = raw.outcome === "ACCEPT";
    if (!cleanText(raw.location)) fail("choose where the goods were put away.");
    if (raw.useByDate && !validGoodsDay(raw.useByDate))
      fail("enter a valid use-by date.");
    if (accepted && raw.useByDate && raw.useByDate < draft.deliveryDate)
      fail(
        "use-by date is before receipt. Reject this line and record what happened.",
      );
    const temperature =
      cleanText(raw.temperature) === "" ? null : goodsNumber(raw.temperature);
    if (
      cleanText(raw.temperature) !== "" &&
      (temperature === null || temperature < -100 || temperature > 150)
    )
      fail("check the recorded temperature.");
    if (
      accepted &&
      raw.storage !== "AMBIENT" &&
      (temperature === null || raw.temperatureAcceptable !== "YES")
    )
      fail(
        "record the actual temperature and confirm it meets your site delivery procedure, or reject this line.",
      );
    if (!accepted && !cleanText(raw.rejectionReason))
      fail("record why it was rejected and what happened to the goods.");
    return {
      id: raw.id,
      stockItemId: existing?.id || null,
      stockItemName: name,
      quantity,
      measurement:
        cleanText(existing?.measurement || raw.measurement) || "unit",
      location: cleanText(raw.location),
      useByDate: raw.useByDate || null,
      needsUseByReview: !raw.useByDate,
      price,
      supplierBatch: cleanText(raw.supplierBatch) || null,
      storage: raw.storage,
      temperature,
      temperatureAcceptable:
        raw.temperatureAcceptable === "YES"
          ? true
          : raw.temperatureAcceptable === "NO"
            ? false
            : null,
      outcome: raw.outcome,
      rejectionReason: cleanText(raw.rejectionReason) || null,
    };
  });
  const accepted = lines.filter((l) => l.outcome === "ACCEPT"),
    rejected = lines.filter((l) => l.outcome === "REJECT");
  for (const [key, label] of [
    ["packaging", "packaging"],
    ["quality", "product and condition"],
    ["dates", "dates and labels"],
  ]) {
    if (!["YES", "PART", "NO"].includes(draft[key]))
      throw Error(`Complete the ${label} delivery check.`);
    if (draft[key] === "NO" && accepted.length)
      throw Error(
        `The ${label} check failed for the whole delivery. Reject the affected items or correct the check to reflect what you found.`,
      );
    if (draft[key] === "PART" && (!accepted.length || !rejected.length))
      throw Error(
        `The ${label} check says some items failed. Record both the accepted and rejected items.`,
      );
  }
  if (
    ["packaging", "quality", "dates"].some((key) => draft[key] !== "YES") &&
    !cleanText(draft.correctiveAction)
  )
    throw Error("Record the action taken for the delivery checks that failed.");
  // Fingerprint the user's input rather than live stock quantities or generated document IDs.
  const requestFingerprint = JSON.stringify({
    site,
    supplier: supplierRow.name,
    actor: user?.uid || user?.id || null,
    draft,
  });
  return {
    site,
    supplier: supplierRow.name,
    supplierId: supplierRow.id,
    supplierAddress: cleanText(supplierRow.address) || null,
    deliveryDate: draft.deliveryDate,
    deliveryRef: cleanText(draft.deliveryRef) || null,
    notes: cleanText(draft.notes) || null,
    lines,
    lineCount: lines.length,
    acceptedLineCount: accepted.length,
    rejectedLineCount: rejected.length,
    status: !accepted.length
      ? "rejected"
      : rejected.length
        ? "part-rejected"
        : "posted-to-stock",
    receiptChecks: {
      packaging: draft.packaging,
      quality: draft.quality,
      dates: draft.dates,
      correctiveAction: cleanText(draft.correctiveAction) || null,
    },
    requestFingerprint,
  };
}
