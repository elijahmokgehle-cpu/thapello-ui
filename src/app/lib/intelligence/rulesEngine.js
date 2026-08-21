// QS Intelligence Rules Engine — Phase 2.1 Foundation
//
// Deterministic, local rule-based analyzer for project intelligence.
// Pipeline position:
//   Project Profile → Rules Engine → Construction Intelligence
//
// Future phases may extend downstream with BOQ intelligence, quantity/rate
// logic, and final BOQ assembly. Do NOT connect external AI APIs here.

/** @typedef {"empty" | "partial" | "complete"} ProfileCompleteness */

/** @typedef {Object} ProjectProfileInput
 * @property {string} [projectType]
 * @property {string} [buildingCategory]
 * @property {string} [constructionMethod]
 * @property {string} [qualityLevel]
 */

/** @typedef {Object} ConstructionIntelligenceAssessment
 * @property {string} constructionComplexity
 * @property {string} costLevel
 * @property {string} labourIntensity
 * @property {string[]} materialProfile
 */

/** @typedef {Object} ConstructionIntelligence
 * @property {string} version
 * @property {ProfileCompleteness} profileCompleteness
 * @property {ProjectProfileInput} normalizedProfile
 * @property {ConstructionIntelligenceAssessment} assessment
 * @property {string[]} recommendations
 */

/** @typedef {Object} ProjectIntelligenceResult
 * @property {string} constructionComplexity
 * @property {string} costLevel
 * @property {string[]} materialProfile
 * @property {string} labourIntensity
 * @property {string[]} recommendations
 * @property {string} engineVersion
 * @property {ProfileCompleteness} profileCompleteness
 * @property {ConstructionIntelligence} constructionIntelligence
 */

export const ENGINE_VERSION = "2.1.0";

// Values aligned with ProjectIntelligenceProfile.jsx option lists.
const KNOWN_PROFILE_VALUES = {
  projectType: new Set([
    "Residential",
    "Commercial",
    "Industrial",
    "Infrastructure",
    "Renovation",
  ]),
  buildingCategory: new Set([
    "House",
    "Apartment",
    "Office",
    "Retail",
    "Warehouse",
    "Other",
  ]),
  constructionMethod: new Set([
    "Brick and mortar",
    "Reinforced concrete frame",
    "Steel structure",
    "Modular",
  ]),
  qualityLevel: new Set(["Economy", "Standard", "Premium", "Luxury"]),
};

const DEFAULT_COMPLEXITY = "Medium";
const DEFAULT_LABOUR_INTENSITY = "Medium";
const DEFAULT_COST_LEVEL = "Standard";

const PROJECT_TYPE_RULES = {
  Residential: { constructionComplexity: "Medium", labourIntensity: "Medium" },
  Commercial: { constructionComplexity: "High", labourIntensity: "High" },
  Industrial: { constructionComplexity: "High", labourIntensity: "High" },
  Infrastructure: {
    constructionComplexity: "Very High",
    labourIntensity: "High",
  },
  Renovation: {
    constructionComplexity: "Variable",
    labourIntensity: "Medium",
  },
};

const QUALITY_LEVEL_RULES = {
  Economy: "Economy",
  Standard: "Standard",
  Premium: "Premium",
  Luxury: "Luxury",
};

const BUILDING_CATEGORY_MATERIALS = {
  House: ["Brickwork", "Concrete", "Standard finishes"],
  Apartment: ["Brickwork", "Concrete", "Standard finishes"],
  Office: ["Reinforced concrete", "Glazing and finishes"],
  Retail: ["Reinforced concrete", "Glazing and finishes"],
  Warehouse: ["Steel structure", "Concrete slab"],
  Other: ["Mixed materials"],
};

const CONSTRUCTION_METHOD_MATERIALS = {
  "Brick and mortar": ["Brickwork"],
  "Reinforced concrete frame": ["Concrete", "Reinforcing steel"],
  "Steel structure": ["Structural steel"],
  Modular: ["Prefabricated modules"],
};

