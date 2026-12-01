import {
  SOUTH_AFRICAN_BUILDING_CATALOGUE_ID,
  SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION,
  SOUTH_AFRICAN_BUILDING_ITEMS,
  getSouthAfricanBuildingItem,
} from "./southAfricanBuildingCatalogue.js";

export const CONSTRUCTION_KNOWLEDGE_SCHEMA_VERSION = "1.0.0";

const RELATED_ACTIVITY_RULES = [
  {
    id: "boundary-wall-excavation",
    contextId: "boundary-wall",
    itemId: "ZA-GB-EAR-002",
    reason:
      "A boundary wall may involve foundation excavation; include this only if excavation is in the actual scope.",
    clarifications: [
      "Confirm whether a footing is required and provide its measured excavation quantity.",
    ],
  },
  {
    id: "boundary-wall-concrete",
    contextId: "boundary-wall",
    itemId: "ZA-GB-CON-001",
    reason:
      "A boundary wall may include an in-situ concrete footing; the foundation design is not supplied.",
    clarifications: [
      "Confirm whether an in-situ concrete footing is specified and provide its element, mix, and measured quantity.",
    ],
  },
  {
    id: "boundary-wall-masonry",
    contextId: "boundary-wall",
    itemId: "ZA-GB-MAS-001",
    reason:
      "The described boundary wall may use masonry; the wall material and system are not specified.",
    clarifications: [
      "Confirm whether the wall is brick/block masonry and provide its material and dimensions.",
    ],
  },
  {
    id: "new-building-excavation",
    contextId: "new-building",
    itemId: "ZA-GB-EAR-002",
    reason:
      "Foundation excavation may be relevant to a new building; the foundation design and excavation scope are not known.",
    clarifications: [
      "Confirm foundation type, excavation scope, material classification, and QS-measured quantity.",
    ],
  },
  {
    id: "new-building-concrete",
    contextId: "new-building",
    itemId: "ZA-GB-CON-001",
    reason:
      "In-situ concrete may form part of a new building; no structural system or concrete elements were specified.",
    clarifications: [
      "Confirm whether in-situ concrete is used and identify its elements, specification, and measured quantities.",
    ],
  },
  {
    id: "new-building-masonry",
    contextId: "new-building",
    itemId: "ZA-GB-MAS-001",
    reason:
      "Masonry walling may be relevant to this building type; no wall system was specified.",
    clarifications: [
      "Confirm whether walls are masonry and specify unit type, thickness, mortar, and measured area.",
    ],
  },
  {
    id: "new-building-roof-covering",
    contextId: "new-building",
    itemId: "ZA-GB-ROO-001",
    reason:
      "A roof covering may be relevant to a new building; the roof form and covering have not been supplied.",
    clarifications: [
      "Confirm roof form, covering system, pitch, geometry, and measured covering area.",
    ],
  },
  {
    id: "new-building-roof-framing",
    contextId: "new-building",
    itemId: "ZA-GB-ROO-002",
    reason:
      "Roof framing may be relevant if the design uses a separately measured framing system; no roof design was supplied.",
    clarifications: [
      "Confirm whether roof framing is in scope and provide the approved roof schedule/design.",
    ],
  },
  {
    id: "reinforced-concrete-frame-formwork",
    contextId: "reinforced-concrete-frame",
    itemId: "ZA-GB-FOR-001",
    reason:
      "The stated reinforced-concrete frame may require separately measured formwork.",
    clarifications: [
      "Confirm the formwork faces, finish, and QS-measured areas from the structural drawings.",
    ],
  },
  {
    id: "reinforced-concrete-frame-reinforcement",
    contextId: "reinforced-concrete-frame",
    itemId: "ZA-GB-REI-001",
    reason:
      "The stated reinforced-concrete frame may include bar reinforcement.",
    clarifications: [
      "Confirm the approved reinforcement schedule and QS-measured mass.",
    ],
  },
];

