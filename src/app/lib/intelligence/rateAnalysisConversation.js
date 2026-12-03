import { RATE_BUILD_UP_CATEGORIES } from "./calculateRateBuildUp.js";

const UNIT_ALIASES = new Map([
  ["m2", "m²"], ["sqm", "m²"], ["square metre", "m²"], ["square metres", "m²"], ["square meter", "m²"], ["square meters", "m²"],
  ["m3", "m³"], ["cum", "m³"], ["cubic metre", "m³"], ["cubic metres", "m³"], ["cubic meter", "m³"], ["cubic meters", "m³"],
  ["metre", "m"], ["meter", "m"], ["no", "each"], ["nr", "each"],
  ["pcs", "each"], ["piece", "each"], ["pieces", "each"], ["unit", "each"],
  ["hours", "hour"], ["hrs", "hour"], ["days", "day"], ["workers", "worker"],
]);

function normalizeUnit(value) {
  const normalized = String(value || "").toLowerCase().replace(/[.]/g, "").trim();
  return UNIT_ALIASES.get(normalized) || normalized;
}

function numeric(value) {
  const parsed = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function currencyFrom(text, fallback) {
  if (text.includes("$")) return "USD";
  if (text.includes("£")) return "GBP";
  if (text.includes("€")) return "EUR";
  const match = text.match(/\b(ZAR|USD|EUR|GBP|NAD|BWP)\b|\bR\s*\d/i);
  if (!match) return fallback || null;
  return match[1]?.toUpperCase() || "ZAR";
}

function inferRequest(text, previousRequest = {}, projectContext = {}) {
  const request = { ...previousRequest };
  const unitMatch = text.match(/\bper\s+(m\s*\^?\s*2|m²|sqm|square metres?|square meters?|m\s*\^?\s*3|m³|cum|cubic metres?|cubic meters?|metres?|meters?|kg|tonnes?|each|nr|no)\b/i) ||
    text.match(/\b(?:output\s+)?unit\s*(?:is|:|=)?\s*(m\s*\^?\s*2|m²|sqm|square metres?|square meters?|m\s*\^?\s*3|m³|cum|cubic metres?|cubic meters?|metres?|meters?|kg|tonnes?|each|nr|no)\b/i);
  if (unitMatch && (!previousRequest.unit || /\b(?:change|set|update|make)\b.{0,24}\b(?:output\s+)?unit\b/i.test(text))) {
    request.unit = normalizeUnit(unitMatch[1].replace(/\s/g, ""));
  }

  const descriptionMatch = text.match(/\b(?:rate analysis|rate build[- ]?up|rate|price|pricing)\s+(?:for|of)\s+(.+?)(?=\s+per\s+|[.!?]|$)/i) ||
    text.match(/\b(?:calculate|develop|prepare|analyse|analyze)\s+(?:a|an|the)?\s*(?:unit\s+)?rate\s+(?:for|of)\s+(.+?)(?=\s+per\s+|[.!?]|$)/i) ||
    text.match(/\b(?:calculate|develop|prepare|analyse|analyze)\s+(?:a|an|the)?\s*(.+?)\s+rate\s+per\b/i);
  if (!request.description && descriptionMatch) {
    request.description = descriptionMatch[1].trim();
  }
  if (!request.description) {
    const activityMatch = text.match(/\b(?:rate|build[- ]?up)\s+for\s+(.+?)(?=\s+per\s+|[.!?]|$)/i);
    if (activityMatch) request.description = activityMatch[1].trim();
  }

  const specificationMatch = text.match(/\b(?:specification|spec)\s*(?:is|:|=)\s*([^.;]+)/i);
  if (specificationMatch) request.specification = specificationMatch[1].trim();
  const componentSpecificationMatch = text.match(/\bcomponent pricing (?:applies to|is for) specification\s*(?::|=|is)?\s*([^.;]+)/i);
  if (componentSpecificationMatch) request.componentSpecificationBasis = componentSpecificationMatch[1].trim();
  if (!request.specification && request.description && /\b\d+(?:\.\d+)?\s*(?:mm|mpa|grade\s*\d+)\b/i.test(request.description)) {
    request.specification = request.description;
  }

  const dateMatch = text.match(/\b(20\d\d-\d\d-\d\d)\b/);
  if (dateMatch) request.pricingDate = dateMatch[1];
  const componentDateMatch = text.match(/\bcomponent pricing date\s*(?:is|:|=)?\s*(20\d\d-\d\d-\d\d)\b/i);
  if (componentDateMatch) request.componentPricingDate = componentDateMatch[1];
  const locationMatch = text.match(/\b(?:location|site|in)\s*(?:is|:|=)?\s*([A-Z][A-Za-z-]*(?:\s+[A-Z][A-Za-z-]*){0,2})\b/);
  if (locationMatch) request.location = locationMatch[1].trim();
  const componentLocationMatch = text.match(/\bcomponent pricing location\s*(?:is|:|=)?\s*([A-Z][A-Za-z-]*(?:\s+[A-Z][A-Za-z-]*){0,2})\b/i);
  if (componentLocationMatch) request.componentPricingLocation = componentLocationMatch[1].trim();
  request.currency = currencyFrom(text, request.currency || projectContext.currency);
  request.projectContext = {
    ...(request.projectContext || {}),
    ...(projectContext.currency && !request.currency ? { currency: projectContext.currency } : {}),
    ...(projectContext.location && !request.location ? { location: projectContext.location } : {}),
    ...(projectContext.pricingDate && !request.pricingDate ? { pricingDate: projectContext.pricingDate } : {}),
  };
  return request;
}

function componentCategory(value) {
  if (/labou?r|worker|gang/.test(value)) return "labour";
  if (/plant|equipment|mixer|crane|excavat|scaffold/.test(value)) return "plant";
  if (/transport|delivery|haulage/.test(value)) return "transport";
  if (/subcontract/.test(value)) return "subcontractor";
  if (/overhead/.test(value)) return "overheads";
  if (/material|brick|block|cement|sand|aggregate|steel|paint|tile|timber|glass|waterproof/.test(value)) return "materials";
  return "other-direct";
}

function markCategory(buildUp, category, applicability) {
  buildUp.componentApplicability[category] = applicability;
  if (applicability === "not_applicable") {
    buildUp.components = buildUp.components.filter((component) => component.category !== category);
  }
}

function addComponent(buildUp, request, { category, description, quantity, unit, rate, rateUnit, currency }) {
  const baseQuantity = quantity;
  const adjustedQuantity = category === "materials" && buildUp.materialWastePercent !== undefined
    ? quantity * (1 + buildUp.materialWastePercent / 100)
    : quantity;
  const component = {
    category,
    description,
    quantity: adjustedQuantity,
    baseQuantity,
    unit: normalizeUnit(unit),
    rateUnit: normalizeUnit(rateUnit || unit),
    rate,
    currency: currency || request.currency,
    appliesToSpecification: request.specification || undefined,
    pricingDate: request.componentPricingDate || undefined,
    location: request.componentPricingLocation || undefined,
    sourceName: "User-provided conversation input",
    sourceReference: null,
    sourceType: "user-provided",
  };
  const existingIndex = buildUp.components.findIndex((item) =>
    item.category === category &&
    item.description.toLowerCase() === component.description.toLowerCase() &&
    item.unit === component.unit
  );
  if (existingIndex >= 0) buildUp.components[existingIndex] = component;
  else buildUp.components.push(component);
  buildUp.componentApplicability[category] = "applicable";
}

function parseComponentLine(text, buildUp, request) {
  // Example: "50 bricks per m2 at R3.50 each". Both consumption and price
  // must be explicit; no brick size, mortar factor, or consumption is inferred.
  const material = text.match(/\b(\d+(?:\.\d+)?)\s+([a-z][a-z -]{1,28}?)\s+per\s+(m\s*\^?\s*2|m²|sqm|m\s*\^?\s*3|m³|cum|kg|each)\s+at\s+(?:R|ZAR\s*)?(\d+(?:\.\d+)?)\s*(each|per\s+\w+|kg|bag|tonne)?\b/i);
  if (material) {
    const [, quantityText, name, outputUnitText, rateText, rateUnitText] = material;
    if (request.unit && normalizeUnit(outputUnitText.replace(/\s/g, "")) !== request.unit) {
      buildUp.inputIssues = [`The component basis (${normalizeUnit(outputUnitText)}) does not match the requested rate unit (${request.unit}); no unit conversion was applied.`];
      return false;
    }
    const quantity = numeric(quantityText);
    const rate = numeric(rateText);
    const category = componentCategory(name.toLowerCase());
    const unit = rateUnitText
      ? normalizeUnit(rateUnitText.replace(/^per\s+/i, ""))
      : normalizeUnit(name.endsWith("s") ? name.slice(0, -1) : name);
    addComponent(buildUp, request, {
      category,
      description: name.trim(),
      quantity,
      unit: unit === "brick" || unit === "block" || unit === "piece" ? "each" : unit,
      rate,
      rateUnit: unit === "brick" || unit === "block" || unit === "piece" ? "each" : unit,
      currency: currencyFrom(text, request.currency),
    });
    return true;
  }

  const resource = text.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|days?)\s+(?:of\s+)?(labou?r|workers?|gang|plant|equipment)\s+per\s+(m\s*\^?\s*2|m²|sqm|m\s*\^?\s*3|m³|cum|kg)\s+at\s+(?:R|ZAR\s*)?(\d+(?:\.\d+)?)\s*(?:per\s+)?(hour|hr|day)\b/i);
  if (resource) {
    const [, quantityText, quantityUnit, name, outputUnitText, rateText, rateUnit] = resource;
    if (request.unit && normalizeUnit(outputUnitText.replace(/\s/g, "")) !== request.unit) {
      buildUp.inputIssues = [`The component basis (${normalizeUnit(outputUnitText)}) does not match the requested rate unit (${request.unit}); no unit conversion was applied.`];
      return false;
    }
    addComponent(buildUp, request, {
      category: componentCategory(name.toLowerCase()),
      description: name.toLowerCase(),
      quantity: numeric(quantityText),
      unit: normalizeUnit(quantityUnit),
      rate: numeric(rateText),
      rateUnit: normalizeUnit(rateUnit),
      currency: currencyFrom(text, request.currency),
    });
    return true;
  }

  const productiveLabour = text.match(/\blabou?r\s+productivity\s+(?:of|is)?\s*(\d+(?:\.\d+)?)\s*(m\s*\^?\s*2|m²|sqm|m\s*\^?\s*3|m³|cum)\s+per\s+(hour|hr|day)\s+at\s+(?:R|ZAR\s*)?(\d+(?:\.\d+)?)\s*(?:per\s+)?(hour|hr|day)\b/i);
  if (productiveLabour) {
    const [, outputText, outputUnitText, productivityUnitText, rateText, rateUnitText] = productiveLabour;
    const productivityUnit = normalizeUnit(productivityUnitText === "hr" ? "hour" : productivityUnitText);
    const rateUnit = normalizeUnit(rateUnitText === "hr" ? "hour" : rateUnitText);
    if (request.unit && normalizeUnit(outputUnitText.replace(/\s/g, "")) !== request.unit) {
      buildUp.inputIssues = [`Labour productivity uses ${normalizeUnit(outputUnitText)}, which does not match the requested rate unit ${request.unit}; no conversion was applied.`];
      return false;
    }
    if (productivityUnit !== rateUnit) {
      buildUp.inputIssues = ["The labour productivity period and labour price period differ; supply matching time units because no time conversion is applied."];
      return false;
    }
    const outputPerResource = numeric(outputText);
    if (outputPerResource > 0) {
      addComponent(buildUp, request, {
        category: "labour",
        description: `Labour at ${outputPerResource} ${normalizeUnit(outputUnitText)} per ${productivityUnit}`,
        quantity: 1 / outputPerResource,
        unit: productivityUnit,
        rate: numeric(rateText),
        rateUnit,
        currency: currencyFrom(text, request.currency),
      });
      buildUp.labourProductivity = {
        outputPerResource,
        outputUnit: request.unit || normalizeUnit(outputUnitText),
        resourceUnit: productivityUnit,
      };
      return true;
    }
  }

  const directCost = text.match(/\b(materials?|labou?r|plant|equipment|transport|delivery|handling|overheads?|profit|other direct costs?)\s+(?:cost\s*)?(?:is|at|of|to|=)?\s*(?:R|ZAR\s*)?(\d+(?:\.\d+)?)\s+per\s+(m\s*\^?\s*2|m²|sqm|m\s*\^?\s*3|m³|cum|metre|meter|kg)\b/i);
  if (directCost) {
    const [, name, amount, outputUnit] = directCost;
    const category = componentCategory(name.toLowerCase());
    addComponent(buildUp, request, {
      category,
      description: `${name} cost per ${normalizeUnit(outputUnit)}`,
      quantity: 1,
      unit: normalizeUnit(outputUnit),
      rate: numeric(amount),
      rateUnit: normalizeUnit(outputUnit),
      currency: currencyFrom(text, request.currency),
    });
    return true;
  }
  return false;
}

