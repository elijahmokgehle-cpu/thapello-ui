import { rankReferenceRates } from "./benchmarkRates.js";

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function deriveFreshness(reference, asOfDate) {
  if (!reference?.effectiveDate || !asOfDate) return "Unknown";
  const ageInDays = (Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${reference.effectiveDate}T00:00:00Z`)) / 86400000;
  if (ageInDays < 0 || !Number.isFinite(ageInDays)) return "Unknown";
  if (ageInDays <= 90) return "Current";
  if (ageInDays <= 365) return "Aging";
  return "Stale";
}

function sourceKey(reference) {
  const sourceName = reference.sourceName || reference.sourceLabel;
  const sourceReference = reference.sourceReference;
  return sourceName ? `${sourceName}|${sourceReference || ""}` : null;
}

function interval(result) {
  if (result.rate !== undefined) return [result.rate, result.rate];
  return [result.rateRange.low, result.rateRange.high];
}

function normalizedLocation(benchmark) {
  return [
    benchmark.country,
    benchmark.region,
    benchmark.province,
    benchmark.city,
    benchmark.locationScope,
  ].map((value) =>
    typeof value === "string" && value.trim()
      ? value.trim().replace(/\s+/g, " ").toLowerCase()
      : null
  );
}

function buildRateRepresentation(candidates) {
  if (candidates.length === 1 && candidates[0].rate !== undefined) {
    return {
      type: "single_rate",
      rate: candidates[0].rate,
      currency: candidates[0].benchmark.currency || null,
    };
  }

  if (candidates.length === 1 && candidates[0].rateRange) {
    return {
      type: "single_reference_range",
      ...candidates[0].rateRange,
      currency: candidates[0].benchmark.currency || null,
      reference: candidates[0].benchmark.id,
    };
  }

  const currencies = unique(
    candidates.map(({ benchmark }) => benchmark.currency?.trim().toLowerCase())
  );
  if (currencies.length > 1) {
    return {
      type: "incompatible_reference_currencies",
      references: candidates.map((candidate) => candidate.benchmark.id),
      currencies,
      explanation: "References use different currencies; no combined rate or range is presented.",
    };
  }

  const specifications = unique(
    candidates.map(({ benchmark }) =>
      benchmark.specification?.trim().replace(/\s+/g, " ").toLowerCase()
    )
  );
  if (specifications.length > 1) {
    return {
      type: "incompatible_reference_specifications",
      references: candidates.map((candidate) => candidate.benchmark.id),
      specifications,
      explanation: "References describe different specifications; no combined rate or range is presented.",
    };
  }

  const effectiveDates = unique(
    candidates.map(({ benchmark }) => benchmark.effectiveDate)
  );
  if (effectiveDates.length > 1) {
    return {
      type: "incompatible_reference_dates",
      references: candidates.map((candidate) => candidate.benchmark.id),
      effectiveDates,
      explanation: "References have different effective dates; no rate or range is presented without an adjustment basis.",
    };
  }

  const locations = candidates.map(({ benchmark }) =>
    normalizedLocation(benchmark)
  );
  if (locations.some((location) =>
    location.every((field) => field === null)
  )) {
    return {
      type: "unqualified_references",
      references: candidates.map((candidate) => candidate.benchmark.id),
      explanation: "Currency, specification, effective date, and location must be supplied consistently before references can be combined.",
    };
  }
  if (new Set(locations.map((location) => JSON.stringify(location))).size > 1) {
    return {
      type: "incompatible_reference_locations",
      references: candidates.map((candidate) => candidate.benchmark.id),
      locations,
      explanation: "References have different geographical applicability; no combined rate or range is presented.",
    };
  }

  if (
    candidates.some(({ benchmark }) => !benchmark.currency) ||
    candidates.some(({ benchmark }) =>
      !benchmark.specification || !benchmark.effectiveDate
    )
  ) {
    return {
      type: "unqualified_references",
      references: candidates.map((candidate) => candidate.benchmark.id),
      explanation: "Currency, specification, effective date, and location must be supplied consistently before references can be combined.",
    };
  }

  const intervals = candidates.map(interval);
  const latestLow = Math.max(...intervals.map(([low]) => low));
  const earliestHigh = Math.min(...intervals.map(([, high]) => high));
  const conflicting = latestLow > earliestHigh;

  if (conflicting) {
    return {
      type: "conflicting_references",
      references: candidates.map((candidate) => candidate.benchmark.id),
      lowestObserved: Math.min(...intervals.map(([low]) => low)),
      highestObserved: Math.max(...intervals.map(([, high]) => high)),
      explanation: "Reference values do not overlap, so no combined rate or range is presented.",
    };
  }

  return {
    type: "derived_range",
    low: latestLow,
    high: earliestHigh,
    currency: candidates[0].benchmark.currency,
    derivedFrom: candidates.map((candidate) => candidate.benchmark.id),
  };
}

function nextAction(status, candidates, rateRepresentation, limitations) {
  if (status === "No Reference") return "Add or connect a trusted reference source before comparing this item.";
  if (rateRepresentation.type === "conflicting_references") {
    return "Review the source conditions and resolve the disagreement before using the references as evidence.";
  }
  if (rateRepresentation.type.startsWith("incompatible_") ||
    rateRepresentation.type === "unqualified_references") {
    return "Complete or reconcile the reference currency, specification, effective date, and location before comparing the rates.";
  }
  if (status === "Weak Reference") return "Seek a closer contextual reference and apply QS judgement before pricing.";
  if (limitations.length > 0) return "Review the reference evidence and fill the missing context before pricing.";
  if (candidates.length > 1) return "Compare the independent references, then enter the actual BOQ price manually.";
  return "Review the reference evidence, then enter the actual BOQ price manually.";
}

/**
 * Assess ranked reference evidence without deriving or applying a BOQ price.
 *
 * @param {Object} input
 * @param {Object} input.context
 * @param {Array} input.benchmarks
 * @param {string} [input.asOfDate]
 * @returns {Object}
 */
export function assessReferenceRates({ context = {}, benchmarks = [], asOfDate } = {}) {
  const candidates = rankReferenceRates({ context, benchmarks, asOfDate });
  if (candidates.length === 0) {
    return {
      status: "No Reference",
      confidence: "No usable reference",
      candidateCount: 0,
      independentSourceCount: 0,
      bestReference: null,
      rateRepresentation: null,
      freshness: "Unknown",
      locationRelevance: "Unknown",
      matchedFields: [],
      missingFields: [],
      explanation: "No usable reference data matched the available request context.",
      limitations: ["No valid, unit-compatible reference is available."],
      nextRecommendedQsAction: nextAction("No Reference", [], { type: "none" }, []),
      candidates: [],
    };
  }

  const bestReference = candidates[0];
  const independentSourceCount = new Set(candidates.map((candidate) => sourceKey(candidate)).filter(Boolean)).size;
  const status = bestReference.status === "Strong match"
    ? "Strong Reference"
    : bestReference.status === "Useful match"
      ? "Usable Reference"
      : "Weak Reference";
  const rateRepresentation = buildRateRepresentation(candidates);
  const missingFields = unique([
    ...(context.missingFields || []).filter((field) =>
      ["Description", "Unit", "Specification", "Currency", "Pricing Date", "Location"]
        .includes(field)
    ),
    ...candidates.flatMap((candidate) => candidate.missingFields),
  ]);
  const limitations = [];
  if (deriveFreshness(bestReference, asOfDate) === "Unknown") limitations.push("Reference freshness is unknown because an effective date or assessment date is unavailable.");
  if (bestReference.locationRelevance === "Unknown") limitations.push("Location relevance is unknown because compatible structured location is unavailable.");
  if (bestReference.locationRelevance === "Mismatch") limitations.push("Reference location does not match the available structured project location.");
  if (rateRepresentation.type === "conflicting_references") limitations.push("References disagree materially and have not been collapsed into a single rate.");
  if (rateRepresentation.type.startsWith("incompatible_")) {
    limitations.push("Reference rates have incompatible currency, specification, date, or location context and have not been combined.");
  }
  if (rateRepresentation.type === "unqualified_references") {
    limitations.push("Reference currency, specification, effective date, or location is missing, so the rates have not been combined.");
  }
  if (candidates.some(({ currencyRelevance }) =>
    currencyRelevance === "Mismatch or missing"
  )) {
    limitations.push("One or more references have a different or missing currency; review applicability before use.");
  }
  if (candidates.some(({ specificationRelevance }) =>
    specificationRelevance === "Mismatch or missing"
  )) {
    limitations.push("One or more references have a different or missing specification; review applicability before use.");
  }
  if (candidates.some(({ pricingDateRelevance }) =>
    pricingDateRelevance === "After requested pricing date"
  )) {
    limitations.push("A reference post-dates the requested pricing date and may not be used as evidence for that earlier date.");
  }
  const supportText = independentSourceCount > 1
    ? `${independentSourceCount} independent sources support the comparison.`
    : "Only one independent source supports the comparison.";

  return {
    status,
    confidence: status.replace(" Reference", " evidence"),
    candidateCount: candidates.length,
    independentSourceCount,
    bestReference,
    rateRepresentation,
    freshness: deriveFreshness(bestReference, asOfDate),
    locationRelevance: bestReference.locationRelevance,
    matchedFields: bestReference.matchedFields,
    missingFields,
    explanation: `${status}: ${bestReference.explanation} ${supportText}`,
    limitations,
    nextRecommendedQsAction: nextAction(status, candidates, rateRepresentation, limitations),
    candidates,
  };
}