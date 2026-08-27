const PROJECT_CONTEXT_FIELDS = [
  ["projectType", "Project Type"],
  ["buildingCategory", "Building Category"],
  ["constructionMethod", "Construction Method"],
  ["qualityLevel", "Quality Level"],
];

function availableValue(value) {
  return value === undefined || value === null || value === ""
    ? null
    : value;
}

function getAssessment(intelligenceProfile) {
  return (
    intelligenceProfile?.assessment ||
    intelligenceProfile?.constructionIntelligence?.assessment ||
    {}
  );
}

function getLocation(request) {
  return request?.projectContext?.location &&
    typeof request.projectContext.location === "object"
    ? { ...request.projectContext.location }
    : null;
}

/**
 * Build deterministic, source-aware context for a future rate intelligence lookup.
 * Missing values are represented by null or an empty array and listed explicitly.
 *
 * @param {Object} input
 * @param {Object} input.request
 * @param {Object} input.projectProfile
 * @param {Object} input.intelligenceProfile
 * @returns {Object}
 */
export function buildRateIntelligenceContext({
  request = {},
  projectProfile = {},
  intelligenceProfile = {},
} = {}) {
  const assessment = getAssessment(intelligenceProfile);
  const profile = Object.fromEntries(
    PROJECT_CONTEXT_FIELDS.map(([field]) => [
      field,
      availableValue(projectProfile[field]),
    ])
  );
  const projectFieldsPresent = PROJECT_CONTEXT_FIELDS.filter(
    ([field]) => profile[field] !== null
  ).length;
  const hasProjectType = profile.projectType !== null;
  const hasQualityLevel = profile.qualityLevel !== null;
  const hasMaterialDrivers =
    profile.projectType !== null ||
    profile.buildingCategory !== null ||
    profile.constructionMethod !== null;

  const context = {
    request: {
      description: availableValue(request.description),
      quantity: availableValue(request.quantity),
      unit: availableValue(request.unit),
    },
    projectProfile: profile,
    location: getLocation(request),
    intelligence: {
      constructionComplexity: hasProjectType
        ? availableValue(assessment.constructionComplexity)
        : null,
      labourIntensity: hasProjectType
        ? availableValue(assessment.labourIntensity)
        : null,
      costLevel: hasQualityLevel ? availableValue(assessment.costLevel) : null,
      materialProfile: hasMaterialDrivers
        ? Array.isArray(assessment.materialProfile)
          ? [...assessment.materialProfile]
          : []
        : [],
      recommendations: Array.isArray(intelligenceProfile.recommendations)
        ? [...intelligenceProfile.recommendations]
        : [],
    },
  };

  const missingFields = [];
  if (context.request.description === null) missingFields.push("Description");
  if (context.request.quantity === null) missingFields.push("Quantity");
  if (context.request.unit === null) missingFields.push("Unit");
  PROJECT_CONTEXT_FIELDS.forEach(([field, label]) => {
    if (profile[field] === null) missingFields.push(label);
  });
  if (context.intelligence.constructionComplexity === null) {
    missingFields.push("Construction Complexity");
  }
  if (context.intelligence.labourIntensity === null) {
    missingFields.push("Labour Intensity");
  }
  if (context.intelligence.costLevel === null) {
    missingFields.push("Cost Level");
  }
  if (context.intelligence.materialProfile.length === 0) {
    missingFields.push("Material Profile");
  }

  const requiredFieldCount = 3 + PROJECT_CONTEXT_FIELDS.length;
  const availableRequiredFields =
    requiredFieldCount -
    [
      context.request.description,
      context.request.quantity,
      context.request.unit,
      ...PROJECT_CONTEXT_FIELDS.map(([field]) => profile[field]),
    ].filter((value) => value === null).length;

  return {
    ...context,
    status:
      availableRequiredFields === requiredFieldCount
        ? "Context Ready"
        : projectFieldsPresent === 0
          ? "Context Incomplete"
          : "Context Partial",
    missingFields,
  };
}
