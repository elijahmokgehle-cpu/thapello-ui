import { calculateBoqTotals } from "../boq/calculateBoqTotals.js";
import { DEFAULT_VAT_RATE_PERCENT } from "../commercial/commercialModel.js";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CERTIFICATE_LINES = 100;
const QUANTITY_SCALE = 1_000_000;
const RATE_SCALE = 1_000_000;

function validDay(value) {
  if (typeof value !== "string" || !DAY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function numberOrNull(value) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundQuantity(value) {
  return Math.round(value * QUANTITY_SCALE) / QUANTITY_SCALE;
}

export function moneyToCents(value, label = "Amount", { allowNegative = false } = {}) {
  if (typeof value === "string" && value.trim() === "") {
    throw new TypeError(`${label} is required.`);
  }
  const amount = numberOrNull(value);
  const scaled = amount * 100;
  const cents = Math.round(scaled);
  if (amount === null || (!allowNegative && amount < 0) || !Number.isSafeInteger(cents) || Math.abs(scaled - cents) > 1e-7) {
    throw new TypeError(`${label} must be a ${allowNegative ? "valid" : "non-negative"} monetary amount.`);
  }
  return cents;
}

function quantityIsRepresentable(value) {
  const scaled = value * QUANTITY_SCALE;
  return Number.isFinite(scaled) && Number.isSafeInteger(Math.round(scaled)) && Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

function scaledInteger(value, scale) {
  const parsed = numberOrNull(value);
  if (parsed === null) return null;
  const scaled = parsed * scale;
  if (!Number.isFinite(scaled) || !Number.isSafeInteger(Math.round(scaled)) || Math.abs(scaled - Math.round(scaled)) > 1e-6) return null;
  return BigInt(Math.round(scaled));
}

function rateIsRepresentable(value) {
  return scaledInteger(value, RATE_SCALE) !== null;
}

function supportedContractRate(value) {
  const rate = numberOrNull(value);
  if (rate === null || rateIsRepresentable(rate)) return rate;
  const roundedRate = Number(rate.toFixed(6));
  return Number.isFinite(roundedRate) && rateIsRepresentable(roundedRate) ? roundedRate : rate;
}

function roundedBigIntRatio(numerator, denominator) {
  if (numerator < 0n || denominator <= 0n) return null;
  return (numerator + denominator / 2n) / denominator;
}

function safeLineAmountCents(quantity, rate) {
  const quantityScaled = scaledInteger(quantity, QUANTITY_SCALE);
  const rateScaled = scaledInteger(rate, RATE_SCALE);
  if (quantityScaled === null || rateScaled === null || quantityScaled < 0n || rateScaled < 0n) return null;
  const cents = roundedBigIntRatio(quantityScaled * rateScaled, 10_000_000_000n);
  return cents !== null && cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

function safePercentCents(baseCents, percentage) {
  const percentScaled = scaledInteger(percentage, RATE_SCALE);
  if (!Number.isSafeInteger(baseCents) || baseCents < 0 || percentScaled === null || percentScaled < 0n) return null;
  const cents = roundedBigIntRatio(BigInt(baseCents) * percentScaled, 100n * BigInt(RATE_SCALE));
  return cents !== null && cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

function safeCentsTotal(values) {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) return null;
    total += value;
  }
  return total;
}

function makeLine(item, index, previous = null) {
  const itemId = String(item?.id ?? previous?.boqItemId ?? "");
  const calculatedItem = item || {};
  const contractQuantity = numberOrNull(previous?.contractQuantity ?? calculatedItem.qty);
  const contractRate = supportedContractRate(previous?.contractRate ?? calculatedItem.rate);
  const previousCumulativeQuantity = numberOrNull(previous?.currentCumulativeQuantity) ?? 0;
  const variationId = previous?.variationId ?? calculatedItem.variationId;
  const variationNumber = previous?.variationNumber ?? calculatedItem.variationNumber;
  return {
    boqItemId: itemId,
    itemNumber: String(previous?.itemNumber ?? calculatedItem.itemNumber ?? calculatedItem.number ?? index + 1),
    description: String(previous?.description ?? calculatedItem.name ?? "").trim(),
    unit: String(previous?.unit ?? calculatedItem.unit ?? "").trim(),
    contractQuantity: contractQuantity !== null && contractQuantity >= 0 ? contractQuantity : null,
    contractRate: contractRate !== null && contractRate >= 0 ? contractRate : null,
    previousCumulativeQuantity,
    currentCumulativeQuantity: previousCumulativeQuantity,
    ...(typeof variationId === "string" && variationId ? { variationId } : {}),
    ...(typeof variationNumber === "string" && variationNumber ? { variationNumber } : {}),
  };
}

/**
 * Create a schedule from the saved project BOQ. Once a certificate exists, its
 * contract descriptions, quantities, units, and rates remain the valuation
 * basis; newly added BOQ rows are appended with a zero previous quantity.
 */
export function buildPaymentCertificateSchedule(boqItems = [], previousCertificate = null) {
  if (!Array.isArray(boqItems)) throw new TypeError("The project BOQ must be a list.");
  if (boqItems.length > MAX_CERTIFICATE_LINES) throw new TypeError(`A certificate can contain no more than ${MAX_CERTIFICATE_LINES} BOQ items.`);
  const stableIds = boqItems.map((item) => typeof item?.id === "string" ? item.id.trim() : "");
  if (stableIds.some((id) => !id) || new Set(stableIds).size !== stableIds.length) throw new TypeError("Save the project BOQ to assign permanent unique item identifiers before preparing a certificate.");
  const calculated = calculateBoqTotals(boqItems).items;
  const previousLines = Array.isArray(previousCertificate?.lines) ? previousCertificate.lines : [];
  if (previousLines.some((line) => !line.boqItemId || String(line.boqItemId).startsWith("index:"))) {
    throw new TypeError("The previous certificate contains position-based BOQ references. Manual reconciliation is required before another certificate can be prepared; historical values were preserved.");
  }
  const previousById = new Map(previousLines.map((line) => [String(line.boqItemId), line]));
  const currentById = new Map(calculated.map((item, index) => [String(item.id), { item, index }]));
  const lines = [];

  previousLines.forEach((line, index) => {
    const match = currentById.get(String(line.boqItemId));
    lines.push(makeLine(match?.item || null, match?.index ?? index, line));
    if (match) currentById.delete(String(line.boqItemId));
  });
  for (const [itemId, { item, index }] of currentById) {
    lines.push(makeLine({ ...item, id: itemId }, index));
  }
  return lines;
}

export function validatePaymentCertificateLines(lines = []) {
  const errors = [];
  if (!Array.isArray(lines) || lines.length === 0) return ["Add at least one BOQ item to the valuation schedule."];
  if (lines.length > MAX_CERTIFICATE_LINES) errors.push(`A certificate can contain no more than ${MAX_CERTIFICATE_LINES} BOQ items.`);
  for (const line of lines) {
    const label = line.description || `BOQ item ${line.itemNumber || ""}`.trim();
    const contractQuantity = numberOrNull(line.contractQuantity);
    const rate = numberOrNull(line.contractRate);
    const previousQuantity = numberOrNull(line.previousCumulativeQuantity);
    const currentQuantity = numberOrNull(line.currentCumulativeQuantity);
    if (!line.boqItemId || !line.description || !line.unit) errors.push(`${label}: item reference, description, and unit are required.`);
    if (contractQuantity === null || contractQuantity <= 0) errors.push(`${label}: contract quantity must be greater than zero.`);
    else if (!quantityIsRepresentable(contractQuantity)) errors.push(`${label}: contract quantity supports no more than six decimal places or exceeds the safe quantity range.`);
    if (rate === null || rate < 0) errors.push(`${label}: a valid non-negative contract rate is required.`);
    else if (!rateIsRepresentable(rate)) errors.push(`${label}: contract rate supports no more than six decimal places or exceeds the safe rate range.`);
    if (previousQuantity === null || previousQuantity < 0) errors.push(`${label}: previous cumulative quantity is invalid.`);
    else if (!quantityIsRepresentable(previousQuantity)) errors.push(`${label}: previous cumulative quantity supports no more than six decimal places or exceeds the safe quantity range.`);
    if (currentQuantity === null || currentQuantity < 0) errors.push(`${label}: current cumulative quantity is invalid.`);
    else if (!quantityIsRepresentable(currentQuantity)) errors.push(`${label}: current cumulative quantity supports no more than six decimal places or exceeds the safe quantity range.`);
    if (previousQuantity !== null && currentQuantity !== null && currentQuantity < previousQuantity) {
      errors.push(`${label}: current cumulative quantity cannot be below the previous cumulative quantity. Record corrections as an explicit adjustment.`);
    }
    if (contractQuantity !== null && currentQuantity !== null && currentQuantity > contractQuantity) {
      errors.push(`${label}: current cumulative quantity cannot exceed the BOQ contract quantity. Variations are outside this module's scope.`);
    }
  }
  return [...new Set(errors)];
}

function checkedCents(value, label, errors, options) {
  try { return moneyToCents(value, label, options); }
  catch (error) { errors.push(error.message); return null; }
}

export function calculatePaymentCertificateFinance({
  lines = [],
  adjustments = {},
  vatRatePercent = DEFAULT_VAT_RATE_PERCENT,
  previousCertificate = null,
} = {}) {
  const errors = validatePaymentCertificateLines(lines);
  const rate = numberOrNull(vatRatePercent);
  if (rate === null || rate < 0 || rate > 100) errors.push("VAT rate must be between 0 and 100 percent.");
  else if (!rateIsRepresentable(rate)) errors.push("VAT rate supports no more than six decimal places.");

  const valuedLines = (Array.isArray(lines) ? lines : []).map((line) => {
    const previousQuantity = numberOrNull(line.previousCumulativeQuantity);
    const currentQuantity = numberOrNull(line.currentCumulativeQuantity);
    const contractRate = numberOrNull(line.contractRate);
    if (previousQuantity === null || currentQuantity === null || contractRate === null || contractRate < 0 ||
        !quantityIsRepresentable(previousQuantity) || !quantityIsRepresentable(currentQuantity) || !rateIsRepresentable(contractRate)) {
      return { ...line, currentPeriodQuantity: null, previousCumulativeAmountCents: null, currentCumulativeAmountCents: null, currentPeriodAmountCents: null };
    }
    const previousAmount = safeLineAmountCents(previousQuantity, contractRate);
    const currentAmount = safeLineAmountCents(currentQuantity, contractRate);
    const periodAmount = Number.isSafeInteger(previousAmount) && Number.isSafeInteger(currentAmount) && Number.isSafeInteger(currentAmount - previousAmount)
      ? currentAmount - previousAmount
      : null;
    return {
      ...line,
      previousCumulativeQuantity: roundQuantity(previousQuantity),
      currentCumulativeQuantity: roundQuantity(currentQuantity),
      currentPeriodQuantity: roundQuantity(currentQuantity - previousQuantity),
      previousCumulativeAmountCents: previousAmount,
      currentCumulativeAmountCents: currentAmount,
      currentPeriodAmountCents: periodAmount,
    };
  });
  valuedLines.forEach((line) => {
    if (!Number.isSafeInteger(line.previousCumulativeAmountCents) || !Number.isSafeInteger(line.currentCumulativeAmountCents) || !Number.isSafeInteger(line.currentPeriodAmountCents)) {
      errors.push(`${line.description || `BOQ item ${line.itemNumber || ""}`}: valuation exceeds the supported safe currency range.`);
    }
  });
  const complete = valuedLines.every((line) => Number.isSafeInteger(line.currentPeriodAmountCents));
  const previousCumulativeWorkValueCents = complete ? safeCentsTotal(valuedLines.map((line) => line.previousCumulativeAmountCents)) : null;
  const currentCumulativeWorkValueCents = complete ? safeCentsTotal(valuedLines.map((line) => line.currentCumulativeAmountCents)) : null;
  const currentPeriodWorkValueCents = complete ? safeCentsTotal(valuedLines.map((line) => line.currentPeriodAmountCents)) : null;
  if (complete && (previousCumulativeWorkValueCents === null || currentCumulativeWorkValueCents === null || currentPeriodWorkValueCents === null)) {
    errors.push("The cumulative or current-period total exceeds the supported safe currency range.");
  }

  const variationAdjustmentCents = checkedCents(adjustments.variationAdjustment ?? 0, "Variation adjustment", errors, { allowNegative: true });
  const materialsOnSiteCents = checkedCents(adjustments.materialsOnSite ?? 0, "Materials on site", errors);
  const contraChargesCents = checkedCents(adjustments.contraCharges ?? 0, "Contra charges", errors);
  const otherAdjustmentsCents = checkedCents(adjustments.otherAdjustments ?? 0, "Other adjustments", errors, { allowNegative: true });
  const retentionPercent = numberOrNull(adjustments.retentionPercent ?? 0);
  if (retentionPercent === null || retentionPercent < 0 || retentionPercent > 100) errors.push("Retention percentage must be between 0 and 100 percent.");
  else if (!rateIsRepresentable(retentionPercent)) errors.push("Retention percentage supports no more than six decimal places.");

  const valuesAvailable = complete && previousCumulativeWorkValueCents !== null && currentCumulativeWorkValueCents !== null && currentPeriodWorkValueCents !== null && rate !== null && variationAdjustmentCents !== null && materialsOnSiteCents !== null &&
    contraChargesCents !== null && otherAdjustmentsCents !== null && retentionPercent !== null;
  const subtotalBeforeVatCents = valuesAvailable ? safeCentsTotal([currentPeriodWorkValueCents, variationAdjustmentCents, materialsOnSiteCents, -contraChargesCents, otherAdjustmentsCents]) : null;
  if (valuesAvailable && subtotalBeforeVatCents === null) errors.push("The valuation subtotal exceeds the supported safe currency range.");
  if (subtotalBeforeVatCents !== null && subtotalBeforeVatCents < 0) errors.push("The taxable valuation cannot be negative; review the explicit adjustments.");
  const vatAmountCents = subtotalBeforeVatCents !== null && subtotalBeforeVatCents >= 0 && rate !== null
    ? safePercentCents(subtotalBeforeVatCents, rate)
    : null;
  const retentionAmountCents = currentPeriodWorkValueCents !== null && retentionPercent !== null
    ? safePercentCents(currentPeriodWorkValueCents, retentionPercent)
    : null;
  if (subtotalBeforeVatCents !== null && subtotalBeforeVatCents >= 0 && vatAmountCents === null) errors.push("VAT exceeds the supported safe currency range.");
  if (currentPeriodWorkValueCents !== null && retentionPercent !== null && retentionAmountCents === null) errors.push("Retention exceeds the supported safe currency range.");
  const netAmountPayableCents = vatAmountCents !== null && retentionAmountCents !== null
    ? safeCentsTotal([subtotalBeforeVatCents, vatAmountCents, -retentionAmountCents])
    : null;
  if (subtotalBeforeVatCents !== null && vatAmountCents !== null && retentionAmountCents !== null && netAmountPayableCents === null) {
    errors.push("The final amount payable exceeds the supported safe currency range.");
  }
  const priorCertifiedValue = numberOrNull(previousCertificate?.finance?.currentCumulativeWorkValueCents);
  const previousCertifiedValueCents = previousCertificate
    ? (priorCertifiedValue ?? previousCumulativeWorkValueCents)
    : 0;
  if (previousCertifiedValueCents !== null && !Number.isSafeInteger(previousCertifiedValueCents)) {
    errors.push("The previous certified value exceeds the supported safe currency range.");
  }

  return {
    lines: valuedLines,
    validationErrors: [...new Set(errors)],
    finance: {
      previousCertifiedValueCents: Number.isSafeInteger(previousCertifiedValueCents) ? previousCertifiedValueCents : null,
      previousCumulativeWorkValueCents,
      currentCumulativeWorkValueCents,
      currentPeriodWorkValueCents,
      variationAdjustmentCents,
      materialsOnSiteCents,
      contraChargesCents,
      otherAdjustmentsCents,
      subtotalBeforeVatCents,
      vatRatePercent: rate,
      vatAmountCents,
      retentionPercent,
      retentionAmountCents,
      netAmountPayableCents,
    },
  };
}

export function validatePaymentCertificateMetadata({ number, valuationDate, periodStart, periodEnd, boqReference } = {}) {
  const errors = [];
  if (typeof number !== "string" || !number.trim() || number.trim().length > 80) errors.push("Certificate number is required and must be no longer than 80 characters.");
  if (!validDay(valuationDate)) errors.push("Enter a valid valuation date.");
  if (!validDay(periodStart) || !validDay(periodEnd)) errors.push("Enter a valid valuation period.");
  if (validDay(periodStart) && validDay(periodEnd) && periodStart > periodEnd) errors.push("Valuation period start must be on or before its end.");
  if (validDay(periodEnd) && validDay(valuationDate) && periodEnd > valuationDate) errors.push("Valuation period cannot end after the valuation date.");
  if (typeof boqReference !== "string" || !boqReference.trim() || boqReference.trim().length > 160) errors.push("BOQ reference is required and must be no longer than 160 characters.");
  return errors;
}

export function buildPaymentCertificateDraft({
  project,
  ownerId,
  certificateId,
  number,
  client = {},
  contractor = {},
  previousCertificate = null,
  valuationDate,
  periodStart,
  periodEnd,
  boqReference,
  adjustments = {},
  vatRatePercent = DEFAULT_VAT_RATE_PERCENT,
  sequence = 0,
} = {}) {
  if (!project?.id || !ownerId || project.userId !== ownerId) throw new TypeError("The selected project must belong to the signed-in user.");
  const lines = buildPaymentCertificateSchedule(project.boq || [], previousCertificate);
  const calculated = calculatePaymentCertificateFinance({ lines, adjustments, vatRatePercent, previousCertificate });
  return {
    certificateId,
    ownerId,
    projectId: project.id,
    number: String(number || "").trim(),
    status: "draft",
    sequence,
    project: {
      projectId: project.id,
      projectName: String(project.projectName || "").trim(),
      projectReference: String(project.projectReference || project.projectName || project.id).trim(),
      location: String(project.location || "").trim(),
      projectType: String(project.projectType || "").trim(),
      currency: String(project.currency || "R"),
    },
    contractor: {
      name: String(contractor.companyName || "").trim(),
      registrationNumber: String(contractor.registrationNumber || "").trim(),
      address: String(contractor.physicalAddress || "").trim(),
      telephone: String(contractor.telephone || "").trim(),
      email: String(contractor.email || "").trim(),
      vatNumber: String(contractor.vatNumber || "").trim(),
    },
    client: {
      name: String(client.name || "").trim(),
      contact: String(client.contact || "").trim(),
      email: String(client.email || "").trim(),
      telephone: String(client.telephone || "").trim(),
      address: String(client.address || "").trim(),
    },
    valuationDate,
    periodStart,
    periodEnd,
    boqReference: String(boqReference || "").trim(),
    previousCertificateId: previousCertificate?.certificateId || null,
    lines: calculated.lines,
    adjustments: {
      variationAdjustment: adjustments.variationAdjustment ?? 0,
      materialsOnSite: adjustments.materialsOnSite ?? 0,
      retentionPercent: adjustments.retentionPercent ?? 0,
      contraCharges: adjustments.contraCharges ?? 0,
      otherAdjustments: adjustments.otherAdjustments ?? 0,
    },
    vatRatePercent: numberOrNull(vatRatePercent) ?? DEFAULT_VAT_RATE_PERCENT,
    finance: calculated.finance,
    createdAt: null,
    updatedAt: null,
    certifiedAt: null,
  };
}

export const PAYMENT_CERTIFICATE_MAX_LINES = MAX_CERTIFICATE_LINES;
