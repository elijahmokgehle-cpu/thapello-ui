import { calculateRateWithMargin } from "../boq/calculateBoqTotals.js";

export const RATE_BUILD_UP_CATEGORIES = [
  "materials",
  "labour",
  "plant",
  "transport",
  "waste",
  "subcontractor",
  "other-direct",
  "overheads",
];

const APPLICABILITY_VALUES = ["applicable", "not_applicable", "unresolved"];
const LOCATION_FIELDS = ["country", "region", "province", "city"];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function parseNonNegative(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hasLocationValue(value) {
  return typeof value === "string" && value.trim() !== "";
}

function hasLocationContext(value) {
  if (typeof value === "string") return value.trim() !== "";
  return isObject(value) &&
    LOCATION_FIELDS.some((field) => hasLocationValue(value[field]));
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function compareLocation(expected, actual) {
  if (!hasValue(expected) || !hasValue(actual)) return "unknown";
  if (typeof expected === "string" || typeof actual === "string") {
    return hasLocationValue(expected) &&
      hasLocationValue(actual) &&
      normalizeText(expected) === normalizeText(actual)
      ? "match"
      : "mismatch";
  }
  if (!isObject(expected) || !isObject(actual)) return "mismatch";

  const comparedFields = LOCATION_FIELDS.filter(
    (field) =>
      hasLocationValue(expected[field]) && hasLocationValue(actual[field])
  );
  if (comparedFields.some(
    (field) => normalizeText(expected[field]) !== normalizeText(actual[field])
  )) {
    return "mismatch";
  }
  if (comparedFields.length === 0) return "unknown";
  return LOCATION_FIELDS.every(
    (field) =>
      !hasLocationValue(expected[field]) ||
      hasLocationValue(actual[field])
  )
    ? "match"
    : "broader";
}

function addFinite(left, right) {
  const sum = left + right;
  return Number.isFinite(sum) ? sum : null;
}

function copyLocation(location) {
  if (isObject(location)) return { ...location };
  return typeof location === "string" ? location : null;
}

function buildTargetContext(request, buildUp) {
  const projectContext = isObject(request.projectContext)
    ? request.projectContext
    : {};
  const context = {
    description: request.description || null,
    specification: buildUp.specification || request.specification || null,
    unit: buildUp.outputUnit || request.unit || null,
    currency: buildUp.currency || request.currency || projectContext.currency || null,
    pricingDate:
      buildUp.pricingDate ||
      request.pricingDate ||
      projectContext.pricingDate ||
      null,
    location: copyLocation(
      buildUp.location ??
        projectContext.location ??
        request.location
    ),
  };
  const conflicts = [];

  if (
    hasValue(buildUp.specification) &&
    hasValue(request.specification) &&
    normalizeText(buildUp.specification) !== normalizeText(request.specification)
  ) {
    conflicts.push("The rate build-up specification conflicts with the requested item specification.");
  }
  if (
    hasValue(buildUp.outputUnit) &&
    hasValue(request.unit) &&
    normalizeText(buildUp.outputUnit) !== normalizeText(request.unit)
  ) {
    conflicts.push("The rate build-up output unit conflicts with the requested item unit.");
  }
  const requestCurrency = request.currency || projectContext.currency;
  if (
    hasValue(buildUp.currency) &&
    hasValue(requestCurrency) &&
    normalizeText(buildUp.currency) !== normalizeText(requestCurrency)
  ) {
    conflicts.push("The rate build-up currency conflicts with the requested project currency.");
  }
  const requestDate = request.pricingDate || projectContext.pricingDate;
  if (
    hasValue(buildUp.pricingDate) &&
    hasValue(requestDate) &&
    buildUp.pricingDate !== requestDate
  ) {
    conflicts.push("The rate build-up pricing date conflicts with the requested pricing date.");
  }
  const requestLocation = projectContext.location ?? request.location;
  if (
    hasValue(buildUp.location) &&
    hasValue(requestLocation) &&
    compareLocation(buildUp.location, requestLocation) !== "match"
  ) {
    conflicts.push("The rate build-up location does not exactly match the requested project location.");
  }

  return { context, conflicts };
}

function assessComponentContext(component, target) {
  const issues = [];
  const currencyMatch =
    hasValue(target.currency) && hasValue(component.currency)
      ? normalizeText(target.currency) === normalizeText(component.currency)
        ? "match"
        : "mismatch"
      : "unknown";
  const dateMatch =
    hasValue(target.pricingDate) && hasValue(component.pricingDate)
      ? target.pricingDate === component.pricingDate
        ? "match"
        : "mismatch"
      : "unknown";
  const locationMatch = compareLocation(target.location, component.location);
  const specificationMatch =
    hasValue(target.specification) && hasValue(component.appliesToSpecification)
      ? normalizeText(target.specification) ===
        normalizeText(component.appliesToSpecification)
        ? "match"
        : "mismatch"
      : "unknown";

  if (currencyMatch !== "match") {
    issues.push(
      currencyMatch === "mismatch"
        ? "Component currency differs from the rate currency."
        : "Component or rate currency is not supplied."
    );
  }
  if (dateMatch !== "match") {
    issues.push(
      dateMatch === "mismatch"
        ? "Component pricing date differs from the rate pricing date; no escalation was applied."
        : "Component or rate pricing date is not supplied."
    );
  }
  if (locationMatch !== "match") {
    issues.push(
      locationMatch === "mismatch"
        ? "Component location differs from the project location; no location adjustment was applied."
        : locationMatch === "broader"
          ? "Component location is broader than the project location."
          : "Component or project location is not supplied."
    );
  }
  if (specificationMatch !== "match") {
    issues.push(
      specificationMatch === "mismatch"
        ? "Component cost basis conflicts with the requested item specification."
        : "Component applicability to the requested item specification is not confirmed."
    );
  }
  if (!hasValue(component.sourceReference)) {
    issues.push("Component source reference is not supplied.");
  }

  return {
    status: issues.length === 0 ? "matched" : "qualified",
    currencyMatch,
    dateMatch,
    locationMatch,
    specificationMatch,
    issues,
  };
}

export function calculateRateBuildUp({
  request = {},
  buildUp = {},
} = {}) {
  const errors = [];
  const missingInformation = [];
  if (!isObject(request)) {
    return {
      status: "invalid",
      errors: ["A rate request object is required."],
      missingInformation,
      calculation: null,
    };
  }
  if (!isObject(buildUp)) {
    return {
      status: "invalid",
      errors: ["A rate build-up object is required."],
      missingInformation,
      calculation: null,
    };
  }

  const { context, conflicts } = buildTargetContext(request, buildUp);
  errors.push(...conflicts);
  const outputQuantity = parseNonNegative(buildUp.outputQuantity);
  if (outputQuantity === null || outputQuantity === 0) {
    errors.push("outputQuantity must be a finite number greater than zero.");
  }
  if (!hasValue(context.unit)) {
    missingInformation.push({
      field: "unit",
      reason: "Supply the output unit for the rate build-up.",
    });
  }
  if (!hasValue(context.currency)) {
    missingInformation.push({
      field: "currency",
      reason: "Supply the currency; component amounts in different currencies cannot be combined.",
    });
  }
  if (!hasValue(context.pricingDate) || !validDate(context.pricingDate)) {
    missingInformation.push({
      field: "pricingDate",
      reason: "Supply a valid pricing date to establish the build-up basis.",
    });
  }
  if (!hasLocationContext(context.location)) {
    missingInformation.push({
      field: "location",
      reason: "Supply the project location for applicability assessment.",
    });
  }
  if (!hasValue(context.specification)) {
    missingInformation.push({
      field: "specification",
      reason: "Supply the item specification for like-for-like rate analysis.",
    });
  }

  if (!isObject(buildUp.componentApplicability)) {
    errors.push("componentApplicability must explicitly classify every cost category.");
  }
  const applicability = isObject(buildUp.componentApplicability)
    ? buildUp.componentApplicability
    : {};
  RATE_BUILD_UP_CATEGORIES.forEach((category) => {
    if (!APPLICABILITY_VALUES.includes(applicability[category])) {
      missingInformation.push({
        field: `componentApplicability.${category}`,
        reason: `State whether ${category} is applicable, not applicable, or unresolved.`,
      });
    }
  });

  const components = Array.isArray(buildUp.components)
    ? buildUp.components
    : [];
  if (buildUp.components !== undefined && !Array.isArray(buildUp.components)) {
    errors.push("components must be an array.");
  }

  const calculatedComponents = components.map((component, index) => {
    if (!isObject(component)) {
      errors.push(`components[${index}] must be an object.`);
      return {
        index,
        status: "invalid",
        errors: ["Component must be an object."],
      };
    }

    const componentErrors = [];
    if (!RATE_BUILD_UP_CATEGORIES.includes(component.category)) {
      componentErrors.push("category must be a supported rate-build-up category.");
    }
    if (!hasValue(component.description) || typeof component.description !== "string") {
      componentErrors.push("description is required.");
    }
    if (!hasValue(component.unit) || typeof component.unit !== "string") {
      componentErrors.push("unit is required.");
    }
    if (!hasValue(component.rateUnit) || typeof component.rateUnit !== "string") {
      componentErrors.push("rateUnit is required.");
    } else if (component.rateUnit !== component.unit) {
      componentErrors.push("rateUnit must exactly match the component quantity unit; no unit conversion is applied.");
    }
    const quantity = parseNonNegative(component.quantity);
    const rate = parseNonNegative(component.rate);
    if (quantity === null) componentErrors.push("quantity must be finite and non-negative.");
    if (rate === null) componentErrors.push("rate must be finite and non-negative.");
    if (!hasValue(component.currency) || typeof component.currency !== "string") {
      componentErrors.push("currency is required.");
    }
    if (
      hasValue(component.pricingDate) &&
      !validDate(component.pricingDate)
    ) {
      componentErrors.push("pricingDate must be a valid ISO date when supplied.");
    }

    const categoryApplicability = applicability[component.category];
    const componentContext = assessComponentContext(component, context);
    let extendedAmount = null;
    if (quantity !== null && rate !== null) {
      extendedAmount = quantity * rate;
      if (!Number.isFinite(extendedAmount)) {
        componentErrors.push("extended component amount exceeds the supported numeric range.");
        extendedAmount = null;
      }
    }
    const included =
      categoryApplicability === "applicable" &&
      componentErrors.length === 0 &&
      componentContext.currencyMatch !== "mismatch" &&
      (!hasValue(context.currency) ||
        componentContext.currencyMatch === "match");
    if (categoryApplicability === "not_applicable") {
      componentContext.issues.push("Component excluded because its category is marked not applicable.");
    } else if (categoryApplicability === "unresolved") {
      componentContext.issues.push("Component inclusion is unresolved.");
    }
    componentErrors.forEach((error) => {
      errors.push(`components[${index}]: ${error}`);
    });

    return {
      index,
      id: component.id ?? null,
      category: component.category || null,
      description: component.description || "",
      quantity: quantity,
      baseQuantity: hasValue(component.baseQuantity)
        ? parseNonNegative(component.baseQuantity)
        : quantity,
      unit: component.unit || null,
      rateUnit: component.rateUnit || null,
      rate: rate,
      currency: component.currency || null,
      extendedAmount,
      included,
      status:
        componentErrors.length > 0
          ? "invalid"
          : categoryApplicability === "not_applicable"
            ? "excluded"
            : componentContext.currencyMatch === "mismatch"
              ? "currency-mismatch"
              : componentContext.issues.length > 0
                ? "qualified"
                : "calculated",
      context: componentContext,
      errors: componentErrors,
      pricingDate: component.pricingDate || null,
      location: copyLocation(component.location),
      appliesToSpecification: component.appliesToSpecification || null,
      sourceName: component.sourceName || null,
      sourceReference: component.sourceReference || null,
      sourceType: component.sourceType || null,
      verificationStatus: "user-supplied; not independently verified",
    };
  });

  const componentsByCategory = RATE_BUILD_UP_CATEGORIES.map((category) => {
    const categoryComponents = calculatedComponents.filter(
      (component) => component.category === category
    );
    const includedCategoryComponents = categoryComponents.filter(
      ({ included }) => included
    );
    const categoryCurrencies = [
      ...new Set(
        includedCategoryComponents
          .map(({ currency }) => normalizeText(currency))
          .filter(Boolean)
      ),
    ];
    const state = applicability[category];
    if (state === "applicable" && categoryComponents.length === 0) {
      missingInformation.push({
        field: `components.${category}`,
        reason: `Provide the applicable ${category} component costs.`,
      });
    }
    let total = 0;
    let validTotal = true;
    includedCategoryComponents.forEach((component) => {
      const sum = addFinite(total, component.extendedAmount);
      if (sum === null) validTotal = false;
      else total = sum;
    });
    if (!validTotal) errors.push(`${category} component total exceeds the supported numeric range.`);
    const categoryCurrency = categoryCurrencies.length === 1
      ? includedCategoryComponents.find(
          ({ currency }) => normalizeText(currency) === categoryCurrencies[0]
        )?.currency || null
      : null;
    return {
      category,
      applicability: APPLICABILITY_VALUES.includes(state) ? state : "unresolved",
      componentCount: categoryComponents.length,
      currency: categoryCurrency,
      amount:
        validTotal &&
        categoryCurrencies.length <= 1 &&
        includedCategoryComponents.length > 0
        ? total
        : null,
    };
  });

  const includedComponents = calculatedComponents.filter(({ included }) => included);
  const currencies = [...new Set(
    includedComponents.map(({ currency }) => normalizeText(currency)).filter(Boolean)
  )];
  const currencyConflict = currencies.length > 1;
  if (currencyConflict) {
    missingInformation.push({
      field: "currency",
      reason: "Applicable components use different currencies and cannot be summed without an explicit conversion basis.",
    });
  }
  const calculationCurrency =
    hasValue(context.currency)
      ? context.currency
      : currencies.length === 1
        ? includedComponents.find(
            ({ currency }) => normalizeText(currency) === currencies[0]
          )?.currency || null
        : null;
  let knownCostSubtotal = 0;
  let hasKnownAmounts = false;
  let arithmeticValid = !currencyConflict;
  includedComponents
    .filter(({ currency }) =>
      hasValue(calculationCurrency) &&
      normalizeText(currency) === normalizeText(calculationCurrency)
    )
    .forEach((component) => {
      const sum = addFinite(knownCostSubtotal, component.extendedAmount);
      if (sum === null) arithmeticValid = false;
      else {
        knownCostSubtotal = sum;
        hasKnownAmounts = true;
      }
    });
  if (!arithmeticValid && !currencyConflict) {
    errors.push("Rate build-up arithmetic exceeds the supported numeric range.");
  }

  const allCategoriesResolved = RATE_BUILD_UP_CATEGORIES.every((category) =>
    APPLICABILITY_VALUES.includes(applicability[category]) &&
    applicability[category] !== "unresolved" &&
    (
      applicability[category] !== "applicable" ||
      calculatedComponents.some(
        (component) =>
          component.category === category &&
          component.status !== "invalid" &&
          component.status !== "currency-mismatch"
      )
    )
  );
  const hasCalculationInputs =
    outputQuantity !== null &&
    outputQuantity > 0 &&
    hasKnownAmounts &&
    arithmeticValid;
  const baseRate =
    hasCalculationInputs && calculationCurrency
      ? knownCostSubtotal / outputQuantity
      : null;
  if (baseRate !== null && !Number.isFinite(baseRate)) {
    errors.push("Calculated unit rate exceeds the supported numeric range.");
  }

  const margin = baseRate === null
    ? null
    : calculateRateWithMargin(baseRate, buildUp.marginPercent);
  if (margin?.status === "invalid") errors.push(...margin.errors);

  const contextIssues = [
    ...conflicts,
    ...missingInformation
      .filter(({ field }) =>
        ["currency", "pricingDate", "location", "specification"].includes(field)
      )
      .map(({ reason }) => reason),
    ...calculatedComponents.flatMap(({ context, status }) =>
      status === "excluded" ? [] : context?.issues || []
    ),
  ];
  calculatedComponents.forEach((component, index) => {
    if (component.status === "excluded") return;
    (component.context?.issues || []).forEach((reason) => {
      missingInformation.push({
        field: `components[${index}].context`,
        reason,
      });
    });
  });
  const contextConsistent =
    contextIssues.length === 0 &&
    calculatedComponents.every(
      ({ status }) => status === "calculated" || status === "excluded"
    );
  const status =
    errors.length > 0
      ? "invalid"
      : !hasCalculationInputs || !allCategoriesResolved
        ? "incomplete"
        : contextConsistent
          ? "calculated"
          : "provisional";
  const hasRateCalculation = baseRate !== null && margin?.status === "calculated";

  return {
    status,
    rateKind:
      status === "calculated"
        ? "calculated-from-supplied-components"
          : hasRateCalculation
          ? "provisional-calculation-from-supplied-components"
          : null,
    evidenceClass: hasRateCalculation
      ? "calculated"
      : "unresolved",
    inputEvidenceClass: "user-supplied",
    verificationStatus: "component inputs are not independently verified",
    context: {
      ...context,
      location: copyLocation(context.location),
      consistency: contextConsistent ? "consistent" : "qualified",
      issues: [...new Set(contextIssues)],
    },
    commercialBasis: buildUp.commercialBasis || null,
    materialWastePercent: hasValue(buildUp.materialWastePercent)
      ? buildUp.materialWastePercent
      : null,
    labourProductivity: buildUp.labourProductivity || null,
    assumptions: Array.isArray(buildUp.assumptions)
      ? [...buildUp.assumptions]
      : [],
    inputIssues: Array.isArray(buildUp.inputIssues)
      ? [...buildUp.inputIssues]
      : [],
    calculation: {
      method:
        "Sum included component quantity × component rate, divide by the explicitly supplied output quantity, then apply the existing gross-margin formula when supplied.",
      outputQuantity,
      outputUnit: context.unit,
      currency: calculationCurrency,
      knownCostSubtotal:
        hasKnownAmounts && arithmeticValid ? knownCostSubtotal : null,
      baseRate:
        status === "calculated" ? baseRate : null,
      provisionalBaseRate:
        status !== "calculated" && hasRateCalculation ? baseRate : null,
      marginProvided: hasValue(buildUp.marginPercent),
      marginPercent: margin?.status === "calculated" ? margin.marginPercent : null,
      marginAmount:
        margin?.status === "calculated" ? margin.marginAmount : null,
      rate:
        status === "calculated" && margin?.status === "calculated"
          ? margin.rate
          : null,
      provisionalRate:
        status !== "calculated" && hasRateCalculation
          ? margin.rate
          : null,
      marginMethod: margin?.method || null,
      componentTotals: componentsByCategory,
      components: calculatedComponents,
    },
    missingInformation,
    errors,
    limitations: [
      "Component arithmetic uses only supplied quantities and rates; no productivity, waste percentage, escalation, currency conversion, or market price is inferred.",
      "A calculated build-up is not an independently verified market benchmark.",
      ...(contextConsistent
        ? []
        : ["Context or component applicability requires QS review before the rate is used for the stated project basis."]),
    ],
    sourceReferences: [...new Set(
      calculatedComponents
        .map(({ sourceReference }) => sourceReference)
        .filter(Boolean)
    )],
  };
}
