import {
  COMPONENT_APPLICABILITY,
  PRICING_BASES,
  RATE_COMPONENT_FIELDS,
  calculateBoqItem,
  calculateBoqTotals,
} from "./calculateBoqTotals.js";
import {
  calculateMeasuredQuantity,
  getMeasurementRule,
} from "./measureBoqQuantity.js";

const DERIVED_FIELDS = [
  "baseRate",
  "marginAmount",
  "total",
  "provisionalRate",
  "provisionalTotal",
  "pricingStatus",
  "pricingBasisCandidate",
  "measurementStatus",
  "measurementErrors",
];

export const MAX_BOQ_LINE_ITEMS = 50;
export const BOQ_LINE_ITEM_LIMIT_MESSAGE =
  "A BOQ document can contain up to 50 line items. Create a separate document or work package for additional items.";

/**
 * Canonical BOQ item contract.
 *
 * @typedef {Object} BoqItem
 * @property {string} name Authoritative description.
 * @property {number|string} qty Measurement quantity.
 * @property {string} unit Measurement unit.
 * @property {"manual"|"components"|"unresolved"} [pricingBasis] Active pricing basis.
 * @property {number|string} [manualRate] Authoritative manual rate input.
 * @property {number|string} [materialRate] Optional user-provided material component.
 * @property {number|string} [labourRate] Optional user-provided labour component.
 * @property {number|string} [otherCost] Optional user-provided other-cost component.
 * @property {Object} [componentApplicability] Applicability for each rate component.
 * @property {number|string} [rate] Calculated rate or legacy rate input.
 * @property {number|string} [marginPercent] Optional proposed percentage margin.
 * @property {number|string} [baseRate] Calculated rate before margin.
 * @property {number|string} [marginAmount] Calculated margin amount.
 * @property {number|string} [total] Calculated quantity multiplied by rate.
 * @property {boolean} [pricingRequest] Marker for items in the pricing workflow.
 * @property {Object} [pricingRequestSnapshot] Preserved legacy request history.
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

function legacyRequestData(item) {
  const request = item?.pricingRequest;
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return null;
  }
  return request;
}

function getValidationField(message) {
  if (message.startsWith("name ")) return "name";
  if (message.startsWith("qty ")) return "qty";
  if (message.startsWith("unit ")) return "unit";
  if (message.startsWith("Length measurement")) return "measurement.dimensions.length";
  if (message.startsWith("Width measurement")) return "measurement.dimensions.width";
  if (message.startsWith("Depth measurement")) return "measurement.dimensions.depth";
  if (message.startsWith("Length must")) return "measurement.dimensions.length";
  if (message.startsWith("Width must")) return "measurement.dimensions.width";
  if (message.startsWith("Depth must")) return "measurement.dimensions.depth";
  if (message.startsWith("Calculated quantity")) return "measurement.dimensions";
  if (message.startsWith("Dimensions are not supported")) return "unit";
  if (message.startsWith("pricingBasis ")) return "pricingBasis";
  if (message.startsWith("manualRate ")) return "manualRate";
  if (message.startsWith("marginPercent ")) return "marginPercent";
  if (message.startsWith("total ")) return "total";

  const applicabilityField = RATE_COMPONENT_FIELDS.find(
    (field) =>
      message.startsWith(`${field} applicability`) ||
      message.startsWith(`componentApplicability.${field}`)
  );
  if (applicabilityField) {
    return `componentApplicability.${applicabilityField}`;
  }

  const missingDimension = ["length", "width", "depth"].find(
    (field) => message.startsWith(`${field} measurement`)
  );
  if (missingDimension) {
    return `measurement.dimensions.${missingDimension}`;
  }

  const componentField = RATE_COMPONENT_FIELDS.find((field) =>
    message.startsWith(`${field} `)
  );
  return componentField || "pricing";
}

/**
 * Normalize legacy request rows into the single authoritative item contract.
 * Old request fields are retained only as an explicitly historical snapshot.
 *
 * @param {*} item
 * @returns {Object}
 */
