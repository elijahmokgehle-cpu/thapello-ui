import {
  REFERENCE_SOURCE_TYPES,
  normalizeReferenceRate,
  validateReferenceRate,
} from "./referenceRateContract.js";

export const BENCHMARK_SOURCE_TYPES = REFERENCE_SOURCE_TYPES;

const MATCH_FIELDS = [
  ["projectType", "projectProfile.projectType"],
  ["buildingCategory", "projectProfile.buildingCategory"],
  ["constructionMethod", "projectProfile.constructionMethod"],
  ["qualityLevel", "projectProfile.qualityLevel"],
  ["constructionComplexity", "intelligence.constructionComplexity"],
  ["labourIntensity", "intelligence.labourIntensity"],
  ["costLevel", "intelligence.costLevel"],
  ["materialProfile", "intelligence.materialProfile"],
  ["specification", "request.specification"],
  ["currency", "request.currency"],
];

function copy(value) {
  if (Array.isArray(value)) return value.map((entry) => copy(entry));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, copy(entry)])
    );
  }
  return value;
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function normalizeText(value) {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").toLowerCase()
    : "";
}

/**
 * Build a serializable reference rate without applying it to BOQ pricing.
 *
 * @param {Object} input
 * @returns {Object}
 */
export function buildBenchmarkRate(input = {}) {
  const applicability = copy(input.applicability || {});
  const reference = normalizeReferenceRate({
    ...input,
    sourceName: input.sourceName ?? input.source,
    ...applicability,
    category: input.category ?? applicability.buildingCategory,
  });
  return reference;
}

/**
 * Validate the reference-rate shape without treating it as a BOQ rate.
 *
 * @param {Object} benchmark
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateBenchmarkRate(benchmark = {}) {
  return validateReferenceRate(benchmark);
}

function contextValue(context, path) {
  return path.split(".").reduce((value, key) => value?.[key], context);
}

function benchmarkValue(benchmark, field) {
  return benchmark[field] ??
    (field === "buildingCategory" ? benchmark.category : undefined);
}

function valuesMatch(expected, actual, field) {
  if (field === "currency" || field === "specification") {
    return typeof expected === "string" &&
      typeof actual === "string" &&
      expected.trim().replace(/\s+/g, " ").toLowerCase() ===
        actual.trim().replace(/\s+/g, " ").toLowerCase();
  }
  if (field !== "materialProfile") return expected === actual;
  if (!Array.isArray(expected) || !Array.isArray(actual)) return false;
  return actual.some((value) => expected.includes(value));
}

function contextualRelevance(expected, actual, field) {
  if (!hasValue(expected) && !hasValue(actual)) return "Unknown";
  if (!hasValue(expected) || !hasValue(actual)) return "Missing";
  return valuesMatch(expected, actual, field) ? "Match" : "Mismatch";
}

function formatField(field) {
  return field.replace(/([A-Z])/g, " $1").replace(/^./, (value) => value.toUpperCase());
}

function getLocationMatch(contextLocation, benchmark) {
  const fields = ["country", "region", "province", "city"];
  if (!contextLocation) return { relevance: "Unknown", fields: [] };
  const comparableFields = fields.filter(
    (field) => hasValue(contextLocation[field]) && hasValue(benchmark[field])
  );
  if (comparableFields.some((field) =>
    normalizeText(contextLocation[field]) !== normalizeText(benchmark[field])
  )) {
    return { relevance: "Mismatch", fields: [] };
  }
  if (comparableFields.length === 0) return { relevance: "Unknown", fields: [] };
  return {
    relevance: comparableFields.includes("city") ? "Exact location" : "Broader location",
    fields: comparableFields,
  };
}

function dateStatus(effectiveDate, asOfDate) {
  if (!effectiveDate) return "Date unavailable";
  if (!asOfDate) return "Dated reference";
  const ageInDays = (Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${effectiveDate}T00:00:00Z`)) / 86400000;
  return ageInDays >= 0 && ageInDays <= 365 ? "Recent reference" : "Older reference";
}

function pricingDateRelevance(pricingDate, effectiveDate) {
  if (!pricingDate || !effectiveDate) return "Unknown";
  return effectiveDate <= pricingDate
    ? "Not after requested pricing date"
    : "After requested pricing date";
}

function classifyMatch(matchScore) {
  if (matchScore >= 80) return "Strong match";
  if (matchScore >= 60) return "Useful match";
  return "Weak match";
}

function scoreBenchmark(context, benchmark, asOfDate) {
  const matchedFields = ["unit"];
  const missingFields = [];
  let matchScore = 40;
  const fieldMatches = {};

  MATCH_FIELDS.forEach(([field, path], fieldIndex) => {
    const expected = field === "description"
      ? context.request?.description
      : contextValue(context, path);
    const actual = benchmarkValue(benchmark, field);
    if (hasValue(expected) && hasValue(actual)) {
      if (valuesMatch(expected, actual, field)) {
        matchedFields.push(field);
        matchScore += fieldIndex < 4 ? 10 : 5;
        fieldMatches[field] = true;
      } else {
        missingFields.push(field);
        fieldMatches[field] = false;
      }
    } else if (hasValue(expected) || hasValue(actual)) {
      missingFields.push(field);
      fieldMatches[field] = null;
    }
  });

  if (hasValue(context.request?.description) && hasValue(benchmark.description)) {
    if (context.request.description.toLowerCase() === benchmark.description.toLowerCase()) {
      matchedFields.push("description");
      matchScore += 10;
    } else {
      missingFields.push("description");
    }
  }

  const referenceHasLocation = ["country", "region", "province", "city"].some(
    (field) => hasValue(benchmark[field])
  );
  const locationMatch = getLocationMatch(context.location, benchmark);
  if (locationMatch.fields.length > 0) {
    matchedFields.push("location");
    matchScore += 5;
  } else if (referenceHasLocation || context.location) {
    missingFields.push("Location");
  }

  const contextualMatches = matchedFields.filter((field) => field !== "unit");
  const requestedPricingDate = context.request?.pricingDate;
  const dateRelevance = pricingDateRelevance(
    requestedPricingDate,
    benchmark.effectiveDate
  );
  if (dateRelevance === "After requested pricing date") {
    missingFields.push("Pricing Date");
    matchScore = Math.max(0, matchScore - 10);
  }
  matchScore = Math.min(100, matchScore);
  const status = classifyMatch(matchScore);
  const explanation = contextualMatches.length > 0
    ? `Matched ${contextualMatches.map(formatField).join(", ")} with the request context; unit compatibility is exact.`
    : "Only the required unit is compatible; more context is needed for a useful comparison.";

  return {
    benchmark: copy(benchmark),
    description: benchmark.description,
    unit: benchmark.unit,
    rate: benchmark.rate,
    rateRange: benchmark.rateRange ? copy(benchmark.rateRange) : undefined,
    sourceType: benchmark.sourceType,
    sourceName: benchmark.sourceName || benchmark.id,
    sourceLabel: benchmark.sourceName || benchmark.id,
    sourceReference: benchmark.sourceReference,
    sourceVersion: benchmark.sourceVersion,
    effectiveDate: benchmark.effectiveDate,
    pricingDateRelevance: dateRelevance,
    currencyRelevance: contextualRelevance(
      context.request?.currency,
      benchmark.currency,
      "currency"
    ),
    specificationRelevance: contextualRelevance(
      context.request?.specification,
      benchmark.specification,
      "specification"
    ),
    sourceVerificationStatus:
      benchmark.verified === true
        ? "Claimed verified; not independently checked"
        : "Unverified",
    verificationDate: benchmark.verificationDate || null,
    verificationMethod: benchmark.verificationMethod || null,
    location: {
      country: benchmark.country,
      region: benchmark.region,
      province: benchmark.province,
      city: benchmark.city,
      scope: benchmark.locationScope,
    },
    locationRelevance: locationMatch.relevance,
    dateStatus: dateStatus(benchmark.effectiveDate, asOfDate),
    validationState: "Valid reference",
    referenceType: "REFERENCE DATA",
    matchScore,
    matchedFields,
    missingFields: missingFields.map(formatField),
    status,
    explanation,
  };
}

function noReferenceResult() {
  return {
    benchmark: null,
    description: null,
    unit: null,
    rate: null,
    rateRange: null,
    sourceType: null,
    sourceName: null,
    sourceLabel: null,
    sourceReference: null,
    sourceVersion: null,
    effectiveDate: null,
    pricingDateRelevance: "Unknown",
    currencyRelevance: "Unknown",
    specificationRelevance: "Unknown",
    sourceVerificationStatus: "Unverified",
    verificationDate: null,
    verificationMethod: null,
    location: null,
    dateStatus: "Date unavailable",
    validationState: "No valid reference",
    referenceType: "REFERENCE DATA",
    matchScore: 0,
    matchedFields: [],
    missingFields: [],
    status: "No reference available",
    explanation: "No valid, unit-compatible reference matched the available context.",
  };
}

/**
 * Convert one candidate into a serializable reference intelligence result.
 *
 * @param {Object} input
 * @param {Object} input.context
 * @param {Object} input.benchmark
 * @returns {Object}
 */
