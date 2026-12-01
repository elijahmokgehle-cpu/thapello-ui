import {
  getSouthAfricanBuildingItem,
  SOUTH_AFRICAN_BUILDING_SECTIONS,
} from "./southAfricanBuildingCatalogue.js";
import {
  assessConstructionScopeKnowledge,
  getRelatedActivityCandidates,
} from "./constructionKnowledge.js";

const EXPLICIT_SCOPE_RULES = [
  {
    itemId: "ZA-GB-EAR-001",
    pattern: /\b(site clear(?:ance)?|clear(?:ing)? the site|remove vegetation|remove debris)\b/i,
    reason: "The scope explicitly mentions clearing the site.",
    clarifications: ["Confirm the site extent and what must be cleared or retained."],
  },
  {
    itemId: "ZA-GB-EAR-002",
    pattern: /\b(excavat(?:e|ion|ing)|foundation trench(?:es)?|dig(?:ging)? (?:the )?(?:foundation|trench))\b/i,
    reason: "The scope explicitly describes excavation or foundation trench work.",
    clarifications: ["Confirm excavation type, material classification, dimensions/levels, and drawing reference."],
  },
  {
    itemId: "ZA-GB-EAR-003",
    pattern: /\b(cart away|cart-away|dispose of (?:excavated|surplus|spoil)|remove spoil|off[- ]site disposal)\b/i,
    reason: "The scope explicitly mentions carting away or disposing of excavated material.",
    clarifications: ["Confirm the material, measured quantity basis, and disposal destination."],
  },
  {
    itemId: "ZA-GB-EAR-004",
    pattern: /\b(backfill|fill(?:ing)? and compact|compacted fill|earth fill)\b/i,
    reason: "The scope explicitly mentions filling or compaction.",
    clarifications: ["Confirm fill material, location, levels, and specified compaction requirements."],
  },
  {
    itemId: "ZA-GB-CON-001",
    pattern: /\b(in[- ]situ concrete|concrete (?:slab|footing|foundation|beam|column|wall)|pour concrete|concrete work)\b/i,
    reason: "The scope explicitly mentions in-situ concrete or a concrete element.",
    clarifications: ["Confirm the concrete element, project mix/grade, dimensions, and drawing/specification."],
  },
  {
    itemId: "ZA-GB-CON-002",
    pattern: /\b(blinding concrete|concrete blinding)\b/i,
    reason: "The scope explicitly identifies blinding concrete.",
    clarifications: ["Confirm where blinding is required and its specified mix and thickness."],
  },
  {
    itemId: "ZA-GB-CON-003",
    pattern: /\b(precast concrete|precast (?:lintel|beam|column|slab|unit))\b/i,
    reason: "The scope explicitly identifies a precast concrete element.",
    clarifications: ["Confirm element type, dimensions, schedule, and installation scope."],
  },
  {
    itemId: "ZA-GB-FOR-001",
    pattern: /\b(formwork|shuttering|formwork to (?:sides|soffits))\b/i,
    reason: "The scope explicitly mentions formwork.",
    clarifications: ["Confirm the concrete element, supported faces, finish, and drawing."],
  },
  {
    itemId: "ZA-GB-FOR-002",
    pattern: /\b(formwork to (?:edges|ends|reveals)|edge formwork|reveal formwork)\b/i,
    reason: "The scope explicitly identifies edge, end, or reveal formwork.",
    clarifications: ["Confirm the surface type and QS-approved measurement grouping."],
  },
  {
    itemId: "ZA-GB-REI-001",
    pattern: /\b(reinforcing steel|reinforcement bars?|rebar|steel reinforcement|bar reinforcement)\b/i,
    reason: "The scope explicitly mentions bar reinforcement.",
    clarifications: ["Provide the approved reinforcement schedule and confirm the applicable mass-table basis."],
  },
  {
    itemId: "ZA-GB-REI-002",
    pattern: /\b(reinforcing mesh|mesh reinforcement|fabric reinforcement|welded mesh)\b/i,
    reason: "The scope explicitly mentions fabric or mesh reinforcement.",
    clarifications: ["Confirm fabric designation, drawing, laps, and the QS-approved measurement rule."],
  },
  {
    itemId: "ZA-GB-MAS-001",
    pattern: /\b(masonry wall(?:ing)?|brick(?:work| wall| walls|laying)?|block(?:work| wall| walls|laying)?|boundary wall|walling)\b/i,
    reason: "The scope explicitly mentions masonry, brick/block walling, or a boundary wall.",
    clarifications: ["Confirm wall material/unit, thickness, bond, mortar, dimensions, and openings."],
  },
  {
    itemId: "ZA-GB-MAS-002",
    pattern: /\b(masonry (?:pier|piers|column|columns)|brick pier|block pier)\b/i,
    reason: "The scope explicitly mentions masonry piers or columns.",
    clarifications: ["Confirm element geometry, masonry specification, and whether the QS measures it separately from walling."],
  },
  {
    itemId: "ZA-GB-MAS-003",
    pattern: /\b(masonry lintels?|brick lintels?|block lintels?)\b/i,
    reason: "The scope explicitly mentions a masonry lintel or accessory.",
    clarifications: ["Confirm the lintel/accessory type, size, opening, bearing, and installation scope."],
  },
  {
    itemId: "ZA-GB-ROO-001",
    pattern: /\b(roof covering|roof tiles?|roof sheeting|metal roof|roof cladding|roof covering system)\b/i,
    reason: "The scope explicitly identifies a roof covering or roof cladding.",
    clarifications: ["Confirm covering material/profile, pitch, roof geometry, support, and roof schedule."],
  },
  {
    itemId: "ZA-GB-ROO-002",
    pattern: /\b(roof framing|roof frame|roof trusses?|timber roof|roof structure)\b/i,
    reason: "The scope explicitly mentions roof framing, trusses, or roof structure.",
    clarifications: ["Confirm the approved roof design/schedule, members, spans, spacing, and connection scope."],
  },
  {
    itemId: "ZA-GB-ROO-003",
    pattern: /\b(gutters?|downpipes?|rainwater goods)\b/i,
    reason: "The scope explicitly mentions gutters, downpipes, or rainwater goods.",
    clarifications: ["Confirm material, profile/size, route, fittings, outlets, and support scope."],
  },
  {
    itemId: "ZA-GB-FIN-001",
    pattern: /\b(plaster(?:ing|ed)?|plaster finish)\b/i,
    reason: "The scope explicitly mentions plastering.",
    clarifications: ["Confirm substrate, plaster system, coats/thickness, finish, location, and openings."],
  },
  {
    itemId: "ZA-GB-FIN-002",
    pattern: /\b(floor til(?:e|es|ing)|til(?:e|es|ing) (?:the )?floor|floor finish(?:es)?)\b/i,
    reason: "The scope mentions floor tiling or a floor finish; the catalogue definition is specifically for tiling.",
    clarifications: ["Confirm whether the floor finish is tile; if so, specify tile, substrate, bedding/jointing, and area."],
  },
  {
    itemId: "ZA-GB-FIN-003",
    pattern: /\b(paint(?:ing|ed)?|repaint(?:ing)?|painting work)\b/i,
    reason: "The scope explicitly mentions painting or repainting.",
    clarifications: ["Confirm paint system, coats, substrate, preparation, surfaces, and location."],
  },
  {
    itemId: "ZA-GB-FIN-004",
    pattern: /\b(ceiling(?:s)?|ceiling finish|suspended ceiling)\b/i,
    reason: "The scope explicitly mentions ceiling work.",
    clarifications: ["Confirm ceiling system, support/framing, joints, access panels, and finish."],
  },
];

