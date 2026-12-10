"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import useAuth from "../lib/useAuth";
import { restoreProjectRecord } from "../lib/boq/projectPersistence";
import { calculateBoqTotals } from "../lib/boq/calculateBoqTotals";
import { buildCommercialPdf, buildCommercialWorkbook } from "../lib/commercial/buildCommercialDocuments";
import {
  applyVariationToProject,
  loadCommercialRecords,
  saveCommercialRecord,
} from "../lib/commercial/commercialApi.js";
import {
  buildQuotationSnapshot,
  buildVariationSnapshot,
  buildCommercialReportSnapshot,
  COMMERCIAL_LAYOUTS,
  compareQuotationBaseline,
  normalizeCompanyProfile,
  summarizeInvoicePayments,
  summarizeQuotationTotals,
} from "../lib/commercial/commercialModel";
import {
  createCommercialNumber,
  dismissCommercialChange,
  newCommercialChangeId,
  restoreCommercialChange,
  saveCompanyProfile,
  updateCommercialStatus,
} from "../lib/commercial/commercialFirestore";

const PROFILE_FIELDS = [
  ["companyName", "Company name", true], ["registrationNumber", "Company registration details"],
  ["physicalAddress", "Physical address"], ["postalAddress", "Postal address"],
  ["telephone", "Telephone"], ["email", "Email"], ["vatNumber", "VAT registration number"],
  ["bankName", "Bank"], ["bankAccountName", "Account name"], ["bankAccountNumber", "Account number"],
  ["bankBranchCode", "Branch code"], ["bankReference", "Payment reference"],
  ["otherBusinessInformation", "Other business information"],
];

function today() { return new Date().toISOString().slice(0, 10); }
function currency(value, code = "R") {
  return Number.isFinite(Number(value)) ? `${code}${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not available";
}
function statusLabel(record, payments) {
  if (record.kind === "invoice") return record.status === "draft" ? "Draft" : summarizeInvoicePayments(record, payments).status;
  return record.status;
}
function download(blob, filename) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(href);
}
function downloadRecord(record, format, company = {}) {
  const snapshot = { ...record.snapshot, status: record.status, company };
  if (format === "pdf") download(buildCommercialPdf(snapshot), `${record.number}.pdf`);
  else if (record.kind !== "variation") download(new Blob([buildCommercialWorkbook(snapshot)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${record.number}.xlsx`);
}
function canRestoreChange(record) {
  const snapshot = record.snapshot || {};
  return snapshot.type === "changed" && snapshot.afterItemInputs &&
    snapshot.baseline?.some((item) =>
      String(item.sourceItemId) === String(snapshot.sourceItemId) && item.itemInputs
    );
}

async function readWithContext(label, read) {
  try { return await read(); }
  catch (error) {
    const contextualError = new Error(error?.message || "Firestore read failed.", { cause: error });
    contextualError.code = error?.code;
    contextualError.commercialRead = label;
    throw contextualError;
  }
}

