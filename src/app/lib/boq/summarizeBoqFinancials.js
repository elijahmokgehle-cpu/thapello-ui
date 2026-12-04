import { calculateBoqTotals } from "./calculateBoqTotals.js";

function numberValue(value) {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function sumKnown(entries, unresolved = false) {
  if (entries.length === 0) return null;
  const amount = entries.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(amount)) return { amount: null, status: "unavailable", calculatedCount: entries.length };
  return {
    amount,
    status: unresolved ? "partial" : "complete",
    calculatedCount: entries.length,
  };
}

function categoryTotal(items, field) {
  const amounts = [];
  let unresolved = false;
  for (const item of items) {
    if (item.pricingBasis !== "components") {
      if (item.pricingBasis === "unresolved" || !item.pricingBasis) unresolved = true;
      continue;
    }
    if (item.pricingStatus !== "complete") unresolved = true;
    if (item.pricingStatus === "invalid") { unresolved = true; continue; }
    const applicability = item.componentApplicability?.[field];
    if (applicability === "not_applicable") { amounts.push(0); continue; }
    const qty = numberValue(item.qty);
    const rate = numberValue(item[field]);
    if (applicability !== "applicable" || qty === null || rate === null) {
      unresolved = true;
      continue;
    }
    amounts.push(qty * rate);
  }
  return sumKnown(amounts, unresolved);
}

function marginTotal(items) {
  const amounts = [];
  let unresolved = false;
  for (const item of items) {
    if (item.pricingStatus !== "complete") unresolved = true;
    if (item.pricingStatus === "invalid") { unresolved = true; continue; }
    const qty = numberValue(item.qty);
    if (qty === null || !Number.isFinite(item.marginAmount)) { unresolved = true; continue; }
    amounts.push(qty * item.marginAmount);
  }
  return sumKnown(amounts, unresolved);
}

function manualTotal(items) {
  const manualItems = items.filter(({ pricingBasis }) => pricingBasis === "manual");
  if (!manualItems.length) return null;
  const amounts = [];
  let unresolved = false;
  for (const item of manualItems) {
    if (item.pricingStatus !== "complete") unresolved = true;
    const qty = numberValue(item.qty);
    if (item.pricingStatus === "invalid" || qty === null || !Number.isFinite(item.baseRate)) {
      unresolved = true;
      continue;
    }
    amounts.push(qty * item.baseRate);
  }
  return sumKnown(amounts, unresolved);
}

function validVatRate(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

export const DEFAULT_VAT_RATE_PERCENT = 15;

export function summarizeBoqFinancials(items = [], { vatRatePercent = DEFAULT_VAT_RATE_PERCENT } = {}) {
  const totals = calculateBoqTotals(items);
  const calculatedItems = totals.items;
  const counts = calculatedItems.reduce((result, item) => {
    result[item.pricingStatus] = (result[item.pricingStatus] || 0) + 1;
    return result;
  }, { complete: 0, provisional: 0, incomplete: 0, invalid: 0 });
  const hasUnresolved = calculatedItems.some((item) => item.pricingStatus !== "complete");
  const totalStatus = !calculatedItems.some((item) => Number.isFinite(item.total) || Number.isFinite(item.provisionalTotal))
    ? "unavailable"
    : hasUnresolved ? "partial" : "complete";
  const excludingVat = totalStatus === "unavailable" || totals.knownSubtotal === null
    ? { amount: null, status: "unavailable" }
    : { amount: totals.knownSubtotal, status: totalStatus };
  const vatRate = validVatRate(vatRatePercent);
  const vatAmount = vatRate === null || excludingVat.amount === null
    ? null
    : excludingVat.amount * (vatRate / 100);
  const includingVatAmount = vatAmount === null ? null : excludingVat.amount + vatAmount;

  return {
    materialCost: categoryTotal(calculatedItems, "materialRate"),
    labourCost: categoryTotal(calculatedItems, "labourRate"),
    otherCost: categoryTotal(calculatedItems, "otherCost"),
    margin: marginTotal(calculatedItems),
    manualRateAmount: manualTotal(calculatedItems),
    manualRateItemCount: calculatedItems.filter(({ pricingBasis }) => pricingBasis === "manual").length,
    excludingVat,
    vatRatePercent: vatRate,
    vatAmount: Number.isFinite(vatAmount) ? vatAmount : null,
    includingVat: Number.isFinite(includingVatAmount)
      ? { amount: includingVatAmount, status: totalStatus }
      : { amount: null, status: "unavailable" },
    vatConfigured: vatRate !== null,
    arithmeticValid: totals.arithmeticValid,
    classification: totals.classification,
    counts,
    outstandingItems: totals.outstandingItems,
  };
}
