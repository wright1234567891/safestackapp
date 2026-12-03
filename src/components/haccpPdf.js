import { jsPDF } from "jspdf";
import { processName, PACKING_CHECKS } from "./cookingModel.js";
import { dateValue } from "./haccpDates.js";
import {
  describeValue,
  formatDate,
  humanise,
  methodType,
  PROFILE_FIELDS,
  recordDate,
  recordTypes,
} from "./haccpModel.js";

// Vector text remains searchable/selectable. No DOM capture or third-party service.
const clean = (value) =>
  String(value ?? "Not recorded")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/°/g, " deg ")
    .replace(/[–—−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/✓/g, "Yes")
    .replace(/×/g, "x")
    .replace(/[^\t\n\r\x20-\x7e\xa0-\xff]/g, "?");
const ink = [36, 59, 51],
  green = [27, 96, 78],
  muted = [97, 113, 104];
export function createFoodSafetyPdf(
  report,
  { includeRecords = true, includeRegisters = true } = {},
) {
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  pdf.setProperties({
    title: `SafeStack - Food hygiene report - ${report.site}`,
    subject: `HACCP plan and supporting records ${report.from} to ${report.to}`,
    author: report.preparedBy,
    creator: "SafeStack",
  });
  let y = 35,
    current = "Food hygiene report";
  const contents = [];
  const versions = new Map();
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, canonical(value[k])]),
          )
        : value;
  const versionRef = (snapshot) => {
    if (!snapshot) return "Not captured";
    const key = JSON.stringify(canonical(snapshot));
    if (!versions.has(key))
      versions.set(key, {
        id: `CV-${String(versions.size + 1).padStart(3, "0")}`,
        snapshot,
      });
    return versions.get(key).id;
  };
  const page = () => {
    pdf.addPage();
    y = 35;
    header();
  };
  function header() {
    pdf.setFillColor(...green);
    pdf.rect(0, 0, 210, 4, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(...green);
    pdf.text("SafeStack", 18, 17);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text(pdf.splitTextToSize(clean(current), 130)[0], 192, 17, {
      align: "right",
    });
    pdf.setDrawColor(220, 227, 220);
    pdf.line(18, 23, 192, 23);
  }
  function write(
    value,
    { size = 9.5, bold = false, color = ink, gap = 3 } = {},
  ) {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(clean(value), 174),
      height = size * 0.3528 * 1.45;
    for (const line of lines) {
      if (y + height > 276) {
        page();
        pdf.setFont("helvetica", bold ? "bold" : "normal");
        pdf.setFontSize(size);
        pdf.setTextColor(...color);
      }
      pdf.text(line, 18, y);
      y += height;
    }
    y += gap;
  }
  function section(title) {
    current = title;
    page();
    contents.push({ title, page: pdf.getNumberOfPages() });
    write(title, { size: 21, bold: true, color: green, gap: 8 });
  }
  function sub(title) {
    if (y > 255) page();
    write(title, { size: 12, bold: true, color: green, gap: 4 });
  }
  function pair(label, value) {
    if (y > 259) page();
    write(label, { size: 8, bold: true, color: muted, gap: 1 });
    write(describeValue(value), { size: 9.3, gap: 5 });
  }
  function table(headers, rows, widths) {
    const font = 8,
      lh = 4.3;
    const heading = () => {
      if (y > 259) page();
      pdf.setFillColor(234, 240, 231);
      pdf.rect(18, y - 3, 174, 9, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7.5);
      pdf.setTextColor(...ink);
      let x = 20;
      headers.forEach((h, i) => {
        pdf.text(clean(h), x, y + 1);
        x += widths[i];
      });
      y += 11;
    };
    heading();
    for (const row of rows) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(font);
      const cells = row.map((v, i) =>
        pdf.splitTextToSize(clean(v), widths[i] - 5),
      );
      const n = Math.max(1, ...cells.map((c) => c.length));
      let offset = 0;
      while (offset < n) {
        if (y + lh > 274) {
          page();
          heading();
        }
        const count = Math.min(
          n - offset,
          Math.max(1, Math.floor((274 - y) / lh)),
        );
        let x = 20;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(font);
        pdf.setTextColor(...ink);
        cells.forEach((cell, i) => {
          pdf.text(cell.slice(offset, offset + count), x, y, {
            lineHeightFactor: 1.52,
          });
          x += widths[i];
        });
        y += count * lh + 3;
        offset += count;
        if (offset < n) {
          page();
          heading();
        }
      }
      pdf.setDrawColor(230, 235, 227);
      pdf.line(18, y - 1, 192, y - 1);
      y += 3;
    }
    if (!rows.length) write("No records available.", { color: muted });
    y += 4;
  }
  const partial = report.availability.some(
    (s) => s.status !== "ready" || s.cached || s.pending,
  );
  pdf.setFillColor(...green);
  pdf.rect(0, 0, 210, 125, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.text("SafeStack", 20, 27);
  if (report.demo) {
    pdf.setFontSize(8);
    pdf.text("DEMONSTRATION DATA - EXAMPLE REPORT ONLY", 20, 35);
  }
  pdf.setFontSize(31);
  pdf.text(["Food hygiene", "& HACCP report"], 20, 63, {
    lineHeightFactor: 1.2,
  });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);
  pdf.text(pdf.splitTextToSize(clean(report.site), 170), 20, 105);
  y = 143;
  write(`${report.from} to ${report.to}`, {
    size: 16,
    bold: true,
    color: green,
    gap: 7,
  });
  write(
    partial
      ? "PARTIAL EVIDENCE PACK - data unavailable, cached or pending"
      : "FOOD SAFETY PLAN & SUPPORTING EVIDENCE",
    { size: 10, bold: true, color: partial ? [157, 48, 44] : green, gap: 5 },
  );
  pair("Prepared by", report.preparedBy);
  pair("Generated (Europe/London)", formatDate(report.generatedAt));
  pair("Plan version", report.profile.version);
  write(
    "This report records the current documented plan and the evidence available in SafeStack. It is not a hygiene rating, certification or confirmation of compliance. The operator must validate controls for the business and verify their implementation.",
    { size: 9, color: muted },
  );
  write(
    "Plan and operational registers are current snapshots. Dated evidence uses the selected period. Historic records without a saved control version cannot establish which plan applied at the time.",
    { size: 9, color: muted },
  );
  section("Contents");
  const contentsPage = pdf.getNumberOfPages();
  section("1. Scope and evidence summary");
  write(
    "Read this pack alongside site procedures, supplier information, calibration evidence, staff competence and records retained outside SafeStack.",
  );
  table(
    ["Measure", "Available evidence"],
    [
      [
        "Active controls",
        `${report.controls.length} (${report.controls.filter((c) => methodType(c.method) === "CCP").length} CCPs)`,
      ],
      [
        "Current plan / control gaps",
        `${report.issues.filter((i) => i.tone !== "info").length} identified items`,
      ],
      [
        "Dated evidence in period",
        `${report.sections.reduce((n, s) => n + s.rows.length, 0)} entries`,
      ],
      [
        "Undated / future evidence",
        `${report.undated.length} undated; ${report.future.length} future dated - separated in appendix`,
      ],
      [
        "Detailed dated appendices",
        includeRecords
          ? "Included"
          : "Omitted by report preparer; summary counts only",
      ],
      [
        "Current operational registers",
        includeRegisters ? "Included" : "Omitted by report preparer",
      ],
    ],
    [70, 104],
  );
  sub("Source availability");
  table(
    ["Source", "State", "Rows"],
    report.availability.map((s) => [
      s.title,
      s.status !== "ready"
        ? "UNAVAILABLE"
        : s.pending
          ? "PENDING CHANGES"
          : s.cached
            ? "CACHED / NOT SERVER CONFIRMED"
            : "Server confirmed",
      String(s.count),
    ]),
    [99, 55, 20],
  );
  write(
    "Counts are available entries, not proof that every required check was performed. No record may mean a missing check, missing data or records held elsewhere. Linked readings are assessed against the current numeric limits only; time and other conditions require review.",
    { size: 9, color: muted },
  );
  section("2. Business and plan profile");
  for (const [key, label] of PROFILE_FIELDS) pair(label, report.profile[key]);
  section("3. Actions and review gaps");
  table(
    ["Control / area", "Finding"],
    report.issues.map((i) => [
      i.control,
      `${i.tone === "bad" ? "ACTION" : i.tone === "info" ? "REVIEW" : "GAP"}: ${i.text}`,
    ]),
    [62, 112],
  );
  write(
    "A later passing check does not erase a failed result. Corrective action is separately verified and linked to the original entry. This report contains recorded outcomes and does not independently validate the effectiveness of the action.",
    { size: 9, color: muted },
  );
  section("4. CCP and control register");
  table(
    ["Control / step", "Type / owner", "Limit / frequency"],
    report.controls.map((c) => [
      `${c.method.name}\n${c.method.step || "Step not recorded"}`,
      `${methodType(c.method)}\n${c.method.monitoringResponsible || "Owner not recorded"}`,
      `${c.method.limitText || "Limit not recorded"}\n${c.method.monitoringFrequency}`,
    ]),
    [62, 45, 67],
  );
  for (const c of report.controls) {
    section(`Control: ${c.method.name}`);
    pair("Control reference / type", `${c.id} / ${methodType(c.method)}`);
    pair(
      "Current status",
      `${c.label}\n${c.issues.map((i) => i.text).join("\n") || "No documentation gaps detected"}`,
    );
    for (const [k, label] of [
      ["category", "Category"],
      ["step", "Process step"],
      ["hazardTypes", "Hazard types"],
      ["hazardAnalysis", "Specific hazards and significance"],
      ["ccpRationale", "CCP determination"],
      ["appliesToBusiness", "Applies to business"],
      ["exclusionReason", "Exclusion reason"],
      ["safetyPoint", "Safety point"],
      ["whyImportant", "Why important"],
      ["businessProcedure", "Site procedure"],
      ["checkMethod", "Check method"],
      ["limitText", "Full critical / acceptable limit"],
      ["limitMin", "Numeric minimum"],
      ["limitMax", "Numeric maximum"],
      ["limitUnit", "Numeric unit"],
      ["limitBasis", "Limit validation / source"],
      ["monitoringMethod", "Monitoring method"],
      ["monitoringFrequency", "Frequency"],
      ["monitoringResponsible", "Responsibility"],
      ["evidenceMode", "Evidence workflow"],
      ["monitoringChecklist", "Linked checklist"],
      ["monitoringQuestions", "Required checklist answers"],
      ["monitoringLinkStart", "Evidence link applies from"],
      ["correctiveAction", "Immediate corrective action"],
      ["preventionAction", "Prevention"],
      ["verification", "Verification"],
      ["records", "Records retained"],
      ["trainingRequired", "Training"],
      ["completedBy", "Completed by"],
      ["completedDate", "Completion date"],
      ["reviewDate", "Last review"],
      ["reviewDueDate", "Next review due"],
      ["version", "Version"],
      ["equipmentIds", "Linked equipment references"],
      ["stockItemIds", "Linked stock references"],
      ["dishIds", "Linked recipe references"],
    ])
      pair(label, c.method[k]);
    if (c.method.safetyChecks.length) {
      sub("Site safety questions");
      for (const q of c.method.safetyChecks) {
        pair("Safety point", q.safetyPoint);
        pair("Why important", q.whyImportant);
        pair(
          q.question || "Site question",
          `${q.answer || "Not answered"}\n${q.details || ""}`,
        );
      }
    }
    if (c.links.length) {
      sub("Latest linked equipment evidence (current)");
      table(
        ["Equipment", "Latest reading", "Numeric comparison"],
        c.links.map((l) => [
          l.equipment?.name || `Missing: ${l.id}`,
          l.record
            ? `${l.record.temp ?? l.record.temperature ?? "No value"}\n${formatDate(recordDate(l.record))}`
            : "No dated reading",
          l.assessment.text,
        ]),
        [51, 52, 71],
      );
    }
  }
  section("5. Monitoring and supporting evidence");
  sub("Linked routine and process evidence");
  write(
    "Checklist answers, cooking and cooling batch checks, packing checks and scoped daily sign-offs are shown as links to their original records. They are not additional staff entries. Legacy checklists may be evaluated against the current manager-approved mapping; captured links retain the mapping used at completion. General diaries without named control coverage are not retrospectively assigned.",
    { size: 9, color: muted },
  );
  table(
    ["Control", "Source record", "Outcome / date"],
    (report.linkedEvidence || []).map((r) => [
      r.methodName,
      `${r.sourceTitle}\n${r.sourceCollection}/${r.sourceRecordId}`,
      `${r.result}\n${formatDate(recordDate(r))}\n${r.completedBy || "Not recorded"}`,
    ]),
    [55, 65, 54],
  );
  table(
    ["Evidence section", "Entries in period"],
    report.sections.map((s) => [s.title, String(s.rows.length)]),
    [140, 34],
  );
  function processRecordDetails(record) {
    const stage =
      record.processType === "COOLING"
        ? record.processStage === "START"
          ? "Cooling start"
          : "Cooling finish"
        : processName(record.processType);
    const outcome =
      record.result === "PASS"
        ? "Within captured site criteria"
        : record.result === "FAIL"
          ? "Action required"
          : record.result === "UNKNOWN"
            ? "Needs review"
            : record.result === "PENDING"
              ? record.processState === "COMPLETE"
                ? "Cooling start; finish recorded separately"
                : "Cooling in progress"
              : "Recorded; no HACCP control connected";
    const rows = [
      ["Food / product", record.product],
      ["Batch reference", record.batchRef],
      ["Process / stage", stage],
      ["Equipment", record.equipmentName],
      ["Checked at", formatDate(record.checkedAt)],
      [
        "Food temperature",
        record.observedValue !== ""
          ? `${record.observedValue} ${record.unit}`
          : "Not recorded",
      ],
      ["Recorded by", record.completedBy],
      ["Outcome", outcome],
    ];
    if (record.holdSeconds !== "" && record.holdSeconds != null)
      rows.push(["Hold time", `${record.holdSeconds} seconds`]);
    if (record.startedAt) {
      rows.push([
        "Cooling started",
        `${record.startTemperature} deg C at ${formatDate(record.startedAt)}`,
      ]);
      if (record.processStage === "FINISH")
        rows.push([
          "Elapsed cooling time",
          `${Math.round((recordDate(record) - dateValue(record.startedAt)) / 6000) / 10} minutes`,
        ]);
    }
    if (record.useBy) rows.push(["Use-by date", record.useBy]);
    rows.push(
      ["Source reference", record.id],
      ["Recorded at", formatDate(record.createdAt)],
    );
    table(["Field", "Recorded evidence"], rows, [47, 127]);
    if (record.packingChecks) {
      sub("Packing and label checks");
      table(
        ["Check", "Recorded answer"],
        Object.entries(PACKING_CHECKS).map(([key, label]) => [
          label,
          record.packingChecks[key] === true
            ? "Yes"
            : record.packingChecks[key] === false
              ? "No"
              : "Not recorded",
        ]),
        [139, 35],
      );
    }
    if (record.notes) pair("Observations", record.notes);
    if (record.correctiveActionTaken)
      pair("Corrective action taken", record.correctiveActionTaken);
    if (record.foodDisposition)
      pair("Food disposition", record.foodDisposition);
    if (record.fullProcedureChecked !== null)
      pair(
        "Full site procedure checked",
        record.fullProcedureChecked === true ? "Yes" : "No",
      );
    if (record.startRecordId)
      pair("Original cooling start reference", record.startRecordId);
    if (record.completedByRecordId)
      pair("Cooling finish reference", record.completedByRecordId);
    sub("HACCP controls covered by this record");
    if (record.coveredMethods?.length)
      table(
        ["Control", "Outcome / assessment", "Captured version"],
        record.coveredMethods.map((m) => [
          m.methodName || m.ccpId,
          `${m.result}\n${m.reason}`,
          versionRef(m.methodSnapshot),
        ]),
        [48, 92, 34],
      );
    else
      write(
        "No HACCP control was connected when this record was saved. It remains an original process record.",
        { size: 9, color: muted },
      );
  }

  function recordDetails(record) {
    if (record.recordType === "PROCESS_CHECK")
      return processRecordDetails(record);
    const skip = new Set([
      "site",
      "createdBy",
      "updatedBy",
      "password",
      "pin",
      "email",
      "certificateUrl",
    ]);
    const entries = Object.entries(record).filter(([k]) => !skip.has(k));
    for (const [k, v] of entries) {
      if (["methodSnapshot", "previousSnapshot"].includes(k) && v)
        pair(
          humanise(k),
          `${versionRef(v)} - complete captured version in the control-version appendix`,
        );
      else if (k === "coveredMethods" && Array.isArray(v)) {
        sub("Methods covered by this original record");
        table(
          ["Method", "Revision", "Outcome", "Assessment", "Captured version"],
          v.map((m) => [
            m.methodName || m.ccpId,
            m.methodRevision ?? "Not captured",
            m.result || record.result || "Not recorded",
            m.reason || "See the original record",
            versionRef(m.methodSnapshot),
          ]),
          [42, 18, 22, 58, 34],
        );
      } else if (k === "haccpEvidence" && Array.isArray(v)) {
        sub("Captured checklist connections");
        table(
          ["Method / question references", "Outcome", "Captured version"],
          v.map((m) => [
            `${m.methodName}\n${(m.sourceQuestionIds || []).join(", ")}`,
            m.result,
            versionRef(m.methodSnapshot),
          ]),
          [108, 26, 40],
        );
      } else pair(humanise(k), v);
    }
    if (record.certificateUrl)
      pair(
        "Certificate",
        "Certificate link held in SafeStack; verify original certificate separately.",
      );
    if (record.ccpId && !record.methodSnapshot)
      write(
        "Legacy entry: no control version snapshot was saved with this record.",
        { size: 8, color: muted },
      );
  }
  if (includeRecords)
    for (const s of report.sections) {
      section(s.title);
      if (!s.rows.length)
        write(
          "No dated entries in the selected period. This does not establish whether the activity took place.",
          { color: muted },
        );
      s.rows.forEach((r, i) => {
        if (r.recordType === "PROCESS_CHECK" && y > 225) page();
        sub(
          `${i + 1}. ${r.methodName || r.equipmentName || r.supplier || r.title || r.course || recordTypes[r.recordType] || "Record"}`,
        );
        recordDetails(r);
      });
    }
  if (includeRegisters)
    for (const s of report.registers) {
      section(s.title);
      write(
        "Current snapshot at export. These rows are not filtered by the evidence date range and may include closed or retained historic batches.",
        { size: 9, color: muted },
      );
      if (!s.rows.length) write("No rows available.");
      s.rows.forEach((r, i) => {
        sub(`${i + 1}. ${r.name || r.itemName || r.stockItemName || r.id}`);
        recordDetails(r);
      });
    }
  section("6. History and record quality");
  sub("Archived controls");
  table(
    ["Reference", "Control", "Version"],
    report.archived.map((c) => [c.id, c.name, c.version || "Not set"]),
    [55, 90, 29],
  );
  sub("Plan / control history available at export");
  write(
    "Historical entries below are retained snapshots, not evidence that the plan was validated. Revision history starts when this feature is used; earlier edits cannot be reconstructed.",
    { size: 9, color: muted },
  );
  if (!report.revisions.length) write("No revision snapshots available.");
  for (const r of report.revisions) {
    sub(
      `${r.methodName || recordTypes[r.recordType]} - ${formatDate(r.createdAt)}`,
    );
    recordDetails(r);
  }
  sub("Undated evidence");
  write(
    "These entries could not be assigned reliably to the selected period and are excluded from dated totals.",
  );
  if (!report.undated.length) write("None detected.");
  for (const r of report.undated) {
    sub(r.source);
    recordDetails(r.record);
  }
  sub("Future-dated evidence");
  if (!report.future.length) write("None detected.");
  for (const r of report.future) {
    sub(r.source);
    recordDetails(r.record);
  }
  if (versions.size) {
    section("Captured control versions");
    write(
      "Each distinct saved control snapshot is printed once and referenced from the evidence entries. These are the versions captured by the app, not reconstructed historical approvals.",
      { size: 9, color: muted },
    );
    for (const { id, snapshot } of versions.values()) {
      sub(`${id}: ${snapshot.name || "Control"}`);
      for (const [key, value] of Object.entries(snapshot))
        pair(humanise(key), value);
    }
  }
  section("7. Guidance and manager review");
  write(
    "Reference guidance used for report structure (accessed 29 November 2026). The business must select controls and limits appropriate to its own activities.",
  );
  for (const [title, url] of [
    [
      "FSA / GOV.UK: Managing food safety",
      "https://www.gov.uk/government/publications/managing-food-safety/managing-food-safety",
    ],
    [
      "FSA MyHACCP: HACCP principles",
      "https://myhaccp.food.gov.uk/help/guidance/introduction-haccp-principles",
    ],
    [
      "FSA MyHACCP: Documentation and record keeping",
      "https://myhaccp.food.gov.uk/help/guidance/principle-7-establish-documentation-and-record-keeping",
    ],
  ]) {
    pair(title, url);
  }
  write("Manager review of this exported pack", {
    size: 13,
    bold: true,
    gap: 8,
  });
  for (const l of [
    "Reviewed by: ____________________________________",
    "Date: __________________________________________",
    "Outstanding actions / records held elsewhere:",
    "________________________________________________",
    "________________________________________________",
  ])
    write(l, { gap: 6 });
  write(
    "The lines above are blank review fields, not a recorded or electronic signature.",
    { size: 8, color: muted },
  );
  const total = pdf.getNumberOfPages();
  pdf.setPage(contentsPage);
  y = 55;
  // The contents lists main sections, keeping the index usable with large control libraries.
  for (const item of contents.filter((c) => /^\d\./.test(c.title))) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(...ink);
    pdf.text(clean(item.title), 18, y);
    pdf.text(String(item.page), 192, y, { align: "right" });
    pdf.link(18, y - 4, 174, 7, { pageNumber: item.page });
    y += 11;
  }
  write(
    "Control sheets and evidence appendices follow their register and summary sections. All available entries are exported without silent row limits.",
    { size: 9, color: muted },
  );
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(220, 227, 220);
    pdf.line(18, 282, 192, 282);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...muted);
    pdf.text(clean(`SafeStack | ${report.site}`).slice(0, 100), 18, 288);
    pdf.text(`${i} / ${total}`, 192, 288, { align: "right" });
  }
  return pdf;
}
