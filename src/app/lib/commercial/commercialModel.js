import { calculateBoqTotals } from "../boq/calculateBoqTotals.js";
import { serializeBoqItems } from "../boq/boqItemContract.js";

export const DEFAULT_VAT_RATE_PERCENT = 15;

export const COMPANY_PROFILE_FIELDS = [
  "companyName", "registrationNumber", "physicalAddress", "postalAddress",
  "telephone", "email", "vatNumber", "bankName", "bankAccountName",
  "bankAccountNumber", "bankBranchCode", "bankReference", "otherBusinessInformation",
];

export const COMMERCIAL_LAYOUTS = [
  { id: "site-classic", name: "Site Classic", accent: [24, 50, 79], mode: "classic" },
  { id: "steel-blueprint", name: "Steel Blueprint", accent: [34, 91, 125], mode: "blueprint" },
  { id: "safety-orange", name: "Safety Orange", accent: [196, 91, 27], mode: "industrial" },
  { id: "stone-ledger", name: "Stone Ledger", accent: [88, 96, 85], mode: "ledger" },
  { id: "clean-site", name: "Clean Site", accent: [24, 117, 102], mode: "minimal" },
];

export function commercialLayout(id) {
  return COMMERCIAL_LAYOUTS.find((layout) => layout.id === id) || COMMERCIAL_LAYOUTS[0];
}

function amount(value, field) {
  if (typeof value === "string" && value.trim() === "") throw new TypeError(`${field} is required.`);
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new TypeError(`${field} must be a finite, non-negative number.`);
  return parsed;
}

function text(value, field, max = 2000) {
  const result = String(value ?? "").trim();
  if (result.length > max) throw new TypeError(`${field} is too long.`);
  return result;
}

export function normalizeCompanyProfile(profile = {}) {
  const normalized = {};
  for (const field of COMPANY_PROFILE_FIELDS) normalized[field] = text(profile[field], field, 2000);
  const logoDataUrl = profile.logoDataUrl || "";
  if (logoDataUrl && (!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logoDataUrl) || logoDataUrl.length > 300_000)) {
    throw new TypeError("Company logo must be a PNG or JPEG under 220 KB.");
  }
  normalized.logoDataUrl = logoDataUrl;
  return normalized;
}

function pricedLines(items, selectedIds, lineEdits = {}) {
  const calculated = calculateBoqTotals(items).items;
  const selected = new Set(selectedIds.map(String));
  return calculated.flatMap((item, index) => {
    const sourceItemId = typeof item.id === "string" && item.id.trim() ? item.id : null;
    if (!sourceItemId && selected.has(`index:${index}`)) throw new TypeError("Save the project BOQ to assign permanent item identifiers before linking a quotation line.");
    if (!sourceItemId) return [];
    if (!selected.has(sourceItemId)) return [];
    const edit = lineEdits[sourceItemId] || {};
    const quantity = amount(edit.quantity ?? item.qty, "Quotation quantity");
    const unitRate = amount(edit.unitRate ?? item.rate, "Quotation unit rate");
    const description = text(edit.description ?? item.name, "Description", 1000);
    const unit = text(edit.unit ?? item.unit, "Unit", 80);
    return [{
      sourceItemId,
      section: text(item.section || "Unassigned", "Section", 200),
      description,
      quantity,
      unit,
      unitRate,
      lineAmount: quantity * unitRate,
    }];
  });
}

function totals(lines, vatRatePercent) {
  const subtotal = lines.reduce((sum, line) => sum + line.lineAmount, 0);
  const vatAmount = subtotal * vatRatePercent / 100;
  return { subtotal, vatRatePercent, vatAmount, total: subtotal + vatAmount };
}