const EVIDENCE_CLASSES = [
  {
    id: "user-supplied",
    description: "Information explicitly supplied in the project scope or profile.",
    confidenceMeaning: "Directly stated; not independently verified.",
  },
  {
    id: "catalogue-reference",
    description: "Provisional catalogue content with an attached source reference.",
    confidenceMeaning:
      "Traceable to the catalogue record; source applicability and definition remain subject to review.",
  },
  {
    id: "verified-external-research",
    description: "External research checked against its source and recorded locator.",
    confidenceMeaning: "Not established by this knowledge release.",
  },
  {
    id: "calculated",
    description: "A result calculated by an identified, supported rule.",
    confidenceMeaning: "No construction quantity is calculated by this knowledge layer.",
  },
  {
    id: "suggested-or-estimated",
    description: "A candidate or estimate not confirmed by project documents.",
    confidenceMeaning: "Must not be treated as confirmed scope, quantity, or rate.",
  },
  {
    id: "professional-judgement",
    description: "An assessment made by an identified construction professional.",
    confidenceMeaning: "Not supplied or represented by this rule-based system.",
  },
  {
    id: "unresolved",
    description: "An assumption, missing input, or applicability question not resolved.",
    confidenceMeaning: "Requires project-specific confirmation.",
  },
];

function createKnowledgeBase() {
  const sources = new Map();
  const terms = [];
  const activities = SOUTH_AFRICAN_BUILDING_ITEMS.map((item) => {
    sources.set(item.source.id, {
      id: item.source.id,
      title: item.source.title,
      issuer: item.source.issuer,
      edition: item.source.edition,
      url: item.source.url,
      pdfUrl: item.source.pdfUrl,
      verificationStatus: "inherited-from-provisional-catalogue; not-reverified",
    });
    const termId = `term:${item.id}`;
    terms.push({
      id: termId,
      domainId: "general-building",
      preferredTerm: item.subsection,
      definition: item.description,
      activityId: `activity:${item.id}`,
      aliases: [],
      status: item.status,
      sourceId: item.source.id,
    });
    return {
      id: `activity:${item.id}`,
      termId,
      catalogueId: item.catalogueId,
      catalogueVersion: item.catalogueVersion,
      catalogueItemId: item.id,
      domainId: "general-building",
      term: item.subsection,
      sectionId: item.sectionId,
      definition: item.description,
      definitionStatus: item.status,
      inclusions: [...item.inclusions],
      exclusions: [...item.exclusions],
      measurement: {
        methodId: item.measurement.methodId,
        unit: item.unit,
        requiredInputs: [...item.measurement.requiredInputs],
        calculationSupport: item.measurement.engineSupport,
        principleStatus: "provisional-catalogue-method; QS-review-required",
      },
      sourceId: item.source.id,
      sourceLocator: item.source.locator,
      sourceVerificationStatus:
        "inherited-from-provisional-catalogue; not-reverified",
      assumptions: [
        "Catalogue definition is provisional and requires project-specific QS review.",
        ...(item.source.scopeNote ? [item.source.scopeNote] : []),
      ],
      uncertainties: [
        "Catalogue source applicability and item-specific measurement treatment have not been independently approved.",
      ],
      validationRequirements: [
        "Confirm the project documents, applicable measurement method, and item definition with the appointed QS.",
      ],
    };
  });

  const relationships = RELATED_ACTIVITY_RULES.map((rule) => {
    const item = getSouthAfricanBuildingItem(rule.itemId);
    return {
      id: rule.id,
      contextId: rule.contextId,
      activityId: `activity:${rule.itemId}`,
      relationType: "potentially-associated",
      requirementStatus: "conditional-not-a-requirement",
      reason: rule.reason,
      informationToConfirm: [...rule.clarifications],
      evidence: {
        classId: "suggested-or-estimated",
        basis: "existing deterministic scope-rule heuristic",
        verificationStatus: "unverified",
        catalogueItemId: item.id,
      },
    };
  });

  return {
    schemaVersion: CONSTRUCTION_KNOWLEDGE_SCHEMA_VERSION,
    domains: [
      {
        id: "general-building",
        label: "South African general building",
        coverage:
          "Provisional starter catalogue coverage only; this is not a complete construction knowledge system.",
      },
    ],
    catalogue: {
      id: SOUTH_AFRICAN_BUILDING_CATALOGUE_ID,
      version: SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION,
    },
    sources: [...sources.values()],
    terms,
    evidenceClasses: EVIDENCE_CLASSES.map((entry) => ({ ...entry })),
    activities,
    relationshipTypes: [
      "potentially-associated",
      "sequence-before",
      "depends-on",
    ],
    relationships,
    projectContexts: [
      {
        id: "boundary-wall",
        label: "Boundary wall",
        contextType: "scope-pattern",
        applicability: "conditional",
        interpretation: "Context for conditional associations; not a prescribed scope.",
      },
      {
        id: "new-building",
        label: "New building",
        contextType: "project-type-pattern",
        applicability: "conditional",
        interpretation: "Context for conditional associations; not a prescribed scope.",
      },
      {
        id: "reinforced-concrete-frame",
        label: "Reinforced-concrete frame",
        contextType: "construction-method-pattern",
        applicability: "conditional",
        interpretation: "Context for conditional associations; not a prescribed scope.",
      },
    ],
    safeguards: [
      "A typical or conditional relationship never establishes a project requirement.",
      "Project-specific instructions, drawings, specifications, and contract documents take precedence.",
      "No quantity, rate, technical specification, inclusion, or exclusion is inferred by this knowledge layer.",
      "Measurement requirements are inherited from provisional catalogue definitions and are not approval of a measurement rule.",
      "No construction sequencing or mandatory dependency is established in this starter release.",
    ],
  };
}

