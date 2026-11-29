import React, { lazy, Suspense, useMemo, useRef, useState } from "react";
import { FaFilePdf, FaDownload, FaShieldAlt } from "react-icons/fa";
import useHaccpData from "./useHaccpData";
import {
  buildReport,
  dayKey,
  describeValue,
  formatDate,
  humanise,
  recordDate,
  SOURCES,
  validDay,
} from "./haccpModel";
import { Badge, Field, Header, Notice } from "./HaccpUi";

const ReportsAnalytics = lazy(() => import("./ReportsAnalytics"));
const initialFrom = () => {
  const d = new Date();
  d.setDate(d.getDate() - 29);
  return dayKey(d);
};
const csvDownload = (rows, name) => {
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => {
    let s = describeValue(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text =
    "\ufeff" +
    [
      headers.map(cell).join(","),
      ...rows.map((r) => headers.map((h) => cell(r[h])).join(",")),
    ].join("\r\n");
  const url = URL.createObjectURL(
      new Blob([text], { type: "text/csv;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function Reports({
  site,
  goBack,
  user,
  onOpenHaccp,
  onOpenCcp,
}) {
  const { data, states, loading, errors, cached, now } = useHaccpData(
    site,
    true,
  );
  const [tab, setTab] = useState("report"),
    [from, setFrom] = useState(initialFrom),
    [to, setTo] = useState(() => dayKey());
  const [preparedBy, setPreparedBy] = useState(
    user?.displayName || user?.name || user?.email || "",
  );
  const [includeRecords, setIncludeRecords] = useState(true),
    [includeRegisters, setIncludeRegisters] = useState(true);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [source, setSource] = useState("HACCP checks, diary and reviews"),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0);
  const busyRef = useRef(false);
  const rangeValid =
    validDay(from) && validDay(to) && from <= to && to <= dayKey();
  const report = useMemo(
    () => buildReport(data, states, { site, from, to, preparedBy, now }),
    [data, states, site, from, to, preparedBy, now],
  );
  const total = report.sections.reduce((n, s) => n + s.rows.length, 0),
    gapCount = report.issues.filter((i) => i.tone !== "info").length;
  const datasets = [...report.sections, ...report.registers];
  const selected = datasets.find((s) => s.title === source) || datasets[0];
  const rows = selected.rows.filter((r) =>
    JSON.stringify(r).toLowerCase().includes(search.toLowerCase()),
  );
  const pageRows = rows.slice(page * 25, page * 25 + 25);
  const download = async () => {
    if (loading || busyRef.current) return;
    setError("");
    setMessage("");
    if (!rangeValid)
      return setError("Choose a valid date range ending today or earlier.");
    if (!preparedBy.trim())
      return setError("Enter who is preparing the report.");
    // Capture one immutable, dated model before importing/generating the PDF.
    const frozen = buildReport(data, states, {
      site,
      from,
      to,
      preparedBy: preparedBy.trim(),
    });
    busyRef.current = true;
    setBusy(true);
    try {
      const { createFoodSafetyPdf } = await import("./haccpPdf");
      await new Promise((resolve) => setTimeout(resolve, 25));
      const pdf = createFoodSafetyPdf(frozen, {
        includeRecords,
        includeRegisters,
      });
      pdf.save(
        `SafeStack-Food-Hygiene-${String(site).replace(/[^a-z0-9]/gi, "-")}-${from}-to-${to}.pdf`,
      );
      setMessage(
        `PDF created: ${pdf.getNumberOfPages()} pages. Review the source availability and outstanding actions before sharing.`,
      );
    } catch (e) {
      console.error(e);
      setError(
        "The PDF could not be generated. Your records have not changed. Try again or choose a smaller date range.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="hc-workspace" aria-label="Reports and evidence">
      <Header
        eyebrow="Records that tell the full story"
        title="Reports & evidence"
        description={`Review the detail, spot gaps and prepare a food hygiene report for ${site || "your venue"}.`}
        goBack={goBack}
      >
        {onOpenHaccp && (
          <button className="hc-button" onClick={onOpenHaccp}>
            <FaShieldAlt /> HACCP workspace
          </button>
        )}
        {tab !== "charts" && (
          <button
            className="hc-button hc-primary"
            disabled={loading || busy || !rangeValid}
            onClick={download}
          >
            <FaFilePdf />
            {busy ? "Preparing PDF…" : "Download hygiene PDF"}
          </button>
        )}
      </Header>
      <nav className="hc-tabs" aria-label="Reports sections">
        {[
          ["report", "Food hygiene report"],
          ["records", "Browse records"],
          ["charts", "Charts & custom reports"],
        ].map(([k, l]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>
      <Notice tone="bad">{error}</Notice>
      <Notice tone="good">{message}</Notice>
      {!!errors.length && (
        <Notice tone="bad">
          This is a partial evidence pack. Unavailable sources:{" "}
          {errors.map((k) => SOURCES[k]).join(", ")}. The PDF will mark these
          sources as unavailable.
        </Notice>
      )}
      {cached && (
        <Notice tone="warn">
          Some data is cached or has pending changes. Reconnect for a
          server-confirmed pack. Exports will be marked partial while this
          remains unresolved.
        </Notice>
      )}
      {tab !== "charts" && (
        <>
          <section className="hc-panel">
            <div className="hc-fields">
              <Field label="Evidence from">
                <input
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setPage(0);
                  }}
                />
              </Field>
              <Field label="Evidence to">
                <input
                  type="date"
                  value={to}
                  min={from}
                  max={dayKey()}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setPage(0);
                  }}
                />
              </Field>
            </div>
            {!rangeValid && (
              <Notice tone="bad">
                Enter a valid start and end date. Future evidence dates are not
                available.
              </Notice>
            )}
            <p className="hc-muted" style={{ marginTop: 12 }}>
              Evidence dates use Europe/London. Plan details, control status and
              operational registers show the current snapshot.
            </p>
          </section>
          {loading ? (
            <Notice>Loading all report sources…</Notice>
          ) : (
            <>
              <div className="hc-stats">
                <div className="hc-stat">
                  <small>Food safety controls</small>
                  <strong>{report.controls.length}</strong>
                  <small>Current plan register</small>
                </div>
                <div className="hc-stat">
                  <small>Dated evidence entries</small>
                  <strong>{total}</strong>
                  <small>Available in this period</small>
                </div>
                <div className="hc-stat">
                  <small>Plan and control gaps</small>
                  <strong>{gapCount}</strong>
                  <small>Review before sharing</small>
                </div>
                <div className="hc-stat">
                  <small>Source availability</small>
                  <strong style={{ fontSize: 24 }}>
                    {errors.length || cached ? "Partial" : "Loaded"}
                  </strong>
                  <small>
                    {
                      report.availability.filter((s) => s.status === "ready")
                        .length
                    }{" "}
                    / {report.availability.length} sources available
                  </small>
                </div>
              </div>
              {tab === "report" && (
                <>
                  <div className="hc-split">
                    <section className="hc-panel">
                      <div className="hc-panel-head">
                        <div>
                          <p className="hc-eyebrow">
                            A professional evidence pack
                          </p>
                          <h2>Your full food hygiene report</h2>
                        </div>
                        <Badge tone="good">Searchable PDF</Badge>
                      </div>
                      <p className="hc-muted">
                        A single document with the current plan, control sheets,
                        monitoring, follow-up actions and supporting records.
                        Gaps and unavailable evidence are listed clearly.
                      </p>
                      <div className="hc-fields" style={{ marginTop: 22 }}>
                        <Field label="Prepared by" wide>
                          <input
                            value={preparedBy}
                            onChange={(e) => setPreparedBy(e.target.value)}
                            placeholder="Name of report preparer"
                          />
                        </Field>
                        <Field label="Report detail" wide>
                          <span className="hc-checks">
                            <label>
                              <input
                                type="checkbox"
                                checked={includeRecords}
                                onChange={(e) =>
                                  setIncludeRecords(e.target.checked)
                                }
                              />
                              Detailed dated records
                            </label>
                            <label>
                              <input
                                type="checkbox"
                                checked={includeRegisters}
                                onChange={(e) =>
                                  setIncludeRegisters(e.target.checked)
                                }
                              />
                              Current equipment, training, supplier, stock and
                              recipe registers
                            </label>
                          </span>
                        </Field>
                      </div>
                      <div className="hc-inset">
                        <h3>Always included</h3>
                        <p>
                          Business profile · HACCP / CCP register · individual
                          control sheets · actions and gaps · source
                          availability · revision history · undated evidence ·
                          guidance and review page.
                        </p>
                      </div>
                      {(!includeRecords || !includeRegisters) && (
                        <Notice tone="warn">
                          You have omitted detailed appendices. The PDF will
                          identify which details were excluded.
                        </Notice>
                      )}
                      <div className="hc-actions" style={{ marginTop: 22 }}>
                        <button
                          className="hc-button hc-primary"
                          disabled={busy || !rangeValid}
                          onClick={download}
                        >
                          <FaDownload />
                          {busy ? "Preparing…" : "Create PDF report"}
                        </button>
                        {onOpenCcp && (
                          <button className="hc-button" onClick={onOpenCcp}>
                            Review control gaps
                          </button>
                        )}
                      </div>
                      <p className="hc-muted" style={{ marginTop: 16 }}>
                        The PDF is an evidence pack, not a hygiene rating or
                        certificate. Site procedures and real working practice
                        must support the records.
                      </p>
                    </section>
                    <section className="hc-panel">
                      <p className="hc-eyebrow">Document preview</p>
                      <div className="hc-preview">
                        <strong style={{ color: "#1b604e" }}>SafeStack</strong>
                        <h3>Food hygiene & HACCP report</h3>
                        <p className="hc-muted">
                          {site}
                          <br />
                          {from} — {to}
                        </p>
                        <ol>
                          <li>Scope and evidence summary</li>
                          <li>Business and plan profile</li>
                          <li>Actions and review gaps</li>
                          <li>CCP and control register</li>
                          <li>Monitoring and evidence</li>
                          <li>History and record quality</li>
                          <li>Guidance and manager review</li>
                        </ol>
                        <Badge
                          tone={errors.length || cached ? "warn" : "neutral"}
                        >
                          {errors.length || cached
                            ? "Partial evidence pack"
                            : "Current plan + dated evidence"}
                        </Badge>
                      </div>
                    </section>
                  </div>
                  <section className="hc-panel">
                    <div className="hc-panel-head">
                      <div>
                        <h2>Evidence available for your pack</h2>
                        <p className="hc-muted">
                          A count shows records available in SafeStack, rather
                          than whether every required check was completed.
                        </p>
                      </div>
                      <button
                        className="hc-button"
                        onClick={() => setTab("records")}
                      >
                        Browse records
                      </button>
                    </div>
                    {report.sections.map((s) => (
                      <div className="hc-list-row" key={s.title}>
                        <div>
                          <h3>{s.title}</h3>
                          <p>
                            {s.rows.length
                              ? `${s.rows.length} dated entries in the selected period`
                              : "No dated entries available in this period"}
                          </p>
                        </div>
                        <button
                          className="hc-button"
                          onClick={() => {
                            setSource(s.title);
                            setPage(0);
                            setTab("records");
                          }}
                        >
                          View records
                        </button>
                      </div>
                    ))}
                  </section>
                  <details className="hc-panel">
                    <summary>Source availability and record quality</summary>
                    <div className="hc-source-grid">
                      {report.availability.map((s) => (
                        <div className="hc-list-row" key={s.key}>
                          <p>{s.title}</p>
                          <Badge
                            tone={
                              s.status !== "ready"
                                ? "bad"
                                : s.cached || s.pending
                                  ? "warn"
                                  : "good"
                            }
                          >
                            {s.status !== "ready"
                              ? "Unavailable"
                              : s.cached || s.pending
                                ? "Cached / pending"
                                : "Loaded"}
                          </Badge>
                        </div>
                      ))}
                    </div>
                    <p className="hc-muted">
                      {report.undated.length} undated and {report.future.length}{" "}
                      future-dated entries are separated from dated totals in
                      the PDF.
                    </p>
                  </details>
                </>
              )}
              {tab === "records" && (
                <section className="hc-panel">
                  <h2>Browse supporting records</h2>
                  <div className="hc-toolbar">
                    <select
                      aria-label="Evidence source"
                      value={source}
                      onChange={(e) => {
                        setSource(e.target.value);
                        setPage(0);
                        setSearch("");
                      }}
                    >
                      {datasets.map((s) => (
                        <option key={s.title}>{s.title}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Search evidence"
                      placeholder="Search the available records…"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(0);
                      }}
                    />
                    <button
                      className="hc-button"
                      disabled={!rows.length || !rangeValid}
                      onClick={() =>
                        csvDownload(
                          rows,
                          `SafeStack-${source.replace(/[^a-z0-9]/gi, "-")}.csv`,
                        )
                      }
                    >
                      Export CSV ({rows.length})
                    </button>
                  </div>
                  <p className="hc-muted">
                    {rows.length} matching entries. Current snapshot registers
                    include retained historical batches.
                  </p>
                  <div className="hc-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Reference / date</th>
                          <th>Record</th>
                          <th>Outcome / detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((r, i) => (
                          <tr key={r.id || i}>
                            <td>
                              {r.id || "No reference"}
                              <br />
                              {formatDate(recordDate(r))}
                            </td>
                            <td>
                              {r.methodName ||
                                r.equipmentName ||
                                r.supplier ||
                                r.title ||
                                r.course ||
                                r.stockItemName ||
                                r.name ||
                                humanise(r.recordType || "Entry")}
                              <p className="hc-muted">
                                {r.completedBy || r.person || r.staffName || ""}
                              </p>
                            </td>
                            <td>
                              <Badge
                                tone={r.result === "FAIL" ? "bad" : "neutral"}
                              >
                                {r.result || r.status || "Recorded"}
                              </Badge>
                              <details>
                                <summary>Full record</summary>
                                <div className="hc-detail-grid">
                                  {Object.entries(r)
                                    .filter(
                                      ([k]) =>
                                        ![
                                          "site",
                                          "createdBy",
                                          "updatedBy",
                                        ].includes(k),
                                    )
                                    .map(([k, v]) => (
                                      <div key={k}>
                                        <h3>{humanise(k)}</h3>
                                        <p>{describeValue(v)}</p>
                                      </div>
                                    ))}
                                </div>
                              </details>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!rows.length && (
                    <div className="hc-empty">
                      No records match this source, period and search.
                    </div>
                  )}
                  <div className="hc-actions" style={{ marginTop: 18 }}>
                    <button
                      className="hc-button"
                      disabled={!page}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </button>
                    <span className="hc-muted">
                      Page {page + 1} of{" "}
                      {Math.max(1, Math.ceil(rows.length / 25))}
                    </span>
                    <button
                      className="hc-button"
                      disabled={(page + 1) * 25 >= rows.length}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
      {tab === "charts" && (
        <section className="hc-analytics">
          <Notice>
            Your existing charts, custom report builder and saved dashboard
            graphs are available here. The food hygiene PDF uses the separate
            evidence model and date controls above.
          </Notice>
          <Suspense fallback={<Notice>Loading analytics…</Notice>}>
            <ReportsAnalytics site={site} />
          </Suspense>
        </section>
      )}
    </section>
  );
}