export function buildQuotationSnapshot({
  project, items = [], selectedItemIds = [], lineEdits = {}, selectedVariations = [],
  manualLines = [], client = {}, details = {}, company = {}, vatRatePercent = DEFAULT_VAT_RATE_PERCENT, quotationNumber, layoutId,
}) {
  const rate = amount(vatRatePercent, "VAT rate");
  if (rate > 100) throw new TypeError("VAT rate cannot exceed 100%.");
  const lines = pricedLines(items || [], selectedItemIds, lineEdits);
  for (const line of manualLines) {
    const description = text(line.description, "Description", 1000);
    const quantity = amount(line.quantity, "Quotation quantity");
    const unitRate = amount(line.unitRate, "Quotation unit rate");
    if (!description || quantity <= 0) throw new TypeError("Quotation lines need a description and positive quantity.");
    lines.push({ sourceItemId: null, section: "General", description, quantity, unit: text(line.unit || "", "Unit", 80), unitRate, lineAmount: quantity * unitRate });
  }
  for (const variation of selectedVariations) {
    if (variation.status === "rejected") throw new TypeError("Rejected variations cannot be included in a quotation.");
    if (project?.id && variation.projectId && variation.projectId !== project.id) throw new TypeError("A quotation can only include a variation linked to the same project.");
    const snapshot = variation.snapshot || {};
    for (const line of snapshot.lines || []) lines.push({
      ...line,
      sourceItemId: null,
      variationId: variation.id,
      variationNumber: variation.number,
    });
  }
  if (lines.length === 0) throw new TypeError("Select at least one BOQ item or variation.");
  const companyProfile = normalizeCompanyProfile(company);
  const projectSnapshot = {
    projectName: text(project?.projectName || "", "Project name", 240),
    projectReference: text(project?.projectReference || project?.projectName || "", "Project reference", 240),
    currency: text(project?.currency || "R", "Currency", 8),
    projectId: String(project?.id || ""),
  };
  const clientSnapshot = {
    name: text(client.name, "Client name", 240),
    contact: text(client.contact, "Client contact", 240),
    email: text(client.email, "Client email", 240),
    telephone: text(client.telephone, "Client telephone", 80),
    address: text(client.address, "Client address", 1000),
  };
  if (!clientSnapshot.name) throw new TypeError("Client name is required.");
  const quotationDetails = {
    date: text(details.date, "Quotation date", 40),
    validUntil: text(details.validUntil, "Validity date", 40),
    introduction: text(details.introduction, "Introduction", 2000),
    exclusions: text(details.exclusions, "Exclusions", 4000),
    assumptions: text(details.assumptions, "Assumptions", 4000),
    terms: text(details.terms, "Terms", 4000),
    notes: text(details.notes, "Notes", 4000),
  };
  const finance = totals(lines, rate);
  const baselineItems = calculateBoqTotals(items).items.map((item, index) => ({
    sourceItemId: typeof item.id === "string" && item.id.trim() ? item.id : null,
    description: String(item.name || ""),
    quantity: Number.isFinite(Number(item.qty)) ? Number(item.qty) : null,
    unit: String(item.unit || ""),
    unitRate: Number.isFinite(item.rate) ? item.rate : null,
    itemInputs: serializeBoqItems([items[index]])[0],
  }));
  return {
    documentType: "quotation",
    layoutId: commercialLayout(layoutId).id,
    quotationNumber: text(quotationNumber, "Quotation number", 80),
    project: projectSnapshot,
    client: clientSnapshot,
    company: companyProfile,
    details: quotationDetails,
    sourceBoqVersion: project?.currentBoqVersion || null,
    boqBaseline: baselineItems,
    lines,
    finance,
    createdAt: new Date().toISOString(),
  };
}

export function buildVariationSnapshot({ project = {}, item, sourceItemId, description, quantity, unit, unitRate, reason = "", number }) {
  const stableItemId = sourceItemId || (typeof item?.id === "string" && item.id.trim() ? item.id : "");
  if (item && stableItemId && String(item.unit || "") !== String(unit || "")) throw new TypeError("A linked variation must use the BOQ item's unit.");
  const line = {
    sourceItemId: stableItemId || null,
    section: "Variation Orders",
    description: text(description, "Variation description", 1000),
    quantity: amount(quantity, "Variation quantity"),
    unit: text(unit, "Variation unit", 80),
    unitRate: amount(unitRate, "Variation rate"),
  };
  if (!line.description) throw new TypeError("Variation description is required.");
  line.lineAmount = line.quantity * line.unitRate;
  return {
    documentType: "variation",
    number: text(number, "Variation number", 80),
    project: { id: String(project.id || ""), projectName: text(project.projectName || "", "Project name", 240) },
    sourceItemId: stableItemId || null,
    reason: text(reason, "Variation reason", 2000),
    lines: [line],
    finance: { subtotal: line.lineAmount },
    createdAt: new Date().toISOString(),
  };
}