const BUILDING_TYPE_PATTERN =
  /\b(house|home|residential building|commercial building|office building|small commercial|double garage|garage)\b/i;
const PROJECT_TYPE_BUILDING_PATTERN = /\b(residential|commercial|building|office)\b/i;
const BUILD_ACTION_PATTERN =
  /\b(construct(?:ion|ing)?|build(?:ing)?|erect(?:ing)?|new[- ]build)\b/i;
const DIMENSION_PATTERN =
  /\b(length|width|height|depth|thick(?:ness)?|long|wide|high|deep)\b/i;

const UNIT_ALIASES = new Map([
  ["m2", "m²"],
  ["m²", "m²"],
  ["m3", "m³"],
  ["m³", "m³"],
  ["m", "m"],
  ["kg", "kg"],
  ["t", "t"],
  ["ton", "tons"],
  ["tons", "tons"],
  ["pc", "pcs"],
  ["pcs", "pcs"],
  ["no", "No."],
]);

function extractExplicitQuantities(scope) {
  const quantities = [];
  const expression = /(\d+(?:[.,]\d+)?)\s*(m²|m2|m³|m3|m|kg|tons?|t|pcs?|no\.?)(?![a-z])/gi;
  for (const match of scope.matchAll(expression)) {
    const rawUnit = match[2].toLowerCase().replace(/\.$/, "");
    const unit = UNIT_ALIASES.get(rawUnit);
    const rawNumber = match[1];
    const commaIsDecimal =
      !rawNumber.includes(",") || /^\d+,\d{1,2}$/.test(rawNumber);
    if (unit && commaIsDecimal) {
      quantities.push({
        value: Number(rawNumber.replace(",", ".")),
        unit,
      });
    }
  }
  return quantities.filter(({ value }) => Number.isFinite(value) && value >= 0);
}

