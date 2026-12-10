const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function amountCents(value) {
  if (typeof value === "string" && !value.trim()) return null;
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const scaled = amount * 100;
  const cents = Math.round(scaled);
  return Number.isSafeInteger(cents) && Math.abs(scaled - cents) < 1e-6 ? cents : null;
}

function addCents(values) {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) return null;
    total += value;
  }
  return total;
}

function quantityValueCents(quantity, rate) {
  const scaledQuantity = Number(quantity) * 1_000_000;
  const scaledRate = Number(rate) * 1_000_000;
  if (!Number.isSafeInteger(Math.round(scaledQuantity)) || Math.abs(scaledQuantity - Math.round(scaledQuantity)) > 1e-6 ||
      !Number.isSafeInteger(Math.round(scaledRate)) || Math.abs(scaledRate - Math.round(scaledRate)) > 1e-6 || scaledRate < 0) return null;
  const amount = (BigInt(Math.round(scaledQuantity)) * BigInt(Math.round(scaledRate)) + 5_000_000_000n) / 10_000_000_000n;
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

function dateInRange(date, start, end) {
  const day = typeof date === "string" ? date : date?.toDate instanceof Function ? date.toDate().toISOString().slice(0, 10) : "";
  if (!DAY.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day && (!start || day >= start) && (!end || day <= end);
}

function invoiceCents(record) {
  return amountCents(record?.snapshot?.finance?.total);
}

function paymentCents(record) {
  return amountCents(record?.snapshot?.amount);
}

export function expenseCashOutflowCents(entry) {
  const inputCents = entry?.inputAmountCents;
  if (!Number.isSafeInteger(inputCents) || inputCents < 0) return null;
  if (entry.vatTreatment !== "exclusive") return inputCents;
  const rate = Number(entry.vatRatePercent);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null;
  const rateScale = 1_000_000n;
  const scaledRate = BigInt(Math.round(rate * Number(rateScale)));
  const cents = (BigInt(inputCents) * (100n * rateScale + scaledRate) + (100n * rateScale) / 2n) / (100n * rateScale);
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

function certificateCents(record, field) {
  const cents = record?.finance?.[field];
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

export function applyRegisterAdjustments(entries = [], adjustments = [], entryType = "progress") {
  const corrections = new Map();
  const reversed = new Set();
  for (const adjustment of adjustments.filter((row) => row.entryType === entryType)) {
    if (adjustment.eventType === "reversal") reversed.add(adjustment.targetEntryId);
    if (adjustment.eventType === "correction") corrections.set(adjustment.targetEntryId, adjustment);
  }
  return entries.flatMap((entry) => {
    if (reversed.has(entry.id)) return [];
    const correction = corrections.get(entry.id);
    return correction ? [{ ...entry, ...(correction.replacementData || {}), corrected: true, adjustmentId: correction.id, correctionReason: correction.reason }] : [entry];
  });
}

export function currentCertifiedCertificates(certificates = []) {
  const certified = certificates.filter((record) => record.status === "certified");
  const replacedIds = new Set(certified.map((record) => record.replacesCertificateId).filter(Boolean).map(String));
  return certified.filter((record) => !replacedIds.has(String(record.id || record.certificateId)));
}

export function buildCostReport({ project, records = [], certificates = [], progressEntries = [], expenses = [], retentionEvents = [], startDate = "", endDate = "", perspective = "contractor" } = {}) {
  if (!project?.id) throw new TypeError("Select a saved project to report its cost position.");
  const scopedRecords = records.filter((record) => record.projectId === project.id);
  const scopedCertificates = certificates.filter((record) => record.projectId === project.id);
  const scopedProgress = progressEntries.filter((record) => record.projectId === project.id);
  const scopedExpenses = expenses.filter((record) => record.projectId === project.id);
  const scopedRetentionEvents = retentionEvents.filter((record) => record.projectId === project.id && record.eventType === "release");
  const legacyPositionReferenceCount = [
    ...scopedProgress.map((entry) => entry.boqItemId),
    ...scopedRecords.flatMap((record) => [record.snapshot?.sourceItemId, ...(record.snapshot?.lines || []).map((line) => line.sourceItemId)]),
    ...scopedCertificates.flatMap((record) => (record.lines || []).map((line) => line.boqItemId)),
  ].filter((id) => typeof id === "string" && id.startsWith("index:")).length;
  const boqItemsMissingPermanentIdCount = (project.boq || []).filter((item) => typeof item.id !== "string" || !item.id.trim()).length;
  const invoices = scopedRecords.filter((record) => record.kind === "invoice" && record.status === "issued");
  const payments = scopedRecords.filter((record) => record.kind === "payment" && record.status === "recorded");
  const issuedCertificates = currentCertifiedCertificates(scopedCertificates);
  const variations = scopedRecords.filter((record) => record.kind === "variation" && record.status === "approved");
  const approvedVariationCents = addCents(variations.map((record) => amountCents(record.snapshot?.finance?.total ?? record.snapshot?.finance?.subtotal)));
  const certifiedWorkCents = addCents(issuedCertificates.map((record) => certificateCents(record, "netAmountPayableCents")));
  const invoicedCents = addCents(invoices.map(invoiceCents));
  const paidCents = addCents(payments.map(paymentCents));
  const retentionWithheldCents = addCents(issuedCertificates.map((record) => certificateCents(record, "retentionAmountCents")));
  const retentionReleasedCents = scopedRetentionEvents.length ? addCents(scopedRetentionEvents.map((record) => Number.isSafeInteger(record.amountCents) && record.amountCents >= 0 ? record.amountCents : null)) : null;
  const retentionOutstandingCents = retentionWithheldCents !== null && retentionReleasedCents !== null && retentionReleasedCents <= retentionWithheldCents ? retentionWithheldCents - retentionReleasedCents : null;
  const actualExpenseRows = scopedExpenses.filter((entry) => dateInRange(entry.date, startDate, endDate));
  const expenditureCents = addCents(actualExpenseRows.map(expenseCashOutflowCents));
  const periodProgress = scopedProgress.filter((entry) => dateInRange(entry.date, startDate, endDate));
  const itemById = new Map((project.boq || []).filter((item) => typeof item.id === "string" && item.id.trim()).map((item) => [item.id, item]));
  const periodQuantitiesByItem = new Map();
  for (const entry of periodProgress) {
    if (!entry.boqItemId || String(entry.boqItemId).startsWith("index:")) continue;
    const itemId = String(entry.boqItemId);
    const quantity = Number(entry.quantity);
    const quantities = periodQuantitiesByItem.get(itemId) || [];
    quantities.push(quantity);
    periodQuantitiesByItem.set(itemId, quantities);
  }
  const periodWorkCompletedCents = addCents([...periodQuantitiesByItem].map(([itemId, quantities]) => {
    const item = itemById.get(itemId);
    const quantity = quantities.every(Number.isFinite) ? quantities.reduce((sum, value) => sum + value, 0) : NaN;
    return item && Number.isFinite(quantity) ? quantityValueCents(quantity, item.rate) : null;
  }));
  const periodCertificates = issuedCertificates.filter((certificate) => dateInRange(certificate.valuationDate, startDate, endDate));
  const periodInvoices = invoices.filter((invoice) => dateInRange(invoice.snapshot?.invoiceDate, startDate, endDate));
  const periodPayments = payments.filter((entry) => dateInRange(entry.snapshot?.date, startDate, endDate));
  const approvedVariationByItem = new Map();
  for (const variation of variations) {
    const itemId = variation.snapshot?.sourceItemId;
    if (!itemId) continue;
    const line = variation.snapshot?.lines?.[0];
    if (!line) continue;
    const key = String(itemId);
    const targetItem = itemById.get(key);
    if (!targetItem?.unit || String(line.unit || "") !== String(targetItem.unit)) continue;
    const previous = approvedVariationByItem.get(key) || { quantity: 0, values: [] };
    const quantity = Number(line.quantity);
    if (Number.isFinite(quantity) && quantity >= 0) previous.quantity += quantity;
    previous.values.push(amountCents(line.lineAmount ?? variation.snapshot?.finance?.subtotal));
    approvedVariationByItem.set(key, previous);
  }
  const invoicedByItem = new Map();
  for (const invoice of invoices) {
    for (const line of invoice.snapshot?.lines || []) {
      if (!line.sourceItemId) continue;
      const key = String(line.sourceItemId);
      const targetItem = itemById.get(key);
      if (!targetItem?.unit || String(line.unit || "") !== String(targetItem.unit)) continue;
      const values = invoicedByItem.get(key) || [];
      values.push(amountCents(line.lineAmount));
      invoicedByItem.set(key, values);
    }
  }
  const itemLines = [];

  for (const [index, item] of (project.boq || []).entries()) {
    const itemId = typeof item.id === "string" && item.id.trim() ? item.id : null;
    const contractQty = Number(item.qty);
    const rate = Number(item.rate);
    const itemProgress = itemId ? scopedProgress.filter((entry) => entry.boqItemId === itemId) : [];
    const actualQtyValues = itemProgress.map((entry) => Number(entry.quantity || 0));
    const actualQty = itemId && actualQtyValues.every(Number.isFinite) ? actualQtyValues.reduce((sum, quantity) => sum + quantity, 0) : NaN;
    const actualValueCents = Number.isFinite(actualQty) && Number.isFinite(rate) && rate >= 0 ? quantityValueCents(actualQty, rate) : null;
    const latestCertificate = issuedCertificates.reduce((latest, certificate) => !latest || Number(certificate.sequence || 0) > Number(latest.sequence || 0) ? certificate : latest, null);
    const certifiedLine = (latestCertificate?.lines || []).find((line) => String(line.boqItemId) === itemId);
    const latestCertifiedCumulativeValueCents = Number.isSafeInteger(certifiedLine?.currentCumulativeAmountCents) ? certifiedLine.currentCumulativeAmountCents : null;
    const originalCents = Number.isFinite(contractQty) && contractQty >= 0 && Number.isFinite(rate) && rate >= 0 ? quantityValueCents(contractQty, rate) : null;
    const linkedVariation = approvedVariationByItem.get(itemId);
    const approvedVariationValueCents = linkedVariation ? addCents(linkedVariation.values) : (variations.length === 0 ? 0 : null);
    const approvedVariationQuantity = linkedVariation ? linkedVariation.quantity : (variations.length === 0 ? 0 : null);
    const revisedQuantity = Number.isFinite(contractQty) && approvedVariationQuantity !== null ? contractQty + approvedVariationQuantity : null;
    const revisedValueCents = originalCents !== null && approvedVariationValueCents !== null && Number.isSafeInteger(originalCents + approvedVariationValueCents)
      ? originalCents + approvedVariationValueCents : null;
    itemLines.push({
      boqItemId: itemId, itemNumber: String(item.itemNumber ?? item.number ?? index + 1),
      description: String(item.name || "Unnamed item"), unit: String(item.unit || ""),
      contractQuantity: Number.isFinite(contractQty) && contractQty >= 0 ? contractQty : null,
      contractRate: Number.isFinite(Number(item.rate)) ? Number(item.rate) : null,
      originalAmountCents: originalCents,
      approvedVariationQuantity,
      approvedVariationValueCents,
      revisedQuantity,
      revisedValueCents,
      actualQuantity: Number.isFinite(actualQty) ? actualQty : null,
      remainingQuantity: itemId && Number.isFinite(contractQty) && Number.isFinite(actualQty) ? contractQty - actualQty : null,
      actualValueCents,
      latestCertifiedCumulativeValueCents,
      invoicedValueCents: invoicedByItem.has(itemId) ? addCents(invoicedByItem.get(itemId)) : null,
      costVarianceCents: null,
      remainingContractValueCents: originalCents !== null && latestCertifiedCumulativeValueCents !== null ? originalCents - latestCertifiedCumulativeValueCents : null,
      progressEntryCount: itemProgress.length,
    });
  }

  const boqItems = project.boq || [];
  const baselineContractValueCents = boqItems.length ? addCents(itemLines.map((line) => line.originalAmountCents)) : null;
  const baselineContractValueReason = baselineContractValueCents !== null ? null
    : !boqItems.length
      ? "No saved BOQ baseline is available."
      : itemLines.some((line) => line.originalAmountCents === null)
        ? "One or more saved BOQ lines has an invalid or unsupported quantity, rate, or amount."
        : "The saved BOQ total exceeds the supported calculation range.";
  const approvedVariationValueReason = approvedVariationCents === null
    ? "One or more approved variations has a missing or invalid amount, or the approved variation total exceeds the supported calculation range."
    : null;
  const revisedContractValueCents = baselineContractValueCents !== null && approvedVariationCents !== null && Number.isSafeInteger(baselineContractValueCents + approvedVariationCents)
    ? baselineContractValueCents + approvedVariationCents : null;
  const revisedContractValueReason = revisedContractValueCents !== null ? null
    : baselineContractValueReason || approvedVariationValueReason || "The saved BOQ baseline plus approved variations exceeds the supported calculation range.";

  const periodExpenditureByCategory = {};
  for (const row of actualExpenseRows) {
    const cents = expenseCashOutflowCents(row);
    periodExpenditureByCategory[row.category || "Uncategorised"] ??= [];
    periodExpenditureByCategory[row.category || "Uncategorised"].push(cents);
  }

  const result = {
    projectId: project.id,
    project: {
      id: project.id,
      name: String(project.projectName || "Unnamed project"),
      reference: String(project.projectReference || project.projectName || project.id),
      currency: String(project.currency || "R"),
    },
    perspective: perspective === "client" ? "client" : "contractor",
    period: { startDate, endDate },
    baselineContractValueCents,
    baselineStatus: (project.boq || []).length ? "saved-boq" : "not-recorded",
    baselineContractValueReason,
    approvedVariationValueCents: approvedVariationCents,
    approvedVariationValueReason,
    revisedContractValueCents,
    revisedContractValueBasis: "Saved BOQ baseline plus explicitly approved variations.",
    revisedContractValueReason,
    workCompletedCents: addCents(itemLines.map((line) => line.actualValueCents)),
    workClaimedCents: null,
    workCertifiedCents: certifiedWorkCents,
    amountInvoicedCents: invoicedCents,
    amountPaidCents: paidCents,
    outstandingInvoicedCents: invoicedCents !== null && paidCents !== null ? Math.max(0, invoicedCents - paidCents) : null,
    retentionWithheldCents,
    retentionReleasedCents,
    retentionOutstandingCents,
    projectExpenditureCents: expenditureCents,
    forecastFinalCostCents: null,
    forecastStatus: "insufficient-data",
    period: {
      startDate, endDate,
      actualProgressEntryCount: periodProgress.length,
      workCompletedCents: periodWorkCompletedCents,
      claimedCents: null,
      certifiedCents: addCents(periodCertificates.map((certificate) => certificateCents(certificate, "netAmountPayableCents"))),
      invoicedCents: addCents(periodInvoices.map(invoiceCents)),
      expenditureCents,
      cumulativeExpenditureCents: addCents(scopedExpenses.map(expenseCashOutflowCents)),
      amountReceivedCents: addCents(periodPayments.map(paymentCents)),
      cumulativeAmountReceivedCents: paidCents,
      retentionWithheldCents: addCents(periodCertificates.map((certificate) => certificateCents(certificate, "retentionAmountCents"))),
      retentionReleasedCents: scopedRetentionEvents.some((event) => dateInRange(event.date, startDate, endDate))
        ? addCents(scopedRetentionEvents.filter((event) => dateInRange(event.date, startDate, endDate)).map((event) => Number.isSafeInteger(event.amountCents) && event.amountCents >= 0 ? event.amountCents : null)) : null,
      certificateCount: periodCertificates.length,
      periodExpenditureByCategory: Object.fromEntries(Object.entries(periodExpenditureByCategory).map(([category, values]) => [category, addCents(values)])),
    },
    boqItems: itemLines,
    sourceCounts: {
      approvedVariations: variations.length, invoices: invoices.length, payments: payments.length,
      certifiedCertificates: issuedCertificates.length, progressEntries: scopedProgress.length,
      supersededCertificates: scopedCertificates.filter((record) => record.status === "certified").length - issuedCertificates.length,
      expenseEntries: scopedExpenses.length, retentionReleases: scopedRetentionEvents.length,
    },
    linkIntegrity: {
      legacyPositionReferenceCount,
      boqItemsMissingPermanentIdCount,
      manualReconciliationRequired: legacyPositionReferenceCount > 0 || boqItemsMissingPermanentIdCount > 0,
    },
    unavailable: ["contract baseline", "variation-to-BOQ allocations", "invoice-to-certificate reconciliation", "payment-to-BOQ allocation", "retention releases", "forecast final cost", ...(legacyPositionReferenceCount || boqItemsMissingPermanentIdCount ? ["legacy BOQ references require manual reconciliation; no positional mapping was applied"] : [])],
  };
  return result;
}

export function summarizeActualProgress(entries = [], { projectId = "", startDate = "", endDate = "" } = {}) {
  return entries.filter((entry) => (!projectId || entry.projectId === projectId) && dateInRange(entry.date, startDate, endDate)).reduce((summary, entry) => {
    const quantity = Number(entry.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) return summary;
    summary.byItem[entry.boqItemId] = (summary.byItem[entry.boqItemId] || 0) + quantity;
    summary.entryCount += 1;
    return summary;
  }, { byItem: {}, entryCount: 0 });
}
