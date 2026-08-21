import { analyzeProjectProfile } from "../intelligence/rulesEngine.js";

export const BOQ_CONTEXT_VERSION = "2.2";

function normalizeContextValue(value) {
  return (value ?? "").toString().trim();
}

/**
 * Build the deterministic bridge between project intelligence and BOQ generation.
 * Quantity and rate decisions remain manual until later approved phases.
 *
 * @param {Object} input
 * @returns {Object}
 */
export function buildGenerationContext(input = {}) {
  const intelligenceAnalysis = analyzeProjectProfile({
    projectType: input.projectType,
    buildingCategory: input.buildingCategory,
    constructionMethod: input.constructionMethod,
    qualityLevel: input.qualityLevel,
  });
  const { constructionIntelligence } = intelligenceAnalysis;
  const { normalizedProfile, assessment, profileCompleteness } =
    constructionIntelligence;

  return {
    schemaVersion: BOQ_CONTEXT_VERSION,
    projectContext: {
      projectName: normalizeContextValue(input.projectName),
      area: normalizeContextValue(input.area),
      location: normalizeContextValue(input.location),
    },
    intelligence: {
      engineVersion: intelligenceAnalysis.engineVersion,
      profileCompleteness,
      normalizedProfile,
      assessment,
    },
    selectionSignals: {
      projectType: normalizedProfile.projectType,
      buildingCategory: normalizedProfile.buildingCategory,
      constructionMethod: normalizedProfile.constructionMethod,
      materialProfile: assessment.materialProfile,
      constructionComplexity: assessment.constructionComplexity,
      labourIntensity: assessment.labourIntensity,
    },
    generationModes: {
      quantityMode: "manual",
      rateMode: "manual",
      totalMode: "existing-item-calculation",
    },
    selectedStructure: [],
  };
}