export function buildReferenceRateIntelligenceResult({ context = {}, benchmark, asOfDate } = {}) {
  if (!benchmark || !context.request?.unit) return noReferenceResult();
  const normalized = buildBenchmarkRate(benchmark);
  if (
    !validateBenchmarkRate(normalized).valid ||
    normalized.unit !== context.request.unit
  ) {
    return noReferenceResult();
  }
  return scoreBenchmark(context, normalized, asOfDate);
}

/**
 * Rank valid, explainable reference rates without changing user pricing.
 * A unit match alone is insufficient to force a candidate into the result.
 *
 * @param {Object} input
 * @param {Object} input.context
 * @param {Array} input.benchmarks
 * @returns {Array}
 */
export function rankReferenceRates({ context = {}, benchmarks = [], asOfDate } = {}) {
  if (!Array.isArray(benchmarks) || !context.request?.unit) return [];

  return benchmarks
    .map((entry) => buildReferenceRateIntelligenceResult({ context, benchmark: entry, asOfDate }))
    .filter((result) => result.status !== "No reference available")
    .filter((result) => result.matchedFields.length > 1)
    .sort((left, right) => {
      if (right.matchScore !== left.matchScore) {
        return right.matchScore - left.matchScore;
      }
      return String(left.benchmark.id).localeCompare(String(right.benchmark.id));
    });
}

/**
 * Find explainable benchmark candidates. Exact unit compatibility is required;
 * all other matches add transparent relevance points.
 *
 * @param {Object} input
 * @param {Object} input.context
 * @param {Array} input.benchmarks
 * @returns {Array}
 */
export function findApplicableBenchmarks({ context = {}, benchmarks = [] } = {}) {
  return rankReferenceRates({ context, benchmarks });
}