export function compareQuotationBaseline(items = [], quotation = {}) {
  const baseline = new Map((quotation.boqBaseline || quotation.lines || []).filter((line) => line.sourceItemId && !String(line.sourceItemId).startsWith("index:")).map((line) => [String(line.sourceItemId), line]));
  const current = calculateBoqTotals(items).items;
  const changes = [];
  for (const [index, item] of current.entries()) {
    if (typeof item.id !== "string" || !item.id.trim()) continue;
    const id = item.id;
    const before = baseline.get(id);
    if (!before) {
      changes.push({ key: `${quotation.quotationNumber}:${id}:added`, type: "added", sourceItemId: id, description: item.name || "Unnamed item", message: `Added after ${quotation.quotationNumber}: ${item.name || "Unnamed item"}.` });
      continue;
    }
    baseline.delete(id);
    const rate = Number.isFinite(item.rate) ? item.rate : null;
    const fields = [];
    if (Number(item.qty) !== before.quantity) fields.push(`quantity changed from ${before.quantity} to ${item.qty}`);
    if (rate !== before.unitRate) fields.push(`unit rate changed from ${before.unitRate} to ${rate ?? "unavailable"}`);
    if (String(item.name || "") !== before.description) fields.push("description changed");
    if (String(item.unit || "") !== before.unit) fields.push("unit changed");
    if (fields.length) {
      const valueDifference = Number.isFinite(rate) && Number.isFinite(Number(item.qty)) && Number.isFinite(before.quantity) && Number.isFinite(before.unitRate)
        ? Number(item.qty) * rate - before.quantity * before.unitRate
        : null;
      changes.push({
        key: `${quotation.quotationNumber}:${id}:${JSON.stringify([item.qty, rate, item.name, item.unit])}`,
        type: "changed",
        sourceItemId: id,
        description: item.name || before.description,
        message: `${item.name || before.description}: ${fields.join(", ")}.${valueDifference === null ? "" : ` Value difference: ${valueDifference >= 0 ? "+" : ""}${valueDifference.toFixed(2)}.`}`,
        valueDifference,
        beforeItemInputs: before.itemInputs || null,
        afterItemInputs: serializeBoqItems([item])[0],
      });
    }
  }
  for (const [id, line] of baseline) changes.push({
    key: `${quotation.quotationNumber}:${id}:removed`,
    type: "removed",
    sourceItemId: id,
    description: line.description,
    message: `Removed from the working BOQ after ${quotation.quotationNumber}: ${line.description}.`,
  });
  return changes;
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function restoreChangedBoqItemInputs(items = [], change = {}) {
  const baseline = (change.baseline || []).find((entry) =>
    String(entry.sourceItemId) === String(change.sourceItemId)
  );
  const before = baseline?.itemInputs;
  const after = change.afterItemInputs;
  if (!before || !after || change.type !== "changed") {
    throw new TypeError("This change does not contain a safe original item snapshot.");
  }
  const restored = serializeBoqItems(items);
  const index = restored.findIndex((item) => String(item.id) === String(change.sourceItemId));
  if (index < 0) throw new Error("The changed BOQ item no longer exists.");
  const changedFields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => !sameValue(before[field], after[field]));
  if (changedFields.length === 0) throw new Error("There are no original item values to restore.");

  const item = { ...restored[index] };
  for (const field of changedFields) {
    if (!sameValue(item[field], after[field])) {
      throw new Error("This BOQ line changed again after the notice was recorded. Refresh the record before restoring.");
    }
    if (Object.hasOwn(before, field)) item[field] = before[field];
    else delete item[field];
  }
  restored[index] = item;
  return serializeBoqItems(restored);
}