function unique(values) {
  return [...new Set(values)];
}

function existingCatalogueIds(existingItems) {
  return new Set(
    (Array.isArray(existingItems) ? existingItems : [])
      .filter(
        (item) =>
          typeof item.catalogueItemId === "string" &&
          typeof item.name === "string" &&
          item.catalogueDefinitionSnapshot?.description === item.name
      )
      .map((item) => item.catalogueItemId)
  );
}

function explicitlySuppliedQuantityFor(itemId, scope) {
  const item = getSouthAfricanBuildingItem(itemId);
  const matchingQuantities = [];
  scope
    .split(/[\n;!?]+|,\s+|\.(?=\s)/)
    .forEach((segment) => {
      const quantities = extractExplicitQuantities(segment);
      if (quantities.length !== 1) return;
      const quantity = quantities[0];
      if (quantity.unit !== item.unit) return;

      const segmentItemIds = unique(
        EXPLICIT_SCOPE_RULES.filter(({ pattern }) => pattern.test(segment))
          .map(({ itemId: candidateId }) => candidateId)
      );
      if (segmentItemIds.length === 1 && segmentItemIds[0] === itemId) {
        matchingQuantities.push(quantity);
      }
    });
  return matchingQuantities.length === 1 ? matchingQuantities[0] : null;
}

/**
 * Deterministic scope-to-catalogue matching. This is rule-based assistance,
 * not an AI model or a QS-approved classification engine.
 */
