"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import useAuth from "../lib/useAuth";
import { db } from "../lib/firebase";
import { restoreProjectRecord } from "../lib/boq/projectPersistence";
import { applyRegisterAdjustments, buildCostReport } from "../lib/costReporting/costReportingModel.js";
import { loadCommercialRecords } from "../lib/commercial/commercialApi.js";

function money(cents, currency = "R") {
  return Number.isSafeInteger(cents) ? `${currency} ${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not recorded";
}
function eventAmount(record) {
  if (record.kind === "payment") return Number.isFinite(Number(record.snapshot?.amount)) ? Number(record.snapshot.amount) : null;
  const value = record.snapshot?.finance?.total ?? record.snapshot?.finance?.subtotal;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}
function amountLabel(value, currency) {
  return Number.isFinite(value) ? `${currency} ${value.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not recorded";
}

export default function ProjectCommercialOverview({ projectId }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => { if (!authLoading && !user) router.replace("/login"); }, [authLoading, user, router]);
  useEffect(() => {
    let active = true;
    async function load() {
      if (!user?.uid || !projectId) return;
      setLoading(true); setError("");
      try {
        const projectSnapshot = await getDoc(doc(db, "projects", projectId));
        if (!projectSnapshot.exists() || projectSnapshot.data().userId !== user.uid) throw new Error("This project is unavailable to your account.");
        const project = { id: projectSnapshot.id, ...restoreProjectRecord(projectSnapshot.data()) };
        const scoped = (name) => getDocs(query(collection(db, name), where("ownerId", "==", user.uid), where("projectId", "==", projectId)));
        const [records, certificates, progress, expenses, retention, adjustments] = await Promise.all([
          loadCommercialRecords(user, projectId), scoped("paymentCertificates"), scoped("actualProgressEntries"), scoped("projectExpenses"), scoped("retentionEvents"), scoped("registerAdjustments"),
        ]);
        if (!active) return;
        const certificateRows = certificates.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        const progressRows = progress.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        const expenseRows = expenses.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        const retentionRows = retention.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        const adjustmentRows = adjustments.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        const effectiveProgress = applyRegisterAdjustments(progressRows, adjustmentRows, "progress");
        const effectiveExpenses = applyRegisterAdjustments(expenseRows, adjustmentRows, "expense");
        setData({ project, records, certificates: certificateRows, progress: effectiveProgress, expenses: effectiveExpenses, retentionEvents: retentionRows, adjustments: adjustmentRows,
          report: buildCostReport({ project, records, certificates: certificateRows, progressEntries: effectiveProgress, expenses: effectiveExpenses, retentionEvents: retentionRows }) });
      } catch (loadError) {
        if (active) setError(loadError?.message || "Project commercial records could not be loaded.");
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [projectId, user]);

  if (authLoading || loading) return <main className="commercial-page"><p role="status">Loading project commercial overview…</p></main>;
  if (error) return <main className="commercial-page"><p role="alert" className="commercial-message commercial-message--error">{error}</p><Link href="/">Return to projects</Link></main>;
  if (!data) return null;
  const { project, records, certificates, progress, expenses, retentionEvents, adjustments, report } = data;
  const currency = project.currency || "R";
  const supersededCertificateIds = new Set(certificates.filter((row) => row.status === "certified" && row.replacesCertificateId).map((row) => String(row.replacesCertificateId)));
  const entries = [
    ...records.map((row) => ({ ...row, eventType: row.kind, date: row.snapshot?.date || row.snapshot?.invoiceDate || (typeof row.createdAt === "string" ? row.createdAt.slice(0, 10) : row.createdAt?.toDate?.().toISOString().slice(0, 10)), amount: eventAmount(row) })),
    ...certificates.map((row) => ({ ...row, status: row.status === "certified" && supersededCertificateIds.has(String(row.id || row.certificateId)) ? "certified · superseded" : row.status, eventType: "payment certificate", date: row.valuationDate, amount: Number.isSafeInteger(row.finance?.netAmountPayableCents) ? row.finance.netAmountPayableCents / 100 : null })),
    ...retentionEvents.map((row) => ({ ...row, eventType: "retention release", number: row.reference, date: row.releaseDate || row.date?.toDate?.().toISOString().slice(0, 10), amount: Number.isSafeInteger(row.amountCents) ? row.amountCents / 100 : null })),
    ...adjustments.map((row) => ({ ...row, eventType: `register ${row.eventType}`, number: row.targetEntryId, date: row.effectiveDate, amount: null })),
  ].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const metrics = [
    ["Original BOQ value", money(report.baselineContractValueCents, currency)],
    ["Approved variations", money(report.approvedVariationValueCents, currency)],
    ["Revised contract value", money(report.revisedContractValueCents, currency)],
    ["Actual completed work", money(report.workCompletedCents, currency)],
    ["Certified", money(report.workCertifiedCents, currency)], ["Invoiced", money(report.amountInvoicedCents, currency)],
    ["Payments", money(report.amountPaidCents, currency)], ["Project expenditure", money(report.projectExpenditureCents, currency)],
    ["Retention withheld", money(report.retentionWithheldCents, currency)], ["Retention released", report.sourceCounts.retentionReleases ? money(report.retentionReleasedCents, currency) : "Not recorded"], ["Retention outstanding", report.retentionOutstandingCents === null ? "Not verified" : money(report.retentionOutstandingCents, currency)],
  ];
  const workspaces = [
    ["Project BOQ", `/?projectId=${encodeURIComponent(project.id)}`, "Open the saved project BOQ and pricing workspace."],
    ["Actual Progress", `/cost-reporting?projectId=${encodeURIComponent(project.id)}#actual-progress`, "Review dated measured quantities by BOQ item."],
    ["Variations", `/commercial?projectId=${encodeURIComponent(project.id)}&area=variations`, "Review draft, submitted and accepted variation orders."],
    ["Payment Certificates", `/payment-certificates?projectId=${encodeURIComponent(project.id)}`, "Review claims, cumulative valuations and certificate history."],
    ["Quotations", `/commercial?projectId=${encodeURIComponent(project.id)}&area=quotations`, "Prepare and review project quotations."],
    ["Invoices", `/commercial?projectId=${encodeURIComponent(project.id)}&area=invoices`, "Review invoices and linked certificates."],
    ["Payments", `/commercial?projectId=${encodeURIComponent(project.id)}&area=payments`, "Review actual payment records and invoice balances."],
    ["Expenditure", `/cost-reporting?projectId=${encodeURIComponent(project.id)}#expenditure`, "Review the separate project cash outflow register."],
    ["Cost Reporting", `/cost-reporting?projectId=${encodeURIComponent(project.id)}`, "View Contractor or Client perspective and export reports."],
  ];

  return <main className="commercial-page project-commercial-page">
    <header className="commercial-header"><div><Link className="commercial-back" href="/">← QS workspace</Link><span className="section-kicker">Project commercial</span><h1>{project.projectName || "Project"}</h1><p>{project.projectReference || project.id} · {project.boq?.length || 0} original BOQ items · {report.perspective} perspective</p></div><div className="commercial-header__actions"><Link className="button-secondary" href={`/cost-reporting?projectId=${encodeURIComponent(project.id)}`}>Cost Report and exports</Link><Link className="button-secondary" href={`/commercial?projectId=${encodeURIComponent(project.id)}`}>Commercial documents</Link></div></header>
    <nav className="project-commercial__links" aria-label="Project commercial workspaces">{workspaces.map(([label, href, description]) => <Link key={label} href={href}><strong>{label}</strong><span>{description}</span></Link>)}</nav>
    <section className="commercial-metrics project-commercial__metrics" aria-label="Latest recorded project position">{metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    {report.linkIntegrity?.manualReconciliationRequired && <p className="commercial-message" role="status">Manual BOQ reference reconciliation required: historical position-based links are preserved and were not matched to current rows.</p>}
    <p className="commercial-panel">Claims, certified valuations, invoices, payments and expenditure are separate events. Related records are not added together as if they were separate cash movements. Unavailable figures reflect missing source data.</p>
    <div className="commercial-columns project-commercial__lists">
      <section className="commercial-panel"><h2>Project BOQ reference</h2>{!project.boq?.length ? <p>No saved BOQ exists for this project.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Unit</th><th>Original quantity</th><th>Original rate</th><th>Original value</th></tr></thead><tbody>{report.boqItems.map((line, index) => <tr key={line.boqItemId || `unidentified-${index}`}><td>{line.itemNumber}</td><td>{line.description}</td><td>{line.unit || "—"}</td><td>{line.contractQuantity ?? "Not recorded"}</td><td>{line.contractRate ?? "Not recorded"}</td><td>{money(line.originalAmountCents, currency)}</td></tr>)}</tbody></table></div>}</section>
      <section className="commercial-panel"><h2>Records and documents</h2><p>{records.length} commercial records · {certificates.length} certificates · {progress.length} effective progress entries · {expenses.length} effective expenditure entries</p>{!entries.length ? <p>No commercial documents have been recorded for this project.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Type</th><th>Reference and links</th><th>Status</th><th>Date</th><th>Recorded amount</th><th>Open</th></tr></thead><tbody>{entries.map((entry) => { const area = ({ quotation: "quotations", variation: "variations", invoice: "invoices", payment: "payments" })[entry.eventType] || "overview"; const href = entry.eventType === "payment certificate" ? `/payment-certificates?projectId=${encodeURIComponent(project.id)}&certificateId=${encodeURIComponent(entry.id)}` : `/commercial?projectId=${encodeURIComponent(project.id)}&area=${area}`; return <tr key={`${entry.eventType}:${entry.id}`}><td>{entry.eventType}</td><td>{entry.number || entry.id}{entry.snapshot?.certificateNumber && <small>Certificate {entry.snapshot.certificateNumber}</small>}{entry.snapshot?.invoiceNumber && <small>Invoice {entry.snapshot.invoiceNumber}</small>}{entry.snapshot?.quotationNumber && <small>Quotation {entry.snapshot.quotationNumber}</small>}</td><td>{entry.status || "recorded"}</td><td>{entry.date || "Date unavailable"}</td><td>{amountLabel(entry.amount, currency)}</td><td><Link href={href}>Open workspace</Link></td></tr>; })}</tbody></table></div>}</section>
    </div>
  </main>;
}
