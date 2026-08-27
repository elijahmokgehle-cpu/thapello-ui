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

function buildRateRepresentation(candidates) {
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

  if (candidates.length === 1 && candidates[0].rate !== undefined) {
    return { type: "single_rate", rate: candidates[0].rate, currency: candidates[0].benchmark.currency };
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
  const missingFields = unique(candidates.flatMap((candidate) => candidate.missingFields));
  const limitations = [];
  if (deriveFreshness(bestReference, asOfDate) === "Unknown") limitations.push("Reference freshness is unknown because an effective date or assessment date is unavailable.");
  if (bestReference.locationRelevance === "Unknown") limitations.push("Location relevance is unknown because compatible structured location is unavailable.");
  if (bestReference.locationRelevance === "Mismatch") limitations.push("Reference location does not match the available structured project location.");
  if (rateRepresentation.type === "conflicting_references") limitations.push("References disagree materially and have not been collapsed into a single rate.");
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