export default function CommercialPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [projects, setProjects] = useState([]);
  const [records, setRecords] = useState([]);
  const [paymentCertificates, setPaymentCertificates] = useState([]);
  const [profile, setProfile] = useState({});
  const [profileLogo, setProfileLogo] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [paymentBalanceWarning, setPaymentBalanceWarning] = useState("");
  const [notice, setNotice] = useState("");
  const [area, setArea] = useState("overview");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedBoqIds, setSelectedBoqIds] = useState([]);
  const [lineEdits, setLineEdits] = useState({});
  const [quotationLines, setQuotationLines] = useState([]);
  const [selectedVariationIds, setSelectedVariationIds] = useState([]);
  const [client, setClient] = useState({ name: "", contact: "", email: "", telephone: "", address: "" });
  const [quoteDetails, setQuoteDetails] = useState({ date: today(), validUntil: "", introduction: "", exclusions: "", assumptions: "", terms: "", notes: "" });
  const [activeQuoteId, setActiveQuoteId] = useState("");
  const [variationForm, setVariationForm] = useState({ description: "", unit: "", quantity: "", unitRate: "", reason: "" });
  const [variationSourceItemId, setVariationSourceItemId] = useState("");
  const [invoiceQuoteId, setInvoiceQuoteId] = useState("");
  const [invoiceCertificateId, setInvoiceCertificateId] = useState("");
  const [selectedInvoiceVariations, setSelectedInvoiceVariations] = useState([]);
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [invoiceClient, setInvoiceClient] = useState({ name: "", contact: "", email: "", telephone: "", address: "" });
  const [invoiceLines, setInvoiceLines] = useState([{ sourceItemId: "", description: "", quantity: "1", unit: "", unitRate: "" }]);
  const [invoiceVatRate, setInvoiceVatRate] = useState("15");
  const [invoicePaymentTerms, setInvoicePaymentTerms] = useState("");
  const [quotationLayout, setQuotationLayout] = useState(COMMERCIAL_LAYOUTS[0].id);
  const [invoiceLayout, setInvoiceLayout] = useState(COMMERCIAL_LAYOUTS[0].id);
  const [reportLayout, setReportLayout] = useState(COMMERCIAL_LAYOUTS[0].id);
  const [reportProjectId, setReportProjectId] = useState("");
  const [payment, setPayment] = useState({ invoiceId: "", amount: "", date: today(), reference: "", notes: "" });
  const [recordFilter, setRecordFilter] = useState("all");
  const [recordProjectFilter, setRecordProjectFilter] = useState("all");
  const changeCreationRef = useRef(new Set());
  const paymentAttemptRef = useRef(null);
  const deepLinkRef = useRef("");

  useEffect(() => { if (!authLoading && !user) router.replace("/login"); }, [authLoading, user, router]);

  const userId = user?.uid;
  const loadData = useCallback(async () => {
    if (!userId) {
      await Promise.resolve();
      setLoading(false);
      return;
    }
    try {
      const projectQuery = query(collection(db, "projects"), where("userId", "==", userId), orderBy("timestamp", "desc"), limit(100));
      const [projectSnapshot, loadedRecords, profileSnapshot] = await Promise.all([
        readWithContext("saved projects", () => getDocs(projectQuery)),
        readWithContext("commercial records", () => loadCommercialRecords(user)),
        readWithContext("company profile", () => getDoc(doc(db, "companyProfiles", userId))),
      ]);
      setProjects(projectSnapshot.docs.map((entry) => ({ id: entry.id, ...restoreProjectRecord(entry.data()) })));
      let balances = {};
      try {
        const idToken = await user.getIdToken();
        const balanceResponse = await fetch("/api/commercial/payments", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        const balanceResult = await balanceResponse.json();
        if (!balanceResponse.ok || !balanceResult?.ok) throw new Error("Balance service unavailable.");
        balances = balanceResult.balances || {};
        setPaymentBalanceWarning("");
      } catch {
        setPaymentBalanceWarning("Accurate legacy invoice balances are temporarily unavailable. Payment amounts are still checked against the server before recording.");
      }
      setRecords(loadedRecords.map((record) => {
        const balance = balances[record.id];
        return record.kind === "invoice" && balance
          ? { ...record, paidTotalCents: balance.paidTotalCents }
          : record;
      }));
      if (profileSnapshot.exists()) {
        const saved = profileSnapshot.data();
        const normalized = normalizeCompanyProfile(saved);
        setProfile(normalized);
        setProfileLogo(normalized.logoDataUrl);
      }
      setError("");
    } catch (loadError) {
      setError(loadError?.code === "permission-denied"
        ? `Firestore denied the ${loadError.commercialRead || "commercial data"} read (permission-denied). Confirm the signed-in account and Firebase project match the saved data.`
        : "Commercial records could not be loaded. Check your connection and try again.");
    } finally { setLoading(false); }
  }, [userId, user]);

  useEffect(() => { void Promise.resolve().then(loadData); }, [loadData]);

  useEffect(() => {
    if (!projects.length || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get("projectId") || "";
    const requestedArea = params.get("area") || "overview";
    const key = `${projectId}:${requestedArea}`;
    if (!projectId || deepLinkRef.current === key || !projects.some((entry) => entry.id === projectId)) return;
    deepLinkRef.current = key;
    startTransition(() => {
      setSelectedProjectId(projectId);
      setReportProjectId(projectId);
      if (["overview", "quotations", "variations", "invoices", "payments"].includes(requestedArea)) setArea(requestedArea);
    });
  }, [projects]);

  useEffect(() => {
    let active = true;
    async function loadCertificates() {
      if (!userId || !selectedProjectId) { setPaymentCertificates([]); return; }
      try {
        const snapshot = await getDocs(query(collection(db, "paymentCertificates"), where("ownerId", "==", userId), where("projectId", "==", selectedProjectId), orderBy("sequence", "desc")));
        if (active) setPaymentCertificates(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      } catch { if (active) setPaymentCertificates([]); }
    }
    void loadCertificates();
    return () => { active = false; };
  }, [userId, selectedProjectId]);

  const selectedProject = projects.find((project) => project.id === selectedProjectId) || null;
  const selectedProjectItems = selectedProject?.boq || [];
  const allRecords = useMemo(() => records, [records]);
  const quotations = useMemo(() => allRecords.filter((record) => record.kind === "quotation"), [allRecords]);
  const variations = useMemo(() => allRecords.filter((record) => record.kind === "variation"), [allRecords]);
  const invoices = useMemo(() => allRecords.filter((record) => record.kind === "invoice"), [allRecords]);
  const payments = useMemo(() => allRecords.filter((record) => record.kind === "payment"), [allRecords]);
  const currentVariations = variations.filter((record) => record.projectId === selectedProjectId);

  useEffect(() => {
    if (!userId || !projects.length || !records.length) return;
    const known = new Set(records.filter((record) => record.kind === "change").map((record) => record.snapshot?.key));
    for (const quote of quotations.filter((record) => ["issued", "accepted"].includes(record.status))) {
      const project = projects.find((entry) => entry.id === quote.projectId);
      if (!project) continue;
      for (const change of compareQuotationBaseline(project.boq || [], quote.snapshot)) {
        if (known.has(change.key) || changeCreationRef.current.has(change.key)) continue;
        changeCreationRef.current.add(change.key);
        const recordId = newCommercialChangeId(userId, change.key);
        saveCommercialRecord(user, {
          recordId,
          projectId: quote.projectId,
          kind: "change",
          status: "observed",
          number: recordId,
          snapshot: { ...change, quotationId: quote.id, quotationNumber: quote.number, baseline: quote.snapshot?.boqBaseline || [] },
        })
          .then(loadData)
          .catch(() => setError("A BOQ change was detected but its audit record could not be saved. Refresh and retry."))
          .finally(() => changeCreationRef.current.delete(change.key));
      }
    }
  }, [user, userId, projects, records, quotations, loadData]);

  const mutate = async (operation, successMessage) => {
    setWorking(true); setError(""); setNotice("");
    try { await operation(); if (successMessage) setNotice(successMessage); await loadData(); }
    catch (operationError) { setError(operationError?.message || "The commercial record could not be saved. Please retry."); }
    finally { setWorking(false); }
  };

  const saveProfile = () => mutate(async () => {
    const normalized = normalizeCompanyProfile({ ...profile, logoDataUrl: profileLogo });
    if (!normalized.companyName.trim()) throw new Error("Company name is required.");
    await saveCompanyProfile(db, userId, normalized);
    setProfile(normalized);
  }, "Company profile saved.");

  const selectLogo = (file) => {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 220 * 1024) {
      setError("Choose a PNG or JPEG company logo under 220 KB."); return;
    }
    const reader = new FileReader();
    reader.onload = () => { setProfileLogo(String(reader.result || "")); setError(""); };
    reader.onerror = () => setError("The company logo could not be read.");
    reader.readAsDataURL(file);
  };

  const saveQuotation = () => mutate(async () => {
    if (!profile.companyName?.trim()) throw new Error("Save your company name in Company profile before preparing a quotation.");
    const number = createCommercialNumber("QT");
    const snapshot = buildQuotationSnapshot({
      project: { ...selectedProject, currentBoqVersion: selectedProject.boqWorkflow?.currentVersion?.number || null },
      items: selectedProjectItems,
      selectedItemIds: selectedBoqIds,
      lineEdits,
      manualLines: quotationLines,
      selectedVariations: variations.filter((record) => selectedVariationIds.includes(record.id)),
      client,
      details: quoteDetails,
      company: { ...profile, logoDataUrl: profileLogo },
      quotationNumber: number,
      layoutId: quotationLayout,
    });
    const result = await saveCommercialRecord(user, { projectId: selectedProject?.id || "", kind: "quotation", status: "draft", snapshot, number });
    setActiveQuoteId(result.recordId);
    setNotice(`Draft ${number} saved. Review the preview and issue it when ready.`);
  });

  const saveVariation = () => mutate(async () => {
    const number = createCommercialNumber("VO");
    const sourceItem = selectedProjectItems.find((item) => item.id === variationSourceItemId);
    const snapshot = buildVariationSnapshot({ project: selectedProject || {}, item: sourceItem, sourceItemId: variationSourceItemId, description: variationForm.description, quantity: variationForm.quantity, unit: variationForm.unit, unitRate: variationForm.unitRate, reason: variationForm.reason, number });
    await saveCommercialRecord(user, { projectId: selectedProject?.id || "", kind: "variation", status: "draft", snapshot, number });
    setVariationForm({ description: "", unit: "", quantity: "", unitRate: "", reason: "" });
  }, "Variation order saved as a draft. It has not been approved.");

  const saveInvoice = () => mutate(async () => {
    const quote = quotations.find((record) => record.id === invoiceQuoteId) || null;
    if (!profile.companyName?.trim()) throw new Error("Save your company name in Company profile before preparing an invoice.");
    const number = createCommercialNumber("INV");
    const idToken = await user.getIdToken();
    const response = await fetch("/api/commercial/invoices", {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: selectedProjectId || quote?.projectId || "",
        quotationId: quote?.id || "",
        certificateId: invoiceCertificateId || "",
        variationIds: selectedInvoiceVariations,
        invoiceNumber: number,
        invoiceDate,
        dueDate,
        client: invoiceClient,
        company: { ...profile, logoDataUrl: profileLogo },
        lines: invoiceLines,
        vatRatePercent: Number(invoiceVatRate),
        paymentTerms: invoicePaymentTerms,
        layoutId: invoiceLayout,
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.message || "The invoice could not be created. Refresh and retry.");
  }, "Invoice snapshot saved.");

  const savePayment = () => mutate(async () => {
    const invoice = invoices.find((record) => record.id === payment.invoiceId);
    if (!invoice) throw new Error("Choose an invoice.");
    const amount = Number(payment.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a payment greater than zero.");
    const fingerprint = JSON.stringify({
      userId,
      invoiceId: invoice.id,
      projectId: invoice.projectId,
      amount,
      date: payment.date,
      reference: payment.reference.trim(),
      notes: payment.notes.trim(),
    });
    if (paymentAttemptRef.current?.fingerprint !== fingerprint) {
      let savedAttempt = null;
      try { savedAttempt = JSON.parse(sessionStorage.getItem(`thapello.payment-attempt.${userId}`) || "null"); } catch {}
      paymentAttemptRef.current = savedAttempt?.idempotencyKey && savedAttempt?.paymentNumber
        ? { ...savedAttempt, fingerprint }
        : { fingerprint, idempotencyKey: crypto.randomUUID(), paymentNumber: createCommercialNumber("PAY") };
    }
    const storeAttempt = () => {
      try {
        const { idempotencyKey, paymentNumber } = paymentAttemptRef.current;
        sessionStorage.setItem(`thapello.payment-attempt.${userId}`, JSON.stringify({ idempotencyKey, paymentNumber }));
      } catch {}
    };
    const newAttempt = () => ({ fingerprint, idempotencyKey: crypto.randomUUID(), paymentNumber: createCommercialNumber("PAY") });
    storeAttempt();
    const idToken = await user.getIdToken();
    const sendPayment = async () => {
      const { idempotencyKey, paymentNumber } = paymentAttemptRef.current;
      const response = await fetch("/api/commercial/payments", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          projectId: invoice.projectId,
          invoiceId: invoice.id,
          paymentNumber,
          amount,
          date: payment.date,
          reference: payment.reference.trim(),
          notes: payment.notes.trim(),
        }),
      });
      return { response, result: await response.json().catch(() => null) };
    };
    let { response, result } = await sendPayment();
    if (response.status === 409 && result?.code === "idempotency-conflict") {
      paymentAttemptRef.current = newAttempt();
      storeAttempt();
      ({ response, result } = await sendPayment());
    }
    if (!response.ok) throw new Error(result?.message || "The payment could not be recorded. Refresh and retry.");
    paymentAttemptRef.current = null;
    try { sessionStorage.removeItem(`thapello.payment-attempt.${userId}`); } catch {}
    setPayment({ invoiceId: "", amount: "", date: today(), reference: "", notes: "" });
  }, "Payment recorded.");

  const markStatus = (record, status) => {
    if (!["accepted", "rejected", "approved"].includes(status)) {
      return mutate(() => updateCommercialStatus(db, userId, record, status), `${record.number} marked ${status}.`);
    }
    const note = window.prompt(status === "approved"
      ? "Record the internal approval reference for applying this accepted variation to the contract value."
      : "Record the client reference or supporting note for the decision you received (optional). Thapello records your entry but does not independently verify the client's identity or signature.", "");
    if (note === null) return;
    return mutate(async () => {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/commercial/decisions", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ recordId: record.id, decision: status, note }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) throw new Error(result?.message || "The client decision could not be recorded.");
    }, status === "approved" ? `${record.number}: approved for contract value under your account.` : `${record.number}: client ${status} recorded under your account.`);
  };
  const dismissChange = (record) => mutate(() => dismissCommercialChange(db, userId, record), "Change notice dismissed. The audit record remains.");
  const applyVariation = (record) => mutate(async () => {
    const result = await applyVariationToProject(user, record.id);
    setNotice(result.alreadyApplied
      ? `${record.number} is already linked to BOQ item ${result.boqItemId}.`
      : `${record.number} was added to the project BOQ as item ${result.boqItemId}. It has not been claimed or certified.`);
  });
  const restoreChange = (record) => {
    if (!window.confirm(`Restore the original values for “${record.snapshot?.description || "this BOQ line"}”? Other BOQ rows will remain unchanged.`)) return;
    return mutate(() => restoreCommercialChange(db, userId, record), "Original values restored for this BOQ line.");
  };

  const invoiceBalances = invoices.map((invoice) => ({ invoice, ...summarizeInvoicePayments(invoice, payments) }));
  const quotationTotals = summarizeQuotationTotals(allRecords);
  const downloadReport = (format) => {
    const snapshot = buildCommercialReportSnapshot({ records: allRecords, projects, payments, company: { ...profile, logoDataUrl: profileLogo }, layoutId: reportLayout, projectId: reportProjectId });
    if (format === "pdf") download(buildCommercialPdf(snapshot), "commercial-report.pdf");
    else download(new Blob([buildCommercialWorkbook(snapshot)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "commercial-report.xlsx");
  };
  const saveReport = () => mutate(async () => {
    const number = createCommercialNumber("CR");
    const snapshot = buildCommercialReportSnapshot({ records: allRecords, projects, payments, company: { ...profile, logoDataUrl: profileLogo }, layoutId: reportLayout, projectId: reportProjectId, reportNumber: number });
    await saveCommercialRecord(user, { projectId: reportProjectId, kind: "report", status: "saved", snapshot, number });
  }, "Commercial report saved to your register. Export it from the record table.");
  const totals = allRecords.reduce((result, record) => {
    const project = record.projectId || "Unassigned";
    result.byProject[project] ||= { quoted: 0, draftQuoted: 0, invoiced: 0, received: 0, outstanding: 0 };
    const group = result.byProject[project];
    if (record.kind === "invoice" && record.status === "issued") {
      const balance = summarizeInvoicePayments(record, payments);
      group.invoiced += balance.invoiceAmount; group.received += balance.paymentsReceived; group.outstanding += balance.outstanding;
      result.invoiced += balance.invoiceAmount; result.received += balance.paymentsReceived; result.outstanding += balance.outstanding;
    }
    return result;
  }, { quoted: quotationTotals.quoted, draftQuoted: quotationTotals.draft, invoiced: 0, received: 0, outstanding: 0, byProject: quotationTotals.byProject });

  const recordRows = allRecords.filter((record) =>
    (recordFilter === "all" || record.kind === recordFilter) &&
    (recordProjectFilter === "all" || (recordProjectFilter === "unassigned" ? !record.projectId : record.projectId === recordProjectFilter))
  );
  const preview = activeQuoteId && quotations.find((record) => record.id === activeQuoteId);

  if (authLoading || loading) return <main className="commercial-page"><p role="status">Loading your commercial workspace…</p></main>;
  if (!user) return <main className="commercial-page"><p>Redirecting to sign in…</p></main>;

  return <main className="commercial-page">
    <header className="commercial-header">
      <div><Link href="/" className="commercial-back">← Project workspace</Link><span className="section-kicker">Thapello / Commercial</span><h1>Commercial workspace</h1><p>Prepare client documents, record decisions and track money using your saved project and BOQ records.</p></div>
      <div className="commercial-header__actions"><Link href="/cost-reporting" className="app-header__commercial-link">Cost Reporting</Link><Link href="/payment-certificates" className="app-header__commercial-link">Payment Certificates</Link><button className="button-secondary" type="button" onClick={loadData}>Refresh records</button><button className="button-secondary" type="button" onClick={() => import("../lib/auth").then(({ logoutUser }) => logoutUser())}>Log out</button></div>
    </header>
    {error && <p className="commercial-message commercial-message--error" role="alert">{error}</p>}
    {notice && <p className="commercial-message" role="status">{notice}</p>}
    <nav className="commercial-tabs" aria-label="Commercial sections">{[["overview", "Overview"], ["quotations", "Quotations"], ["variations", "Variations"], ["invoices", "Invoices"], ["payments", "Payments"], ["company", "Company profile"]].map(([key, label]) => <button type="button" key={key} aria-pressed={area === key} onClick={() => setArea(key)}>{label}</button>)}</nav>

    {area === "company" && <section className="commercial-panel">
      <h2>Company profile and document settings</h2>
      <p>Saved company details populate new quotations and invoices. A compact logo is stored in your private Firestore profile.</p>
      <div className="commercial-form-grid">{PROFILE_FIELDS.map(([key, label, required]) => <label key={key}>{label}{required && " *"}{key.includes("Address") || key === "otherBusinessInformation" ? <textarea value={profile[key] || ""} onChange={(event) => setProfile((value) => ({ ...value, [key]: event.target.value }))} /> : <input required={required} value={profile[key] || ""} onChange={(event) => setProfile((value) => ({ ...value, [key]: event.target.value }))} />}</label>)}</div>
      <label className="commercial-file">Company logo (PNG/JPEG, max 220 KB)<input type="file" accept="image/png,image/jpeg" onChange={(event) => selectLogo(event.target.files?.[0])} /></label>
      {profileLogo && <div className="commercial-logo-preview"><Image src={profileLogo} alt="Company logo preview" width={160} height={80} unoptimized /><button type="button" className="button-quiet" onClick={() => setProfileLogo("")}>Remove logo</button></div>}
      <button type="button" className="button-primary" disabled={working} onClick={saveProfile}>{working ? "Saving…" : "Save company profile"}</button>
    </section>}

    {area === "overview" && <>
      {paymentBalanceWarning && <p className="commercial-message" role="status">{paymentBalanceWarning}</p>}
      <section className="commercial-metrics" aria-label="Commercial overview totals">{[["Total quoted", totals.quoted], ["Total invoiced", totals.invoiced], ["Payments received", totals.received], ["Outstanding", totals.outstanding]].map(([label, value]) => <article key={label}><span>{label}</span><strong>{currency(value)}</strong></article>)}</section>
      <section className="commercial-panel"><h2>Commercial report</h2><p>Save a dated register for one project or all your records, then export its saved snapshot.</p><label>Project (optional)<select value={reportProjectId} onChange={(event) => setReportProjectId(event.target.value)}><option value="">All projects</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label><label>Document layout<select value={reportLayout} onChange={(event) => setReportLayout(event.target.value)}>{COMMERCIAL_LAYOUTS.map((layout) => <option value={layout.id} key={layout.id}>{layout.name}</option>)}</select></label><div className="commercial-header__actions"><button type="button" className="button-primary" disabled={working} onClick={saveReport}>Save report</button><button type="button" className="button-secondary" onClick={() => downloadReport("pdf")}>Export current PDF</button><button type="button" className="button-secondary" onClick={() => downloadReport("xlsx")}>Export current Excel</button></div></section>
      <section className="commercial-panel"><h2>Project commercial overview</h2>{projects.length === 0 ? <p>Save a BOQ project to begin a commercial record.</p> : <div className="commercial-table-wrap"><table><thead><tr><th>Project</th><th>Total quoted</th><th>Total invoiced</th><th>Payments received</th><th>Outstanding</th></tr></thead><tbody>{projects.map((project) => { const row = totals.byProject[project.id] || {}; return <tr key={project.id}><th>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</th><td>{currency(row.quoted || 0, project.currency || "R")}</td><td>{currency(row.invoiced || 0, project.currency || "R")}</td><td>{currency(row.received || 0, project.currency || "R")}</td><td>{currency(row.outstanding || 0, project.currency || "R")}</td></tr>; })}</tbody></table></div>}</section>
    </>}

    {area === "quotations" && <div className="commercial-columns">
      <section className="commercial-panel"><h2>Prepare a client quotation</h2>
        <label>Originating saved project<select value={selectedProjectId} onChange={(event) => { const id = event.target.value; const project = projects.find((entry) => entry.id === id); setSelectedProjectId(id); setVariationSourceItemId(""); setInvoiceCertificateId(""); setSelectedBoqIds((project?.boq || []).map((item) => item.id).filter((itemId) => typeof itemId === "string")); setSelectedVariationIds([]); }}><option value="">Choose a project</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label>
        {selectedProject?.boq?.some((item) => !item.id) && <p role="status">Some BOQ lines have no permanent identifiers. Save the project in the QS workspace before linking those lines to commercial records.</p>}
        {!selectedProject && <p>No project is linked. Add quotation lines manually below, or select a saved project to use its BOQ.</p>}
        {selectedProject && <>
          <h3>Select BOQ lines or section</h3>
          <div className="commercial-line-select">{selectedProjectItems.map((item, index) => { const id = item.id; const pricing = calculateBoqTotals([item]).items[0]; const checked = Boolean(id) && selectedBoqIds.includes(id); return <div className="commercial-line-select__row" key={id || `legacy-${index}`}>
            <label className="commercial-check"><input type="checkbox" disabled={!id} checked={checked} onChange={(event) => setSelectedBoqIds((current) => event.target.checked ? [...new Set([...current, id])] : current.filter((entry) => entry !== id))} />{item.section || "Unassigned"}: {item.name || `Item ${index + 1}`}{!id && " (save project to link)"}</label>
            {checked && <div className="commercial-line-edit"><input aria-label={`Quotation quantity for ${item.name}`} type="number" min="0" step="any" placeholder={`Qty ${item.qty ?? ""}`} value={lineEdits[id]?.quantity ?? item.qty ?? ""} onChange={(event) => setLineEdits((current) => ({ ...current, [id]: { ...current[id], quantity: event.target.value } }))} /><span>{item.unit}</span><input aria-label={`Quotation unit rate for ${item.name}`} type="number" min="0" step="any" placeholder={`Rate ${pricing.rate ?? ""}`} value={lineEdits[id]?.unitRate ?? pricing.rate ?? ""} onChange={(event) => setLineEdits((current) => ({ ...current, [id]: { ...current[id], unitRate: event.target.value } }))} /></div>}
          </div>; })}</div>
          {currentVariations.length > 0 && <fieldset><legend>Choose variation orders to include</legend><p>Selection includes a variation in this quotation draft; it does not record client acceptance.</p>{currentVariations.map((record) => <label className="commercial-check" key={record.id}><input type="checkbox" disabled={record.status === "rejected"} checked={selectedVariationIds.includes(record.id)} onChange={(event) => setSelectedVariationIds((current) => event.target.checked ? [...current, record.id] : current.filter((id) => id !== record.id))} />{record.number} · {record.snapshot?.lines?.[0]?.description} · Status: {record.status}</label>)}</fieldset>}
        </>}
        <h3>Additional quotation lines</h3>{quotationLines.map((line, index) => <div className="commercial-line-edit commercial-invoice-line" key={index}><input aria-label={`Quotation description ${index + 1}`} placeholder="Description" value={line.description} onChange={(event) => setQuotationLines((current) => current.map((entry, row) => row === index ? { ...entry, description: event.target.value } : entry))} /><input aria-label={`Quotation quantity ${index + 1}`} type="number" min="0" step="any" placeholder="Qty" value={line.quantity} onChange={(event) => setQuotationLines((current) => current.map((entry, row) => row === index ? { ...entry, quantity: event.target.value } : entry))} /><input aria-label={`Quotation unit ${index + 1}`} placeholder="Unit" value={line.unit} onChange={(event) => setQuotationLines((current) => current.map((entry, row) => row === index ? { ...entry, unit: event.target.value } : entry))} /><input aria-label={`Quotation rate ${index + 1}`} type="number" min="0" step="any" placeholder="Unit rate" value={line.unitRate} onChange={(event) => setQuotationLines((current) => current.map((entry, row) => row === index ? { ...entry, unitRate: event.target.value } : entry))} /><button type="button" className="button-quiet" onClick={() => setQuotationLines((current) => current.filter((_, row) => row !== index))}>Remove line</button></div>)}<button type="button" className="button-secondary" onClick={() => setQuotationLines((current) => [...current, { description: "", quantity: "1", unit: "", unitRate: "" }])}>Add quotation line</button>
        <h3>Client and quotation details</h3>
        <label>Document layout<select value={quotationLayout} onChange={(event) => setQuotationLayout(event.target.value)}>{COMMERCIAL_LAYOUTS.map((layout) => <option value={layout.id} key={layout.id}>{layout.name}</option>)}</select></label>
        <div className="commercial-form-grid">{[["name", "Client name"], ["contact", "Contact person"], ["email", "Email"], ["telephone", "Telephone"], ["address", "Client address"]].map(([key, label]) => <label key={key}>{label}{key === "address" ? <textarea value={client[key]} onChange={(event) => setClient((value) => ({ ...value, [key]: event.target.value }))} /> : <input value={client[key]} onChange={(event) => setClient((value) => ({ ...value, [key]: event.target.value }))} />}</label>)}</div>
        <div className="commercial-form-grid"><label>Quotation date<input type="date" value={quoteDetails.date} onChange={(event) => setQuoteDetails((v) => ({ ...v, date: event.target.value }))} /></label><label>Valid until<input type="date" value={quoteDetails.validUntil} onChange={(event) => setQuoteDetails((v) => ({ ...v, validUntil: event.target.value }))} /></label></div>
        {[["introduction", "Introduction / scope"], ["exclusions", "Exclusions"], ["assumptions", "Assumptions"], ["terms", "Terms and conditions"], ["notes", "Quotation notes"]].map(([key, label]) => <label key={key}>{label}<textarea value={quoteDetails[key]} onChange={(event) => setQuoteDetails((v) => ({ ...v, [key]: event.target.value }))} /></label>)}
        <p>Company profile: {profile.companyName || "Not yet configured"}. <button type="button" className="button-quiet" onClick={() => setArea("company")}>Manage profile</button></p>
        <button className="button-primary" type="button" disabled={working} onClick={saveQuotation}>{working ? "Saving…" : "Save draft and preview"}</button>
      </section>
      <section className="commercial-panel"><h2>Quotation register</h2>
        {preview && <DocumentPreview record={preview} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} onStatus={markStatus} working={working} />}
        <RecordTable records={quotations} projects={projects} payments={payments} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} onStatus={markStatus} working={working} />
      </section>
    </div>}

    {area === "variations" && <div className="commercial-columns">
      <section className="commercial-panel"><h2>Record a variation order</h2><p>A variation is separate scope. Creating it does not approve it or alter the original BOQ line.</p><label>Project (optional)<select value={selectedProjectId} onChange={(event) => { setSelectedProjectId(event.target.value); setVariationSourceItemId(""); setInvoiceCertificateId(""); }}><option value="">No project link</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.projectName}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label>
        {selectedProject && <label>Related BOQ item (optional)<select value={variationSourceItemId} onChange={(event) => { setVariationSourceItemId(event.target.value); const item = selectedProjectItems.find((entry) => entry.id === event.target.value); if (item) setVariationForm((v) => ({ ...v, description: `Additional ${item.name || "work"}`, unit: item.unit || "", unitRate: Number.isFinite(item.rate) ? String(item.rate) : "" })); }}><option value="">No direct item link</option>{selectedProjectItems.filter((item) => item.id).map((item, index) => <option key={item.id} value={item.id}>{item.name || `Item ${index + 1}`} · {item.unit || "unit not set"}</option>)}</select></label>}
        {[["description", "Description"], ["unit", "Unit"], ["quantity", "Quantity"], ["unitRate", "Client-facing unit rate"], ["reason", "Reason / instruction reference"]].map(([key, label]) => <label key={key}>{label}<input value={variationForm[key]} type={["quantity", "unitRate"].includes(key) ? "number" : "text"} min="0" step="any" onChange={(event) => setVariationForm((v) => ({ ...v, [key]: event.target.value }))} /></label>)}
        <button className="button-primary" type="button" disabled={working} onClick={saveVariation}>Save variation as draft</button>
      </section>
      <section className="commercial-panel"><h2>Variation register</h2><RecordTable records={variations} projects={projects} payments={payments} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} onStatus={markStatus} onApplyVariation={applyVariation} working={working} /></section>
    </div>}

    {area === "invoices" && <div className="commercial-columns">
      <section className="commercial-panel"><h2>Prepare an invoice</h2><p>Enter the commercial details and line items. A certificate link records traceability only; it does not copy the certificate total or imply that the invoice equals the certified value.</p>
        <label>Related project (optional)<select value={selectedProjectId} onChange={(event) => { setSelectedProjectId(event.target.value); setInvoiceCertificateId(""); setInvoiceLines((current) => current.map((line) => ({ ...line, sourceItemId: "" }))); }}><option value="">No project link</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label>
        <label>Related quotation (optional)<select value={invoiceQuoteId} onChange={(event) => { const id = event.target.value; const quote = quotations.find((record) => record.id === id); setInvoiceQuoteId(id); if (quote?.projectId) { setSelectedProjectId(quote.projectId); setInvoiceCertificateId(""); } if (quote?.snapshot?.client) setInvoiceClient({ name: quote.snapshot.client.name || "", contact: quote.snapshot.client.contact || "", email: quote.snapshot.client.email || "", telephone: quote.snapshot.client.telephone || "", address: quote.snapshot.client.address || "" }); }}><option value="">No quotation link</option>{quotations.map((quote) => <option key={quote.id} value={quote.id}>{quote.number} · {quote.status} · {quote.snapshot?.client?.name}</option>)}</select></label>
        <label>Related certified Payment Certificate (optional)<select value={invoiceCertificateId} onChange={(event) => setInvoiceCertificateId(event.target.value)}><option value="">No certificate link</option>{paymentCertificates.filter((certificate) => certificate.status === "certified").map((certificate) => <option key={certificate.id} value={certificate.id}>{certificate.number} · {certificate.valuationDate} · {certificate.status}</option>)}</select></label>
        <fieldset><legend>Client details</legend><div className="commercial-form-grid">{[["name", "Client name"], ["contact", "Contact person"], ["email", "Email"], ["telephone", "Telephone"], ["address", "Client address"]].map(([key, label]) => <label key={key}>{label}{key === "address" ? <textarea value={invoiceClient[key]} onChange={(event) => setInvoiceClient((value) => ({ ...value, [key]: event.target.value }))} /> : <input value={invoiceClient[key]} onChange={(event) => setInvoiceClient((value) => ({ ...value, [key]: event.target.value }))} />}</label>)}</div></fieldset>
        <h3>Invoice lines</h3>{invoiceLines.map((line, index) => <div className="commercial-line-edit commercial-invoice-line" key={index}>{selectedProjectItems.length > 0 && <select aria-label={`Link invoice line ${index + 1} to BOQ item`} value={line.sourceItemId || ""} onChange={(event) => { const sourceItemId = event.target.value; const itemIndex = selectedProjectItems.findIndex((item, itemRow) => item.id === sourceItemId); const item = selectedProjectItems[itemIndex]; setInvoiceLines((current) => current.map((entry, row) => row === index ? { ...entry, sourceItemId, ...(item ? { description: item.name || entry.description, unit: item.unit || entry.unit, unitRate: String(item.rate ?? item.manualRate ?? entry.unitRate) } : {}) } : entry)); }}><option value="">No BOQ link</option>{selectedProjectItems.filter((item) => item.id).map((item, itemRow) => <option key={item.id} value={item.id}>{item.name || `BOQ item ${itemRow + 1}`}</option>)}</select>}<input aria-label={`Invoice description ${index + 1}`} placeholder="Description" value={line.description} onChange={(event) => setInvoiceLines((current) => current.map((entry, row) => row === index ? { ...entry, description: event.target.value } : entry))} /><input aria-label={`Invoice quantity ${index + 1}`} type="number" min="0" step="any" placeholder="Qty" value={line.quantity} onChange={(event) => setInvoiceLines((current) => current.map((entry, row) => row === index ? { ...entry, quantity: event.target.value } : entry))} /><input aria-label={`Invoice unit ${index + 1}`} placeholder="Unit" value={line.unit} onChange={(event) => setInvoiceLines((current) => current.map((entry, row) => row === index ? { ...entry, unit: event.target.value } : entry))} /><input aria-label={`Invoice rate ${index + 1}`} type="number" min="0" step="any" placeholder="Unit rate" value={line.unitRate} onChange={(event) => setInvoiceLines((current) => current.map((entry, row) => row === index ? { ...entry, unitRate: event.target.value } : entry))} /><button type="button" className="button-quiet" disabled={invoiceLines.length < 2} onClick={() => setInvoiceLines((current) => current.filter((_, row) => row !== index))}>Remove line</button></div>)}
        <button type="button" className="button-secondary" onClick={() => setInvoiceLines((current) => [...current, { sourceItemId: "", description: "", quantity: "1", unit: "", unitRate: "" }])}>Add line</button>
        <label>VAT rate (%)<input type="number" min="0" max="100" step="any" value={invoiceVatRate} onChange={(event) => setInvoiceVatRate(event.target.value)} /></label><label>Payment terms<textarea value={invoicePaymentTerms} onChange={(event) => setInvoicePaymentTerms(event.target.value)} /></label>
        <fieldset><legend>Related variations (optional)</legend>{variations.filter((record) => !selectedProjectId || record.projectId === selectedProjectId).map((record) => <label className="commercial-check" key={record.id}><input type="checkbox" checked={selectedInvoiceVariations.includes(record.id)} onChange={(event) => setSelectedInvoiceVariations((current) => event.target.checked ? [...current, record.id] : current.filter((id) => id !== record.id))} />{record.number} · {record.status}</label>)}</fieldset>
        <label>Document layout<select value={invoiceLayout} onChange={(event) => setInvoiceLayout(event.target.value)}>{COMMERCIAL_LAYOUTS.map((layout) => <option value={layout.id} key={layout.id}>{layout.name}</option>)}</select></label>
        <label>Invoice date<input type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} /></label><label>Payment due date<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
        <button type="button" className="button-primary" disabled={working} onClick={saveInvoice}>Save invoice</button>
      </section>
      <section className="commercial-panel"><h2>Invoice register</h2><RecordTable records={invoices} projects={projects} payments={payments} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} working={working} /></section>
    </div>}

    {area === "payments" && <div className="commercial-columns">
      <section className="commercial-panel"><h2>Record payment received</h2><p>Payments are recorded separately from invoiced amounts. Partial payments are supported.</p>{paymentBalanceWarning && <p className="commercial-message" role="status">{paymentBalanceWarning}</p>}
        <label>Invoice<select value={payment.invoiceId} onChange={(event) => setPayment((v) => ({ ...v, invoiceId: event.target.value }))}><option value="">Choose invoice</option>{invoiceBalances.filter(({ invoice, outstanding }) => invoice.status === "issued" && outstanding > 0).map(({ invoice, outstanding }) => <option key={invoice.id} value={invoice.id}>{invoice.number} · {invoice.snapshot?.client?.name} · outstanding {currency(outstanding)}</option>)}</select></label>
        <label>Amount received<input type="number" min="0.01" step="0.01" value={payment.amount} onChange={(event) => setPayment((v) => ({ ...v, amount: event.target.value }))} /></label><label>Payment date<input type="date" value={payment.date} onChange={(event) => setPayment((v) => ({ ...v, date: event.target.value }))} /></label><label>Payment reference<input value={payment.reference} onChange={(event) => setPayment((v) => ({ ...v, reference: event.target.value }))} /></label><label>Notes<textarea value={payment.notes} onChange={(event) => setPayment((v) => ({ ...v, notes: event.target.value }))} /></label>
        <button type="button" className="button-primary" disabled={working || !payment.invoiceId} onClick={savePayment}>Record payment</button>
      </section>
      <section className="commercial-panel"><h2>Payment register</h2><RecordTable records={payments} projects={projects} payments={[]} working={working} /></section>
    </div>}

    {area === "overview" && <section className="commercial-panel"><h2>Recent commercial records</h2><RecordTable records={allRecords} projects={projects} payments={payments} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} onStatus={markStatus} working={working} /></section>}
    {area !== "company" && <section className="commercial-panel"><h2>BOQ change notices and history</h2><p>Notices compare the current saved BOQ with issued quotation baselines. Restoring a changed line clears the difference; dismissing a notice keeps the difference and its history.</p><ChangeNotices records={records.filter((record) => record.kind === "change")} projects={projects} onDismiss={dismissChange} onRestore={restoreChange} working={working} /></section>}
    {area === "overview" &&     <section className="commercial-panel"><h2>All commercial records</h2><label>Filter records<select value={recordFilter} onChange={(event) => setRecordFilter(event.target.value)}><option value="all">All records</option>{["quotation", "variation", "invoice", "payment", "report"].map((kind) => <option value={kind} key={kind}>{kind}</option>)}</select></label><label>Project association<select value={recordProjectFilter} onChange={(event) => setRecordProjectFilter(event.target.value)}><option value="all">All projects</option><option value="unassigned">Standalone records</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label><RecordTable records={recordRows} projects={projects} payments={payments} onDownload={(record, format) => downloadRecord(record, format, { ...profile, logoDataUrl: profileLogo })} onStatus={markStatus} onApplyVariation={applyVariation} working={working} /></section>}
  </main>;
}

