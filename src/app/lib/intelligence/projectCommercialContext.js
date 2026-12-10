import { amountCents, applyRegisterAdjustments, buildCostReport } from "../costReporting/costReportingModel.js";
import { restoreProjectRecord } from "../boq/projectPersistence.js";
import { summarizeInvoicePayments } from "../commercial/commercialModel.js";
import { activeCertifiedCertificates } from "../paymentCertificates/paymentCertificateHistory.js";

const MAX_ROWS = 500;
const MAX_DISPLAY_ROWS = 8;

function safeDay(value) {
  if (typeof value === "string") return value.slice(0, 10);
  return value?.toDate instanceof Function ? value.toDate().toISOString().slice(0, 10) : "";
}

function money(cents, currency) {
  if (!Number.isSafeInteger(cents)) return null;
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

function commercialRow(record, currency, payments = []) {
  const snapshot = record.snapshot || {};
  const amount = record.kind === "payment"
    ? amountCents(snapshot.amount)
    : amountCents(snapshot.finance?.total ?? snapshot.finance?.subtotal);
  return {
    type: record.kind || "unknown",
    number: String(record.number || record.id || "").slice(0, 100),
    status: String(record.status || "unknown").slice(0, 50),
    date: safeDay(snapshot.date || snapshot.invoiceDate || snapshot.quotationDate || record.createdAt),
    amount: money(amount, currency),
    ...(record.kind === "variation" ? { description: String(snapshot.description || snapshot.reason || "").slice(0, 300) } : {}),
    ...(record.kind === "invoice" ? (() => {
      const balance = summarizeInvoicePayments(record, payments);
      return {
        paidTotal: money(Number.isFinite(balance.paymentsReceived) ? Math.round(balance.paymentsReceived * 100) : null, currency),
        outstanding: money(Number.isFinite(balance.outstanding) ? Math.round(balance.outstanding * 100) : null, currency),
        paymentStatus: balance.status,
      };
    })() : {}),
  };
}

function certificateRow(record, currency, replacedBy = "") {
  return {
    number: String(record.number || record.id || "").slice(0, 100),
    status: replacedBy && record.status === "certified" ? "superseded" : String(record.status || "unknown"),
    valuationDate: safeDay(record.valuationDate),
    periodStart: safeDay(record.periodStart),
    periodEnd: safeDay(record.periodEnd),
    netPayable: money(record.finance?.netAmountPayableCents, currency),
    retentionWithheld: money(record.finance?.retentionAmountCents, currency),
    replaces: String(record.replacesCertificateNumber || ""),
    replacedBy,
  };
}

function projectSummary(project, restored) {
  return {
    name: String(project.projectName || "Unnamed project").slice(0, 200),
    reference: String(project.projectReference || project.projectName || project.id).slice(0, 160),
    location: String(project.location || "").slice(0, 160),
    projectType: String(project.projectType || "").slice(0, 100),
    currency: String(project.currency || "R").slice(0, 8),
    brief: String(project.scopeDescription || project.projectBrief?.scopeDescription || project.projectBrief?.description || "").slice(0, 1200),
    boqStatus: project.boqWorkflow?.currentVersion?.status || (restored.boq?.length ? "saved BOQ; contract issue status unavailable" : "not recorded"),
    boqItemCount: Array.isArray(restored.boq) ? restored.boq.length : 0,
  };
}

function projectWorkflowContext(project, restored) {
  const items = Array.isArray(restored.boq) ? restored.boq : [];
  return {
    projectId: project.id,
    workflowContextId: String(project.boqWorkflow?.currentVersion?.id || ""),
    projectContext: {
      projectName: String(project.projectName || ""),
      projectType: String(project.projectType || ""),
      buildingCategory: String(project.buildingCategory || ""),
      constructionMethod: String(project.constructionMethod || ""),
      qualityLevel: String(project.qualityLevel || ""),
      area: project.area ?? "",
      currency: String(project.currency || ""),
      pricingDate: String(project.pricingDate || ""),
      location: project.location || "",
      scopeDescription: String(project.scopeDescription || ""),
    },
    boqItemCount: items.length,
    existingItems: items.slice(0, 20).map((item) => ({
      id: item.id,
      name: item.name || item.description,
      unit: item.unit,
      qty: item.qty ?? item.quantity,
      rate: item.rate,
    })),
    existingSections: Array.isArray(project.boqWorkflow?.sections)
      ? project.boqWorkflow.sections.slice(0, 20).map((section) => ({ id: section.id, name: section.name || section.title }))
      : [],
  };
}

async function scopedRows(db, collectionName, uid, projectId) {
  const snapshot = await db.collection(collectionName)
    .where("ownerId", "==", uid)
    .where("projectId", "==", projectId)
    .limit(MAX_ROWS + 1)
    .get();
  return {
    rows: snapshot.docs.slice(0, MAX_ROWS).map((entry) => ({ ...entry.data(), id: entry.id })),
    truncated: snapshot.docs.length > MAX_ROWS,
  };
}

async function loadOwnedProject({ db, uid, projectId }) {
  if (!db || typeof db.collection !== "function" || typeof uid !== "string" || !uid ||
      typeof projectId !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(projectId)) {
    const error = new Error("A valid authenticated project is required.");
    error.status = 400;
    error.code = "invalid-project";
    throw error;
  }

  const projectSnapshot = await db.collection("projects").doc(projectId).get();
  if (!projectSnapshot.exists || projectSnapshot.data()?.userId !== uid) {
    const error = new Error("The project is unavailable to this account.");
    error.status = 404;
    error.code = "project-not-found";
    throw error;
  }
  const project = { ...projectSnapshot.data(), id: projectSnapshot.id };
  return { project, restored: restoreProjectRecord(project) };
}

export async function loadOwnedProjectContext({ db, uid, projectId } = {}) {
  const { project, restored } = await loadOwnedProject({ db, uid, projectId });
  return projectWorkflowContext(project, restored);
}

export async function loadProjectCommercialContext({ db, uid, projectId } = {}) {
  const { project, restored } = await loadOwnedProject({ db, uid, projectId });
  const sourceNames = ["commercialRecords", "paymentCertificates", "actualProgressEntries", "projectExpenses", "retentionEvents", "registerAdjustments"];
  const loaded = await Promise.all(sourceNames.map((name) => scopedRows(db, name, uid, projectId)));
  const [recordsResult, certificatesResult, progressResult, expensesResult, retentionResult, adjustmentsResult] = loaded;
  const progress = applyRegisterAdjustments(progressResult.rows, adjustmentsResult.rows, "progress");
  const expenses = applyRegisterAdjustments(expensesResult.rows, adjustmentsResult.rows, "expense");
  let currentCertificateRows;
  try {
    currentCertificateRows = activeCertifiedCertificates(certificatesResult.rows);
  } catch {
    const error = new Error("The saved payment certificate history is ambiguous; certificate and retention totals are unavailable.");
    error.status = 409;
    error.code = "certificate-history-ambiguous";
    throw error;
  }
  const report = buildCostReport({
    project: restored,
    records: recordsResult.rows,
    certificates: currentCertificateRows,
    progressEntries: progress,
    expenses,
    retentionEvents: retentionResult.rows,
  });
  const truncated = loaded.some((entry) => entry.truncated);
  const currency = project.currency || "R";
  const currentCertificates = certificatesResult.rows.filter((entry) => entry.status === "certified");
  const compactTotals = truncated ? null : {
    savedBoqBaseline: money(report.baselineContractValueCents, currency),
    approvedVariationValue: recordsResult.rows.some((row) => row.kind === "variation" && row.status === "approved")
      ? money(report.approvedVariationValueCents, currency)
      : null,
    revisedContractValue: project.boqWorkflow?.currentVersion?.status === "issued"
      ? money(report.revisedContractValueCents, currency)
      : null,
    actualProgressValue: progress.length ? money(report.workCompletedCents, currency) : null,
    certifiedNetPayable: currentCertificateRows.length ? money(report.workCertifiedCents, currency) : null,
    invoiced: recordsResult.rows.some((row) => row.kind === "invoice" && row.status === "issued") ? money(report.amountInvoicedCents, currency) : null,
    recordedPayments: recordsResult.rows.some((row) => row.kind === "payment" && row.status === "recorded") ? money(report.amountPaidCents, currency) : null,
    outstandingInvoiced: recordsResult.rows.some((row) => row.kind === "invoice" && row.status === "issued") ? money(report.outstandingInvoicedCents, currency) : null,
    retentionWithheld: currentCertificateRows.length ? money(report.retentionWithheldCents, currency) : null,
    retentionReleased: money(report.retentionReleasedCents, currency),
    retentionOutstanding: money(report.retentionOutstandingCents, currency),
    expenditure: expenses.length ? money(report.projectExpenditureCents, currency) : null,
    forecastFinalCost: null,
    workClaimed: null,
    commitments: null,
  };
  const paymentRecords = recordsResult.rows.filter((row) => row.kind === "payment" && row.status === "recorded");
  const rows = recordsResult.rows
    .filter((row) => ["quotation", "variation", "invoice", "payment"].includes(row.kind))
    .map((row) => commercialRow(row, currency, paymentRecords));
  const quotations = rows.filter((row) => row.type === "quotation");
  const variations = rows.filter((row) => row.type === "variation");
  const invoices = rows.filter((row) => row.type === "invoice");
  const payments = rows.filter((row) => row.type === "payment");
  const limitations = report.unavailable.filter((item) =>
    item !== "retention releases" || retentionResult.rows.length === 0
  );
  if (truncated) limitations.push("At least one record category exceeds the 500-record context limit; totals are omitted to avoid presenting partial sums as complete.");
  if (!retentionResult.rows.length) limitations.push("No retention release records are saved; retention outstanding cannot be confirmed.");
  if (!recordsResult.rows.some((row) => row.kind === "quotation")) limitations.push("No quotation records are available for this project.");
  limitations.push("The application has no separate commitment register; quotations are listed by status and are not treated as commitments.");
  if (project.boqWorkflow?.currentVersion?.status !== "issued") limitations.push("The saved BOQ is not currently issued; its value is not presented as an original contract baseline or revised contract value.");
  const replacementById = new Map(currentCertificates.filter((entry) => entry.replacesCertificateId).map((entry) => [String(entry.replacesCertificateId), String(entry.number || entry.id || "replacement")]));

  return {
    project: projectSummary(project, restored),
    projectWorkflowContext: projectWorkflowContext(project, restored),
    asAt: new Date().toISOString().slice(0, 10),
    period: "All saved records; no reporting period was selected.",
    totals: compactTotals,
    verifiedNumericEvidence: compactTotals
      ? Object.entries(compactTotals).flatMap(([key, value]) => typeof value === "string"
        ? [{ id: `commercial-total:${key}`, label: key, value }]
        : [])
      : [],
    counts: {
      actualProgressEntries: progress.length,
      certifiedActiveCertificates: currentCertificateRows.length,
      supersededCertificates: Math.max(0, currentCertificates.length - currentCertificateRows.length),
      quotations: quotations.length,
      approvedVariations: variations.filter((row) => row.status === "approved").length,
      proposedOrUnapprovedVariations: variations.filter((row) => row.status !== "approved").length,
      invoices: invoices.length,
      payments: payments.length,
      expenses: expenses.length,
      retentionReleases: retentionResult.rows.length,
    },
    certificates: certificatesResult.rows.slice(0, MAX_DISPLAY_ROWS).map((row) => certificateRow(row, currency, replacementById.get(String(row.id || row.certificateId)) || "")),
    activeCertificateNumbers: currentCertificateRows.slice(0, MAX_DISPLAY_ROWS).map((row) => String(row.number || row.id || "")),
    unapprovedVariations: variations.filter((row) => row.status !== "approved").slice(0, MAX_DISPLAY_ROWS),
    actualProgress: progress.slice(0, MAX_DISPLAY_ROWS).map((row) => ({ date: safeDay(row.date), boqItemId: String(row.boqItemId || "").slice(0, 100), quantity: Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : null, unit: String(row.unit || "").slice(0, 30) })),
    expenditureEntries: expenses.slice(0, MAX_DISPLAY_ROWS).map((row) => ({ date: safeDay(row.date), category: String(row.category || "Uncategorised").slice(0, 80), amount: money(row.amountCents, currency) })),
    retentionReleases: retentionResult.rows.slice(0, MAX_DISPLAY_ROWS).map((row) => ({ date: safeDay(row.releaseDate || row.date), amount: money(row.amountCents, currency) })),
    quotations: quotations.slice(0, MAX_DISPLAY_ROWS),
    invoices: invoices.slice(0, MAX_DISPLAY_ROWS),
    payments: payments.slice(0, MAX_DISPLAY_ROWS),
    variations: variations.slice(0, MAX_DISPLAY_ROWS),
    dataCompleteness: truncated ? "partial-records; totals omitted" : "aggregate totals cover saved records in supported collections; detail lists are capped samples",
    detailSampleLimitPerCategory: MAX_DISPLAY_ROWS,
    reportPerspective: "No contractor or client perspective was selected; this is an all-record summary from the Cost Reporting model.",
    availableWorkspaces: ["Project BOQ and Project Brief", "Commercial records: variations, quotations, invoices and payments", "Payment Certificates and replacement history", "Cost Reporting: actual progress, expenditure, retention and report exports"],
    limitations: [...new Set(limitations)].slice(0, 20),
    provenance: "Authenticated server-side read of records owned by this user and project; financial totals reuse the Cost Reporting model. User-entered records are not independently audited.",
  };
}
