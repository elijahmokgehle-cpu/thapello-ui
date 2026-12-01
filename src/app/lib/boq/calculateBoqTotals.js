import { calculateMeasuredQuantity } from "./measureBoqQuantity.js";

export const RATE_COMPONENT_FIELDS = [
  "materialRate",
  "labourRate",
  "otherCost",
];

export const PRICING_BASES = ["manual", "components", "unresolved"];
export const COMPONENT_APPLICABILITY = [
  "applicable",
  "not_applicable",
  "unresolved",
];

function isDefined(value) {
  return value !== undefined;
}

function parseNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? { value, state: "valid" } : { state: "invalid" };
  }
  if (value === null) return { state: "invalid" };
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number)
      ? { value: number, state: "valid" }
      : { state: "invalid" };
  }
  return { state: "missing" };
}

function parseNonNegative(value) {
  const parsed = parseNumber(value);
  if (parsed.state === "valid" && parsed.value < 0) {
    return { state: "invalid" };
  }
  return parsed;
}

function addFinite(left, right) {
  const result = left + right;
  return Number.isFinite(result) ? result : null;
}

function applyMargin(baseRate, marginValue) {
  if (marginValue === undefined || marginValue === "") {
    return { marginPercent: 0, marginAmount: 0, rate: baseRate };
  }

  const parsed = parseNumber(marginValue);
  if (
    parsed.state !== "valid" ||
    parsed.value < 0 ||
    parsed.value >= 100
  ) {
    return { state: "invalid" };
  }

  const marginAmount =
    (baseRate * parsed.value) / (100 - parsed.value);
  const rate = baseRate + marginAmount;
  if (!Number.isFinite(marginAmount) || !Number.isFinite(rate)) {
    return { state: "invalid" };
  }
  return { marginPercent: parsed.value, marginAmount, rate };
}

export function calculateRateWithMargin(baseRate, marginPercent) {
  const parsedBaseRate = parseNonNegative(baseRate);
  if (parsedBaseRate.state !== "valid") {
    return {
      status: "invalid",
      errors: ["baseRate must be a finite, non-negative number"],
    };
  }

  const margin = applyMargin(parsedBaseRate.value, marginPercent);
  if (margin.state === "invalid") {
    return {
      status: "invalid",
      errors: ["marginPercent must be finite, non-negative, and less than 100"],
    };
  }

  return {
    status: "calculated",
    baseRate: parsedBaseRate.value,
    marginPercent: margin.marginPercent,
    marginAmount: margin.marginAmount,
    rate: margin.rate,
    method: "gross-margin-on-selling-price",
  };
}

function itemIdentity(item, index) {
  return {
    index,
    ...(item.id !== undefined ? { id: item.id } : {}),
    name: typeof item.name === "string" ? item.name : "",
  };
}

/**
 * Calculate and classify one BOQ row.
 *
 * pricingBasis is "manual", "components", or "unresolved".
 * componentApplicability has materialRate, labourRate, and otherCost keys;
 * each value is "applicable", "not_applicable", or "unresolved".
 * pricingStatus is complete, incomplete, provisional, or invalid.
 *
 * @param {Object} item
 * @returns {Object} A recalculated copy with pricingStatus and safe derived values.
 */
