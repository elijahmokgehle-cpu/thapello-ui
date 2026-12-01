export const REFERENCE_SOURCE_TYPES = [
  "published_reference",
  "historical_project",
  "supplier_quote",
  "tender_rate",
  "internal_rate",
  "verified_external_source",
];

const REQUIRED_FIELDS = ["id", "description", "unit"];

const OPTIONAL_FIELDS = [
  "category",
  "currency",
  "specification",
  "sourceName",
  "sourceReference",
  "sourceVersion",
  "effectiveDate",
  "capturedDate",
  "country",
  "region",
  "province",
  "city",
  "locationScope",
  "projectType",
  "buildingCategory",
  "constructionMethod",
  "qualityLevel",
  "constructionComplexity",
  "labourIntensity",
  "costLevel",
  "materialProfile",
  "inclusions",
  "exclusions",
  "notes",
  "verified",
  "verificationDate",
  "verificationMethod",
];

function normalizeString(value) {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ")
    : value;
}

function normalizeOptionalString(value) {
  const normalized = normalizeString(value);
  return normalized === "" ? undefined : normalized;
}

function normalizeNumber(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const normalized = Number(value);
    return Number.isFinite(normalized) ? normalized : value;
  }
  return value;
}

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, copy(entry)]));
  }
  return value;
}

function normalizeDate(value) {
  return normalizeOptionalString(value);
}

/**
 * Normalize a reference record without inventing values or repairing meaning.
 *
 * @param {Object} input
 * @returns {Object}
 */
export function normalizeReferenceRate(input = {}) {
  const reference = {};
  REQUIRED_FIELDS.forEach((field) => {
    reference[field] = normalizeString(input[field] ?? "");
  });

  OPTIONAL_FIELDS.forEach((field) => {
    const value = input[field];
    if (value === undefined || value === null || value === "") return;
    if (["rate", "verified"].includes(field)) return;
    if (["effectiveDate", "capturedDate", "verificationDate"].includes(field)) {
      reference[field] = normalizeDate(value);
    } else if (field === "materialProfile") {
      reference[field] = Array.isArray(value)
        ? value.map(normalizeString).filter(Boolean)
        : value;
    } else {
      reference[field] = Array.isArray(value)
        ? value.map(copy)
        : normalizeOptionalString(value);
    }
  });

  if (input.sourceType !== undefined) reference.sourceType = normalizeOptionalString(input.sourceType);
  if (input.rate !== undefined) reference.rate = normalizeNumber(input.rate);
  if (input.rateRange !== undefined) {
    reference.rateRange = {
      low: normalizeNumber(input.rateRange?.low),
      high: normalizeNumber(input.rateRange?.high),
    };
  }
  if (input.verified !== undefined) reference.verified = input.verified;
  return reference;
}

function validNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validDate(value, field, errors) {
  if (value === undefined) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    errors.push(`${field} must be a valid ISO date`);
    return;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    errors.push(`${field} must be a valid ISO date`);
  }
}

/**
 * Validate a normalized or raw reference record without silently repairing it.
 *
 * @param {Object} input
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateReferenceRate(input = {}) {
  const reference = normalizeReferenceRate(input);
  const errors = [];
  if (!reference.id) errors.push("id is required");
  if (!reference.description) errors.push("description is required");
  if (!reference.unit) errors.push("unit is required");
  if (!REFERENCE_SOURCE_TYPES.includes(reference.sourceType)) {
    errors.push("sourceType is required and must be supported");
  }

  const hasRate = reference.rate !== undefined;
  const hasRange = reference.rateRange !== undefined;
  if (!hasRate && !hasRange) errors.push("provide either a valid rate or a valid rateRange");
  if (hasRate && !validNonNegativeNumber(reference.rate)) errors.push("rate must be a finite, non-negative number");
  if (hasRate && hasRange) errors.push("provide either rate or rateRange, not both");
  if (hasRange) {
    if (!validNonNegativeNumber(reference.rateRange.low)) errors.push("rateRange.low must be a finite, non-negative number");
    if (!validNonNegativeNumber(reference.rateRange.high)) errors.push("rateRange.high must be a finite, non-negative number");
    if (
      validNonNegativeNumber(reference.rateRange.low) &&
      validNonNegativeNumber(reference.rateRange.high) &&
      reference.rateRange.high < reference.rateRange.low
    ) errors.push("rateRange.high must be greater than or equal to rateRange.low");
  }

  ["effectiveDate", "capturedDate", "verificationDate"].forEach((field) =>
    validDate(reference[field], field, errors)
  );
  if (reference.verified !== undefined && typeof reference.verified !== "boolean") {
    errors.push("verified must be a boolean");
  }
  ["currency", "specification", "country", "region", "province", "city"].forEach((field) => {
    if (reference[field] !== undefined && typeof reference[field] !== "string") {
      errors.push(`${field} must be a string when supplied`);
    }
  });
  if (
    reference.locationScope !== undefined &&
    typeof reference.locationScope !== "string"
  ) {
    errors.push("locationScope must be a string when supplied");
  }
  if (reference.locationScope !== undefined && !["country", "region", "province", "city"].includes(reference.locationScope)) {
    errors.push("locationScope must be country, region, province, or city");
  }
  return { valid: errors.length === 0, errors };
}

export { REQUIRED_FIELDS, OPTIONAL_FIELDS };