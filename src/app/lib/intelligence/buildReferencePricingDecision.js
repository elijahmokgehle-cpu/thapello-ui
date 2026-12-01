function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function requestCompleteness(context = {}) {
  const missingFields = [];
  if (!context.request?.description) missingFields.push("Description");
  if (!context.request?.unit) missingFields.push("Unit");
  if (!context.request?.specification) missingFields.push("Specification");
  if (!context.request?.currency) missingFields.push("Currency");
  if (!context.request?.pricingDate) missingFields.push("Pricing Date");
  if (!context.location) missingFields.push("Location");
  return {
    status: missingFields.length === 0 ? "Complete" : "Incomplete",
    missingFields,
  };
}

function locationState(value) {
  if (value === "Exact location") return "Strong";
  if (value === "Broader location") return "Regional";
  if (value === "Mismatch") return "Mismatch";
  return "Unknown";
}

function actionFor({
  status,
  freshness,
  locationRelevance,
  requestStatus,
  referenceContextIssue,
}) {
  if (status === "No Evidence") {
    return { code: "SEEK_MORE_REFERENCES", label: "Obtain a trusted reference before comparing this item." };
  }
  if (status === "Reference Conflict") {
    return { code: "INVESTIGATE_CONFLICT", label: "Review source conditions and investigate the disagreement before pricing." };
  }
  if (locationRelevance === "Mismatch") {
    return { code: "CHECK_LOCATION", label: "Check the project and reference locations before relying on this evidence." };
  }
  if (requestStatus === "Incomplete") {
    return { code: "CHECK_RATE_CONTEXT", label: "Complete the item specification, pricing date, currency, and project location before relying on this indication." };
  }
  if (referenceContextIssue) {
    return { code: "CHECK_RATE_CONTEXT", label: "Reconcile the reference currency, specification, and effective date before relying on this indication." };
  }
  if (freshness === "Unknown" || freshness === "Stale") {
    return { code: "CHECK_FRESHNESS", label: "Check the reference date and its suitability before entering the BOQ price." };
  }
  if (status === "Evidence Insufficient") {
    return { code: "REVIEW_REFERENCE", label: "Review the evidence and seek closer references before pricing." };
  }
  return { code: "PRICE_MANUALLY", label: "Review the evidence, then enter the actual BOQ price manually." };
}

function buildExplanation({ status, assessment, requestStatus, locationRelevance }) {
  if (status === "No Evidence") {
    return "No decision-support evidence is available because no usable reference matched the request.";
  }
  const matched = assessment.matchedFields.length > 0
    ? `Matched fields: ${assessment.matchedFields.join(", ")}.`
    : "No contextual fields matched beyond the required unit.";
  const support = `${assessment.candidateCount} reference${assessment.candidateCount === 1 ? "" : "s"} and ${assessment.independentSourceCount} independent source${assessment.independentSourceCount === 1 ? "" : "s"} are available.`;
  const representationType = assessment.rateRepresentation?.type;
  const range = representationType === "conflicting_references"
    ? "The observed reference intervals conflict and have no supported overlap."
    : representationType === "derived_range"
      ? "The displayed range is the mathematical overlap of the available reference intervals."
      : representationType?.startsWith("incompatible_")
        ? "Reference values are not combined because their commercial contexts differ."
        : representationType === "unqualified_references"
          ? "Reference values are not combined because currency or specification context is missing."
          : representationType === "single_reference_range"
            ? "One source supplied a rate range; it has not been combined with other evidence."
            : "A single reference rate is available from the record.";
  const completeness = requestStatus === "Incomplete"
    ? "The item and commercial context are incomplete."
    : "The item and commercial context contain the required fields.";
  return `${status}: ${matched} ${support} ${range} Freshness: ${assessment.freshness}. Location relevance: ${locationRelevance}. ${completeness}`;
}

/**
 * Build an explicit QS decision from existing reference evidence.
 * This utility never calculates or writes a BOQ price.
 *
 * @param {Object} input
 * @param {Object} input.context
 * @param {Object} input.assessment
 * @returns {Object}
 */
export function buildReferencePricingDecision({ context = {}, assessment } = {}) {
  const evidence = assessment || {};
  const request = requestCompleteness(context);
  const locationRelevance = locationState(evidence.locationRelevance);
  const hasConflict = evidence.rateRepresentation?.type === "conflicting_references";
  const referenceContextMismatch =
    evidence.rateRepresentation?.type?.startsWith("incompatible_") ||
    evidence.candidates?.some(({ currencyRelevance, specificationRelevance, pricingDateRelevance }) =>
      currencyRelevance === "Mismatch" ||
      specificationRelevance === "Mismatch" ||
      pricingDateRelevance === "After requested pricing date"
    );
  const referenceContextIncomplete =
    evidence.rateRepresentation?.type === "unqualified_references" ||
    evidence.candidates?.some(({ currencyRelevance, specificationRelevance, pricingDateRelevance }) =>
      currencyRelevance === "Missing" ||
      specificationRelevance === "Missing" ||
      pricingDateRelevance === "Unknown"
    ) ||
    evidence.candidates?.some(({ locationRelevance }) =>
      locationRelevance === "Unknown"
    );
  const status = evidence.candidateCount === 0
    ? "No Evidence"
    : hasConflict
      ? "Reference Conflict"
      : locationRelevance === "Mismatch" ||
          evidence.freshness === "Stale" ||
          referenceContextMismatch
        ? "Manual Review Required"
        : request.status === "Incomplete" ||
            evidence.status === "Weak Reference" ||
            referenceContextIncomplete
          ? "Evidence Insufficient"
          : evidence.status === "Strong Reference"
            ? "Reference Supported"
            : "Reference Available";
  const limitations = unique([
    ...(evidence.limitations || []),
    ...request.missingFields.map((field) => `Request field missing: ${field}.`),
  ]);
  const action = actionFor({
    status,
    freshness: evidence.freshness,
    locationRelevance,
    requestStatus: request.status,
    referenceContextIssue:
      referenceContextMismatch || referenceContextIncomplete,
  });

  return {
    status,
    requestCompleteness: request.status,
    candidateCount: evidence.candidateCount || 0,
    independentSourceCount: evidence.independentSourceCount || 0,
    bestReference: evidence.bestReference || null,
    referenceIndication: evidence.rateRepresentation || null,
    freshness: evidence.freshness || "Unknown",
    locationRelevance,
    matchedFields: evidence.matchedFields || [],
    missingFields: unique([...(evidence.missingFields || []), ...request.missingFields]),
    explanation: buildExplanation({ status, assessment: evidence, requestStatus: request.status, locationRelevance }),
    limitations,
    nextAction: action,
    candidates: evidence.candidates || [],
  };
}