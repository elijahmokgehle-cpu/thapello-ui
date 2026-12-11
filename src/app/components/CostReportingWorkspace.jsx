"use client";

import Link from "next/link";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, orderBy, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { auth, db } from "../lib/firebase";
import { amountCents, applyRegisterAdjustments, buildCostReport, expenseCashOutflowCents } from "../lib/costReporting/costReportingModel.js";
import { buildCostReportCharts } from "../lib/costReporting/costReportingPresentation.js";
import { buildCostReportPdf, buildCostReportWorkbook } from "../lib/costReporting/buildCostReportDocuments.js";
import { DEFAULT_VAT_RATE_PERCENT } from "../lib/commercial/commercialModel.js";
import { loadCommercialRecords } from "../lib/commercial/commercialApi.js";

const EXPENSE_CATEGORIES = ["Materials", "Labour", "Plant and equipment", "Subcontractor", "Transport", "Professional services", "Other"];
const VAT_TREATMENTS = ["exclusive", "inclusive", "exempt", "not-applicable"];

function formatMoney(cents, currency = "R", unavailable = "Not recorded") {
  if (!Number.isSafeInteger(cents)) return unavailable;
  return `${currency} ${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function reportMetric(cents, hasRecords, currency) {
  return !hasRecords && cents === 0 ? "Not recorded" : formatMoney(cents, currency);
}

function localDay(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function today() { return localDay(new Date()); }
function validDateInput(value) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00.000Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value; }
function dateLabel(value) { return typeof value === "string" ? value : value?.toDate instanceof Function ? value.toDate().toISOString().slice(0, 10) : "Date unavailable"; }

export default function CostReportingWorkspace() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [projects, setProjects] = useState([]);
  const [company, setCompany] = useState({});
  const [projectId, setProjectId] = useState("");
  const [records, setRecords] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [progressEntries, setProgressEntries] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [retentionEvents, setRetentionEvents] = useState([]);
  const [registerAdjustments, setRegisterAdjustments] = useState([]);
  const [perspective, setPerspective] = useState("contractor");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progressForm, setProgressForm] = useState({ date: today(), boqItemId: "", quantity: "", notes: "" });
  const [expenseForm, setExpenseForm] = useState({ date: today(), description: "", category: "Materials", supplier: "", reference: "", amount: "", vatTreatment: "exclusive", notes: "" });
  const [retentionForm, setRetentionForm] = useState({ certificateId: "", date: today(), amount: "", reference: "", reason: "" });
  const [historyVisible, setHistoryVisible] = useState(false);
  const [periodMode, setPeriodMode] = useState("month");
  const [periodAnchor, setPeriodAnchor] = useState(today());
  const submittingRef = useRef(false);
  const pendingEntryRef = useRef({});
  const loadRequestRef = useRef(0);
  const deepLinkProjectRef = useRef("");

  const loadProjects = useCallback(async (uid) => {
    if (!uid) return;
    setLoading(true);
    setError("");
    try {
      const [snapshot, profileSnapshot] = await Promise.all([
        getDocs(query(collection(db, "projects"), where("userId", "==", uid), orderBy("timestamp", "desc"))),
        getDoc(doc(db, "companyProfiles", uid)),
      ]);
      setProjects(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setCompany(profileSnapshot.exists() ? profileSnapshot.data() : {});
    } catch (loadError) {
      setError(loadError?.message || "Saved projects could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => auth.onAuthStateChanged((current) => {
    setUser(current);
    setAuthLoading(false);
    if (current) void loadProjects(current.uid);
    else router.replace("/login");
  }), [router, loadProjects]);

  const loadProjectRecords = useCallback(async (targetId) => {
    if (!user?.uid || !targetId) return;
    const requestNumber = ++loadRequestRef.current;
    setLoading(true);
    setError("");
    try {
      const project = projects.find((entry) => entry.id === targetId);
      const [commercialRecords, reads] = await Promise.all([
        loadCommercialRecords(user, targetId),
        Promise.all([
        getDocs(query(collection(db, "paymentCertificates"), where("ownerId", "==", user.uid), where("projectId", "==", targetId), orderBy("sequence", "desc"))),
        getDocs(query(collection(db, "actualProgressEntries"), where("ownerId", "==", user.uid), where("projectId", "==", targetId), orderBy("date", "desc"))),
        getDocs(query(collection(db, "projectExpenses"), where("ownerId", "==", user.uid), where("projectId", "==", targetId), orderBy("date", "desc"))),
        getDoc(doc(db, "costReportPreferences", targetId)),
        getDocs(query(collection(db, "retentionEvents"), where("ownerId", "==", user.uid), where("projectId", "==", targetId), orderBy("date", "desc"))),
        getDocs(query(collection(db, "registerAdjustments"), where("ownerId", "==", user.uid), where("projectId", "==", targetId), orderBy("createdAt", "desc"))),
        ]),
      ]);
      if (requestNumber !== loadRequestRef.current) return;
      setRecords(commercialRecords);
      setCertificates(reads[0].docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setProgressEntries(reads[1].docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setExpenses(reads[2].docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setPerspective(reads[3].exists() ? reads[3].data().perspective : "contractor");
      setRetentionEvents(reads[4].docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setRegisterAdjustments(reads[5].docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setHistoryVisible(false);
      setProgressForm((value) => ({ ...value, boqItemId: project?.boq?.[0]?.id ? String(project.boq[0].id) : "" }));
    } catch (loadError) {
      if (requestNumber !== loadRequestRef.current) return;
      setError(loadError?.message || "Project cost records could not be loaded.");
    } finally { if (requestNumber === loadRequestRef.current) setLoading(false); }
  }, [projects, user]);

  useEffect(() => {
    if (!projects.length || typeof window === "undefined") return;
    const requestedId = new URLSearchParams(window.location.search).get("projectId") || "";
    if (!requestedId || deepLinkProjectRef.current === requestedId) return;
    deepLinkProjectRef.current = requestedId;
    if (projects.some((entry) => entry.id === requestedId)) {
      startTransition(() => setProjectId(requestedId));
      void Promise.resolve().then(() => loadProjectRecords(requestedId));
    }
  }, [projects, loadProjectRecords]);

  const activeProject = projects.find((entry) => entry.id === projectId) || null;
  const effectiveProgressEntries = useMemo(() => applyRegisterAdjustments(progressEntries, registerAdjustments, "progress"), [progressEntries, registerAdjustments]);
  const effectiveExpenses = useMemo(() => applyRegisterAdjustments(expenses, registerAdjustments, "expense"), [expenses, registerAdjustments]);
  const periodRange = useMemo(() => {
    if (periodMode === "custom") return { startDate, endDate };
    const anchor = new Date(`${periodAnchor}T00:00:00`);
    if (!Number.isFinite(anchor.getTime())) return { startDate: "", endDate: "" };
    if (periodMode === "week") {
      const mondayOffset = (anchor.getDay() + 6) % 7;
      const monday = new Date(anchor); monday.setDate(anchor.getDate() - mondayOffset);
      const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
      return { startDate: localDay(monday), endDate: localDay(sunday) };
    }
    return { startDate: localDay(new Date(anchor.getFullYear(), anchor.getMonth(), 1)), endDate: localDay(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)) };
  }, [periodMode, periodAnchor, startDate, endDate]);
  const report = useMemo(() => activeProject ? buildCostReport({ project: activeProject, records, certificates, progressEntries: effectiveProgressEntries, expenses: effectiveExpenses, retentionEvents, ...periodRange, perspective }) : null, [activeProject, records, certificates, effectiveProgressEntries, effectiveExpenses, retentionEvents, periodRange, perspective]);
  const charts = useMemo(() => report ? buildCostReportCharts({ report, records, expenses, perspective }) : [], [report, records, expenses, perspective]);
  const symbol = activeProject?.currency || "R";

  function exportReport(format) {
    if (!report || !activeProject) return;
    try {
      const snapshot = { report, project: activeProject, company, records, certificates, progressEntries: effectiveProgressEntries, expenses: effectiveExpenses, retentionEvents, registerAdjustments, charts, perspective, period: periodRange };
      const filename = `${String(activeProject.projectName || "project").replace(/[^A-Za-z0-9_-]+/g, "-")}-cost-report`;
      const blob = format === "pdf"
        ? buildCostReportPdf(snapshot)
        : new Blob([buildCostReportWorkbook(snapshot)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = `${filename}.${format === "pdf" ? "pdf" : "xlsx"}`;
      link.click();
      URL.revokeObjectURL(href);
    } catch (exportError) { setError(exportError?.message || "The Cost Report export could not be prepared."); }
  }

  async function savePerspective(nextPerspective) {
    setPerspective(nextPerspective);
    if (!user || !activeProject) return;
    try {
      await runTransaction(db, async (transaction) => {
        const projectRef = doc(db, "projects", activeProject.id);
        const preferenceRef = doc(db, "costReportPreferences", activeProject.id);
        const [projectSnapshot, preferenceSnapshot] = await Promise.all([transaction.get(projectRef), transaction.get(preferenceRef)]);
        if (!projectSnapshot.exists() || projectSnapshot.data().userId !== user.uid) throw new Error("This project is not available to your account.");
        transaction.set(preferenceRef, { ownerId: user.uid, projectId: activeProject.id, perspective: nextPerspective, updatedAt: serverTimestamp() }, { merge: preferenceSnapshot.exists() });
      });
    } catch (saveError) { setError(saveError?.message || "The reporting perspective could not be saved."); }
  }

  async function addRegisterEntry(kind) {
    if (!user || !activeProject || submittingRef.current) return;
    if (activeProject.archivedAt) { setError("Restore this project before adding new cost or progress records."); return; }
    submittingRef.current = true;
    setError(""); setNotice(""); setSaving(true);
    try {
      const form = kind === "progress" ? progressForm : expenseForm;
      if (!validDateInput(form.date)) throw new Error("Enter a valid entry date.");
      let data;
      if (kind === "progress") {
        const quantity = Number(form.quantity);
        const boqItemId = String(form.boqItemId || "");
        const boqItem = activeProject.boq?.find((item) => typeof item.id === "string" && item.id === boqItemId);
        if (!boqItem || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000 || !Number.isSafeInteger(Math.round(quantity * 1_000_000)) || Math.abs(quantity * 1_000_000 - Math.round(quantity * 1_000_000)) > 1e-6) throw new Error("Choose a BOQ item and enter a positive quantity up to 1,000,000,000 (six decimal places maximum).");
        data = { date: form.date, boqItemId, quantity, notes: String(form.notes || "").trim().slice(0, 2000) };
      } else {
        const enteredCents = amountCents(form.amount);
        if (enteredCents === null || enteredCents <= 0) throw new Error("Enter a positive amount with no more than two decimal places.");
        if (!form.description.trim()) throw new Error("Enter an expense description.");
        if (!VAT_TREATMENTS.includes(form.vatTreatment)) throw new Error("Choose a VAT treatment.");
        const vatRatePercent = DEFAULT_VAT_RATE_PERCENT;
        const grossCents = expenseCashOutflowCents({ inputAmountCents: enteredCents, vatTreatment: form.vatTreatment, vatRatePercent: form.vatTreatment === "exclusive" || form.vatTreatment === "inclusive" ? vatRatePercent : 0 });
        if (!Number.isSafeInteger(grossCents)) throw new Error("The expense exceeds the supported currency range.");
        data = { date: form.date, description: form.description.trim().slice(0, 300), category: form.category, supplier: form.supplier.trim().slice(0, 240), reference: form.reference.trim().slice(0, 160), amount: form.amount, vatTreatment: form.vatTreatment, notes: form.notes.trim().slice(0, 2000) };
      }
      const fingerprint = JSON.stringify({ projectId: activeProject.id, kind, data });
      const pending = pendingEntryRef.current[kind];
      const entryId = pending?.fingerprint === fingerprint ? pending.entryId : crypto.randomUUID();
      pendingEntryRef.current[kind] = { fingerprint, entryId };
      const idToken = await user.getIdToken();
      const response = await fetch("/api/cost-reporting", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ action: kind, entryId, projectId: activeProject.id, ...data }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "The register entry could not be saved.");
      pendingEntryRef.current[kind] = null;
      setNotice(kind === "progress" ? "Actual progress entry recorded. It is separate from payment certificates." : "Project expenditure recorded as a cash outflow, separate from client invoices and receipts.");
      if (kind === "progress") setProgressForm((value) => ({ ...value, quantity: "", notes: "" }));
      else setExpenseForm((value) => ({ ...value, description: "", supplier: "", reference: "", amount: "", notes: "" }));
      await loadProjectRecords(activeProject.id);
    } catch (saveError) { setError(saveError?.message || "The register entry could not be saved."); }
    finally { setSaving(false); submittingRef.current = false; }
  }

  async function recordRetentionRelease() {
    if (!user || !activeProject) return;
    setError(""); setNotice(""); setSaving(true);
    try {
      const response = await fetch("/api/retention-releases", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action: "release", eventId: crypto.randomUUID(), projectId: activeProject.id, ...retentionForm }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message || "The retention release could not be recorded.");
      setRetentionForm((value) => ({ ...value, amount: "", reference: "", reason: "" }));
      setNotice("Retention release recorded as a separate, traceable event.");
      await loadProjectRecords(activeProject.id);
    } catch (releaseError) { setError(releaseError?.message || "The retention release could not be recorded."); }
    finally { setSaving(false); }
  }

  async function adjustRegisterEntry(entry, kind, adjustmentType) {
    if (!user || !activeProject) return;
    const reason = window.prompt(adjustmentType === "reversal" ? "Reason for reversing this register entry:" : "Reason for correcting this register entry:")?.trim();
    if (!reason) return;
    const action = `${adjustmentType === "reversal" ? "reverse" : "correct"}${kind === "progress" ? "Progress" : "Expense"}`;
    const replacement = {};
    if (adjustmentType === "correction") {
      const value = window.prompt(kind === "progress" ? "Corrected measured quantity:" : "Corrected entered expenditure amount:", kind === "progress" ? String(entry.quantity) : String((entry.inputAmountCents || 0) / 100));
      if (value === null) return;
      replacement[kind === "progress" ? "quantity" : "amount"] = value;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/cost-reporting", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action, projectId: activeProject.id, entryId: entry.id, effectiveDate: today(), reason, ...replacement }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message || "The register adjustment could not be saved.");
      setNotice(adjustmentType === "reversal" ? "Reversal recorded. The original entry remains in the audit history." : "Correction recorded as an append-only adjustment; the original entry remains in the audit history.");
      await loadProjectRecords(activeProject.id);
    } catch (adjustmentError) { setError(adjustmentError?.message || "The register adjustment could not be saved."); }
    finally { setSaving(false); }
  }

  if (authLoading || !user) return <main className="commercial-page"><p role="status">Loading Cost Reporting…</p></main>;

  const metrics = report ? [
    ["Original contract value", Number.isSafeInteger(report.baselineContractValueCents) ? formatMoney(report.baselineContractValueCents, symbol) : "Cannot establish", report.baselineContractValueReason],
    ["Approved variations", Number.isSafeInteger(report.approvedVariationValueCents) ? formatMoney(report.approvedVariationValueCents, symbol) : "Cannot establish", report.sourceCounts.approvedVariations ? report.approvedVariationValueReason : "No approved variation records."],
    ["Revised contract value", Number.isSafeInteger(report.revisedContractValueCents) ? formatMoney(report.revisedContractValueCents, symbol) : "Cannot establish", Number.isSafeInteger(report.revisedContractValueCents) ? report.revisedContractValueBasis : report.revisedContractValueReason],
    ["Work completed", reportMetric(report.workCompletedCents, report.sourceCounts.progressEntries > 0, symbol)],
    ["Claimed", "Not separately recorded"],
    ["Certified", reportMetric(report.workCertifiedCents, report.sourceCounts.certifiedCertificates > 0, symbol)],
    ["Invoiced", reportMetric(report.amountInvoicedCents, report.sourceCounts.invoices > 0, symbol)],
    [perspective === "client" ? "Payments made" : "Payments received", reportMetric(report.amountPaidCents, report.sourceCounts.payments > 0, symbol)],
    ["Outstanding invoiced", reportMetric(report.outstandingInvoicedCents, report.sourceCounts.invoices > 0, symbol)],
    ["Retention withheld", reportMetric(report.retentionWithheldCents, report.sourceCounts.certifiedCertificates > 0, symbol)],
    ["Retention released", reportMetric(report.retentionReleasedCents, report.sourceCounts.retentionReleases > 0, symbol)],
    ["Retention outstanding", reportMetric(report.retentionOutstandingCents, report.sourceCounts.certifiedCertificates > 0, symbol)],
    ["Recorded project expenditure", reportMetric(report.projectExpenditureCents, report.sourceCounts.expenseEntries > 0, symbol)],
    ["Forecast final cost", "Insufficient source data"],
  ] : [];

  return <main className="commercial-page cost-reporting-page">
    <header className="commercial-header">
      <div><Link href="/" className="commercial-back">← QS workspace</Link><span className="section-kicker">Thapello / Cost Reporting</span><h1>Cost Reporting</h1><p>Project cost position from recorded BOQ, commercial, certificate, progress and expenditure data.</p></div>
      <div className="commercial-header__actions">{activeProject?.id && <Link href={`/projects/${encodeURIComponent(activeProject.id)}/commercial`} className="app-header__commercial-link">Project commercial overview</Link>}<Link href="/commercial" className="app-header__commercial-link">Commercial workspace</Link><Link href="/payment-certificates" className="app-header__commercial-link">Payment Certificates</Link><button className="button-secondary" type="button" onClick={() => exportReport("pdf")} disabled={!projectId || !report}>Export PDF</button><button className="button-secondary" type="button" onClick={() => exportReport("excel")} disabled={!projectId || !report}>Export Excel</button><button className="button-secondary" type="button" onClick={() => void loadProjectRecords(projectId)} disabled={!projectId || loading}>Refresh</button></div>
    </header>
    {error && <p className="commercial-message commercial-message--error" role="alert">{error}</p>}{notice && <p className="commercial-message" role="status">{notice}</p>}
    <section className="commercial-panel cost-reporting__selector"><label>Saved project<select value={projectId} onChange={(event) => { const selectedId = event.target.value; loadRequestRef.current += 1; setProjectId(selectedId); setRecords([]); setCertificates([]); setProgressEntries([]); setExpenses([]); setRetentionEvents([]); setRegisterAdjustments([]); if (selectedId) void loadProjectRecords(selectedId); else setLoading(false); }}><option value="">Choose a saved project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " · archived" : ""}</option>)}</select></label>{loading && <span role="status">Loading project records…</span>}{!loading && projects.length === 0 && <p>No saved projects are available for this account.</p>}</section>
    {activeProject && <>
      <section className="commercial-panel cost-reporting__perspective"><div><h2>{activeProject.projectName || "Project cost position"}</h2><p>Perspective changes labels and presentation only. Both views use the same project records.</p>{activeProject.archivedAt && <p role="status">This project is archived. Existing records are read-only; restore it before recording new entries.</p>}</div><div className="commercial-tabs" aria-label="Reporting perspective"><button type="button" aria-pressed={perspective === "contractor"} onClick={() => void savePerspective("contractor")}>Contractor</button><button type="button" aria-pressed={perspective === "client"} onClick={() => void savePerspective("client")}>Client</button></div></section>
      <section className="commercial-metrics cost-reporting__metrics" aria-label="Project cost summary">{metrics.map(([label, value, detail]) => <article key={label}><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>)}</section>
      {report.linkIntegrity?.manualReconciliationRequired && <p className="commercial-message" role="status">Manual BOQ reference reconciliation required: {report.linkIntegrity.legacyPositionReferenceCount} historical position-based references and {report.linkIntegrity.boqItemsMissingPermanentIdCount} BOQ items without permanent IDs. No row-position mapping was applied.</p>}
      <section className="commercial-panel"><h2>Cash flow and reporting period</h2><p>Period and cumulative values are shown separately. Payment dates come from payment records, never invoice or certificate dates.</p><div className="cost-reporting__dates"><label>Period<select value={periodMode} onChange={(event) => setPeriodMode(event.target.value)}><option value="month">Month</option><option value="week">Week</option><option value="custom">Custom date range</option></select></label>{periodMode === "custom" ? <><label>From<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>To<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></> : <label>Anchor date<input type="date" value={periodAnchor} onChange={(event) => setPeriodAnchor(event.target.value)} /></label>}</div><div className="commercial-metrics"><article><span>Work completed in period</span><strong>{reportMetric(report.period.workCompletedCents, report.sourceCounts.progressEntries > 0, symbol)}</strong></article><article><span>Claimed in period</span><strong>Not separately recorded</strong></article><article><span>Certified in period</span><strong>{reportMetric(report.period.certifiedCents, report.sourceCounts.certifiedCertificates > 0, symbol)}</strong></article><article><span>Invoiced in period</span><strong>{reportMetric(report.period.invoicedCents, report.sourceCounts.invoices > 0, symbol)}</strong></article><article><span>Payments in period</span><strong>{reportMetric(report.period.amountReceivedCents, report.sourceCounts.payments > 0, symbol)}</strong></article><article><span>Expenditure in period</span><strong>{reportMetric(report.period.expenditureCents, report.sourceCounts.expenseEntries > 0, symbol)}</strong></article><article><span>Cumulative expenditure</span><strong>{reportMetric(report.period.cumulativeExpenditureCents, report.sourceCounts.expenseEntries > 0, symbol)}</strong></article><article><span>Cumulative payments</span><strong>{reportMetric(report.period.cumulativeAmountReceivedCents, report.sourceCounts.payments > 0, symbol)}</strong></article><article><span>Retention withheld in period</span><strong>{reportMetric(report.period.retentionWithheldCents, report.sourceCounts.certifiedCertificates > 0, symbol)}</strong></article></div></section>
        <section className="commercial-panel"><h2>BOQ progress and valuation</h2><p>Physical progress comes from the Actual Progress Register. Certificate amounts show assessed valuation and do not prove physical completion. Only variation and invoice lines with a saved BOQ item reference are allocated. Payments and expenditure are not allocated to BOQ lines, so item cost variance is unavailable.</p>{!activeProject.boq?.length ? <p>This project has no saved BOQ. Per-item cost and progress reporting is unavailable.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Unit</th><th>Contract qty</th><th>Rate</th><th>Original amount</th><th>Approved variation qty</th><th>Approved variation value</th><th>Revised qty</th><th>Revised value</th><th>Actual qty</th><th>Remaining qty</th><th>Work completed</th><th>Latest certified cumulative</th><th>Invoiced value</th><th>Cost variance</th><th>Remaining original BOQ value</th></tr></thead><tbody>{report.boqItems.map((line) => <tr key={line.boqItemId}><td>{line.itemNumber}</td><td>{line.description}</td><td>{line.unit}</td><td>{line.contractQuantity ?? "—"}</td><td>{line.contractRate ?? "—"}</td><td>{formatMoney(line.originalAmountCents, symbol)}</td><td>{line.approvedVariationQuantity ?? "Not allocated"}</td><td>{formatMoney(line.approvedVariationValueCents, symbol)}</td><td>{line.revisedQuantity ?? "Not allocated"}</td><td>{formatMoney(line.revisedValueCents, symbol)}</td><td>{line.progressEntryCount ? line.actualQuantity : "Not recorded"}</td><td>{line.progressEntryCount ? line.remainingQuantity : "Not recorded"}</td><td>{reportMetric(line.actualValueCents, line.progressEntryCount > 0, symbol)}</td><td>{formatMoney(line.latestCertifiedCumulativeValueCents, symbol)}</td><td>{formatMoney(line.invoicedValueCents, symbol)}</td><td>Not allocated</td><td>{formatMoney(line.remainingContractValueCents, symbol)}</td></tr>)}</tbody></table></div>}</section>
      <RetentionHistoryPanel activeProject={activeProject} certificates={certificates} events={retentionEvents} report={report} currency={symbol} form={retentionForm} setForm={setRetentionForm} saving={saving} onSubmit={recordRetentionRelease} />
      <div className="commercial-columns cost-reporting__registers">
        <section className="commercial-panel" id="actual-progress"><h2>Actual Progress Register</h2><p>Record measured progress by permanent BOQ item ID. These entries are not inferred from certificates.</p>{!activeProject.boq?.length ? <p>Save a BOQ before recording item progress.</p> : activeProject.boq.every((item) => !item.id) ? <p>Save this project in the QS workspace to assign permanent BOQ identifiers before recording progress.</p> : <div className="commercial-form-grid"><label>Date<input type="date" value={progressForm.date} onChange={(e) => setProgressForm({ ...progressForm, date: e.target.value })} /></label><label>BOQ item<select value={progressForm.boqItemId} onChange={(e) => setProgressForm({ ...progressForm, boqItemId: e.target.value })}>{activeProject.boq.filter((item) => item.id).map((item, index) => <option key={item.id} value={item.id}>{item.itemNumber || index + 1} · {item.name || "Unnamed item"}</option>)}</select></label><label>Completed quantity<input type="number" min="0" step="any" value={progressForm.quantity} onChange={(e) => setProgressForm({ ...progressForm, quantity: e.target.value })} /></label><label>Notes<textarea value={progressForm.notes} onChange={(e) => setProgressForm({ ...progressForm, notes: e.target.value })} /></label><button type="button" className="button-primary" disabled={saving} onClick={() => void addRegisterEntry("progress")}>{saving ? "Saving…" : "Record actual progress"}</button></div>}</section>
        <section className="commercial-panel" id="expenditure"><h2>Project Expenditure Register</h2><p>Record project cash outflows. VAT-exclusive amounts include 15% VAT in the recorded outflow total; inclusive, exempt and not-applicable amounts are recorded as entered.</p><div className="commercial-form-grid"><label>Date<input type="date" value={expenseForm.date} onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })} /></label><label>Description<input value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} /></label><label>Category<select value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>{EXPENSE_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label><label>Supplier / subcontractor<input value={expenseForm.supplier} onChange={(e) => setExpenseForm({ ...expenseForm, supplier: e.target.value })} /></label><label>Reference<input value={expenseForm.reference} onChange={(e) => setExpenseForm({ ...expenseForm, reference: e.target.value })} /></label><label>Amount<input type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} /></label><label>VAT treatment<select value={expenseForm.vatTreatment} onChange={(e) => setExpenseForm({ ...expenseForm, vatTreatment: e.target.value })}>{VAT_TREATMENTS.map((treatment) => <option key={treatment} value={treatment}>{treatment}</option>)}</select></label><label>Notes<textarea value={expenseForm.notes} onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })} /></label><button type="button" className="button-primary" disabled={saving} onClick={() => void addRegisterEntry("expense")}>{saving ? "Saving…" : "Record expenditure"}</button></div></section>
      </div>
      {charts.map((chart) => <CostChart key={chart.id} chart={chart} currency={symbol} />)}
      <section className="commercial-panel"><div className="cost-reporting__history-heading"><div><h2>Project cost records</h2><p>Registers below retain their event types; no cross-type totals are combined. The original entries remain visible beside any correction or reversal.</p></div><button type="button" className="button-quiet" onClick={() => setHistoryVisible((value) => !value)}>{historyVisible ? "Hide records" : "Review records"}</button></div>{historyVisible && <div className="commercial-columns"><RegisterTable title="Actual progress" rows={progressEntries} adjustments={registerAdjustments} currency={symbol} kind="progress" onAdjust={adjustRegisterEntry} readOnly={Boolean(activeProject.archivedAt)} /><RegisterTable title="Project expenditure" rows={expenses} adjustments={registerAdjustments} currency={symbol} kind="expense" onAdjust={adjustRegisterEntry} readOnly={Boolean(activeProject.archivedAt)} /><AdjustmentHistory rows={registerAdjustments} currency={symbol} /><CommercialHistory title="Commercial records" rows={records} /><CertificateHistory rows={certificates} currency={symbol} /></div>}</section>
    </>}
  </main>;
}

function RegisterTable({ title, rows, adjustments = [], currency, kind, onAdjust, readOnly }) {
  const columns = kind === "progress" ? ["Date", "BOQ item", "Quantity", "Notes", "Adjustment"] : ["Date", "Description", "Category", "Supplier", "Amount", "VAT", "Reference", "Adjustment"];
  return <section className="commercial-panel"><h3>{title} · {rows.length}</h3>{rows.length === 0 ? <p>No source entries recorded.</p> : <div className="commercial-table-wrap"><table><thead><tr>{columns.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{rows.map((row) => { const adjustment = adjustments.find((item) => item.targetEntryId === row.id && item.entryType === kind); return <tr key={row.id}>{kind === "progress" ? <><td>{dateLabel(row.date)}</td><td>{row.itemDescription || row.boqItemId}</td><td>{row.quantity}</td><td>{row.notes || "—"}</td></> : <><td>{dateLabel(row.date)}</td><td>{row.description}</td><td>{row.category}</td><td>{row.supplier || "—"}</td><td>{formatMoney(expenseCashOutflowCents(row), currency)}</td><td>{row.vatTreatment} · entered {formatMoney(row.inputAmountCents, currency)}</td><td>{row.reference || "—"}</td></>}<td>{adjustment ? `${adjustment.eventType}: ${adjustment.reason}` : !readOnly && <><button type="button" className="button-quiet" disabled={!onAdjust} onClick={() => onAdjust(row, kind, "correction")}>Correct</button><button type="button" className="button-quiet" disabled={!onAdjust} onClick={() => onAdjust(row, kind, "reversal")}>Reverse</button></>}</td></tr>; })}</tbody></table></div>}</section>;
}

function AdjustmentHistory({ rows, currency }) {
  return <section className="commercial-panel"><h3>Register correction / reversal history</h3>{rows.length === 0 ? <p>No corrections or reversals recorded.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Entry type</th><th>Action</th><th>Original entry</th><th>Effective value</th><th>Adjustment date</th><th>Reason</th><th>Recorded by</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.entryType}</td><td>{row.eventType}</td><td>{row.targetEntryId}</td><td>{row.eventType === "reversal" ? "Reversed" : row.entryType === "progress" ? row.replacementData?.quantity ?? "Not recorded" : formatMoney(row.replacementData?.amountCents, currency)}</td><td>{row.effectiveDate || "Date unavailable"}</td><td>{row.reason}</td><td>{row.recordedBy || "Not recorded"}</td></tr>)}</tbody></table></div>}</section>;
}

function CommercialHistory({ title, rows }) {
  return <section className="commercial-panel"><h3>{title} · {rows.length}</h3>{rows.length === 0 ? <p>No commercial records available.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Type</th><th>Number</th><th>Status</th><th>Record updated</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.kind}</td><td>{row.number || row.id}</td><td>{row.status}</td><td>{row.updatedAt?.toDate?.().toLocaleDateString("en-ZA") || "Date unavailable"}</td></tr>)}</tbody></table></div>}</section>;
}

function CertificateHistory({ rows, currency }) {
  return <section className="commercial-panel"><h3>Payment Certificates · {rows.length}</h3>{rows.length === 0 ? <p>No certificate history available.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Sequence</th><th>Number</th><th>Date</th><th>Status</th><th>Certified payable</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.sequence}</td><td>{row.number}</td><td>{row.valuationDate || "Date unavailable"}</td><td>{row.status}</td><td>{row.status === "certified" ? formatMoney(row.finance?.netAmountPayableCents, currency) : "Draft · not certified"}</td></tr>)}</tbody></table></div>}</section>;
}

function CostChart({ chart, currency }) {
  const allValues = chart.rows.flatMap((row) => row.values).filter((value) => Number.isFinite(value) && value >= 0);
  const max = Math.max(1, ...allValues);
  return <section className="commercial-panel" aria-label={chart.title}>
    <h2>{chart.title}</h2><p>{chart.periodLabel}. Bars compare only available recorded figures; unavailable source values are omitted.</p>
    <div className="cost-reporting__legend">{chart.series.map((series) => <span key={series.label}><i style={{ backgroundColor: series.color }} />{series.label}</span>)}</div>
    <div className="cost-reporting__chart">{chart.rows.map((row) => <div className="cost-reporting__chart-row" key={row.label}>
      <strong>{row.label}</strong><div className="cost-reporting__chart-series">{chart.series.map((series, index) => {
        const value = row.values[index];
        if (!Number.isFinite(value) || value < 0) return <span key={series.label}>{series.label}: Not recorded</span>;
        return <span key={series.label}><i style={{ width: `${Math.max(0, Math.min(100, value / max * 100))}%`, backgroundColor: series.color }} /><small>{series.label}: {chart.unit === "quantity" ? value.toLocaleString("en-ZA", { maximumFractionDigits: 3 }) : formatMoney(Math.round(value * 100), currency)}</small></span>;
      })}</div>
    </div>)}</div>
  </section>;
}

function RetentionHistoryPanel({ activeProject, certificates, events, report, currency, form, setForm, saving, onSubmit }) {
  return <section className="commercial-panel" id="retention-history"><h2>Retention history and releases</h2>
    <p>Withheld retention comes from certified certificate snapshots. Releases are separate events, limited to the project&apos;s recorded unreleased balance. A 0% rate on a certificate means that certificate withheld no retention.</p>
    <p>Current unreleased balance: <strong>{reportMetric(report.retentionOutstandingCents, report.sourceCounts.certifiedCertificates > 0, currency)}</strong></p>
    <div className="commercial-form-grid">
      <label>Related certified certificate (optional)<select value={form.certificateId} onChange={(event) => setForm({ ...form, certificateId: event.target.value })}><option value="">Project retention balance</option>{certificates.filter((certificate) => certificate.status === "certified").map((certificate) => <option key={certificate.id} value={certificate.id}>{certificate.number} · {formatMoney(certificate.finance?.retentionAmountCents, currency)} withheld</option>)}</select></label>
      <label>Release date<input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
      <label>Amount released<input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
      <label>Payment reference<input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} /></label>
      <label>Reason / supporting reference<input value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
      <button type="button" className="button-primary" disabled={saving || !activeProject || activeProject.archivedAt} onClick={() => void onSubmit()}>{saving ? "Saving…" : "Record retention release"}</button>
    </div>
    {events.length > 0 && <div className="commercial-table-wrap"><table><thead><tr><th>Date</th><th>Certificate</th><th>Reference</th><th>Reason</th><th>Released</th><th>Recorded by</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{dateLabel(event.date)}</td><td>{event.certificateNumber || "Project balance"}</td><td>{event.reference || "—"}</td><td>{event.reason}</td><td>{formatMoney(event.amountCents, currency)}</td><td>{event.recordedBy || "Not recorded"}</td></tr>)}</tbody></table></div>}
  </section>;
}