export function interpretConstructionScope({
  scopeDescription = "",
  projectContext = {},
  existingItems = [],
} = {}) {
  const scope = typeof scopeDescription === "string" ? scopeDescription.trim() : "";
  const contextText = [
    projectContext.projectType,
    projectContext.buildingCategory,
    projectContext.constructionMethod,
  ]
    .filter((value) => typeof value === "string")
    .join(" ");
  const combinedText = `${scope} ${contextText}`.trim();
  const matches = new Map();

  EXPLICIT_SCOPE_RULES.forEach((rule) => {
    if (!rule.pattern.test(scope)) return;
    const item = getSouthAfricanBuildingItem(rule.itemId);
    matches.set(rule.itemId, {
      item,
      reason: rule.reason,
      clarifications: [...rule.clarifications],
      matchType: "explicit-scope",
    });
  });

  const hasBoundaryWall = /\bboundary wall\b/i.test(combinedText);
  const isNewBuilding =
    BUILD_ACTION_PATTERN.test(combinedText) &&
    (BUILDING_TYPE_PATTERN.test(combinedText) ||
      PROJECT_TYPE_BUILDING_PATTERN.test(projectContext.projectType || "") ||
      /\b(residential|commercial|house|home|building|garage)\b/i.test(
        projectContext.buildingCategory || ""
      ));

  const relationshipContextIds = [];
  if (hasBoundaryWall) {
    relationshipContextIds.push("boundary-wall");
  } else if (isNewBuilding) {
    relationshipContextIds.push("new-building");
    if (/\b(reinforced concrete frame|concrete frame|rc frame)\b/i.test(combinedText)) {
      relationshipContextIds.push("reinforced-concrete-frame");
    }
  }
  relationshipContextIds.forEach((contextId) => {
    getRelatedActivityCandidates(contextId).forEach((rule) => {
      if (matches.has(rule.itemId)) return;
      matches.set(rule.itemId, {
        item: rule.item,
        reason: rule.reason,
        clarifications: rule.clarifications,
        matchType: "conditional-scope",
        relationshipId: rule.id,
      });
    });
  });

  const alreadyPresent = existingCatalogueIds(existingItems);
  const skippedExisting = [];
  const suggestions = [];
  const explicitQuantities = extractExplicitQuantities(scope);
  const mentionedDimensions = DIMENSION_PATTERN.test(scope);

  matches.forEach((match, itemId) => {
    if (alreadyPresent.has(itemId)) {
      skippedExisting.push(itemId);
      return;
    }
    const item = match.item;
    const suggestion = {
      ...match,
      quantity: null,
      quantitySource: null,
      status: item.status,
      clarificationRequired: true,
    };

    const itemQuantity = explicitlySuppliedQuantityFor(itemId, scope);
    if (itemQuantity) {
      suggestion.quantity = itemQuantity.value;
      suggestion.quantitySource = "explicit-user-input";
      suggestion.clarifications = suggestion.clarifications.filter(
        (question) =>
          !/measured quantity|measured area|measured mass|measured areas/i.test(question)
      );
    } else if (explicitQuantities.length > 0) {
      suggestion.clarifications = [
        ...suggestion.clarifications,
        "A quantity was stated, but it cannot be assigned unambiguously to this suggested item and unit. Confirm the item-specific measured quantity.",
      ];
    }

    if (mentionedDimensions && item.measurement.engineSupport !== "supported") {
      suggestion.clarifications = [
        ...suggestion.clarifications,
        "Dimensions were mentioned, but this item's trade-specific measurement rule is not implemented. No quantity was calculated; enter a QS-measured quantity.",
      ];
    }
    suggestion.clarifications = unique(suggestion.clarifications);
    suggestion.clarificationRequired = suggestion.clarifications.length > 0;
    suggestions.push(suggestion);
  });

  suggestions.sort((left, right) => {
    const sectionDifference =
      SOUTH_AFRICAN_BUILDING_SECTIONS.findIndex(
        ({ id }) => id === left.item.sectionId
      ) -
      SOUTH_AFRICAN_BUILDING_SECTIONS.findIndex(
        ({ id }) => id === right.item.sectionId
      );
    return sectionDifference || left.item.id.localeCompare(right.item.id);
  });

  const clarificationQuestions = unique(
    suggestions.flatMap(({ clarifications }) => clarifications)
  );
  if (!scope) {
    clarificationQuestions.unshift(
      "Describe the work to be constructed, renovated, or measured."
    );
  } else if (suggestions.length === 0 && skippedExisting.length === 0) {
    clarificationQuestions.unshift(
      "Which specific construction work is included? For example, identify excavation, concrete, walling, roofing, or finishes."
    );
  } else if (
    suggestions.length === 0 &&
    skippedExisting.length > 0
  ) {
    clarificationQuestions.unshift(
      "Matching catalogue items are already in the BOQ. Edit those rows or describe additional work."
    );
  }

  const result = {
    interpreter: "deterministic-catalogue-rules",
    scopeDescription: scope,
    projectContextUsed: {
      projectName: projectContext.projectName || "",
      area: projectContext.area || "",
      location: projectContext.location || "",
      projectType: projectContext.projectType || "",
      buildingCategory: projectContext.buildingCategory || "",
      constructionMethod: projectContext.constructionMethod || "",
    },
    explicitQuantityCount: explicitQuantities.length,
    scopeClassification:
      hasBoundaryWall
        ? "boundary-wall"
        : isNewBuilding
          ? "new-building"
          : suggestions.length > 0
            ? "explicit-work"
            : "unclear",
    suggestions,
    skippedExisting,
    clarificationQuestions,
    requiresClarification: clarificationQuestions.length > 0,
  };
  return {
    ...result,
    knowledgeAssessment: assessConstructionScopeKnowledge(result),
  };
}
