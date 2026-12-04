import { getConstructionKnowledgeBase } from "../boq/constructionKnowledge.js";
import { getUnresolvedProjectFactConflicts } from "./conversationContinuity.js";

export const INFORMATION_ASSESSMENT_VERSION = "1.0.0";

export const INFORMATION_SOURCE_CATEGORIES = Object.freeze([
  "user-provided",
  "project-document",
  "construction-qs-knowledge",
  "external-research",
  "commercial-information",
]);

export const INFORMATION_EVIDENCE_CLASSES = Object.freeze([
  "user-supplied",
  "document-retrieved",
  "verified-reference",
  "unverified-external",
  "calculated",
  "estimate",
  "assumption",
  "professional-judgement",
]);

export const INFORMATION_CORRECTION_STATUSES = Object.freeze([
  "not-corrected",
  "user-corrected",
]);

const TASK_REQUIREMENTS = [
  {
    id: "boq-preparation",
    label: "BOQ preparation and generation",
    requirements: [
      {
        id: "scope-description",
        field: "scopeDescription",
        label: "Defined work scope",
        why: "Establishes which work is included before candidate BOQ items can be selected.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "project-name",
        field: "projectName",
        label: "Project name or identifier",
        why: "Improves reporting and evidence-register traceability but does not determine BOQ content.",
        sourceCategory: "user-provided",
        importance: "optional",
      },
      {
        id: "project-type",
        field: "projectType",
        label: "Project type",
        why: "Provides context for interpreting the stated scope without determining construction details.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "project-profile-needed",
      },
      {
        id: "architectural-drawings",
        field: "architecturalDrawings",
        label: "Current architectural drawings and revisions",
        why: "Can define building layout, elements, dimensions, and scope boundaries when the user specifically requests drawing-based preparation.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "drawing-based-preparation-requested",
      },
      {
        id: "structural-information",
        field: "structuralDrawings",
        label: "Structural drawings, schedules, or confirmed structural scope",
        why: "Needed to identify and measure structural elements when they form part of the requested BOQ.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "structural-scope",
      },
      {
        id: "project-specifications",
        field: "projectSpecifications",
        label: "Applicable project specifications",
        why: "Differentiates material, system, quality, and workmanship requirements where these affect item descriptions.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "specified-systems",
      },
      {
        id: "external-works-boundary",
        field: "externalWorksScope",
        label: "External works and services scope boundary",
        why: "Clarifies whether external works or services are included, excluded, or not yet defined.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "building-project",
      },
      {
        id: "measurement-method",
        field: "measurementMethod",
        label: "Applicable measurement method and project instructions",
        why: "Determines the basis and treatment to apply to measured work.",
        sourceCategory: "construction-qs-knowledge",
        importance: "conditional",
        trigger: "measurement-basis-required",
      },
    ],
  },
  {
    id: "scope-assessment",
    label: "Construction scope assessment",
    requirements: [
      {
        id: "scope-description",
        field: "scopeDescription",
        label: "Project scope description and instructions",
        why: "Defines the work being assessed and the limits of the requested review.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "project-documents",
        field: "scopeDocuments",
        label: "Relevant current project documents",
        why: "Allows stated scope to be checked against project instructions and design information.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "document-review-requested",
      },
      {
        id: "scope-exclusions",
        field: "scopeExclusions",
        label: "Known exclusions and responsibility boundaries",
        why: "Prevents possible adjacent work from being mistaken for included scope.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "scope-boundary-review",
      },
    ],
  },
  {
    id: "construction-document-review",
    label: "Construction document review",
    requirements: [
      {
        id: "review-documents",
        field: "reviewDocuments",
        label: "Current documents within the requested review",
        why: "Identifies the actual documents and revisions to review; extracted text alone does not establish completeness.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "review-instructions",
        field: "documentReviewInstructions",
        label: "Review purpose, scope, and required output",
        why: "Defines the review boundary and avoids treating a text review as a complete technical or contractual review.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "document-revision-status",
        field: "documentRevisionStatus",
        label: "Document status, revision, and authority",
        why: "Supports checking whether information is current and applicable without selecting an authority automatically.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "document-revision-check",
      },
    ],
  },
  {
    id: "quantity-measurement",
    label: "Quantity measurement",
    requirements: [
      {
        id: "measurement-item",
        field: "measurementItem",
        label: "Identified item, unit, and extent",
        why: "Defines the work and unit to which a measured quantity would relate.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "measurement-basis",
        field: "measurementMethod",
        label: "Applicable measurement method or approved rule",
        why: "Establishes the correct measurement basis, deductions, and inclusions for the item.",
        sourceCategory: "construction-qs-knowledge",
        importance: "essential",
      },
      {
        id: "measurement-source",
        field: "measurementSource",
        label: "Relevant dimensions, schedules, or measured site information",
        why: "Provides the source values used to determine the quantity.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "measurement-units",
        field: "measurementUnits",
        label: "Consistent source and output units",
        why: "Prevents unsupported unit conversions or mismatched calculations.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "measurement-reference-verification",
        field: "measurementReference",
        label: "Verified source for the applicable measurement method",
        why: "Confirms the edition and project applicability where external reference verification is requested.",
        sourceCategory: "external-research",
        importance: "conditional",
        trigger: "external-source-verification",
      },
    ],
  },
  {
    id: "rate-analysis",
    label: "Rate analysis",
    requirements: [
      {
        id: "rate-item",
        field: "rateItem",
        label: "Specified item, unit, and pricing basis",
        why: "Defines what the rate covers and its unit basis.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "rate-specification",
        field: "projectSpecifications",
        label: "Applicable item specification",
        why: "Supports like-for-like analysis of materials, workmanship, and scope.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "specification-affects-rate",
      },
      {
        id: "rate-date-location",
        field: "pricingDateLocation",
        label: "Pricing date, project location, and currency basis",
        why: "Allows time, geographical, and currency applicability of commercial evidence to be assessed.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "rate-evidence",
        field: "rateEvidence",
        label: "Quotes, market evidence, or comparable historical rates",
        why: "Provides traceable commercial evidence for the rate assessment.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "rate-reference-research",
        field: "rateReferenceResearch",
        label: "Verified external reference evidence",
        why: "Supports independent reference comparison when external benchmarking is part of the task.",
        sourceCategory: "external-research",
        importance: "conditional",
        trigger: "external-benchmarking-requested",
      },
    ],
  },
  {
    id: "cost-estimating",
    label: "Cost estimating",
    requirements: [
      {
        id: "estimate-scope",
        field: "scopeDescription",
        label: "Defined estimate scope and basis",
        why: "Sets the estimate boundary, inclusions, exclusions, and intended use.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "estimate-design",
        field: "designInformation",
        label: "Design or other stated basis of estimate",
        why: "Supports assessment of design completeness and estimate qualification.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "estimate-quantities",
        field: "quantities",
        label: "Measured or explicitly stated quantities",
        why: "Provides the quantity basis without inventing measurement values.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "estimate-rates",
        field: "rateEvidence",
        label: "Applicable, traceable rate evidence",
        why: "Supports cost build-up and qualification of pricing assumptions.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "estimate-risk",
        field: "estimateAssumptions",
        label: "Estimate assumptions, exclusions, and uncertainty",
        why: "Makes limitations and unresolved estimate risks explicit.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "estimate-risk-review",
      },
    ],
  },
  {
    id: "cost-planning-control",
    label: "Cost planning and cost control",
    requirements: [
      {
        id: "cost-plan-scope",
        field: "scopeDescription",
        label: "Defined project scope and reporting boundary",
        why: "Defines the work included in the cost plan or control report.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
      {
        id: "cost-plan-baseline",
        field: "approvedCostPlan",
        label: "Approved cost-plan baseline and basis",
        why: "Provides the authorised comparison baseline; the application does not create or approve a budget.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "cost-plan-design",
        field: "designInformation",
        label: "Current design and scope information",
        why: "Provides the basis for measuring and explaining scope changes against the cost plan.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "cost-plan-records",
        field: "costRecords",
        label: "Current commitments, expenditure, and certified cost records",
        why: "Provides traceable actual and committed cost information for control reporting.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "cost-plan-changes",
        field: "costChanges",
        label: "Approved and pending changes with status",
        why: "Separates authorised changes from unresolved or proposed exposure.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "cost-plan-reporting-date",
        field: "pricingDateLocation",
        label: "Reporting date, location, and currency basis",
        why: "Makes the time and geographical basis of reported costs explicit.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
    ],
  },
  {
    id: "tender-analysis",
    label: "Tender analysis",
    requirements: [
      {
        id: "tender-documents",
        field: "tenderDocuments",
        label: "Issued tender documents and addenda",
        why: "Defines the common tender scope and the applicable revision basis.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "tender-submissions",
        field: "tenderSubmissions",
        label: "Tenderer submissions and qualifications",
        why: "Provides the offers and qualifications to compare.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "tender-comparison-basis",
        field: "tenderComparisonBasis",
        label: "Approved comparison and normalization basis",
        why: "Makes adjustments and departures transparent and consistent.",
        sourceCategory: "user-provided",
        importance: "essential",
      },
    ],
  },
  {
    id: "preliminaries-assessment",
    label: "Preliminaries and general assessment",
    requirements: [
      {
        id: "preliminaries-documents",
        field: "contractAndTenderRequirements",
        label: "Contract, tender, and preliminaries requirements",
        why: "Identifies project-specific obligations and contractual allocation.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "site-constraints",
        field: "siteConstraints",
        label: "Confirmed site access, logistics, and operating constraints",
        why: "Identifies obligations that depend on the actual site and operations.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "site-constraints-review",
      },
      {
        id: "programme-duration",
        field: "programmeDuration",
        label: "Project programme and relevant duration basis",
        why: "Supports time-related assessment only where duration affects the obligation.",
        sourceCategory: "project-document",
        importance: "conditional",
        trigger: "time-related-costs",
      },
    ],
  },
  {
    id: "commercial-cost-risk-review",
    label: "Commercial and cost-risk review",
    requirements: [
      {
        id: "risk-contract-scope",
        field: "contractAndTenderRequirements",
        label: "Relevant contract and scope documents",
        why: "Provides the contractual basis for assessing commercial exposure.",
        sourceCategory: "project-document",
        importance: "essential",
      },
      {
        id: "risk-cost-records",
        field: "costRecords",
        label: "Relevant cost records, changes, and commitments",
        why: "Provides evidence for the reported commercial position.",
        sourceCategory: "commercial-information",
        importance: "essential",
      },
      {
        id: "risk-register",
        field: "riskRegister",
        label: "Current project risks and mitigations",
        why: "Supports a traceable review of identified exposure and response.",
        sourceCategory: "user-provided",
        importance: "conditional",
        trigger: "risk-register-review",
      },
    ],
  },
];

const SOURCE_ACCESS = [
  {
    id: "application-project-inputs",
    category: "user-provided",
    label: "Project and scope fields entered in the application",
    categoryAvailable: true,
    sourceAvailable: true,
    connected: true,
    retrievalStatus: "not-accessed-until-explicitly-passed",
    retrievalMode: "Only values explicitly passed to the assessment are available.",
    limitations: ["User statements are not independently verified."],
  },
  {
    id: "canonical-boq-inputs",
    category: "user-provided",
    label: "Current editable BOQ rows",
    categoryAvailable: true,
    sourceAvailable: true,
    connected: true,
    retrievalStatus: "not-accessed-until-explicitly-passed",
    retrievalMode: "Rows can be assessed only when explicitly passed by the caller.",
    limitations: ["Existing rows do not establish completeness of project scope."],
  },
  {
    id: "project-document-ingestion",
    category: "project-document",
    label: "Project document contents",
    categoryAvailable: true,
    sourceAvailable: true,
    connected: true,
    retrievalStatus: "client-side-upload-available; contents-session-only",
    retrievalMode:
      "Selected PDF, DOCX, and XLSX files are extracted in the browser; content must be explicitly mapped into an assessment.",
    limitations: [
      "Documents are not persisted by this feature.",
      "Extraction does not mean contents were reviewed, interpreted, or verified.",
    ],
  },
  {
    id: "starter-catalogue",
    category: "construction-qs-knowledge",
    label: "South African provisional building catalogue metadata",
    categoryAvailable: true,
    sourceAvailable: true,
    connected: true,
    retrievalStatus: "bundled-catalogue-metadata-retrieved; cited-original-not-retrieved",
    retrievalMode: "Bundled catalogue records and source metadata are available in application code.",
    limitations: [
      "Catalogue definitions remain provisional; linked source documents are not retrieved or verified by this framework.",
    ],
  },
  {
    id: "external-research",
    category: "external-research",
    label: "External standards, guidance, and research",
    categoryAvailable: true,
    sourceAvailable: false,
    connected: false,
    retrievalStatus: "not-connected-not-retrieved",
    retrievalMode: "No external research retrieval integration is connected.",
    limitations: ["A source URL in metadata does not mean the external source was accessed."],
  },
  {
    id: "provided-commercial-evidence",
    category: "commercial-information",
    label: "Manually supplied rates, quotations, and cost records",
    categoryAvailable: true,
    sourceAvailable: true,
    connected: true,
    retrievalStatus: "manual-records-only",
    retrievalMode: "Existing reference-rate utilities can assess records only when supplied in memory.",
    limitations: ["No market feed, supplier integration, or external price retrieval is connected."],
  },
];

function isPresent(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function stableValue(value) {
  if (typeof value === "string") return value.trim().toLowerCase();
  return JSON.stringify(value);
}

function recordHasValue(record) {
  return Object.prototype.hasOwnProperty.call(record, "value") &&
    isPresent(record.value);
}

function makeProjectInformationRecords(
  projectInformation,
  projectId,
  projectFactLedger
) {
  const unresolvedConflicts =
    getUnresolvedProjectFactConflicts(projectFactLedger);
  const conflictedFields = new Set(
    unresolvedConflicts.map(({ field }) => field)
  );
  const supplied = Object.entries(projectInformation || {})
    .filter(([, value]) => isPresent(value))
    .filter(([fieldId]) => !conflictedFields.has(fieldId))
    .map(([fieldId, value]) => ({
      id: `project-input:${fieldId}`,
      fieldId,
      description: fieldId,
      value,
      sourceCategory: "user-provided",
      sourceReference: `projectInformation.${fieldId}`,
      projectId: projectId || null,
      userConfirmationStatus:
        projectFactLedger?.[fieldId]?.userConfirmationStatus === "confirmed-by-user"
          ? "confirmed-by-user"
          : "unconfirmed",
      userCorrectionStatus:
        projectFactLedger?.[fieldId]?.status === "user-corrected"
          ? "user-corrected"
          : "not-corrected",
      verificationStatus: "not-verified",
      evidenceClass: "user-supplied",
      limitations: ["Supplied project input; not independently verified."],
    }));
  const conflicts = unresolvedConflicts.flatMap(({ field, values }) => {
    const records = values.length > 0 ? values : [{}];
    return records.map((entry, index) => ({
      id: `project-conflict:${field}:${index + 1}`,
      fieldId: field,
      description: field,
      ...(entry.value !== undefined ? { value: entry.value } : {}),
      sourceCategory: "user-provided",
      sourceOrigin: entry.source || "user-message",
      sourceReference: entry.sourceReference || null,
      sourceMessage: entry.message || null,
      projectId: projectId || null,
      userConfirmationStatus: "unconfirmed",
      userCorrectionStatus: "not-corrected",
      verificationStatus: "conflicted",
      evidenceClass: "user-supplied",
      limitations: [
        "Conflicting project information is unresolved; neither value is selected.",
      ],
    }));
  });
  return [...supplied, ...conflicts];
}

export function getInformationAccessFramework() {
  const knowledge = getConstructionKnowledgeBase();
  return {
    version: INFORMATION_ASSESSMENT_VERSION,
    categories: INFORMATION_SOURCE_CATEGORIES.map((id) => ({
      id,
      sources: SOURCE_ACCESS.filter((source) => source.category === id).map(
        (source) => ({ ...source, limitations: [...source.limitations] })
      ),
    })),
    connectedSourceCount: SOURCE_ACCESS.filter(({ connected }) => connected)
      .length,
    externalResearchVerified: false,
    catalogueSourceCount: knowledge.sources.length,
    note:
      "Category availability, source availability, connection, retrieval, and verification are separate states.",
  };
}

export function listInformationTaskRequirements() {
  return TASK_REQUIREMENTS.map((task) => ({
    ...task,
    requirements: task.requirements.map((requirement) => ({ ...requirement })),
  }));
}

export function validateInformationRecord(record = {}) {
  const errors = [];
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return { valid: false, errors: ["Information record must be an object."] };
  }
  if (typeof record.id !== "string" || !record.id.trim()) {
    errors.push("Information record id is required.");
  }
  if (typeof record.fieldId !== "string" || !record.fieldId.trim()) {
    errors.push("Information record fieldId is required.");
  }
  if (!INFORMATION_SOURCE_CATEGORIES.includes(record.sourceCategory)) {
    errors.push("Information record sourceCategory is unsupported.");
  }
  if (
    record.evidenceClass !== undefined &&
    !INFORMATION_EVIDENCE_CLASSES.includes(record.evidenceClass)
  ) {
    errors.push("Information record evidenceClass is unsupported.");
  }
  if (
    record.verificationStatus !== undefined &&
    !["not-verified", "verified", "conflicted", "not-applicable"].includes(
      record.verificationStatus
    )
  ) {
    errors.push("Information record verificationStatus is unsupported.");
  }
  if (
    record.userConfirmationStatus !== undefined &&
    !["unconfirmed", "confirmed-by-user"].includes(
      record.userConfirmationStatus
    )
  ) {
    errors.push("Information record userConfirmationStatus is unsupported.");
  }
  if (
    record.userCorrectionStatus !== undefined &&
    !INFORMATION_CORRECTION_STATUSES.includes(record.userCorrectionStatus)
  ) {
    errors.push("Information record userCorrectionStatus is unsupported.");
  }
  if (
    record.retrievalStatus !== undefined &&
    !["not-retrieved", "retrieved"].includes(record.retrievalStatus)
  ) {
    errors.push("Information record retrievalStatus is unsupported.");
  }
  if (
    record.evidenceQuality !== undefined &&
    !["high", "medium", "low", "unknown"].includes(record.evidenceQuality)
  ) {
    errors.push("Information record evidenceQuality is unsupported.");
  }
  if (recordHasValue(record) && record.value === undefined) {
    errors.push("Supplied information value is invalid.");
  }
  if (
    record.sourceCategory === "project-document" &&
    record.verificationStatus === "verified" &&
    !record.sourceReference
  ) {
    errors.push("Verified document information requires a source reference.");
  }
  if (
    record.retrievalStatus === "retrieved" &&
    !record.sourceReference
  ) {
    errors.push("Retrieved information requires a source reference.");
  }
  if (
    record.sourceCategory === "external-research" &&
    record.verificationStatus === "verified" &&
    !record.sourceReference
  ) {
    errors.push("Verified external research requires a source reference.");
  }
  return { valid: errors.length === 0, errors };
}

function assessRequirement(requirement, records, relevanceSignals) {
  const relevantRecords = records.filter(
    (record) => record.fieldId === requirement.field
  );
  const suppliedRecords = relevantRecords.filter(recordHasValue);
  const distinctValues = new Set(
    suppliedRecords.map((record) => stableValue(record.value))
  );
  const conflicted =
    distinctValues.size > 1 ||
    relevantRecords.some(
      ({ verificationStatus }) => verificationStatus === "conflicted"
    );
  const isTriggerActive = requirement.trigger
    ? relevanceSignals.includes(requirement.trigger)
    : true;
  const applicable =
    requirement.importance === "essential" ||
    requirement.importance === "optional" ||
    isTriggerActive ||
    suppliedRecords.length > 0;
  const verificationStatus = suppliedRecords.some(
    ({ verificationStatus: status }) => status === "verified"
  )
    ? "verified"
    : suppliedRecords.length > 0 || conflicted
      ? "not-verified"
      : "unknown";
  const userConfirmationStatus =
    suppliedRecords.length > 0 &&
    !conflicted &&
    suppliedRecords.every(
      ({ userConfirmationStatus: status }) => status === "confirmed-by-user"
    )
      ? "confirmed-by-user"
      : "unconfirmed";
  const userCorrectionStatus =
    !conflicted &&
    suppliedRecords.some(
      ({ userCorrectionStatus: status }) => status === "user-corrected"
    )
      ? "user-corrected"
      : "not-corrected";
  const evidenceIds = relevantRecords
    .filter((record) => recordHasValue(record) || record.verificationStatus === "conflicted")
    .map(({ id }) => id);
  let status;
  if (!applicable) status = "conditional-not-assessed";
  else if (
    requirement.importance === "optional" &&
    suppliedRecords.length === 0
  ) status = "optional-not-provided";
  else if (conflicted) status = "conflicting";
  else if (suppliedRecords.length === 0) status = "missing";
  else if (suppliedRecords.some(({ ambiguity }) => isPresent(ambiguity))) {
    status = "ambiguous";
  } else status = "supplied";

  return {
    ...requirement,
    applicability: applicable ? "applicable" : "not-determined",
    status,
    verificationStatus,
    userConfirmationStatus,
    userCorrectionStatus,
    sufficientForRequestedTask:
      applicable && status === "supplied" && verificationStatus === "verified",
    evidenceRecordIds: evidenceIds,
    sourceReferences: relevantRecords
      .map(({ sourceReference }) => sourceReference)
      .filter(Boolean),
    ambiguity: suppliedRecords.flatMap((record) =>
      Array.isArray(record.ambiguity)
        ? record.ambiguity
        : isPresent(record.ambiguity)
          ? [record.ambiguity]
          : []
    ),
    limitations: suppliedRecords.flatMap((record) =>
      Array.isArray(record.limitations)
        ? record.limitations
        : isPresent(record.limitations)
          ? [record.limitations]
          : []
    ),
  };
}

function createQuestion(requirement, status) {
  const promptByStatus = {
    missing: `Please provide ${requirement.label.toLowerCase()} or confirm that it is not available.`,
    ambiguous: `Please clarify ${requirement.label.toLowerCase()} so the assessment can use one clear basis.`,
    conflicting: `Please resolve the conflicting information for ${requirement.label.toLowerCase()} and identify the current authoritative source.`,
  };
  return {
    requirementId: requirement.id,
    fieldId: requirement.field,
    question: promptByStatus[status],
    consequence: requirement.why,
    sourceCategory: requirement.sourceCategory,
    priority: requirement.importance,
  };
}

function assessEvidenceRecord(record) {
  const validation = validateInformationRecord(record);
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return {
      id: null,
      fieldId: null,
      availability: "unknown",
      recordVerificationStatus: "not-verified",
      traceability: {
        sourceReference: null,
        projectId: null,
        documentVersion: null,
        documentLocation: null,
        pageOrSection: null,
        retrievedAt: null,
        relatedTasks: [],
        relatedActivityIds: [],
      },
      validation,
    };
  }
  const supplied = recordHasValue(record);
  const retrievalStatus =
    record.sourceCategory === "user-provided"
      ? "provided-by-user"
      : record.retrievedAt || record.retrievalStatus === "retrieved"
        ? "retrieved"
        : "not-recorded-as-retrieved";
  return {
    ...record,
    availability: supplied ? "supplied" : "unknown",
    retrievalStatus,
    recordVerificationStatus: record.verificationStatus || "not-verified",
    userConfirmationStatus:
      record.userConfirmationStatus === "confirmed-by-user"
        ? "confirmed-by-user"
        : "unconfirmed",
    userCorrectionStatus:
      record.userCorrectionStatus === "user-corrected"
        ? "user-corrected"
        : "not-corrected",
    traceability: {
      sourceReference: record.sourceReference || null,
      projectId: record.projectId || null,
      documentVersion: record.documentVersion || null,
      documentLocation: record.documentLocation || null,
      pageOrSection: record.pageOrSection || null,
      retrievedAt: record.retrievedAt || null,
      relatedTasks: Array.isArray(record.relatedTasks)
        ? [...record.relatedTasks]
        : [],
      relatedActivityIds: Array.isArray(record.relatedActivityIds)
        ? [...record.relatedActivityIds]
        : [],
    },
    validation,
  };
}

export function documentExtractionToInformationRecords(
  document,
  {
    fieldMappings = {},
    projectId = null,
    relatedTasks = [],
    confirmedBlockIds = [],
  } = {}
) {
  if (
    !document ||
    !["processed", "processed-with-warnings"].includes(
      document.extractionStatus
    ) ||
    !Array.isArray(document.extractedContent)
  ) {
    return [];
  }
  const confirmedIds = new Set(
    Array.isArray(confirmedBlockIds) ? confirmedBlockIds : []
  );
  return document.extractedContent.flatMap((block) => {
    const fieldId = fieldMappings[block.id];
    if (typeof fieldId !== "string" || !fieldId.trim() || !block.text) return [];
    return [{
      id: `document-extract:${document.documentId}:${block.id}`,
      fieldId,
      description: `${document.originalFilename} — ${block.kind}`,
      value: block.text,
      sourceCategory: "project-document",
      sourceReference: block.sourceReference,
      projectId,
      documentId: document.documentId,
      originalFilename: document.originalFilename,
      documentFormat: document.fileFormat,
      documentVersion:
        document.metadata?.modified ||
        document.metadata?.revision ||
        null,
      documentLocation: block.sourceReference,
      pageOrSection: JSON.stringify(block.location),
      retrievalStatus: "retrieved",
      retrievedAt: document.uploadedAt,
      userConfirmationStatus: confirmedIds.has(block.id)
        ? "confirmed-by-user"
        : "unconfirmed",
      verificationStatus: "not-verified",
      evidenceClass: "document-retrieved",
      evidenceQuality: "unknown",
      relatedTasks: [...relatedTasks],
      limitations: [
        "Text was extracted from the source file; the content has not been independently reviewed or verified.",
        ...(document.warnings || []).map(({ message }) => message),
      ],
      extractionStatus: document.extractionStatus,
      extractedBlockId: block.id,
    }];
  });
}

export function assessProjectInformation({
  taskId,
  projectId = null,
  projectInformation = {},
  projectFactLedger = {},
  informationRecords = [],
  relevanceSignals = [],
  documents = [],
} = {}) {
  const task = TASK_REQUIREMENTS.find(({ id }) => id === taskId);
  if (!task) {
    return {
      status: "invalid-task",
      taskId: taskId || null,
      errors: [`Unsupported information assessment task "${taskId || ""}".`],
      requirements: [],
      questions: [],
      evidenceRegister: [],
      sourceAccess: getInformationAccessFramework(),
    };
  }

  const suppliedRecords = [
    ...makeProjectInformationRecords(
      projectInformation,
      projectId,
      projectFactLedger
    ),
    ...(Array.isArray(informationRecords) ? informationRecords : []),
  ];
  const unresolvedProjectConflicts =
    getUnresolvedProjectFactConflicts(projectFactLedger).map((conflict) => ({
      ...conflict,
      evidenceRecordIds:
        conflict.values.length > 0
          ? conflict.values.map(
              (_, index) => `project-conflict:${conflict.field}:${index + 1}`
            )
          : [`project-conflict:${conflict.field}:1`],
    }));
  const evidenceRegister = suppliedRecords.map(assessEvidenceRecord);
  const recordIssues = evidenceRegister
    .filter(({ validation }) => !validation.valid)
    .map(({ id, fieldId, validation }) => ({
      informationId: id,
      fieldId,
      errors: [...validation.errors],
    }));
  const validRecords = suppliedRecords.filter(
    (record) => validateInformationRecord(record).valid
  );
  const requirements = task.requirements.map((requirement) =>
    assessRequirement(requirement, validRecords, relevanceSignals)
  );
  const questions = requirements
    .filter(
      ({ status, applicability, importance }) =>
        applicability === "applicable" &&
        importance !== "optional" &&
        ["missing", "ambiguous", "conflicting"].includes(status)
    )
    .map((requirement) => createQuestion(requirement, requirement.status));
  const applicableRequirements = requirements.filter(
    ({ applicability, importance }) =>
      applicability === "applicable" && importance !== "optional"
  );
  const hasEssentialIssue = applicableRequirements.some(
    ({ importance, status }) =>
      importance === "essential" &&
      ["missing", "ambiguous", "conflicting"].includes(status)
  );
  const hasUnverified = applicableRequirements.some(
    ({ status, verificationStatus }) =>
      status === "supplied" && verificationStatus !== "verified"
  );
  const hasInvalidRecords = recordIssues.length > 0;
  const hasConditionalIssue = applicableRequirements.some(
    ({ importance, status }) =>
      importance === "conditional" &&
      ["missing", "ambiguous", "conflicting"].includes(status)
  );
  const categoryNeedsResearch = applicableRequirements.some(
    ({ status, sourceCategory, verificationStatus }) =>
      sourceCategory === "external-research" &&
      (status !== "supplied" || verificationStatus !== "verified")
  );
  const suppliedResearchRecords = validRecords.filter(
    (record) =>
      record.sourceCategory === "external-research" && recordHasValue(record)
  );
  const retrievedResearchRecords = suppliedResearchRecords.filter(
    ({ retrievalStatus, retrievedAt }) =>
      retrievalStatus === "retrieved" || Boolean(retrievedAt)
  );
  const status = hasEssentialIssue
    ? "request-information"
    : hasUnverified || hasConditionalIssue || hasInvalidRecords
      ? "qualified-assessment"
      : "proceed";
  const documentRegister = (Array.isArray(documents) ? documents : []).map(
    (document) => {
      const relatedRecords = evidenceRegister.filter(
        ({ documentId }) => documentId === document.documentId
      );
      return {
        documentId: document.documentId || null,
        originalFilename: document.originalFilename || "",
        fileFormat: document.fileFormat || null,
        intakeStatus: "uploaded",
        extractionStatus: document.extractionStatus || "unknown",
        extractedBlockCount: Array.isArray(document.extractedContent)
          ? document.extractedContent.length
          : 0,
        mappedInformationCount: relatedRecords.filter(
          ({ availability }) => availability === "supplied"
        ).length,
        relevantToTask: relatedRecords.some(({ fieldId }) =>
          task.requirements.some(({ field }) => field === fieldId)
        ),
        reviewStatus: "not-reviewed",
        verificationStatus: "not-verified",
        sourceReferences: relatedRecords
          .map(({ sourceReference }) => sourceReference)
          .filter(Boolean),
        warningCount: Array.isArray(document.warnings)
          ? document.warnings.length
          : 0,
        unsupportedContentCount: Array.isArray(document.unsupportedContent)
          ? document.unsupportedContent.length
          : 0,
        limitations: [...(document.limitations || [])],
      };
    }
  );

  return {
    version: INFORMATION_ASSESSMENT_VERSION,
    taskId: task.id,
    taskLabel: task.label,
    projectId,
    status,
    decision: {
      status,
      explanation:
        unresolvedProjectConflicts.length > 0
          ? "One or more project facts remain unresolved conflicts. Neither value has been selected; clarify each affected field before relying on it."
          : status === "request-information"
          ? "Essential information is missing, ambiguous, or conflicting. Do not present an unqualified assessment."
          : status === "qualified-assessment"
            ? "Some information is unverified, invalid, or conditionally relevant. Proceed only with stated limitations and unresolved items."
            : "No applicable information gaps were identified by this requirements set; this does not certify project completeness.",
    },
    requirements,
    unresolvedProjectConflicts,
    recordIssues,
    documents: documentRegister,
    confirmedInformation: evidenceRegister.filter(
      ({ availability, recordVerificationStatus }) =>
        availability === "supplied" && recordVerificationStatus === "verified"
    ),
    userConfirmedInformation: evidenceRegister.filter(
      ({ availability, userConfirmationStatus }) =>
        availability === "supplied" &&
        userConfirmationStatus === "confirmed-by-user"
    ),
    missingInformation: requirements.filter(
      ({ applicability, status, importance }) =>
        applicability === "applicable" &&
        importance !== "optional" &&
        ["missing", "ambiguous", "conflicting"].includes(status)
    ),
    optionalInformationNotProvided: requirements.filter(
      ({ status }) => status === "optional-not-provided"
    ),
    unresolvedAssumptions: evidenceRegister
      .filter(
        ({ evidenceClass, availability }) =>
          availability === "supplied" &&
          ["assumption", "estimate", "unverified-external"].includes(
            evidenceClass
          )
      )
      .map(({ id, fieldId, evidenceClass, limitations }) => ({
        informationId: id,
        fieldId,
        evidenceClass,
        limitations: limitations || [],
      })),
    externalResearchRequired: categoryNeedsResearch,
    externalResearchStatus:
      retrievedResearchRecords.length > 0
        ? "retrieved-in-explicitly-supplied-records"
        : "not-connected-not-retrieved",
    verifiedExternalResearchCount: suppliedResearchRecords.filter(
      ({ verificationStatus }) => verificationStatus === "verified"
    ).length,
    externalResearchRequirements: requirements
      .filter(
        ({ sourceCategory, applicability, status }) =>
          sourceCategory === "external-research" &&
          applicability === "applicable" &&
          status !== "supplied"
      )
      .map(({ id, field, status }) => ({ requirementId: id, field, status })),
    questions,
    nextActions: [
      ...questions.map(
        ({ requirementId, sourceCategory, priority }) => ({
        requirementId,
        action:
          sourceCategory === "project-document"
            ? "Request the current project document or record that it is unavailable."
            : sourceCategory === "commercial-information"
              ? "Request traceable commercial evidence or qualify the assessment without a rate."
              : sourceCategory === "external-research"
                ? "Obtain and verify the referenced external source before relying on it."
                : "Request clarification from the project source or responsible professional.",
        priority,
        })
      ),
      ...unresolvedProjectConflicts
        .filter(({ field }) =>
          !questions.some(({ fieldId }) => fieldId === field)
        )
        .map(({ field }) => ({
          requirementId: null,
          fieldId: field,
          action: `Request explicit clarification for the conflicting ${field} information.`,
          priority: "required",
        })),
    ],
    evidenceRegister,
    sourceAccess: getInformationAccessFramework(),
    limitations: [
      "Only information explicitly passed to this assessment is considered; no document, external source, or database is fetched.",
      "Presence of a document reference does not mean the document contents were accessed or checked.",
      "Information extraction and completeness checks are limited to explicit field IDs and supplied evidence records.",
      "This assessment supports, but does not replace, project-specific QS judgement.",
      ...(unresolvedProjectConflicts.length > 0
        ? ["Project-fact conflicts are unresolved and no disputed value is selected for task use."]
        : []),
    ],
  };
}
