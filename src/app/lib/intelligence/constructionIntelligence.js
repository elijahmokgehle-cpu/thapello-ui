import { interpretConstructionScope } from "../boq/interpretConstructionScope.js";
import { analyzeProjectProfile } from "./rulesEngine.js";
import { assessProjectInformation } from "./informationIntelligence.js";
import { reviewConstructionDocuments } from "./constructionDocumentReview.js";
import { buildRateIntelligenceContext } from "./buildRateIntelligenceContext.js";
import { findApplicableBenchmarks } from "./benchmarkRates.js";
import { assessReferenceRates } from "./assessReferenceRates.js";
import { buildReferencePricingDecision } from "./buildReferencePricingDecision.js";

export const CONSTRUCTION_INTELLIGENCE_VERSION = "1.0.0";

export function assessRateEvidence({
  request = {},
  projectProfile = {},
  intelligenceProfile,
  benchmarks = [],
  asOfDate,
} = {}) {
  const assessmentDate =
    asOfDate ??
    request.pricingDate ??
    request.projectContext?.pricingDate;
  const context = buildRateIntelligenceContext({
    request,
    projectProfile,
    intelligenceProfile:
      intelligenceProfile || analyzeProjectProfile(projectProfile),
  });
  const benchmarkMatches = findApplicableBenchmarks({ context, benchmarks });
  const assessment = assessReferenceRates({
    context,
    benchmarks,
    asOfDate: assessmentDate,
  });
  const decision = buildReferencePricingDecision({ context, assessment });

  return { context, benchmarkMatches, assessment, decision };
}

export function assessConstructionIntelligence({
  taskId,
  projectId = null,
  projectInformation = {},
  projectFactLedger = {},
  informationRecords = [],
  relevanceSignals = [],
  documents = [],
  existingItems = [],
  rateRequest = null,
  benchmarks = [],
  asOfDate,
} = {}) {
  const projectProfile = {
    projectType: projectInformation.projectType,
    buildingCategory: projectInformation.buildingCategory,
    constructionMethod: projectInformation.constructionMethod,
    qualityLevel: projectInformation.qualityLevel,
  };
  const intelligenceProfile = analyzeProjectProfile(projectProfile);
  const scope = interpretConstructionScope({
    scopeDescription: projectInformation.scopeDescription,
    projectContext: projectInformation,
    existingItems,
  });
  const information = assessProjectInformation({
    taskId,
    projectId,
    projectInformation,
    projectFactLedger,
    informationRecords,
    relevanceSignals,
    documents,
  });
  const documentReview = reviewConstructionDocuments({
    taskId,
    documents,
    assessment: information,
  });
  const rate = rateRequest
    ? assessRateEvidence({
        request: rateRequest,
        projectProfile,
        intelligenceProfile,
        benchmarks,
        asOfDate,
      })
    : null;

  return {
    schemaVersion: CONSTRUCTION_INTELLIGENCE_VERSION,
    taskId: taskId || null,
    intelligenceProfile,
    scope,
    information,
    documents: documentReview,
    rate,
    evidencePolicy: {
      extractedDocumentsAreVerified: false,
      documentTextUsedAsConfirmedScope: false,
      quantitiesInferred: false,
      ratesInvented: false,
      professionalJudgementProvided: false,
    },
  };
}