export function normalizeBoqItem(item = {}) {
  if (!isObject(item)) return item;
  const source = item;
  const legacyRequest = legacyRequestData(source);
  const normalized = { ...source };

  if (legacyRequest) {
    if (normalized.name === undefined) {
      normalized.name = legacyRequest.description ?? "";
    }
    if (normalized.qty === undefined && legacyRequest.quantity !== undefined) {
      normalized.qty = legacyRequest.quantity;
    }
    if (normalized.unit === undefined && legacyRequest.unit !== undefined) {
      normalized.unit = legacyRequest.unit;
    }
    const pricingInputs = legacyRequest.pricingInputs;
    if (isObject(pricingInputs)) {
      Object.entries(pricingInputs).forEach(([field, value]) => {
        if (normalized[field] === undefined && value !== undefined) {
          normalized[field] = value;
        }
      });
    }
    normalized.pricingRequestSnapshot =
      source.pricingRequestSnapshot ?? { ...legacyRequest };
    normalized.pricingRequest = true;
  }

  for (const field of DERIVED_FIELDS) {
    delete normalized[field];
  }

  const hasLegacyDerivedValues = [
    "baseRate",
    "marginAmount",
    "provisionalRate",
    "provisionalTotal",
    "total",
    "pricingStatus",
  ].some((field) => source[field] !== undefined);
  if (
    normalized.pricingBasis === "manual" &&
    normalized.manualRate === undefined &&
    normalized.rate !== undefined &&
    !hasLegacyDerivedValues
  ) {
    normalized.manualRate = normalized.rate;
    delete normalized.rate;
  } else if (
    normalized.pricingBasis === "manual" ||
    normalized.pricingBasis === "components"
  ) {
    delete normalized.rate;
  }

  if (normalized.quantitySource === "dimensions") {
    delete normalized.qty;
  }

  return normalized;
}

/**
 * Create an editable canonical BOQ row from user inputs.
 *
 * @param {Object} input
 * @returns {Object}
 */
export function createBoqItem(input = {}) {
  return normalizeBoqItem({
    quantitySource: "manual",
    pricingBasis: "unresolved",
    ...input,
  });
}

/**
 * Apply authoritative input changes without carrying stale calculations.
 *
 * @param {Object} item
 * @param {Object} changes
 * @returns {Object}
 */
export function updateBoqItem(item, changes = {}) {
  const current = normalizeBoqItem(item);
  const updated = { ...current, ...changes };
  if (
    changes.quantitySource === "dimensions" &&
    current.quantitySource !== "dimensions"
  ) {
    updated.manualQuantity = current.qty ?? "";
  } else if (
    changes.quantitySource === "manual" &&
    current.quantitySource === "dimensions"
  ) {
    updated.qty = current.manualQuantity ?? "";
    delete updated.manualQuantity;
  }
  if (
    changes.pricingBasis === "manual" &&
    current.manualRate === undefined &&
    current.rate !== undefined
  ) {
    updated.manualRate = current.rate;
  }
  return normalizeBoqItem(updated);
}

export function reorderBoqItems(items, fromIndex, toIndex) {
  if (!Array.isArray(items)) {
    throw new TypeError("items must be an array.");
  }
  if (
    !Number.isSafeInteger(fromIndex) ||
    !Number.isSafeInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    throw new RangeError("BOQ item indexes must refer to existing rows.");
  }
  const reordered = [...items];
  const [item] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, item);
  return reordered;
}

/**
 * Serialize only authoritative item inputs, retaining unknown user fields and
 * legacy ambiguous rates that cannot safely be classified as derived.
 *
 * @param {Object} item
 * @returns {Object}
 */
export function serializeBoqItem(item) {
  const serialized = normalizeBoqItem(item);
  if (serialized?.quantitySource === "dimensions") {
    delete serialized.qty;
  }
  return serialized;
}