const PROJECT_TYPE_RECOMMENDATIONS = {
  Residential: [
    "Standard residential construction assumptions apply",
    "Conventional labour allocation recommended",
  ],
  Commercial: [
    "Allow for higher services and MEP complexity",
    "Increased coordination requirements expected",
    "Consider specialist subcontractors for compliance",
  ],
  Industrial: [
    "Expect heavy civil works and specialist contractors",
    "Review structural loading requirements",
    "Consider heavy-duty finishes and safety specifications",
  ],
  Infrastructure: [
    "Expect heavy civil works and specialist contractors",
    "Allow extended timeframes for utility coordination",
    "Plan for site access and logistics constraints",
  ],
  Renovation: [
    "Factor in existing condition assessment",
    "Plan for phased construction to maintain occupancy",
    "Allow for unknowns in existing structures",
  ],
};

const QUALITY_LEVEL_RECOMMENDATIONS = {
  Luxury: [
    "Plan for high-end finishes and durable specifications",
    "Increased quality control and inspection requirements",
  ],
  Premium: [
    "Specify quality-grade materials throughout",
    "Enhanced finish standards recommended",
  ],
  Economy: [
    "Optimize for cost-effective solutions",
    "Consider value-engineering opportunities",
  ],
};

const BUILDING_CATEGORY_RECOMMENDATIONS = {
  Warehouse: [
    "Optimize floor loading capacity specifications",
    "Plan for utility distribution systems",
  ],
  Office: [
    "Plan for higher MEP service zones",
    "Consider future-proofing for tenant fit-out",
  ],
  Retail: [
    "Plan for higher MEP service zones",
    "Consider future-proofing for tenant fit-out",
  ],
};

const CONSTRUCTION_METHOD_RECOMMENDATIONS = {
  Modular: [
    "Investigate factory lead times for prefabricated modules",
    "Plan for site logistics and assembly sequencing",
  ],
  "Steel structure": [
    "Coordinate structural erection and weather protection",
    "Plan for specialist crane and bolting teams",
  ],
  "Reinforced concrete frame": [
    "Allow time for formwork, cure cycles, and striking",
    "Coordinate concrete pours and curing requirements",
  ],
};

const INFRASTRUCTURE_MATERIALS = [
  "Heavy civil concrete",
  "Asphalt",
  "Structural steel",
];

const RENOVATION_MATERIALS = [
  "Selective repairs",
  "Match existing finishes",
];

/**
 * Normalize a profile field: trim whitespace and accept only known values.
 * Unknown or blank values resolve to an empty string (unspecified).
 *
 * @param {string} value
 * @param {Set<string>} knownValues
 * @returns {string}
 */
function normalizeField(value, knownValues) {
  const normalized = (value ?? "").toString().trim();
  if (!normalized) {
    return "";
  }
  return knownValues.has(normalized) ? normalized : "";
}

/**
 * @param {ProjectProfileInput} input
 * @returns {ProjectProfileInput}
 */
export function normalizeProjectProfile(input = {}) {
  return {
    projectType: normalizeField(
      input.projectType,
      KNOWN_PROFILE_VALUES.projectType
    ),
    buildingCategory: normalizeField(
      input.buildingCategory,
      KNOWN_PROFILE_VALUES.buildingCategory
    ),
    constructionMethod: normalizeField(
      input.constructionMethod,
      KNOWN_PROFILE_VALUES.constructionMethod
    ),
    qualityLevel: normalizeField(
      input.qualityLevel,
      KNOWN_PROFILE_VALUES.qualityLevel
    ),
  };
}

/**
 * @param {ProjectProfileInput} profile
 * @returns {ProfileCompleteness}
 */
function deriveProfileCompleteness(profile) {
  const fields = [
    profile.projectType,
    profile.buildingCategory,
    profile.constructionMethod,
    profile.qualityLevel,
  ];
  const providedCount = fields.filter(Boolean).length;

  if (providedCount === 0) {
    return "empty";
  }
  if (providedCount === fields.length) {
    return "complete";
  }
  return "partial";
}

/**
 * @param {string} projectType
 * @returns {{ constructionComplexity: string, labourIntensity: string }}
 */
