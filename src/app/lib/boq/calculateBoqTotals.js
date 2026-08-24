const RATE_COMPONENT_FIELDS = ["materialRate", "labourRate", "otherCost"];

function hasRateBreakdown(item) {
  return RATE_COMPONENT_FIELDS.some(
    (field) => item[field] !== undefined && item[field] !== ""
  );
}

/**
 * Resolve a manual item's effective rate.
 *
 * Items without rate components retain their existing rate. When any
 * component is supplied, the effective rate is the sum of the supplied
 * material, labour, and other-cost values.
 *
 * @param {Object} item
 * @returns {number|null}
 */
export function calculateBoqRate(item = {}) {
  if (!hasRateBreakdown(item)) {
    const rate = Number(item.rate ?? 0);
    return Number.isFinite(rate) && rate >= 0 ? rate : null;
  }

  const components = RATE_COMPONENT_FIELDS.map((field) =>
    item[field] === "" || item[field] === undefined
      ? 0
      : Number(item[field])
  );

  return components.every(
    (component) => Number.isFinite(component) && component >= 0
  )
    ? components.reduce((sum, component) => sum + component, 0)
    : null;
}

/**
 * Calculate line totals and the grand total for BOQ items.
 *
 * This function does not create or infer quantities or rates. Missing or
 * non-numeric quantity/rate values contribute zero to the calculation.
 *
 * @param {Array} items
 * @returns {{ items: Array, grandTotal: number }}
 */
export function calculateBoqTotals(items = []) {
  const sourceItems = Array.isArray(items) ? items : [];
  const calculatedItems = sourceItems.map((item) => {
    const quantity = Number(item.qty ?? 0);
    const rate = calculateBoqRate(item);
    const total =
      Number.isFinite(quantity) &&
      quantity >= 0 &&
      rate !== null
      ? quantity * rate
      : 0;

    return { ...item, ...(rate !== null ? { rate } : {}), total };
  });

  const grandTotal = calculatedItems.reduce(
    (sum, item) => sum + item.total,
    0
  );

  return { items: calculatedItems, grandTotal };
}