const KNOWLEDGE_BASE = createKnowledgeBase();

export function getConstructionKnowledgeBase() {
  return structuredClone(KNOWLEDGE_BASE);
}

function hasUniqueIds(records) {
  const ids = records.map((record) =>
    record && typeof record === "object" ? record.id : undefined
  );
  return (
    ids.every((id) => typeof id === "string" && id.length > 0) &&
    new Set(ids).size === ids.length
  );
}

export function validateConstructionKnowledgeBase(knowledgeBase) {
  const errors = [];
  if (!knowledgeBase || typeof knowledgeBase !== "object") {
    return { valid: false, errors: ["Knowledge base must be an object."] };
  }

  for (const field of [
    "domains",
    "sources",
    "terms",
    "evidenceClasses",
    "activities",
    "relationshipTypes",
    "relationships",
    "projectContexts",
    "safeguards",
  ]) {
    if (!Array.isArray(knowledgeBase[field])) {
      errors.push(`${field} must be an array.`);
    }
  }
  if (errors.length > 0) return { valid: false, errors };

  if (knowledgeBase.schemaVersion !== CONSTRUCTION_KNOWLEDGE_SCHEMA_VERSION) {
    errors.push("Unsupported construction knowledge schema version.");
  }
  for (const field of [
    "domains",
    "sources",
    "terms",
    "evidenceClasses",
    "activities",
    "relationships",
    "projectContexts",
  ]) {
    if (!hasUniqueIds(knowledgeBase[field])) {
      errors.push(`${field} must contain unique, non-empty IDs.`);
    }
  }

  const getId = (record) =>
    record && typeof record === "object" ? record.id : undefined;
  const domainIds = new Set(knowledgeBase.domains.map(getId));
  const sourceIds = new Set(knowledgeBase.sources.map(getId));
  const termIds = new Set(knowledgeBase.terms.map(getId));
  const evidenceIds = new Set(
    knowledgeBase.evidenceClasses.map(getId)
  );
  const activityIds = new Set(knowledgeBase.activities.map(getId));

  knowledgeBase.activities.forEach((activity) => {
    if (!activity || typeof activity !== "object") {
      errors.push("Activities must be objects.");
      return;
    }
    if (!domainIds.has(activity.domainId)) {
      errors.push(`Activity "${activity.id}" references an unknown domain.`);
    }
    if (!termIds.has(activity.termId)) {
      errors.push(`Activity "${activity.id}" references an unknown term.`);
    }
    if (!sourceIds.has(activity.sourceId)) {
      errors.push(`Activity "${activity.id}" references an unknown source.`);
    }
    if (
      !Array.isArray(activity.measurement?.requiredInputs) ||
      typeof activity.measurement?.methodId !== "string"
    ) {
      errors.push(`Activity "${activity.id}" has incomplete measurement metadata.`);
    }
  });
  knowledgeBase.terms.forEach((term) => {
    if (!term || typeof term !== "object") {
      errors.push("Terms must be objects.");
      return;
    }
    if (!activityIds.has(term.activityId) || !domainIds.has(term.domainId)) {
      errors.push(`Term "${term.id}" references an unknown activity or domain.`);
    }
    if (!sourceIds.has(term.sourceId)) {
      errors.push(`Term "${term.id}" references an unknown source.`);
    }
  });
  knowledgeBase.relationships.forEach((relationship) => {
    if (!relationship || typeof relationship !== "object") {
      errors.push("Relationships must be objects.");
      return;
    }
    if (!activityIds.has(relationship.activityId)) {
      errors.push(
        `Relationship "${relationship.id}" references an unknown activity.`
      );
    }
    if (!evidenceIds.has(relationship.evidence?.classId)) {
      errors.push(
        `Relationship "${relationship.id}" references an unknown evidence class.`
      );
    }
    if (relationship.requirementStatus !== "conditional-not-a-requirement") {
      errors.push(
        `Relationship "${relationship.id}" must remain explicitly conditional.`
      );
    }
    if (!knowledgeBase.relationshipTypes.includes(relationship.relationType)) {
      errors.push(
        `Relationship "${relationship.id}" uses an unknown relationship type.`
      );
    }
  });

  return { valid: errors.length === 0, errors };
}