function DocumentPreview({ record, onDownload, onStatus, working }) {
  const snapshot = record.snapshot;
  return <article className="commercial-document-preview">
    <div className="commercial-document-preview__brand">{snapshot.company?.logoDataUrl && <Image src={snapshot.company.logoDataUrl} alt="" width={80} height={44} unoptimized />}<div><strong>{snapshot.company?.companyName || "Company profile not configured"}</strong><span>{record.number} · {record.status}</span></div></div>
    <h3>Client document preview</h3><p>{snapshot.client?.name} · {snapshot.project?.projectName}</p>
    <div className="commercial-table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th></tr></thead><tbody>{snapshot.lines.map((line, index) => <tr key={`${line.sourceItemId || line.variationId || index}-${index}`}><td>{line.description}{line.variationNumber ? ` (${line.variationNumber})` : ""}</td><td>{line.quantity}</td><td>{line.unit}</td><td>{currency(line.unitRate, snapshot.project?.currency)}</td><td>{currency(line.lineAmount, snapshot.project?.currency)}</td></tr>)}</tbody></table></div>
    <p>Subtotal {currency(snapshot.finance?.subtotal, snapshot.project?.currency)} · VAT {currency(snapshot.finance?.vatAmount, snapshot.project?.currency)} · Total {currency(snapshot.finance?.total, snapshot.project?.currency)}</p>
    {record.kind === "quotation" && record.status === "draft" && <button type="button" disabled={working} onClick={() => onStatus(record, "issued")}>Issue this quotation snapshot</button>}
    {record.kind === "quotation" && record.status === "issued" && <><p>Record the decision communicated by the client. Thapello records your entry and does not verify client identity or signature.</p><button type="button" disabled={working} onClick={() => onStatus(record, "accepted")}>Record client acceptance</button><button type="button" disabled={working} onClick={() => onStatus(record, "rejected")}>Record client rejection</button></>}
    {record.kind === "quotation" && record.status === "accepted" && <><button type="button" onClick={() => onDownload(record, "pdf")}>Download PDF</button><button type="button" onClick={() => onDownload(record, "excel")}>Download Excel</button></>}
  </article>;
}

