const MEASUREMENT_RULES = Object.freeze({
  m: Object.freeze({
    id: "length",
    label: "Length",
    dimensions: Object.freeze(["length"]),
    unitLabel: "metres",
  }),
  "m²": Object.freeze({
    id: "area",
    label: "Area",
    dimensions: Object.freeze(["length", "width"]),
    unitLabel: "metres",
  }),
  "m³": Object.freeze({
    id: "volume",
    label: "Volume",
    dimensions: Object.freeze(["length", "width", "depth"]),
    unitLabel: "metres",
  }),
});

const DIMENSION_LABELS = Object.freeze({
  length: "Length",
  width: "Width",
  depth: "Depth",
});

function parseDimension(value, field) {
  if (value === undefined || value === null || value === "") {
    return { state: "missing", field };
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { state: "invalid", field };
  }
  return { state: "valid", value: parsed, field };
}

/**
 * Return the explicitly supported metric rule for a BOQ unit.
 *
 * @param {string} unit
 * @returns {Object|null}
 */
export function getMeasurementRule(unit) {
  return MEASUREMENT_RULES[unit] ?? null;
}

/**
 * Calculate quantities only from explicit length-based dimensions in metres.
 *
 * @param {Object} input
 * @param {string} input.unit
 * @param {Object} input.dimensions
 * @returns {{ status: string, quantity?: number, missingFields: string[], errors: string[] }}
 */
export function calculateMeasuredQuantity({
  unit,
  dimensions = {},
} = {}) {
  const rule = getMeasurementRule(unit);
  if (!rule) {
    return {
      status: "invalid",
      missingFields: [],
      errors: [`Dimensions are not supported for unit "${unit || "unspecified"}".`],
    };
  }

  const parsed = rule.dimensions.map((field) =>
    parseDimension(dimensions[field], field)
  );
  const missingFields = parsed
    .filter((entry) => entry.state === "missing")
    .map((entry) => entry.field);
  const invalidFields = parsed
    .filter((entry) => entry.state === "invalid")
    .map((entry) => entry.field);

  if (invalidFields.length > 0) {
    return {
      status: "invalid",
      missingFields,
      errors: invalidFields.map(
        (field) => `${DIMENSION_LABELS[field]} must be a finite, non-negative number.`
      ),
    };
  }
  if (missingFields.length > 0) {
    return {
      status: "incomplete",
      missingFields,
      errors: [],
    };
  }

  const quantity = parsed.reduce(
    (product, entry) => product * entry.value,
    1
  );
  if (!Number.isFinite(quantity)) {
    return {
      status: "invalid",
      missingFields: [],
      errors: ["Calculated quantity exceeds the supported numeric range."],
    };
  }

  return {
    status: "complete",
    quantity,
    missingFields: [],
    errors: [],
  };
}
