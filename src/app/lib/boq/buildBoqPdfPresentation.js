import { calculateBoqTotals } from "./calculateBoqTotals.js";

function formatAmount(value, currency) {
  return Number.isFinite(value) ? `${currency}${value.toFixed(2)}` : "Not available";
}

function componentRate(item, field, currency) {
  const applicability = item.componentApplicability?.[field];
  if (applicability === "not_applicable") return "Not applicable";
  const value = item[field];
  const numericValue = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : NaN;
  if (applicability === "applicable" && Number.isFinite(numericValue) && numericValue >= 0) {
    return formatAmount(numericValue, currency);
  }
  return "Not available";
}

export function buildBoqPdfPresentation({
  items = [],
  sections = [],
  currency = "R",
  presentation = "internal",
} = {}) {
  if (!Array.isArray(items)) throw new TypeError("BOQ items must be an array.");
  const calculatedItems = calculateBoqTotals(items).items;
  const sectionLabels = new Map(
    (Array.isArray(sections) ? sections : []).map(({ id, label }) => [id, label])
  );

  if (presentation === "external") {
    return {
      title: "External Submission",
      filename: "Thapello_BOQ_External_Submission.pdf",
      headers: ["No.", "Item description", "Quantity", "Unit", "Final unit rate", "Line amount"],
      rows: calculatedItems.map((item, index) => [
        index + 1,
        item.name || "Unnamed item",
        item.qty ?? "Not available",
        item.unit || "Not available",
        item.pricingStatus === "complete"
          ? formatAmount(item.rate, currency)
          : "Not confirmed",
        item.pricingStatus === "complete"
          ? formatAmount(item.total, currency)
          : "Not confirmed",
      ]),
    };
  }

  if (presentation !== "internal") {
    throw new TypeError("Choose an internal or external BOQ PDF presentation.");
  }

  return {
    title: "Internal Release",
    filename: "Thapello_BOQ_Internal_Release.pdf",
    headers: [
      "No.",
      "Section",
      "Item description",
      "Qty",
      "Unit",
      "Pricing basis",
      "Material rate",
      "Labour rate",
      "Other cost rate",
      "Base rate",
      "Margin",
      "Margin %",
      "Final rate",
      "Line amount",
      "Status",
      "Notes / assumptions",
    ],
    rows: calculatedItems.map((item, index) => [
      index + 1,
      sectionLabels.get(item.sectionId) || "Unassigned",
      item.name || "Unnamed item",
      item.qty ?? "Not available",
      item.unit || "Not available",
      item.pricingBasis === "components"
        ? "Cost components"
        : item.pricingBasis === "manual"
          ? "Manual rate"
          : "Unresolved",
      componentRate(item, "materialRate", currency),
      componentRate(item, "labourRate", currency),
      componentRate(item, "otherCost", currency),
      Number.isFinite(item.baseRate)
        ? formatAmount(item.baseRate, currency)
        : "Not available",
      Number.isFinite(item.marginAmount)
        ? formatAmount(item.marginAmount, currency)
        : "Not available",
      Number.isFinite(item.marginPercent)
        ? `${item.marginPercent.toFixed(2)}%`
        : "Not available",
      item.pricingStatus === "complete"
        ? formatAmount(item.rate, currency)
        : Number.isFinite(item.provisionalRate)
          ? `${formatAmount(item.provisionalRate, currency)} (provisional)`
          : "Not confirmed",
      item.pricingStatus === "complete"
        ? formatAmount(item.total, currency)
        : Number.isFinite(item.provisionalTotal)
          ? `${formatAmount(item.provisionalTotal, currency)} (provisional)`
          : "Not confirmed",
      item.pricingStatus,
      item.notes ?? item.customNote ?? "",
    ]),
  };
}
