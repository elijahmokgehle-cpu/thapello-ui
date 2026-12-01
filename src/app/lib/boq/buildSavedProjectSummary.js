import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { normalizeBoqItem } from "./boqItemContract.js";

function finiteAmount(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Derive a saved-project display without treating legacy totals as confirmed.
 *
 * @param {Object} project
 * @returns {{ label: string, amount: number|null }}
 */
export function buildSavedProjectSummary(project = {}) {
  if (Array.isArray(project.boq) && project.boq.length > 0) {
    const totals = calculateBoqTotals(project.boq.map(normalizeBoqItem));
    if (!totals.arithmeticValid || totals.classification === "invalid") {
      return { label: "Total unavailable", amount: null };
    }
    if (totals.classification === "complete") {
      return {
        label: "Confirmed grand total",
        amount: totals.confirmedGrandTotal,
      };
    }
    const hasPricedAmounts = totals.items.some((item) =>
      item.pricingStatus === "complete"
        ? Number.isFinite(item.total)
        : item.pricingStatus !== "invalid" &&
          Number.isFinite(item.provisionalTotal)
    );
    if (!hasPricedAmounts) {
      return { label: "No priced amounts available", amount: null };
    }
    return {
      label: "Provisional subtotal",
      amount: totals.provisionalSubtotal,
    };
  }

  const legacyAmount = finiteAmount(project.grandTotal);
  return {
    label: legacyAmount === null
      ? "Saved total unavailable"
      : "Saved total (status unknown)",
    amount: legacyAmount,
  };
}
