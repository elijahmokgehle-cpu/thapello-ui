import { calculateBoqPricing } from "./calculateBoqTotals.js";

/**
 * Canonical BOQ item contract.
 *
 * @typedef {Object} BoqItem
 * @property {string} name Identity and human-readable item name.
 * @property {number|string} qty Measurement quantity.
 * @property {string} unit Measurement unit.
 * @property {number|string} rate Pricing rate.
 * @property {number|string} [materialRate] Optional user-provided material component.
 * @property {number|string} [labourRate] Optional user-provided labour component.
 * @property {number|string} [otherCost] Optional user-provided other-cost component.
 * @property {number|string} [marginPercent] Optional proposed percentage margin.
 * @property {number|string} [baseRate] Calculated rate before margin.
 * @property {number|string} [marginAmount] Calculated margin amount.
 * @property {number|string} [total] Calculated quantity multiplied by rate.
 */

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function toFiniteNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : null;
  }

  return null;
}

/**
 * Validate one BOQ item without changing it or calculating a replacement.
 *
 * @param {*} item
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateBoqItem(item) {
  const errors = [];

  if (!isObject(item)) {
    return { valid: false, errors: ["item must be an object"] };
  }

  if (typeof item.name !== "string" || item.name.trim() === "") {
    errors.push("name must be a non-empty string");
  }

  const quantity = toFiniteNumber(item.qty);
  if (quantity === null || quantity < 0) {
    errors.push("qty must be a finite non-negative number");
  }

  if (typeof item.unit !== "string" || item.unit.trim() === "") {
    errors.push("unit must be a non-empty string");
  }

  const rate = toFiniteNumber(item.rate);
  if (rate === null || rate < 0) {
    errors.push("rate must be a finite non-negative number");
  }

  ["materialRate", "labourRate", "otherCost"].forEach((field) => {
    if (
      item[field] !== undefined &&
      item[field] !== "" &&
      toFiniteNumber(item[field]) === null
    ) {
      errors.push(`${field} must be a finite non-negative number when provided`);
    } else if (
      item[field] !== undefined &&
      item[field] !== "" &&
      toFiniteNumber(item[field]) < 0
    ) {
      errors.push(`${field} must be a finite non-negative number when provided`);
    }
  });

  const marginProvided =
    item.marginPercent !== undefined && item.marginPercent !== "";
  const marginPercent = toFiniteNumber(item.marginPercent);
  if (
    marginProvided &&
    (marginPercent === null || marginPercent < 0 || marginPercent >= 100)
  ) {
    errors.push(
      "marginPercent must be finite, non-negative, and less than 100 when provided"
    );
  }

  const pricing = calculateBoqPricing(item);
  if (pricing.baseRate === null) {
    errors.push("rate components must be finite non-negative numbers");
  } else if (pricing.rate !== null && rate !== null && pricing.rate !== rate) {
    errors.push("rate must equal the calculated final rate");
  }

  if (item.total !== undefined) {
    const total = toFiniteNumber(item.total);
    if (total === null || total < 0) {
      errors.push("total must be a finite non-negative number when provided");
    } else if (
      quantity !== null &&
      pricing.rate !== null &&
      total !== quantity * pricing.rate
    ) {
      errors.push("total must equal qty multiplied by rate");
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a BOQ item collection without throwing for normal failures.
 *
 * @param {*} items
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateBoqItems(items) {
  if (!Array.isArray(items)) {
    return { valid: false, errors: ["items must be an array"] };
  }

  const errors = [];
  items.forEach((item, index) => {
    const result = validateBoqItem(item);
    result.errors.forEach((error) => {
      errors.push(`items[${index}]: ${error}`);
    });
  });

  return { valid: errors.length === 0, errors };
}