function RecordTable({ records, projects, payments, onDownload, onStatus, onApplyVariation, working }) {
  if (!records.length) return <p>No records yet.</p>;
  return <div className="commercial-table-wrap"><table><thead><tr><th>Number</th><th>Type</th><th>Client / description</th><th>Project</th><th>Date / Status</th><th>Amount</th><th>Actions</th></tr></thead><tbody>{records.map((record) => {
    const project = projects.find((entry) => entry.id === record.projectId);
    const snapshot = record.snapshot || {};
    const amount = record.kind === "report" ? null : record.kind === "payment" ? snapshot.amount : snapshot.finance?.total ?? snapshot.finance?.subtotal;
    const actions = [];
    if (record.kind === "quotation" && record.status === "draft") actions.push(["Issue", () => onStatus?.(record, "issued")]);
    if (record.kind === "invoice" && record.status === "draft") actions.push(["Issue invoice", () => onStatus?.(record, "issued")]);
    if (record.kind === "quotation" && record.status === "issued") { actions.push(["Record client acceptance", () => onStatus?.(record, "accepted")]); actions.push(["Record client rejection", () => onStatus?.(record, "rejected")]); }
    if (record.kind === "variation" && record.status === "draft") actions.push(["Submit", () => onStatus?.(record, "submitted")]);
    if (record.kind === "variation" && record.status === "submitted") { actions.push(["Record client acceptance", () => onStatus?.(record, "accepted")]); actions.push(["Record client rejection", () => onStatus?.(record, "rejected")]); }
    if (record.kind === "variation" && record.status === "accepted") actions.push(["Approve for contract value", () => onStatus?.(record, "approved")]);
    if (record.kind === "variation" && record.status === "approved" && !snapshot.appliedBoqItemId) actions.push(["Add to project BOQ", () => onApplyVariation?.(record)]);
    if (["quotation", "invoice", "report", "variation"].includes(record.kind)) actions.push(["PDF", () => onDownload?.(record, "pdf")]);
    if (["quotation", "invoice", "report"].includes(record.kind)) actions.push(["Excel", () => onDownload?.(record, "excel")]);
    return <tr key={record.id}><td>{record.number}</td><td>{record.kind}</td><td>{snapshot.client?.name || snapshot.lines?.[0]?.description || snapshot.invoiceNumber || "—"}</td><td>{project?.projectName || snapshot.project?.projectName || "—"}</td><td>{statusLabel(record, payments)}{snapshot.appliedBoqItemId ? ` · added as ${snapshot.appliedBoqItemId}` : ""}{snapshot.invoiceDate ? ` · ${snapshot.invoiceDate}` : snapshot.details?.date ? ` · ${snapshot.details.date}` : ""}</td><td>{record.kind === "report" ? "—" : currency(amount, project?.currency || snapshot.project?.currency || "R")}</td><td>{actions.map(([label, callback]) => <button type="button" className="button-quiet" key={label} disabled={working || !callback} onClick={callback}>{label}</button>)}</td></tr>;
  })}</tbody></table></div>;
}