function deriveComplexityAndLabour(projectType) {
  const rule = PROJECT_TYPE_RULES[projectType];
  if (!rule) {
    return {
      constructionComplexity: DEFAULT_COMPLEXITY,
      labourIntensity: DEFAULT_LABOUR_INTENSITY,
    };
  }
  return rule;
}

/**
 * @param {string} qualityLevel
 * @returns {string}
 */
function deriveCostLevel(qualityLevel) {
  return QUALITY_LEVEL_RULES[qualityLevel] || DEFAULT_COST_LEVEL;
}

/**
 * @param {ProjectProfileInput} profile
 * @returns {string[]}
 */
function deriveMaterialProfile(profile) {
  const { projectType, buildingCategory, constructionMethod } = profile;
  const materials = new Set();

  const categoryMaterials = BUILDING_CATEGORY_MATERIALS[buildingCategory];
  if (categoryMaterials) {
    categoryMaterials.forEach((material) => materials.add(material));
  }

  const methodMaterials = CONSTRUCTION_METHOD_MATERIALS[constructionMethod];
  if (methodMaterials) {
    methodMaterials.forEach((material) => materials.add(material));
  }

  if (projectType === "Infrastructure") {
    materials.clear();
    INFRASTRUCTURE_MATERIALS.forEach((material) => materials.add(material));
  }

  if (projectType === "Renovation") {
    RENOVATION_MATERIALS.forEach((material) => materials.add(material));
  }

  return Array.from(materials);
}

/**
 * @param {ProjectProfileInput} profile
 * @returns {string[]}
 */
function deriveRecommendations(profile) {
  const { projectType, buildingCategory, constructionMethod, qualityLevel } =
    profile;
  const recommendations = [];

  const appendRuleSet = (ruleSet, key) => {
    const items = ruleSet[key];
    if (items) {
      recommendations.push(...items);
    }
  };

  appendRuleSet(PROJECT_TYPE_RECOMMENDATIONS, projectType);
  appendRuleSet(QUALITY_LEVEL_RECOMMENDATIONS, qualityLevel);
  appendRuleSet(BUILDING_CATEGORY_RECOMMENDATIONS, buildingCategory);
  appendRuleSet(CONSTRUCTION_METHOD_RECOMMENDATIONS, constructionMethod);

  return [...new Set(recommendations)];
}

/**
 * Build the Construction Intelligence layer (Phase 2.1 output envelope).
 * Future phases can extend this structure without changing the public API.
 *
 * @param {ProjectProfileInput} normalizedProfile
 * @returns {ConstructionIntelligence}
 */
export function buildConstructionIntelligence(normalizedProfile) {
  const profileCompleteness = deriveProfileCompleteness(normalizedProfile);
  const { constructionComplexity, labourIntensity } = deriveComplexityAndLabour(
    normalizedProfile.projectType
  );
  const costLevel = deriveCostLevel(normalizedProfile.qualityLevel);
  const materialProfile = deriveMaterialProfile(normalizedProfile);
  const recommendations = deriveRecommendations(normalizedProfile);

  return {
    version: ENGINE_VERSION,
    profileCompleteness,
    normalizedProfile,
    assessment: {
      constructionComplexity,
      costLevel,
      labourIntensity,
      materialProfile,
    },
    recommendations,
  };
}

/**
 * Analyze a project intelligence profile and return construction intelligence.
 *
 * @param {ProjectProfileInput} [input]
 * @returns {ProjectIntelligenceResult}
 */
export function analyzeProjectProfile(input = {}) {
  const normalizedProfile = normalizeProjectProfile(input);
  const constructionIntelligence =
    buildConstructionIntelligence(normalizedProfile);
  const { assessment, recommendations, profileCompleteness } =
    constructionIntelligence;

  // Top-level fields preserved for existing UI, persistence, and API consumers.
  return {
    constructionComplexity: assessment.constructionComplexity,
    costLevel: assessment.costLevel,
    materialProfile: assessment.materialProfile,
    labourIntensity: assessment.labourIntensity,
    recommendations,
    engineVersion: ENGINE_VERSION,
    profileCompleteness,
    constructionIntelligence,
  };
}