function applyRateChange(text, buildUp, request) {
  const changedPrice = text.match(/\b(?:change|set|update|use)\s+(?:the\s+)?([a-z][a-z -]{1,24}?)\s+(?:material\s+)?(?:price|rate)\s+(?:to|at|=)\s*(?:R|ZAR\s*)?(\d+(?:\.\d+)?)\s*(each|per\s+\w+|kg|bag|tonne)?\b/i);
  if (changedPrice) {
    const [, label, rateText, unitText] = changedPrice;
    const target = label.trim().toLowerCase().replace(/^the\s+/, "");
    const matches = buildUp.components.filter((component) => component.description.toLowerCase().includes(target));
    if (matches.length === 1) {
      const requestedRateUnit = unitText
        ? normalizeUnit(unitText.replace(/^per\s+/i, ""))
        : matches[0].rateUnit;
      if (requestedRateUnit !== matches[0].unit) {
        buildUp.inputIssues = [`The revised price is per ${requestedRateUnit}, but the existing consumption is per ${matches[0].unit}; the price was not applied because no unit conversion was supplied.`];
        return;
      }
      matches[0].rate = numeric(rateText);
      matches[0].currency = currencyFrom(text, request.currency);
      matches[0].sourceName = "User-provided revised conversation input";
      matches[0].sourceReference = null;
    } else {
      buildUp.inputIssues = [matches.length === 0
        ? `No existing ${label.trim()} component was found to reprice; provide its consumption per output unit and unit price.`
        : `The requested ${label.trim()} price matches multiple components; identify the specific component to change.`];
    }
  }

  const waste = text.match(/\b(?:waste|wastage)\s+(?:allowance\s*)?(?:to|at|of|=)?\s*(-?\d+(?:\.\d+)?)\s*%/i);
  if (waste) {
    const percent = Number(waste[1]);
    if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
      buildUp.materialWastePercent = percent;
      buildUp.components = buildUp.components.map((component) => {
        if (component.category !== "materials") return component;
        const baseQuantity = component.baseQuantity ?? component.quantity;
        return { ...component, baseQuantity, quantity: baseQuantity * (1 + percent / 100) };
      });
      buildUp.componentApplicability.waste = "not_applicable";
    } else {
      buildUp.inputIssues = ["Waste allowance must be between 0% and 100%; the invalid value was not applied."];
    }
  }

  const productivity = text.match(/\b(?:labou?r\s+)?productivity\s+(?:of|to|=)?\s*(\d+(?:\.\d+)?)\s*(m\s*\^?\s*2|m²|sqm|m\s*\^?\s*3|m³|cum|metres?|meters?)\s+per\s+(hour|hr|day|shift)\b/i);
  if (productivity) {
    const outputPerResource = numeric(productivity[1]);
    if (outputPerResource > 0) {
      const resourceUnit = normalizeUnit(productivity[3] === "hr" ? "hour" : productivity[3]);
      buildUp.labourProductivity = {
        outputPerResource,
        outputUnit: normalizeUnit(productivity[2].replace(/\s/g, "")),
        resourceUnit,
      };
      const labourComponents = buildUp.components.filter((component) => component.category === "labour");
      if (labourComponents.length === 1 && labourComponents[0].rateUnit === resourceUnit) {
        labourComponents[0].baseQuantity = 1 / outputPerResource;
        labourComponents[0].quantity = 1 / outputPerResource;
      } else if (labourComponents.length > 0) {
        buildUp.inputIssues = ["The stated labour productivity period does not match the supplied labour rate unit; the existing labour input was left unchanged."];
      } else {
        buildUp.inputIssues = ["Labour productivity was recorded, but no labour unit price was supplied, so no labour cost was calculated."];
      }
    }
  }

  const markup = text.match(/\b(?:apply|use|change(?:\s+to)?|add)?\s*(-?\d+(?:\.\d+)?)\s*%\s*markup\b/i);
  const margin = text.match(/\b(?:apply|use|change(?:\s+to)?|add)?\s*(-?\d+(?:\.\d+)?)\s*%\s*(?:profit\s+)?margin\b/i);
  const commercial = markup || margin;
  if (commercial) {
    const percent = Number(commercial[1]);
    if (Number.isFinite(percent) && percent >= 0) {
      if (markup) {
        buildUp.commercialBasis = { type: "markup-on-cost", percent };
        buildUp.marginPercent = percent === 0 ? 0 : percent / (1 + percent / 100);
      } else {
        buildUp.commercialBasis = { type: "gross-margin-on-selling-price", percent };
        buildUp.marginPercent = percent;
      }
    } else {
      buildUp.inputIssues = ["Markup and margin percentages cannot be negative; the invalid value was not applied."];
    }
  }

  const removed = text.match(/\b(?:remove|exclude|no)\s+(plant|equipment|labou?r|materials?|transport|overheads?|other direct costs?)\b/i);
  const notApplicable = text.match(/\b(plant|equipment|labou?r|materials?|transport|overheads?|other direct costs?)\s+(?:is\s+)?not applicable\b/i);
  const categoryText = (removed || notApplicable)?.[1];
  if (categoryText) {
    const category = componentCategory(categoryText.toLowerCase());
    markCategory(buildUp, category, "not_applicable");
  }

  const referenceMatch = text.match(/\b(?:component\s+)?source reference\s*(?:is|:|=)?\s*([^.;]+)/i);
  if (referenceMatch) {
    buildUp.components = buildUp.components.map((component) => ({
      ...component,
      sourceReference: referenceMatch[1].trim(),
      sourceName: "User-identified component price source",
    }));
  }
  if (request.componentPricingDate) {
    buildUp.components = buildUp.components.map((component) => ({
      ...component,
      pricingDate: request.componentPricingDate,
    }));
  }
  if (request.componentPricingLocation) {
    buildUp.components = buildUp.components.map((component) => ({
      ...component,
      location: request.componentPricingLocation,
    }));
  }
  if (request.componentSpecificationBasis) {
    buildUp.components = buildUp.components.map((component) => ({
      ...component,
      appliesToSpecification: request.componentSpecificationBasis,
    }));
  }

  const notApplicableCategories = [
    ["materials", /\bmaterials?\b/i],
    ["labour", /\blabou?r\b/i],
    ["plant", /\b(?:plant|equipment)\b/i],
    ["transport", /\b(?:transport|delivery|haulage)\b/i],
    ["waste", /\b(?:waste|wastage)\b/i],
    ["subcontractor", /\bsubcontract(?:or|ors)?\b/i],
    ["other-direct", /\bother direct costs?\b/i],
    ["overheads", /\boverheads?\b/i],
  ];
  const notApplicableClauses = text.match(/[^.;]*(?:(?:is|are)\s+not\s+applicable|\bmark\b[^.;]*\bnot\s+applicable)[^.;]*/gi) || [];
  for (const clause of notApplicableClauses) {
    for (const [category, categoryPattern] of notApplicableCategories) {
      if (categoryPattern.test(clause)) markCategory(buildUp, category, "not_applicable");
    }
  }
  for (const [category, categoryPattern] of notApplicableCategories) {
    const statedNotApplicable = new RegExp(`(?:${categoryPattern.source})\\s+(?:(?:is|are)\\s+)?not\\s+applicable`, "i").test(text) ||
      new RegExp(`\\b(?:mark|set)\\s+(?:${categoryPattern.source})\\s+(?:as\\s+)?not\\s+applicable`, "i").test(text);
    if (statedNotApplicable) markCategory(buildUp, category, "not_applicable");
  }
}