export function serializeBoqItems(items = []) {
  return Array.isArray(items) ? items.map(serializeBoqItem) : [];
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
    return {
      valid: false,
      classification: "invalid",
      errors: ["item must be an object"],
      issues: [{ field: "item", message: "item must be an object" }],
    };
  }

  const canonicalItem = normalizeBoqItem(item);
  if (typeof canonicalItem.name !== "string" || canonicalItem.name.trim() === "") {
    errors.push("name must be a non-empty string");
  }

  const calculated = calculateBoqItem(canonicalItem);
  const quantity = toFiniteNumber(canonicalItem.qty);
  if (quantity === null || quantity < 0) {
    errors.push(
      canonicalItem.qty === undefined || canonicalItem.qty === ""
        ? "qty is required"
        : "qty must be a finite non-negative number"
    );
  }

  if (typeof canonicalItem.unit !== "string" || canonicalItem.unit.trim() === "") {
    errors.push("unit must be a non-empty string");
  }
  if (
    canonicalItem.quantitySource !== undefined &&
    !["manual", "dimensions"].includes(canonicalItem.quantitySource)
  ) {
    errors.push("quantitySource must be manual or dimensions");
  }
  if (canonicalItem.quantitySource === "dimensions") {
    const measurement = calculateMeasuredQuantity({
      unit: canonicalItem.unit,
      dimensions: canonicalItem.measurement?.dimensions,
    });
    measurement.errors.forEach((error) => errors.push(error));
    measurement.missingFields.forEach((field) => {
      errors.push(`${field} measurement is required`);
    });
    if (!getMeasurementRule(canonicalItem.unit)) {
      errors.push(`unit ${canonicalItem.unit || "(missing)"} has no supported dimension rule`);
    }
  }

  if (canonicalItem.pricingBasis === undefined) {
    errors.push("pricingBasis must be explicitly selected");
  } else if (!PRICING_BASES.includes(canonicalItem.pricingBasis)) {
    errors.push("pricingBasis must be manual, components, or unresolved");
  }

  if (canonicalItem.pricingBasis === "manual") {
    const manualRate = canonicalItem.manualRate;
    const parsedManualRate = toFiniteNumber(manualRate);
    if (parsedManualRate === null || parsedManualRate < 0) {
      errors.push(
        manualRate === undefined || manualRate === ""
          ? "manualRate is required"
          : "manualRate must be a finite non-negative number"
      );
    }
  }

  if (canonicalItem.pricingBasis === "components") {
    RATE_COMPONENT_FIELDS.forEach((field) => {
      const applicability = canonicalItem.componentApplicability?.[field];
      if (!COMPONENT_APPLICABILITY.includes(applicability)) {
        errors.push(
          `${field} applicability must be applicable, not_applicable, or unresolved`
        );
        return;
      }
      if (applicability !== "applicable") return;

      const value = canonicalItem[field];
      const parsed = toFiniteNumber(value);
      if (parsed === null || parsed < 0) {
        errors.push(
          value === undefined || value === ""
            ? `${field} is required when applicable`
            : `${field} must be a finite non-negative number`
        );
      }
    });
  }

  const marginProvided =
    canonicalItem.marginPercent !== undefined && canonicalItem.marginPercent !== "";
  const marginPercent = toFiniteNumber(canonicalItem.marginPercent);
  if (
    marginProvided &&
    (marginPercent === null || marginPercent < 0 || marginPercent >= 100)
  ) {
    errors.push(
      "marginPercent must be finite, non-negative, and less than 100 when provided"
    );
  }

  if (calculated.pricingStatus === "provisional") {
    if (!canonicalItem.pricingBasis || canonicalItem.pricingBasis === "unresolved") {
      errors.push("pricingBasis must be resolved before confirming this item");
    }
    if (canonicalItem.pricingBasis === "components") {
      RATE_COMPONENT_FIELDS.forEach((field) => {
        if (canonicalItem.componentApplicability?.[field] === "unresolved") {
          errors.push(
            `componentApplicability.${field} must be resolved before confirming this item`
          );
        }
      });
    }
  } else if (
    calculated.pricingStatus === "invalid" &&
    errors.length === 0
  ) {
    errors.push("calculation is invalid or overflows");
  }

  if (canonicalItem.total !== undefined) {
    const total = toFiniteNumber(canonicalItem.total);
    if (total === null || total < 0) {
      errors.push("total must be a finite non-negative number when provided");
    } else if (
      calculated.pricingStatus === "complete" &&
      calculated.total !== total
    ) {
      errors.push("total must equal qty multiplied by rate");
    }
  }

  return {
    valid: errors.length === 0 && calculated.pricingStatus === "complete",
    classification: calculated.pricingStatus,
    errors,
    issues: errors.map((message) => ({
      field: getValidationField(message),
      message,
    })),
  };
}

/**
 * Validate a BOQ item collection without throwing for normal failures.
 *
 * @param {*} items
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateBoqItems(items) {
  if (!Array.isArray(items)) {
    return {
      valid: false,
      classification: "invalid",
      errors: ["items must be an array"],
    };
  }

  const errors = [];
  const exceedsLineItemLimit = items.length > MAX_BOQ_LINE_ITEMS;
  if (exceedsLineItemLimit) errors.push(`items must contain no more than ${MAX_BOQ_LINE_ITEMS} line items`);
  const results = Array.from(items, (item, index) => {
    const result = validateBoqItem(item);
    result.errors.forEach((error) => {
      errors.push(`items[${index}]: ${error}`);
    });
    return result;
  });
  const issues = results.flatMap((result, index) =>
    result.issues.map((issue) => {
      const item = normalizeBoqItem(items[index]);
      return {
        ...issue,
        index,
        ...(items[index]?.id !== undefined ? { id: items[index].id } : {}),
        name: typeof item?.name === "string" ? item.name : "",
      };
    })
  );
  if (exceedsLineItemLimit) {
    issues.push({
      index: null,
      field: "items",
      message: `A BOQ document can contain up to ${MAX_BOQ_LINE_ITEMS} line items.`,
    });
  }

  let classification = results.length === 0
    ? "incomplete"
    : results.some(
    (result) => result.classification === "invalid"
  )
    ? "invalid"
    : results.some((result) => result.classification === "provisional")
      ? "provisional"
      : results.some((result) => result.classification === "incomplete")
        ? "incomplete"
        : "complete";

  if (exceedsLineItemLimit) classification = "invalid";

  const totals = calculateBoqTotals(items.map(normalizeBoqItem));
  if (!totals.arithmeticValid) {
    classification = "invalid";
    errors.push("items produce an arithmetic overflow");
    issues.push({
      index: null,
      field: "total",
      message: "items produce an arithmetic overflow",
    });
  }

  return {
    valid: errors.length === 0 && classification === "complete",
    classification,
    errors,
    issues,
  };
}
