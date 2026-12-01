import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { normalizeBoqItem } from "./boqItemContract.js";

function formatAmount(value, currency) {
  return Number.isFinite(value) ? `${currency}${value.toFixed(2)}` : "Not available";
}

/**
 * Build safe, consistently labelled PDF and spreadsheet values from a BOQ.
 *
 * @param {Array} items
 * @param {string} currency
 * @returns {Object}
 */
export function buildBoqExportData(items = [], currency = "", sections = []) {
  const sectionLabels = new Map(
    (Array.isArray(sections) ? sections : []).map(({ id, label }) => [
      id,
      label,
    ])
  );
  const totals = calculateBoqTotals(
    Array.isArray(items) ? items.map(normalizeBoqItem) : []
  );
  const rows = totals.items.map((item, index) => {
    const confirmed = item.pricingStatus === "complete";
    const candidate =
      item.pricingStatus !== "invalid" &&
      Number.isFinite(item.provisionalRate);
    const lineCandidate =
      item.pricingStatus !== "invalid" &&
      Number.isFinite(item.provisionalTotal);
    const section = item.sectionId
      ? sectionLabels.get(item.sectionId) || `Unregistered section (${item.sectionId})`
      : "Unassigned";

    return [
      index + 1,
      section,
      item.name || "Unnamed item",
      item.qty ?? "Not available",
      item.unit || "Not available",
      item.notes ?? item.customNote ?? "",
      item.pricingStatus,
      confirmed
        ? formatAmount(item.rate, currency)
        : candidate
          ? `${formatAmount(item.provisionalRate, currency)} (provisional)`
          : "Not available",
      confirmed
        ? formatAmount(item.total, currency)
        : lineCandidate
          ? `${formatAmount(item.provisionalTotal, currency)} (provisional)`
          : "Not available",
    ];
  });
  const spreadsheetRows = totals.items.map((item, index) => {
    const confirmed = item.pricingStatus === "complete";
    const candidate = item.pricingStatus !== "invalid";
    const section = item.sectionId
      ? sectionLabels.get(item.sectionId) || `Unregistered section (${item.sectionId})`
      : "Unassigned";
    return [
      index + 1,
      section,
      item.name || "Unnamed item",
      item.qty ?? "Not available",
      item.unit || "Not available",
      item.notes ?? item.customNote ?? "",
      item.pricingStatus,
      confirmed && Number.isFinite(item.rate)
        ? item.rate
        : candidate && Number.isFinite(item.provisionalRate)
          ? item.provisionalRate
          : "Not available",
      confirmed && Number.isFinite(item.total)
        ? item.total
        : candidate && Number.isFinite(item.provisionalTotal)
          ? item.provisionalTotal
          : "Not available",
    ];
  });

  const hasKnownLineAmounts = totals.items.some((item) =>
    item.pricingStatus === "complete"
      ? Number.isFinite(item.total)
      : item.pricingStatus !== "invalid" &&
        Number.isFinite(item.provisionalTotal)
  );
  let summaryLabel;
  let summaryValue;
  let summaryAmount = null;

  if (!totals.arithmeticValid) {
    summaryLabel = "Total unavailable — arithmetic overflow";
    summaryValue = "Not available";
  } else if (totals.classification === "complete") {
    summaryLabel = "Confirmed grand total";
    summaryAmount = totals.confirmedGrandTotal;
    summaryValue = formatAmount(totals.confirmedGrandTotal, currency);
  } else if (totals.classification === "invalid") {
    summaryLabel = "Total unavailable — invalid pricing";
    summaryValue = "Not available";
  } else if (hasKnownLineAmounts) {
    summaryLabel = "Provisional subtotal";
    summaryAmount = totals.provisionalSubtotal;
    summaryValue = formatAmount(totals.provisionalSubtotal, currency);
  } else {
    summaryLabel = "No priced amounts available";
    summaryValue = "Not available";
  }

  return {
    rows,
    spreadsheetRows,
    summaryLabel,
    summaryValue,
    summaryAmount,
    outstandingItems: totals.arithmeticValid
      ? totals.outstandingItems.map((item) => ({
          ...item,
          name: item.name || "Unnamed item",
        }))
      : totals.items
          .map((item, index) => ({ item, index }))
          .filter(({ item }) =>
            Number.isFinite(item.total) ||
            Number.isFinite(item.provisionalTotal)
          )
          .map(({ item, index }) => ({
            index,
            ...(item.id !== undefined ? { id: item.id } : {}),
            name: item.name || "Unnamed item",
            classification: "arithmetic overflow",
          })),
  };
}