export function updateRateAnalysisDraft({ text, previousDraft, projectContext = {} } = {}) {
  if (typeof text !== "string" || !text.trim()) throw new TypeError("text must be non-empty");
  const request = inferRequest(text, previousDraft?.request, projectContext);
  const previousBuildUp = previousDraft?.buildUp || {};
  const componentApplicability = Object.fromEntries(
    RATE_BUILD_UP_CATEGORIES.map((category) => [category, "unresolved"])
  );
  Object.assign(componentApplicability, previousBuildUp.componentApplicability || {});
  const buildUp = {
    ...previousBuildUp,
    outputQuantity: previousBuildUp.outputQuantity || 1,
    outputUnit: request.unit || previousBuildUp.outputUnit || null,
    currency: request.currency || previousBuildUp.currency || null,
    pricingDate: request.pricingDate || previousBuildUp.pricingDate || undefined,
    location: request.location || previousBuildUp.location || undefined,
    specification: request.specification || previousBuildUp.specification || undefined,
    componentApplicability,
    components: Array.isArray(previousBuildUp.components)
      ? previousBuildUp.components.map((component) => ({ ...component }))
      : [],
  };

  const componentAdded = parseComponentLine(text, buildUp, request);
  applyRateChange(text, buildUp, request);
  const explicitNotApplicable = /\b(?:no|not applicable|exclude|remove)\s+(?:the\s+)?(materials?|labou?r|plant|equipment|transport|overheads?|subcontract(?:or)?|waste|other direct costs?)\b/i;
  const categoryMatch = text.match(explicitNotApplicable);
  if (categoryMatch) {
    let category = componentCategory(categoryMatch[1].toLowerCase());
    if (/waste/.test(categoryMatch[1].toLowerCase())) category = "waste";
    markCategory(buildUp, category, "not_applicable");
  }

  buildUp.assumptions = [
    "The rate basis is one explicitly requested output unit; no project area or dimension was used as item quantity.",
    ...(buildUp.materialWastePercent !== undefined
      ? [`The user-specified ${buildUp.materialWastePercent}% waste allowance is applied to stated material quantities only.`]
      : []),
    "No material consumption, labour productivity, specification, supplier price, or market rate is inferred unless the user supplies it.",
  ];

  return {
    request,
    buildUp,
    componentAdded,
    assumptions: [...buildUp.assumptions],
  };
}
