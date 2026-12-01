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

function validIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function getAssessment(intelligenceProfile) {
  return (
    intelligenceProfile?.assessment ||
    intelligenceProfile?.constructionIntelligence?.assessment ||
    {}
  );
}

function getLocation(request) {
  const location = request?.projectContext?.location ?? request?.location;
  if (!location || typeof location !== "object" || Array.isArray(location)) {
    return null;
  }
  const structured = Object.fromEntries(
    ["country", "region", "province", "city"]
      .filter((field) =>
        typeof location[field] === "string" && location[field].trim()
      )
      .map((field) => [field, location[field]])
  );
  return Object.keys(structured).length > 0 ? structured : null;
}

function getLocationDescription(request) {
  const location = request?.projectContext?.location ?? request?.location;
  return typeof location === "string" ? availableValue(location) : null;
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
  const requestedPricingDate = availableValue(
    request.pricingDate ?? request.projectContext?.pricingDate
  );
  const requestedCurrency = availableValue(
    request.currency ?? request.projectContext?.currency
  );
  const requestedSpecification = availableValue(request.specification);
  const pricingDate = validIsoDate(requestedPricingDate)
    ? requestedPricingDate
    : null;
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
      specification:
        typeof requestedSpecification === "string" &&
        requestedSpecification.trim()
          ? requestedSpecification
          : null,
      currency:
        typeof requestedCurrency === "string" && requestedCurrency.trim()
          ? requestedCurrency
          : null,
      pricingDate,
    },
    projectProfile: profile,
    location: getLocation(request),
    locationDescription: getLocationDescription(request),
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
  if (context.request.specification === null) missingFields.push("Specification");
  if (context.request.currency === null) missingFields.push("Currency");
  if (context.request.pricingDate === null) missingFields.push("Pricing Date");
  if (context.location === null) missingFields.push("Location");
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

  const requiredContextValues = [
    context.request.description,
    context.request.quantity,
    context.request.unit,
    context.request.specification,
    context.request.currency,
    context.request.pricingDate,
    context.location,
    ...PROJECT_CONTEXT_FIELDS.map(([field]) => profile[field]),
  ];

  return {
    ...context,
    status: requiredContextValues.every((value) => value !== null)
      ? "Context Ready"
      : projectFieldsPresent === 0
        ? "Context Incomplete"
        : "Context Partial",
    missingFields,
  };
}