export function buildInvoiceSnapshot({ quoteRecord, acceptedVariations = [], invoiceNumber, invoiceDate, dueDate, layoutId }) {
  if (!quoteRecord || quoteRecord.kind !== "quotation" || quoteRecord.status !== "accepted") {
    throw new TypeError("An invoice can only be created from an accepted quotation.");
  }
  const quote = quoteRecord.snapshot;
  if (!quote?.company?.companyName) {
    throw new TypeError("The accepted quotation has no saved company details and cannot be invoiced safely.");
  }
  if (acceptedVariations.some((record) =>
    record.kind !== "variation" || record.status !== "accepted" ||
    (record.projectId && record.projectId !== quoteRecord.projectId)
  )) {
    throw new TypeError("Only accepted variation orders from the quotation's project can be invoiced.");
  }
  const includedVariationIds = new Set((quote.lines || []).map((line) => line.variationId).filter(Boolean));
  const acceptedVariationIds = new Set(acceptedVariations.map((record) => record.id));
  if ([...includedVariationIds].some((id) => !acceptedVariationIds.has(id))) {
    throw new TypeError("Record client acceptance for every variation included in the quotation before invoicing.");
  }
  const extraVariations = acceptedVariations.filter((record) =>
    record.kind === "variation" && record.status === "accepted" && !includedVariationIds.has(record.id)
  );
  const lines = [...quote.lines, ...extraVariations.flatMap((record) => record.snapshot.lines.map((line) => ({ ...line, variationId: record.id, variationNumber: record.number })))];
  const finance = totals(lines, quote.finance.vatRatePercent);
  return {
    documentType: "invoice",
    layoutId: commercialLayout(layoutId).id,
    invoiceNumber: text(invoiceNumber, "Invoice number", 80),
    quotationId: quoteRecord.id,
    quotationNumber: quoteRecord.number,
    project: quote.project,
    client: quote.client,
    company: quote.company,
    lines,
    finance,
    invoiceDate: text(invoiceDate, "Invoice date", 40),
    dueDate: text(dueDate, "Due date", 40),
    paymentTerms: quote.details?.terms || "",
    createdAt: new Date().toISOString(),
  };
}

export function buildManualInvoiceSnapshot({ invoiceNumber, invoiceDate, dueDate, project = {}, quotation = null, certificate = null, client = {}, company = {}, lines = [], vatRatePercent = DEFAULT_VAT_RATE_PERCENT, paymentTerms = "", layoutId }) {
  const rate = amount(vatRatePercent, "VAT rate");
  if (rate > 100) throw new TypeError("VAT rate cannot exceed 100%.");
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 200) throw new TypeError("An invoice needs between 1 and 200 lines.");
  const invoiceLines = lines.map((line) => {
    const description = text(line.description, "Description", 1000);
    const quantity = amount(line.quantity, "Quantity");
    const unitRate = amount(line.unitRate, "Unit rate");
    if (!description || quantity <= 0) throw new TypeError("Invoice lines need a description and positive quantity.");
    return { sourceItemId: line.sourceItemId ? text(String(line.sourceItemId), "BOQ item reference", 128) : null, section: "Invoice", description, quantity, unit: text(line.unit || "", "Unit", 80), unitRate, lineAmount: quantity * unitRate };
  });
  const clientSnapshot = {
    name: text(client.name, "Client name", 240), contact: text(client.contact, "Client contact", 240),
    email: text(client.email, "Client email", 240), telephone: text(client.telephone, "Client telephone", 80),
    address: text(client.address, "Client address", 1000),
  };
  if (!clientSnapshot.name) throw new TypeError("Client name is required.");
  const companySnapshot = normalizeCompanyProfile(company);
  if (!companySnapshot.companyName) throw new TypeError("Company name is required.");
  const invoiceProject = {
    projectName: text(project.projectName || quotation?.snapshot?.project?.projectName || "", "Project name", 240),
    projectReference: text(project.projectReference || quotation?.snapshot?.project?.projectReference || "", "Project reference", 240),
    currency: text(project.currency || quotation?.snapshot?.project?.currency || "R", "Currency", 8),
    projectId: project.id || quotation?.projectId || "",
  };
  const snapshot = {
    documentType: "invoice", layoutId: commercialLayout(layoutId).id,
    invoiceNumber: text(invoiceNumber, "Invoice number", 80),
    quotationId: quotation?.id || "", quotationNumber: quotation?.number || "",
    certificateId: certificate?.id || "", certificateNumber: certificate?.number || "",
    project: invoiceProject, client: clientSnapshot, company: companySnapshot, lines: invoiceLines,
    finance: totals(invoiceLines, rate), invoiceDate: text(invoiceDate, "Invoice date", 40),
    dueDate: text(dueDate, "Due date", 40), paymentTerms: text(paymentTerms, "Payment terms", 2000),
    createdAt: new Date().toISOString(),
  };
  return snapshot;
}