function ChangeNotices({ records, projects, onDismiss, onRestore, working }) {
  const active = records.filter((record) => {
    const current = projects.find((project) => project.id === record.projectId);
    if (!current) return false;
    return compareQuotationBaseline(current.boq || [], {
      quotationNumber: record.snapshot?.quotationNumber,
      boqBaseline: record.snapshot?.baseline,
    }).some((change) => change.key === record.snapshot?.key);
  });
  if (!active.length) return <p>No active changes against issued quotation baselines.</p>;
  const notices = active.filter((record) => !record.dismissedAt);
  const history = active.filter((record) => record.dismissedAt);
  return <>
    {notices.length > 0 && <ul className="commercial-change-list">{notices.map((record) => <li key={record.id}><span>{record.snapshot.message}{record.snapshot.type === "changed" && !canRestoreChange(record) ? " Original item inputs were not captured for this historical notice; restore this row manually." : ""}</span><div><button type="button" disabled={working || !canRestoreChange(record)} onClick={() => onRestore(record)}>Restore original line values</button><button type="button" disabled={working} onClick={() => onDismiss(record)}>Dismiss notice</button></div></li>)}</ul>}
    {history.length > 0 && <div className="commercial-change-history"><h3>Dismissed changes that still differ from the quotation</h3><ul className="commercial-change-list">{history.map((record) => <li key={record.id}><span>{record.snapshot.message} · dismissed{!canRestoreChange(record) ? " · original inputs unavailable; restore this row manually" : ""}</span><button type="button" disabled={working || !canRestoreChange(record)} onClick={() => onRestore(record)}>Restore original line values</button></li>)}</ul></div>}
  </>;
}
