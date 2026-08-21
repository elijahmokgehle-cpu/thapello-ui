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
    const rate = Number(item.rate ?? 0);
    const total =
      Number.isFinite(quantity) &&
      quantity >= 0 &&
      Number.isFinite(rate) &&
      rate >= 0
      ? quantity * rate
      : 0;

    return { ...item, total };
  });

  const grandTotal = calculatedItems.reduce(
    (sum, item) => sum + item.total,
    0
  );

  return { items: calculatedItems, grandTotal };
}