export function summarizeInvoicePayments(invoiceRecord, paymentRecords = []) {
  const invoiceAmount = Number(invoiceRecord.snapshot?.finance?.total);
  const hasServerBalance = Number.isSafeInteger(invoiceRecord.paidTotalCents) && invoiceRecord.paidTotalCents >= 0;
  const paid = hasServerBalance
    ? invoiceRecord.paidTotalCents / 100
    : paymentRecords
      .filter((payment) => payment.kind === "payment" && payment.snapshot?.invoiceId === invoiceRecord.id)
      .reduce((sum, payment) => sum + Number(payment.snapshot.amount || 0), 0);
  return {
    invoiceAmount,
    paymentsReceived: paid,
    outstanding: Math.max(0, invoiceAmount - paid),
    status: paid >= invoiceAmount ? "Paid" : paid > 0 ? "Partially paid" : "Unpaid",
  };
}

export function summarizeQuotationTotals(records = []) {
  const result = { quoted: 0, draft: 0, byProject: {} };
  for (const record of records) {
    if (record?.kind !== "quotation") continue;
    const total = Number(record.snapshot?.finance?.total || 0);
    if (!Number.isFinite(total)) continue;
    const projectId = record.projectId || "Unassigned";
    result.byProject[projectId] ||= { quoted: 0, draft: 0, invoiced: 0, received: 0, outstanding: 0 };
    if (record.status === "draft") {
      result.draft += total;
      result.byProject[projectId].draft += total;
    } else if (["issued", "accepted"].includes(record.status)) {
      result.quoted += total;
      result.byProject[projectId].quoted += total;
    }
  }
  return result;
}

export function buildCommercialReportSnapshot({ records = [], projects = [], payments = [], company = {}, layoutId, projectId = "", reportPeriod, reportNumber = "" }) {
  const projectNames = new Map(projects.map((project) => [project.id, project.projectName || "Project"]));
  const project = projects.find((entry) => entry.id === projectId) || null;
  const scopedRecords = projectId ? records.filter((record) => record.projectId === projectId) : records;
  const lines = scopedRecords.filter((record) => ["quotation", "invoice", "variation", "payment"].includes(record.kind)).map((record) => {
    const balance = record.kind === "invoice" ? summarizeInvoicePayments(record, payments) : null;
    const amountValue = record.kind === "invoice" ? balance.invoiceAmount
      : record.kind === "payment" ? Number(record.snapshot?.amount || 0)
        : Number(record.snapshot?.finance?.total ?? record.snapshot?.finance?.subtotal ?? 0);
    const extra = balance ? ` · paid ${balance.paymentsReceived.toFixed(2)} · outstanding ${balance.outstanding.toFixed(2)}` : "";
    return {
      description: `${String(record.kind).toUpperCase()} ${record.number || record.id} · ${record.status}${record.projectId ? ` · ${projectNames.get(record.projectId) || "Project"}` : " · Unassigned"}${extra}`,
      quantity: 1, unit: record.kind, unitRate: Number.isFinite(amountValue) ? amountValue : 0,
      lineAmount: Number.isFinite(amountValue) ? amountValue : 0,
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.lineAmount, 0);
  return {
    documentType: "report", layoutId: commercialLayout(layoutId).id, reportNumber: text(reportNumber, "Report number", 80),
    company: normalizeCompanyProfile(company), project: { id: project?.id || "", projectName: project?.projectName || "", currency: project?.currency || "R" }, client: {},
    reportPeriod: reportPeriod || (project?.projectName ? `Project: ${project.projectName}` : "All available records"), preparedAt: new Date().toISOString().slice(0, 10), lines,
    finance: { subtotal, vatRatePercent: 0, vatAmount: 0, total: subtotal },
  };
}