export function calculateBoqItem(item) {
  const malformedItem =
    !item || typeof item !== "object" || Array.isArray(item);
  const source = !malformedItem
    ? item
    : {};
  const result = { ...source };
  for (const field of [
    "baseRate",
    "marginAmount",
    "rate",
    "total",
    "provisionalRate",
    "provisionalTotal",
    "pricingStatus",
    "pricingBasisCandidate",
    "measurementStatus",
    "measurementErrors",
  ]) {
    delete result[field];
  }

  const measurement = source.quantitySource === "dimensions"
    ? calculateMeasuredQuantity({
        unit: source.unit,
        dimensions: source.measurement?.dimensions,
      })
    : null;
  if (measurement) {
    result.measurementStatus = measurement.status;
    result.measurementErrors = measurement.errors;
    if (measurement.status === "complete") {
      result.qty = measurement.quantity;
    } else {
      delete result.qty;
    }
  }

  const basis = source.pricingBasis;
  const explicitBasis = PRICING_BASES.includes(basis);
  const invalidBasis = basis !== undefined && !explicitBasis;
  const invalidQuantitySource =
    source.quantitySource !== undefined &&
    !["manual", "dimensions"].includes(source.quantitySource);
  const hasComponents = RATE_COMPONENT_FIELDS.some((field) =>
    isDefined(source[field])
  );
  const legacyRateSupplied =
    source.rate !== undefined && source.rate !== "";
  const legacyManualCandidate =
    basis === undefined && !hasComponents && legacyRateSupplied;

  let classification = "complete";
  let baseRate = null;
  let rate = null;
  let marginAmount = null;
  let pricingBasisCandidate;
  let hasSupportedBase = false;
  let invalidInput = malformedItem || invalidBasis || invalidQuantitySource;
  let unresolved = false;
  let incomplete = false;

  if (legacyManualCandidate) {
    pricingBasisCandidate = "manual";
    unresolved = true;
    const parsed = parseNonNegative(source.rate);
    if (parsed.state === "valid") {
      baseRate = parsed.value;
      hasSupportedBase = true;
    } else if (parsed.state === "invalid") {
      invalidInput = true;
    } else {
      incomplete = true;
    }
  } else if (!explicitBasis || basis === "unresolved") {
    unresolved = true;

    // Without an explicit basis, mixed legacy inputs are intentionally not
    // combined: neither the manual rate nor components are known to be active.
  } else if (basis === "manual") {
    const canUseLegacyRate =
      source.pricingBasisCandidate === "manual" ||
      (source.baseRate === undefined &&
        source.marginAmount === undefined &&
        source.provisionalRate === undefined);
    const manualInput = source.manualRate !== undefined
      ? source.manualRate
      : canUseLegacyRate
        ? source.rate
        : undefined;
    const parsed = parseNonNegative(manualInput);
    if (parsed.state === "valid") {
      baseRate = parsed.value;
      hasSupportedBase = true;
      result.manualRate = source.manualRate !== undefined
        ? source.manualRate
        : source.rate;
    } else if (parsed.state === "invalid") {
      invalidInput = true;
    } else {
      incomplete = true;
    }

    if (
      source.rate !== undefined &&
      source.manualRate === undefined &&
      canUseLegacyRate
    ) {
      result.manualRate = source.rate;
    }
  } else if (basis === "components") {
    let supportedBase = 0;
    let applicableCount = 0;
    let hasValidApplicableValue = false;
    for (const field of RATE_COMPONENT_FIELDS) {
      const applicability = source.componentApplicability?.[field];
      if (applicability === "not_applicable") continue;
      if (applicability === undefined || applicability === "unresolved") {
        unresolved = true;
        continue;
      }
      if (applicability !== "applicable") {
        invalidInput = true;
        continue;
      }

      applicableCount += 1;
      const parsed = parseNonNegative(source[field]);
      if (parsed.state === "valid") {
        const sum = addFinite(supportedBase, parsed.value);
        if (sum === null) {
          invalidInput = true;
        } else {
          supportedBase = sum;
          hasValidApplicableValue = true;
        }
      } else if (parsed.state === "missing") {
        incomplete = true;
      } else {
        invalidInput = true;
      }
    }

    if (!unresolved && applicableCount === 0 && !invalidInput) {
      baseRate = 0;
      hasSupportedBase = true;
    } else if (hasValidApplicableValue) {
      baseRate = supportedBase;
      hasSupportedBase = true;
    }
  }

  const pricingInputInvalid = invalidInput;
  const quantity = parseNonNegative(
    measurement
      ? measurement.status === "complete"
        ? measurement.quantity
        : undefined
      : source.qty
  );
  if (measurement?.status === "invalid") invalidInput = true;
  if (quantity.state === "invalid") invalidInput = true;
  if (quantity.state === "missing") incomplete = true;
  if (source.name === undefined) incomplete = true;
  else if (typeof source.name !== "string") invalidInput = true;
  else if (source.name.trim() === "") incomplete = true;

  if (source.unit === undefined) incomplete = true;
  else if (typeof source.unit !== "string") invalidInput = true;
  else if (source.unit.trim() === "") incomplete = true;

  let margin = null;
  if (hasSupportedBase && !pricingInputInvalid) {
    margin = calculateRateWithMargin(baseRate, source.marginPercent);
    if (margin.status === "invalid") invalidInput = true;
    else {
      marginAmount = margin.marginAmount;
      rate = margin.rate;
    }
  } else if (
    source.marginPercent !== undefined &&
    source.marginPercent !== ""
  ) {
    const parsedMargin = parseNumber(source.marginPercent);
    if (
      parsedMargin.state !== "valid" ||
      parsedMargin.value < 0 ||
      parsedMargin.value >= 100
    ) {
      invalidInput = true;
    }
  }

  if (invalidInput) classification = "invalid";
  else if (unresolved) classification = "provisional";
  else if (incomplete) classification = "incomplete";

  if (hasSupportedBase && Number.isFinite(baseRate)) {
    result.baseRate = baseRate;
  }
  if (marginAmount !== null && classification !== "invalid") {
    result.marginAmount = marginAmount;
  }

  if (classification === "complete" && rate !== null) {
    result.rate = rate;
    if (quantity.state === "valid") {
      const total = quantity.value * rate;
      if (Number.isFinite(total)) result.total = total;
      else classification = "invalid";
    }
  } else if (rate !== null) {
    result.provisionalRate = rate;
    if (quantity.state === "valid") {
      const provisionalTotal = quantity.value * rate;
      if (Number.isFinite(provisionalTotal)) {
        result.provisionalTotal = provisionalTotal;
      } else {
        classification = "invalid";
      }
    }
  }

  if (classification !== "complete") {
    delete result.rate;
    delete result.total;
  }
  if (legacyManualCandidate && source.rate !== undefined) {
    result.rate = source.rate;
  } else if (basis === "unresolved" || !explicitBasis) {
    if (source.rate !== undefined) result.rate = source.rate;
  }
  if (pricingBasisCandidate) result.pricingBasisCandidate = pricingBasisCandidate;
  result.pricingStatus = classification;
  return result;
}

