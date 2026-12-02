import { calculateBoqTotals } from "./calculateBoqTotals.js";

function numberValue(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function addFinite(total, value) {
  const next = total + value;
  return Number.isFinite(next) ? next : null;
}

function lineAmount(item) {
  if (item.pricingStatus === "invalid") return null;
  if (Number.isFinite(item.total)) return item.total;
  if (Number.isFinite(item.provisionalTotal)) return item.provisionalTotal;
  return null;
}

function statusFor(items) {
  return items.every(({ pricingStatus }) => pricingStatus === "complete")
    ? "complete"
    : "provisional";
}

function sumComponent(items, field) {
  if (items.length === 0 || items.some((item) => item.pricingBasis !== "components")) {
    return null;
  }

  let total = 0;
  for (const item of items) {
    if (item.pricingStatus === "invalid") return null;
    const quantity = numberValue(item.qty);
    const applicability = item.componentApplicability?.[field];
    if (quantity === null || !["applicable", "not_applicable"].includes(applicability)) {
      return null;
    }
    const unitRate = applicability === "not_applicable"
      ? 0
      : numberValue(item[field]);
    if (unitRate === null) return null;
    const lineCost = quantity * unitRate;
    if (!Number.isFinite(lineCost)) return null;
    const next = addFinite(total, lineCost);
    if (next === null) return null;
    total = next;
  }

  return { amount: total, status: statusFor(items) };
}

function sumMargin(items) {
  if (items.length === 0) return null;
  let total = 0;
  for (const item of items) {
    if (item.pricingStatus === "invalid") return null;
    const quantity = numberValue(item.qty);
    if (quantity === null || !Number.isFinite(item.marginAmount)) return null;
    const lineMargin = quantity * item.marginAmount;
    if (!Number.isFinite(lineMargin)) return null;
    const next = addFinite(total, lineMargin);
    if (next === null) return null;
    total = next;
  }
  return { amount: total, status: statusFor(items) };
}

function sumManualRates(items) {
  const manualItems = items.filter(({ pricingBasis }) => pricingBasis === "manual");
  if (manualItems.length === 0) return null;
  let total = 0;
  for (const item of manualItems) {
    const quantity = numberValue(item.qty);
    if (quantity === null || !Number.isFinite(item.baseRate)) {
      return { amount: null, status: "unavailable" };
    }
    const manualAmount = quantity * item.baseRate;
    if (!Number.isFinite(manualAmount)) {
      return { amount: null, status: "unavailable" };
    }
    const next = addFinite(total, manualAmount);
    if (next === null) return { amount: null, status: "unavailable" };
    total = next;
  }
  return { amount: total, status: statusFor(manualItems) };
}

function validVatRate(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : null;
}

export function summarizeBoqFinancials(items = [], { vatRatePercent = null } = {}) {
  const totals = calculateBoqTotals(items);
  const calculatedItems = totals.items;
  const hasKnownLineAmount = calculatedItems.some((item) => lineAmount(item) !== null);
  const totalStatus = !hasKnownLineAmount
    ? "unavailable"
    : totals.classification === "complete"
    ? "complete"
    : totals.classification === "invalid" || totals.knownSubtotal === null
      ? "unavailable"
      : "provisional";
  const excludingVat = totalStatus === "unavailable"
    ? { amount: null, status: "unavailable" }
    : { amount: totals.knownSubtotal, status: totalStatus };
  const vatRate = validVatRate(vatRatePercent);
  const vatAmount = vatRate === null || excludingVat.amount === null
    ? null
    : excludingVat.amount * (vatRate / 100);
  const includingVat = vatAmount === null
    ? { amount: null, status: "unavailable" }
    : {
        amount: excludingVat.amount + vatAmount,
        status: excludingVat.status,
      };

  return {
    materialCost: sumComponent(calculatedItems, "materialRate"),
    labourCost: sumComponent(calculatedItems, "labourRate"),
    otherCost: sumComponent(calculatedItems, "otherCost"),
    margin: sumMargin(calculatedItems),
    manualRateAmount: sumManualRates(calculatedItems),
    excludingVat,
    vatRatePercent: vatRate,
    vatAmount: vatAmount === null || !Number.isFinite(vatAmount)
      ? null
      : vatAmount,
    includingVat: includingVat.amount !== null && Number.isFinite(includingVat.amount)
      ? includingVat
      : { amount: null, status: "unavailable" },
    vatConfigured: vatRate !== null,
    arithmeticValid: totals.arithmeticValid,
    classification: totals.classification,
    outstandingItems: totals.outstandingItems,
  };
}
