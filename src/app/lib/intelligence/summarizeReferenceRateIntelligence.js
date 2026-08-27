import { summarizePricingRequests } from "../boq/buildPricingRequest.js";
import { buildRateIntelligenceContext } from "./buildRateIntelligenceContext.js";
import { assessReferenceRates } from "./assessReferenceRates.js";
import { buildReferencePricingDecision } from "./buildReferencePricingDecision.js";

/**
 * Derive the current pricing and reference coverage summary from BOQ state.
 * No summary values are persisted or used to alter pricing.
 *
 * @param {Object} input
 * @returns {{ requests: number, pricingRequired: number, pricingInProgress: number, priced: number, referenceAvailable: number, noReference: number }}
 */
export function summarizeReferenceRateIntelligence({
  boq = [],
  projectProfile,
  intelligenceProfile,
  benchmarks = [],
} = {}) {
  const requestSummary = summarizePricingRequests(boq);
  const requests = Array.isArray(boq)
    ? boq.filter((item) => item?.pricingRequest)
    : [];
  const decisions = requests.map((item) => {
    const context = buildRateIntelligenceContext({
      request: item.pricingRequest,
      projectProfile,
      intelligenceProfile,
    });
    return buildReferencePricingDecision({
      context,
      assessment: assessReferenceRates({ context, benchmarks }),
    });
  });
  const referenceAvailable = decisions.filter((decision) => decision.candidateCount > 0).length;

  return {
    requests: requestSummary.requested,
    pricingRequired: requestSummary.requiringPricing,
    pricingInProgress: requestSummary.inProgress,
    priced: requestSummary.completed,
    referenceAvailable,
    multipleReferences: decisions.filter((decision) => decision.candidateCount > 1).length,
    noEvidence: decisions.filter((decision) => decision.status === "No Evidence").length,
    evidenceInsufficient: decisions.filter((decision) => decision.status === "Evidence Insufficient").length,
    referenceSupported: decisions.filter((decision) => decision.status === "Reference Supported").length,
    manualReviewRequired: decisions.filter((decision) => decision.status === "Manual Review Required").length,
    referenceConflict: decisions.filter((decision) => decision.status === "Reference Conflict").length,
    staleEvidence: decisions.filter((decision) => decision.freshness === "Stale").length,
    noReference: requestSummary.requested - referenceAvailable,
  };
}