export function getRelatedActivityCandidates(contextId) {
  return RELATED_ACTIVITY_RULES.filter(
    (rule) => rule.contextId === contextId
  ).map((rule) => ({
    ...rule,
    clarifications: [...rule.clarifications],
    item: getSouthAfricanBuildingItem(rule.itemId),
  }));
}

export function assessConstructionScopeKnowledge(interpretation = {}) {
  const knowledgeByItemId = new Map(
    KNOWLEDGE_BASE.activities.map((activity) => [
      activity.catalogueItemId,
      activity,
    ])
  );
  const relationshipById = new Map(
    KNOWLEDGE_BASE.relationships.map((relationship) => [
      relationship.id,
      relationship,
    ])
  );
  const activities = (interpretation.suggestions || []).map((suggestion) => {
    const activity = knowledgeByItemId.get(suggestion.item?.id);
    if (!activity) return null;

    const relationship = relationshipById.get(suggestion.relationshipId);
    const isExplicit = suggestion.matchType === "explicit-scope";
    return {
      activityId: activity.id,
      catalogueItemId: activity.catalogueItemId,
      term: activity.term,
      sectionId: activity.sectionId,
      definitionStatus: activity.definitionStatus,
      scopeStatus: isExplicit
        ? "explicitly-mentioned-not-externally-verified"
        : "conditional-candidate-to-investigate",
      evidence: {
        classId: isExplicit ? "user-supplied" : "suggested-or-estimated",
        confidence:
          isExplicit ? "explicit-rule-match" : "conditional-candidate",
        basis: isExplicit
          ? "scope text matched a deterministic terminology rule"
          : relationship?.evidence.basis || "deterministic scope-rule heuristic",
        verificationStatus: isExplicit
          ? "user-statement-not-independently-verified"
          : "unverified",
        relationshipId: relationship?.id || null,
      },
      measurement: { ...activity.measurement },
      requiredInformation: activity.measurement.requiredInputs.map((input) => ({
        input,
        status: "not-assessed-from-scope-text",
        source: "provisional-catalogue-definition",
      })),
      inclusions: [...activity.inclusions],
      exclusions: [...activity.exclusions],
      uncertainties: [...activity.uncertainties],
      validationRequirements: [...activity.validationRequirements],
      unresolvedQuestions: (suggestion.clarifications || []).map((question) => ({
        question,
        status: "unresolved",
        evidenceClassId: "unresolved",
      })),
      assumptions: [
        "The catalogue definition is provisional.",
        ...(relationship
          ? ["This relationship is conditional and is not a project requirement."]
          : []),
      ],
      source: {
        sourceId: activity.sourceId,
        locator: activity.sourceLocator,
        verificationStatus: "inherited-from-provisional-catalogue; not-reverified",
      },
    };
  }).filter(Boolean);

  const potentialScopeGaps = activities
    .filter(
      ({ scopeStatus }) =>
        scopeStatus === "conditional-candidate-to-investigate"
    )
    .map((activity) => ({
      activityId: activity.activityId,
      catalogueItemId: activity.catalogueItemId,
      relationshipId: activity.evidence.relationshipId,
      status: "investigate-against-project-documents",
      requirementStatus: "not-established",
      reason:
        "A conditional relationship was identified; drawings, specifications, and project instructions determine whether this work is in scope.",
    }));

  return {
    schemaVersion: CONSTRUCTION_KNOWLEDGE_SCHEMA_VERSION,
    evidenceDistinctions: {
      userSupplied: true,
      catalogueReferencesAreProvisional: true,
      externalResearchVerified: false,
      quantityCalculated: false,
      ratesEstimated: false,
      professionalJudgementProvided: false,
    },
    activities,
    potentialScopeGaps,
    limitations: [
      "Information inputs are listed from provisional catalogue definitions; this version does not determine whether every input is present in natural-language text.",
      "Explicit rule matches establish only that the scope text mentioned a candidate activity, not that the scope is complete or independently verified.",
    ],
  };
}