/**
 * Resolve an item's base and final rate without mutating its inputs.
 * For provisional items, rate is the calculated candidate and classification
 * indicates that it is not confirmed pricing.
 *
 * @param {Object} item
 * @returns {{ baseRate: number|null, marginAmount: number|null, rate: number|null, classification: string }}
 */
export function calculateBoqPricing(item) {
  const calculated = calculateBoqItem(item);
  return {
    baseRate: calculated.baseRate ?? null,
    marginAmount: calculated.marginAmount ?? null,
    rate: calculated.provisionalRate ?? calculated.rate ?? null,
    classification: calculated.pricingStatus,
  };
}

export function calculateBoqRate(item) {
  return calculateBoqPricing(item).baseRate;
}

export function classifyBoqItem(item) {
  return calculateBoqItem(item).pricingStatus;
}

/**
 * Calculate row amounts and report confirmed/provisional BOQ totals.
 *
 * grandTotal remains the known numeric sum for compatibility. Consumers must
 * use confirmedGrandTotal or provisionalSubtotal to label that amount.
 *
 * @param {Array} items
 * @returns {Object}
 */
export function calculateBoqTotals(items = []) {
  const sourceItems = Array.isArray(items) ? items : [];
  const calculatedItems = Array.from(sourceItems, (item) =>
    calculateBoqItem(item)
  );
  let knownSubtotal = 0;
  let arithmeticValid = true;

  for (let index = 0; index < calculatedItems.length; index += 1) {
    const item = calculatedItems[index];
    const contribution = item.pricingStatus === "complete"
      ? item.total
      : item.provisionalTotal;
    if (contribution === undefined || contribution === null) continue;

    const next = addFinite(knownSubtotal, contribution);
    if (next === null) {
      arithmeticValid = false;
      break;
    }
    knownSubtotal = next;
  }

  const allComplete =
    calculatedItems.length > 0 &&
    calculatedItems.every((item) => item.pricingStatus === "complete");
  const confirmed =
    arithmeticValid && allComplete ? knownSubtotal : null;
  const outstandingItems = calculatedItems
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.pricingStatus !== "complete")
    .map(({ item, index }) => ({
      ...itemIdentity(item, index),
      classification: item.pricingStatus,
    }));

  return {
    items: calculatedItems,
    grandTotal: arithmeticValid ? knownSubtotal : null,
    confirmedGrandTotal: confirmed,
    provisionalSubtotal:
      arithmeticValid && !allComplete ? knownSubtotal : null,
    knownSubtotal: arithmeticValid ? knownSubtotal : null,
    classification: arithmeticValid
      ? allComplete
        ? "complete"
        : outstandingItems.some((item) => item.classification === "invalid")
          ? "invalid"
          : outstandingItems.some((item) => item.classification === "provisional")
            ? "provisional"
            : "incomplete"
      : "invalid",
    arithmeticValid,
    arithmeticError: arithmeticValid ? null : "grand-total-overflow",
    outstandingItems,
  };
}
