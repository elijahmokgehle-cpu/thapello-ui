import { calculateBoqTotals } from "./calculateBoqTotals.js";

export function applyGlobalBoqMargin(items = [], percentage) {
  const value = typeof percentage === "string" && percentage.trim() !== ""
    ? Number(percentage)
    : percentage;
  if (!Number.isFinite(value) || value < 0 || value >= 100) {
    return { items, applied: 0, skipped: items.length, valid: false };
  }
  let applied = 0;
  const updatedItems = items.map((source) => {
    const calculated = calculateBoqTotals([source]).items[0];
    if (
      !["manual", "components"].includes(source.pricingBasis) ||
      calculated.pricingStatus === "invalid" ||
      !Number.isFinite(calculated.baseRate)
    ) return source;
    applied += 1;
    return { ...source, marginPercent: value };
  });
  return {
    items: calculateBoqTotals(updatedItems).items,
    applied,
    skipped: items.length - applied,
    valid: true,
  };
}
