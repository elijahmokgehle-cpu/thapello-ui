"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where,
} from "firebase/firestore";
import useAuth from "../lib/useAuth";
import { db } from "../lib/firebase";
import { restoreProjectRecord } from "../lib/boq/projectPersistence";
import { DEFAULT_VAT_RATE_PERCENT } from "../lib/commercial/commercialModel";
import { applyRegisterAdjustments } from "../lib/costReporting/costReportingModel.js";
import { buildPaymentCertificatePdf, buildPaymentCertificateWorkbook } from "../lib/paymentCertificates/paymentCertificateDocuments.js";
import {
  buildPaymentCertificateDraft,
  calculatePaymentCertificateFinance, validatePaymentCertificateMetadata,
} from "../lib/paymentCertificates/paymentCertificateModel";
import {
  mergePaymentCertificateHistory, PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE,
  paymentCertificateHistoryHasMore, sortPaymentCertificateHistory,
} from "../lib/paymentCertificates/paymentCertificateHistory.js";

const emptyClient = { name: "", contact: "", email: "", telephone: "", address: "" };
const emptySignatures = [{ designation: "", date: "" }, { designation: "", date: "" }];
const emptyAdjustments = { variationAdjustment: "0", materialsOnSite: "0", retentionPercent: "0", contraCharges: "0", otherAdjustments: "0" };
function today() { return new Date().toISOString().slice(0, 10); }
function amount(cents, symbol = "R") {
  return Number.isSafeInteger(cents) ? `${symbol}${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—";
}
function eventDay(value) { return typeof value === "string" ? value.slice(0, 10) : value?.toDate instanceof Function ? value.toDate().toISOString().slice(0, 10) : ""; }
function physicalProgress(entries, itemId, start, end) {
  const rows = entries.filter((entry) => String(entry.boqItemId) === String(itemId) && (!start || eventDay(entry.date) >= start) && (!end || eventDay(entry.date) <= end));
  if (!rows.length) return "Not recorded";
  const quantity = rows.reduce((sum, entry) => sum + Number(entry.quantity), 0);
  return Number.isFinite(quantity) ? `${Math.round(quantity * 1_000_000) / 1_000_000} (${rows.length} entr${rows.length === 1 ? "y" : "ies"})` : "Review source entries";
}
function makeNumber(sequence) {
  const year = new Date().getFullYear();
  return `PC-${year}-${String(sequence).padStart(3, "0")}`;
}
function downloadCertificate(blob, filename) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = href; link.download = filename; link.click();
  URL.revokeObjectURL(href);
}

export default function PaymentCertificatesWorkspace() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [projects, setProjects] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [actualProgress, setActualProgress] = useState([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [company, setCompany] = useState({});
  const [projectId, setProjectId] = useState("");
  const [active, setActive] = useState(null);
  const [header, setHeader] = useState({ number: "", valuationDate: today(), periodStart: today(), periodEnd: today(), boqReference: "Original BOQ" });
  const [client, setClient] = useState(emptyClient);
  const [lines, setLines] = useState([]);
  const [adjustments, setAdjustments] = useState(emptyAdjustments);
  const [vatRatePercent, setVatRatePercent] = useState(String(DEFAULT_VAT_RATE_PERCENT));
  const [signatures, setSignatures] = useState(emptySignatures);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const historyCursorRef = useRef(null);
  const historyRequestRef = useRef(0);
  const deepLinkProjectRef = useRef("");
  const deepLinkCertificateRef = useRef("");

  useEffect(() => { if (!authLoading && !user) router.replace("/login"); }, [authLoading, user, router]);

  const load = useCallback(async () => {
    if (!user?.uid) { setLoading(false); return; }
    setLoading(true);
    try {
      const projectQuery = query(collection(db, "projects"), where("userId", "==", user.uid), orderBy("timestamp", "desc"), limit(100));
      const [projectSnapshot, companySnapshot] = await Promise.all([
        getDocs(projectQuery), getDoc(doc(db, "companyProfiles", user.uid)),
      ]);
      setProjects(projectSnapshot.docs.map((entry) => ({ id: entry.id, ...restoreProjectRecord(entry.data()) })).filter((entry) => !entry.archivedAt));
      setCompany(companySnapshot.exists() ? companySnapshot.data() : {});
      setError("");
    } catch (loadError) {
      setError(loadError?.code === "permission-denied"
        ? "Firestore denied access to these records. Confirm the signed-in account and deploy the Payment Certificates rules included with this change."
        : "Projects or payment certificates could not be loaded. Check your connection and retry.");
    } finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const loadCertificateHistory = useCallback(async ({ append = false, projectIdOverride = projectId } = {}) => {
    if (!user?.uid || !projectIdOverride) return;
    if (!append) {
      historyCursorRef.current = null;
      setCertificates([]);
      setHasMoreHistory(false);
      setHistoryError("");
    }
    const requestId = ++historyRequestRef.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const constraints = [
        where("ownerId", "==", user.uid),
        where("projectId", "==", projectIdOverride),
        orderBy("sequence", "desc"),
      ];
      if (append && historyCursorRef.current) constraints.push(startAfter(historyCursorRef.current));
      constraints.push(limit(PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE));
      const snapshot = await getDocs(query(collection(db, "paymentCertificates"), ...constraints));
      if (requestId !== historyRequestRef.current) return;
      const page = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
      setCertificates((current) => mergePaymentCertificateHistory(current, page, { append }));
      historyCursorRef.current = snapshot.docs.at(-1) || null;
      setHasMoreHistory(paymentCertificateHistoryHasMore(page));
    } catch (historyLoadError) {
      if (requestId === historyRequestRef.current) setHistoryError(historyLoadError?.code === "permission-denied"
        ? "Firestore denied access to this project’s certificate history. Confirm the signed-in account and deployed rules."
        : "More certificate history could not be loaded. Retry when the connection is available.");
    } finally {
      if (requestId === historyRequestRef.current) setHistoryLoading(false);
    }
  }, [projectId, user]);

  useEffect(() => {
    if (!projects.length || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("projectId") || "";
    if (requestedId && deepLinkProjectRef.current !== requestedId && projects.some((entry) => entry.id === requestedId)) {
      deepLinkProjectRef.current = requestedId;
      deepLinkCertificateRef.current = params.get("certificateId") || "";
      setProjectId(requestedId);
      void loadCertificateHistory({ projectIdOverride: requestedId });
    }
  }, [projects, loadCertificateHistory]);

  useEffect(() => {
    if (!deepLinkCertificateRef.current) return;
    const target = certificates.find((entry) => entry.id === deepLinkCertificateRef.current);
    if (target) { deepLinkCertificateRef.current = ""; openCertificate(target); }
  }, [certificates]);

  useEffect(() => {
    let active = true;
    async function loadProgress() {
      if (!user?.uid || !projectId) { setActualProgress([]); return; }
      try {
        const [snapshot, adjustmentSnapshot] = await Promise.all([
          getDocs(query(collection(db, "actualProgressEntries"), where("ownerId", "==", user.uid), where("projectId", "==", projectId), orderBy("date", "desc"))),
          getDocs(query(collection(db, "registerAdjustments"), where("ownerId", "==", user.uid), where("projectId", "==", projectId), orderBy("createdAt", "desc"))),
        ]);
        if (active) setActualProgress(applyRegisterAdjustments(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })), adjustmentSnapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })), "progress"));
      } catch { if (active) setActualProgress([]); }
    }
    void loadProgress();
    return () => { active = false; };
  }, [user, projectId]);

  const selectedProject = projects.find((entry) => entry.id === projectId) || null;
  const projectCertificates = useMemo(() => sortPaymentCertificateHistory(certificates.filter((entry) => entry.projectId === projectId)), [certificates, projectId]);
  const latest = projectCertificates.find((entry) => entry.status !== "cancelled") || null;
  const financeResult = useMemo(() => calculatePaymentCertificateFinance({ lines, adjustments, vatRatePercent, previousCertificate: active?.previousCertificateId ? certificates.find((entry) => entry.id === active.previousCertificateId) : null }), [lines, adjustments, vatRatePercent, active, certificates]);
  const finance = financeResult.finance;
  const metadataErrors = validatePaymentCertificateMetadata(header);
  const projectHasBoq = Boolean(selectedProject?.boq?.length);
  const projectHasPermanentBoqIds = Boolean(projectHasBoq && selectedProject.boq.every((item) => typeof item.id === "string" && item.id.trim()) && new Set(selectedProject.boq.map((item) => item.id)).size === selectedProject.boq.length);
  const savedActive = active && certificates.find((entry) => entry.id === active.id);
  const supersedingCertificate = savedActive && certificates.find((entry) => entry.status === "certified" && entry.replacesCertificateId === savedActive.id);
  const exportActive = savedActive && supersedingCertificate ? { ...savedActive, supersededByNumber: supersedingCertificate.number } : savedActive;
  const isLatestDraft = Boolean(active && active.status === "draft" && (
    active.id === latest?.id || (!latest && active.sequence === 1) ||
    (active.previousCertificateId === latest?.id && active.sequence === (latest?.sequence || 0) + 1)
  ));
  const canSave = Boolean(selectedProject && projectHasBoq && projectHasPermanentBoqIds && isLatestDraft && !saving);

  function startNew() {
    if (!selectedProject) { setError("Select a project first."); return; }
    if (!selectedProject.boq?.length) { setError("This project has no saved BOQ to value."); return; }
    if (!projectHasPermanentBoqIds) { setError("Save the project in the QS workspace to assign permanent unique BOQ item identifiers before creating a certificate."); return; }
    const previous = latest;
    if (previous && previous.status !== "certified") { setError("Certify the latest draft before starting the next certificate. This keeps cumulative quantities continuous."); return; }
    const sequence = (previous?.sequence || 0) + 1;
    let draft;
    try {
      draft = buildPaymentCertificateDraft({
        project: selectedProject, ownerId: user.uid, certificateId: crypto.randomUUID(), number: makeNumber(sequence),
        contractor: company, previousCertificate: previous ? { ...previous, certificateId: previous.id } : null,
        valuationDate: today(), periodStart: today(), periodEnd: today(), boqReference: selectedProject.projectReference || selectedProject.projectName || "Original BOQ",
        vatRatePercent: DEFAULT_VAT_RATE_PERCENT, sequence,
      });
    } catch (draftError) { setError(draftError?.message || "The certificate draft could not be prepared."); return; }
    setActive({ ...draft, id: draft.certificateId });
    setHeader({ number: draft.number, valuationDate: draft.valuationDate, periodStart: draft.periodStart, periodEnd: draft.periodEnd, boqReference: draft.boqReference });
    setClient(emptyClient);
    setLines(draft.lines);
    setAdjustments(Object.fromEntries(Object.entries(draft.adjustments).map(([key, value]) => [key, String(value)])));
    setVatRatePercent(String(draft.vatRatePercent));
    setSignatures(emptySignatures);
    setError(""); setNotice("");
  }

  function openCertificate(record) {
    setActive(record);
    setProjectId(record.projectId);
    setHeader({ number: record.number, valuationDate: record.valuationDate, periodStart: record.periodStart, periodEnd: record.periodEnd, boqReference: record.boqReference });
    setClient({ ...emptyClient, ...(record.client || {}) });
    setLines(record.lines || []);
    setAdjustments(Object.fromEntries(Object.entries({ ...emptyAdjustments, ...(record.adjustments || {}) }).map(([key, value]) => [key, String(value)])));
    setVatRatePercent(String(record.vatRatePercent ?? DEFAULT_VAT_RATE_PERCENT));
    setSignatures(Array.isArray(record.signatures) && record.signatures.length === 2 ? record.signatures.map((signature) => ({ designation: signature.designation || "", date: signature.date || "" })) : emptySignatures);
    setError(""); setNotice(record.status === "draft" ? "Draft opened. Only the latest draft can be edited to protect certificate continuity." : "Certificate opened.");
  }

  function updateLine(index, value) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, currentCumulativeQuantity: value } : line));
  }

  async function persistCertificate(action) {
    if (!user || !selectedProject || !active) throw new Error("Select a project and open a certificate before continuing.");
    const token = await user.getIdToken();
    const response = await fetch("/api/payment-certificates", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({
        action,
        certificateId: active.id,
        projectId: selectedProject.id,
        revision: active.revision || 0,
        expectedSequence: active.sequence,
        previousCertificateId: active.previousCertificateId || null,
        number: header.number,
        valuationDate: header.valuationDate,
        periodStart: header.periodStart,
        periodEnd: header.periodEnd,
        boqReference: header.boqReference,
        client,
        lines: lines.map(({ boqItemId, currentCumulativeQuantity }) => ({ boqItemId, currentCumulativeQuantity })),
        adjustments,
        vatRatePercent,
        signatures,
        replacesCertificateId: active.replacesCertificateId || null,
        correctionReason: active.correctionReason || "",
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok || !result.certificate) {
      throw new Error(result?.message || "The certificate could not be saved securely.");
    }
    return result.certificate;
  }

  async function initiateReplacement() {
    if (!active || active.status !== "certified" || active.id !== latest?.id) { setError("Only the latest certified certificate can be corrected safely. Earlier certificates may affect later cumulative valuations."); return; }
    const reason = window.prompt("Enter the reason for correcting or replacing this certificate:");
    if (!reason?.trim()) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const token = await user.getIdToken();
      const certificateId = crypto.randomUUID();
      const response = await fetch("/api/payment-certificates", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ action: "createReplacement", certificateId, projectId: selectedProject.id, replacesCertificateId: active.id, correctionReason: reason.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || !result.certificate) throw new Error(result?.message || "The replacement draft could not be started.");
      setCertificates((current) => mergePaymentCertificateHistory(current, [result.certificate], { append: true }));
      openCertificate(result.certificate);
      setNotice(`Replacement draft ${result.certificate.number} started. The original certified certificate remains unchanged.`);
    } catch (replacementError) {
      setError(replacementError?.message || "The replacement draft could not be started.");
    } finally { setSaving(false); }
  }

  async function cancelReplacement() {
    if (!active?.replacesCertificateId || active.status !== "draft" || active.id !== latest?.id) return;
    if (!window.confirm("Cancel this replacement draft? The draft will remain in history and the original certified certificate will remain active.")) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/payment-certificates", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ action: "cancelReplacement", certificateId: active.id, projectId: selectedProject.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || !result.certificate) throw new Error(result?.message || "The replacement draft could not be cancelled.");
      setCertificates((current) => mergePaymentCertificateHistory(current, [result.certificate], { append: true }));
      const original = certificates.find((entry) => entry.id === active.replacesCertificateId);
      if (original) openCertificate(original);
      setNotice("Replacement draft cancelled and retained in history. The original certified certificate remains active.");
    } catch (cancelError) {
      setError(cancelError?.message || "The replacement draft could not be cancelled.");
    } finally { setSaving(false); }
  }

  async function saveDraft() {
    setError(""); setNotice("");
    const errors = [...metadataErrors, ...financeResult.validationErrors];
    if (!selectedProject || selectedProject.userId !== user?.uid) errors.push("Select a project owned by your account.");
    if (!projectHasBoq) errors.push("The selected project needs a saved BOQ.");
    if (!isLatestDraft) errors.push("Only the latest draft can be edited. Create a new certificate from the latest valuation instead.");
    if (projectCertificates.some((entry) => entry.number === header.number.trim() && entry.id !== active?.id)) errors.push("That certificate number is already in use for this project.");
    if (errors.length) { setError(errors.join(" ")); return; }
    setSaving(true);
    try {
      const saved = await persistCertificate("saveDraft");
      setCertificates((current) => mergePaymentCertificateHistory(current, [saved], { append: true }));
      setActive(saved);
      setNotice("Draft saved. This valuation is separate from invoices and recorded payments.");
    } catch (saveError) {
      setError(saveError?.message || "The certificate draft could not be saved.");
    } finally { setSaving(false); }
  }

  async function certifyDraft() {
    setError(""); setNotice("");
    if (!active || !active.revision || !isLatestDraft || metadataErrors.length || financeResult.validationErrors.length) {
      setError("Resolve the certificate validation issues before certifying this valuation."); return;
    }
    setSaving(true);
    try {
      const certified = await persistCertificate("certify");
      setCertificates((current) => mergePaymentCertificateHistory(current.map((entry) => entry.id === active.id ? certified : entry)));
      setActive(certified);
      setNotice("Certificate marked as certified. It is now the cumulative reference for the next certificate.");
    } catch (certifyError) {
      setError(certifyError?.message || "The certificate could not be marked as certified.");
    } finally { setSaving(false); }
  }

  const symbol = selectedProject?.currency || "R";
  if (authLoading || loading) return <main className="payment-cert-page"><p role="status">Loading payment certificates…</p></main>;
  if (!user) return null;

  return <main className="payment-cert-page">
    <header className="commercial-header">
      <div><Link href="/" className="commercial-back">← QS workspace</Link><div className="section-kicker">Project commercial administration</div><h1>Payment Certificates</h1><p>Value completed work against a saved project BOQ. Certificates record assessed work; invoices and payments remain separate records.</p></div>
      <div className="payment-cert-actions"><Link href={`/projects/${encodeURIComponent(projectId)}/commercial`} className="app-header__commercial-link">Project overview</Link><Link href="/commercial" className="app-header__commercial-link">Commercial</Link><button className="button-primary" type="button" onClick={startNew} disabled={!selectedProject}>New certificate</button></div>
    </header>
    {error && <p className="commercial-message commercial-message--error" role="alert">{error}</p>}
    {notice && <p className="commercial-message" role="status">{notice}</p>}
    <section className="commercial-panel">
      <div className="payment-cert-project-row"><label>Project<select value={projectId} onChange={(event) => { const nextProjectId = event.target.value; setProjectId(nextProjectId); setActive(null); setLines([]); setNotice(""); setError(""); if (nextProjectId) void loadCertificateHistory({ projectIdOverride: nextProjectId }); else { historyRequestRef.current += 1; historyCursorRef.current = null; setCertificates([]); setHasMoreHistory(false); setHistoryError(""); } }}><option value="">Select a saved project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.projectName || "Unnamed project"}{project.archivedAt ? " (archived)" : ""}</option>)}</select></label><div><span className="payment-cert-label">BOQ status</span><strong>{selectedProject ? `${selectedProject.boq?.length || 0} saved items` : "Select a project"}</strong></div><div><span className="payment-cert-label">Project reference</span><strong>{selectedProject?.projectReference || selectedProject?.projectName || "—"}</strong></div></div>
      {selectedProject && !projectHasBoq && <p role="status" className="commercial-message">This project does not contain a saved BOQ. Create or save its BOQ in the QS workspace first.</p>}
      {selectedProject && projectHasBoq && !projectHasPermanentBoqIds && <p role="status" className="commercial-message">Save this project in the QS workspace to assign permanent unique item identifiers. Historical position-based certificate references will not be remapped automatically.</p>}
    </section>

    {projectId && <div className="payment-cert-layout">
      <section className="commercial-panel payment-cert-history"><h2>Certificate history</h2>{historyError && <p className="commercial-message commercial-message--error" role="alert">{historyError}</p>}{projectCertificates.length ? <ol>{projectCertificates.map((record) => <li key={record.id}><button type="button" className={record.id === active?.id ? "is-current" : ""} onClick={() => openCertificate(record)}><span><strong>{record.number}</strong><small>{record.periodStart} – {record.periodEnd}{record.replacesCertificateId ? ` · replaces ${record.replacesCertificateId}` : ""}</small></span><span className="payment-cert-status">{record.status || "draft"}{record.replacementVersion ? " · replacement" : ""}</span></button></li>)}</ol> : historyLoading ? <p role="status">Loading this project’s certificate history…</p> : <p>No certificates saved for this project yet.</p>}{latest && <p className="payment-cert-history__hint">New certificates continue from {latest.number}.</p>}{hasMoreHistory && <p className="payment-cert-history__hint">Showing {projectCertificates.length} certificates. Additional history may be available.</p>}{(hasMoreHistory || historyError) && <button type="button" onClick={() => loadCertificateHistory({ append: hasMoreHistory })} disabled={historyLoading}>{historyLoading ? "Loading…" : historyError ? "Retry loading history" : "Load older certificates"}</button>}</section>
      <section className="commercial-panel payment-cert-editor">
        <h2>{active ? `Certificate ${active.number}` : "Certificate workspace"}</h2>
        {savedActive && <div className="payment-cert-actions"><button type="button" className="button-secondary" onClick={() => { try { downloadCertificate(buildPaymentCertificatePdf(exportActive, { company }), `${savedActive.number || "payment-certificate"}.pdf`); } catch (exportError) { setError(exportError?.message || "PDF export failed."); } }}>Export saved PDF</button><button type="button" className="button-secondary" onClick={() => { try { downloadCertificate(new Blob([buildPaymentCertificateWorkbook(exportActive, { company })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${savedActive.number || "payment-certificate"}.xlsx`); } catch (exportError) { setError(exportError?.message || "Excel export failed."); } }}>Export saved Excel</button></div>}
        {!active ? <p>Select a certificate from history or start a new certificate using the selected project BOQ.</p> : <>
          {!isLatestDraft && <p className="commercial-message">This is an earlier draft. It is read-only because later certificates already use its cumulative quantities.</p>}
          <div className="commercial-form-grid">
            <label>Certificate number<input value={header.number} onChange={(event) => setHeader({ ...header, number: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>BOQ reference<input value={header.boqReference} onChange={(event) => setHeader({ ...header, boqReference: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Valuation date<input type="date" value={header.valuationDate || ""} onChange={(event) => setHeader({ ...header, valuationDate: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Period start<input type="date" value={header.periodStart || ""} onChange={(event) => setHeader({ ...header, periodStart: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Period end<input type="date" value={header.periodEnd || ""} onChange={(event) => setHeader({ ...header, periodEnd: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Status<input value={active.status === "certified" ? "Certified" : "Draft"} readOnly /></label>
            <label>Client name<input value={client.name} onChange={(event) => setClient({ ...client, name: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Client contact<input value={client.contact} onChange={(event) => setClient({ ...client, contact: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Client email<input type="email" value={client.email} onChange={(event) => setClient({ ...client, email: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Client telephone<input value={client.telephone} onChange={(event) => setClient({ ...client, telephone: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Client address<input value={client.address} onChange={(event) => setClient({ ...client, address: event.target.value })} disabled={!isLatestDraft} /></label>
          </div>
          {active.replacesCertificateId && <p className="commercial-message">Replacement of {active.replacesCertificateId}. Reason: {active.correctionReason}. The original certified record remains unchanged.</p>}
          <h3>Signature blocks</h3><p>Optional handwritten signature fields for printing. Signature blocks do not provide automatic legal certification or client approval.</p>
          <div className="commercial-form-grid">{signatures.map((signature, index) => <fieldset key={index}><legend>Signature block {index + 1}</legend><label>Designation / description<input value={signature.designation} maxLength={160} onChange={(event) => setSignatures((current) => current.map((entry, row) => row === index ? { ...entry, designation: event.target.value } : entry))} disabled={!isLatestDraft} /></label><label>Signature date<input type="date" value={signature.date} onChange={(event) => setSignatures((current) => current.map((entry, row) => row === index ? { ...entry, date: event.target.value } : entry))} disabled={!isLatestDraft} /></label></fieldset>)}</div>
          <p className="payment-cert-counterparties"><strong>Contractor:</strong> {company.companyName || "Add company details in Commercial"}{company.registrationNumber ? ` · ${company.registrationNumber}` : ""}</p>
          <p>Recorded physical progress is shown for review only. It never updates certificate quantities or certifies work automatically.</p><div className="payment-cert-table-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Unit</th><th>Contract qty</th><th>Rate</th><th>Previous qty</th><th>Recorded physical progress in period</th><th>Current cumulative claim qty</th><th>Period claim qty</th><th>Previous amount</th><th>Current amount</th><th>Period amount</th></tr></thead><tbody>{financeResult.lines.map((line, index) => <tr key={`${line.boqItemId}-${index}`}><td>{line.itemNumber}</td><td>{line.description}{line.variationNumber && <small>Variation {line.variationNumber}</small>}</td><td>{line.unit}</td><td>{line.contractQuantity ?? "—"}</td><td>{amount(Number.isFinite(Number(line.contractRate)) ? Math.round(Number(line.contractRate) * 100) : null, symbol)}</td><td>{line.previousCumulativeQuantity}</td><td>{physicalProgress(actualProgress, line.boqItemId, header.periodStart, header.periodEnd)}</td><td><input className="payment-cert-qty-input" aria-label={`Current cumulative quantity for ${line.description}`} type="number" min={line.previousCumulativeQuantity} max={line.contractQuantity ?? undefined} step="any" value={line.currentCumulativeQuantity} onChange={(event) => updateLine(index, event.target.value)} disabled={!isLatestDraft} /></td><td>{line.currentPeriodQuantity ?? "—"}</td><td>{amount(line.previousCumulativeAmountCents, symbol)}</td><td>{amount(line.currentCumulativeAmountCents, symbol)}</td><td>{amount(line.currentPeriodAmountCents, symbol)}</td></tr>)}</tbody></table></div>
          <h3>Certificate adjustments</h3><div className="commercial-form-grid payment-cert-adjustments">
            <label>Variation adjustment<input type="number" step="0.01" value={adjustments.variationAdjustment} onChange={(event) => setAdjustments({ ...adjustments, variationAdjustment: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Materials on site<input type="number" min="0" step="0.01" value={adjustments.materialsOnSite} onChange={(event) => setAdjustments({ ...adjustments, materialsOnSite: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Retention (%) · enter 0 to exclude<input type="number" min="0" max="100" step="0.01" value={adjustments.retentionPercent} onChange={(event) => setAdjustments({ ...adjustments, retentionPercent: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Contra charges<input type="number" min="0" step="0.01" value={adjustments.contraCharges} onChange={(event) => setAdjustments({ ...adjustments, contraCharges: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>Other adjustment<input type="number" step="0.01" value={adjustments.otherAdjustments} onChange={(event) => setAdjustments({ ...adjustments, otherAdjustments: event.target.value })} disabled={!isLatestDraft} /></label>
            <label>VAT (%)<input type="number" min="0" max="100" step="0.01" value={vatRatePercent} onChange={(event) => setVatRatePercent(event.target.value)} disabled={!isLatestDraft} /></label>
          </div>
          {financeResult.validationErrors.length > 0 && <ul className="payment-cert-validation" role="alert">{financeResult.validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>}
          <div className="payment-cert-finance"><h3>Valuation summary</h3><dl>
            <div><dt>Previous certified value</dt><dd>{amount(finance.previousCertifiedValueCents, symbol)}</dd></div>
            <div><dt>Current cumulative work value</dt><dd>{amount(finance.currentCumulativeWorkValueCents, symbol)}</dd></div>
            <div><dt>Current-period work value</dt><dd>{amount(finance.currentPeriodWorkValueCents, symbol)}</dd></div>
            <div><dt>Variation adjustment</dt><dd>{amount(finance.variationAdjustmentCents, symbol)}</dd></div>
            <div><dt>Materials on site</dt><dd>{amount(finance.materialsOnSiteCents, symbol)}</dd></div>
            <div><dt>Contra charges</dt><dd>−{amount(finance.contraChargesCents, symbol)}</dd></div>
            <div><dt>Other adjustments</dt><dd>{amount(finance.otherAdjustmentsCents, symbol)}</dd></div>
            <div><dt>Retention</dt><dd>−{amount(finance.retentionAmountCents, symbol)}</dd></div>
            <div><dt>VAT ({finance.vatRatePercent ?? DEFAULT_VAT_RATE_PERCENT}%)</dt><dd>{amount(finance.vatAmountCents, symbol)}</dd></div>
            <div className="payment-cert-net"><dt>Net amount payable</dt><dd>{amount(finance.netAmountPayableCents, symbol)}</dd></div>
          </dl><p>Previous and current cumulative values describe the work valuation to date. Net amount payable is this period’s assessed amount after adjustments, retention and VAT.</p></div>
          {isLatestDraft && <div className="payment-cert-actions"><button type="button" onClick={saveDraft} disabled={!canSave}>{saving ? "Saving…" : "Save draft"}</button><button type="button" onClick={certifyDraft} disabled={!canSave || !certificates.some((entry) => entry.id === active.id)}>{saving ? "Working…" : "Mark as certified"}</button></div>}
          {active.status === "draft" && active.replacesCertificateId && active.id === latest?.id && <div className="payment-cert-actions"><button type="button" className="button-secondary" onClick={() => void cancelReplacement()} disabled={saving}>Cancel replacement draft</button></div>}
          {active.status === "certified" && active.id === latest?.id && <div className="payment-cert-actions"><button type="button" className="button-secondary" onClick={() => void initiateReplacement()} disabled={saving}>Correct / replace latest certificate</button></div>}
        </>}
      </section>
    </div>}
    <p className="payment-cert-separation">Payment certificates assess work. They do not create invoices or record money received or paid.</p>
  </main>;
}
