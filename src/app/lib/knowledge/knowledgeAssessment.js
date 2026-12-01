import {
  EVIDENCE_CLASSES,
  identifyEvidenceConflicts,
  validateEvidenceRecord,
} from "./evidenceModel.js";
import {
  DOCUMENT_LEVEL_REFERENCE_LIMITATION,
  validateSourceRecord,
} from "./sourceRegistry.js";

export const KNOWLEDGE_ASSESSMENT_VERSION = "1.0.0";

const KNOWLEDGE_GAPS = Object.freeze({
  "source-backed-evidence-not-established":
    "No valid source-backed evidence record establishes an answer.",
  "retrieval-is-metadata-only":
    "Local retrieval found metadata, not indexed source-document content.",
  "source-authority-not-assessed":
    "Source authority is not determined by the source name or category.",
  "source-currentness-not-assessed":
    "Source currentness is not established by retrieval dates or an unassessed status.",
  "project-applicability-not-assessed":
    "Project, contractual, and jurisdictional applicability have not been assessed.",
  "exact-section-reference-not-supported":
    DOCUMENT_LEVEL_REFERENCE_LIMITATION,
  "conflicting-claims-unresolved":
    "Conflicting claims remain unresolved; no value is selected.",
});

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sourceMatches(sourceRecordId, sourceRecords) {
  if (typeof sourceRecordId !== "string") return [];
  return sourceRecords.filter((source) => source?.id === sourceRecordId);
}

function assessEvidenceRecord(record, sourceRecords, conflictingEvidenceIds) {
  const validation = validateEvidenceRecord(record, sourceRecords);
  const matches = sourceMatches(record?.sourceRecordId, sourceRecords);
  const source = matches.length === 1 ? matches[0] : null;
  const sourceValidation = source ? validateSourceRecord(source) : null;
  const valid = validation.valid && matches.length <= 1;
  const errors = [...validation.errors];
  if (matches.length > 1) {
    errors.push("sourceRecordId resolves to multiple source records");
  }

  const sourceVerificationStatus = !source
    ? matches.length > 1
      ? "ambiguous-source-record"
      : "not-linked"
    : !sourceValidation.valid
      ? "invalid-source-record"
      : source.verificationStatus === "verified"
        ? "verified-in-record"
        : "unverified";

  return {
    evidenceId: record?.id || null,
    evidenceClass: EVIDENCE_CLASSES.includes(record?.evidenceClass)
      ? record.evidenceClass
      : "unclassified",
    evidenceStatus: !valid
      ? "invalid"
      : record.evidenceClass === "verified-source-backed"
        ? "verified-source-backed-record"
        : record.evidenceClass === "retrieved-unverified" ||
            record.evidenceClass === "extracted-unverified" ||
            record.evidenceClass === "unverified-market-information"
          ? "unverified"
          : "not-source-verified",
    validationStatus: valid ? "valid" : "invalid",
    validationErrors: errors,
    sourceRecordId: record?.sourceRecordId || null,
    sourceVerificationStatus,
    sourceAuthorityStatus: "not-assessed",
    recordedCurrentStatus: source?.currentStatus || "not-recorded",
    currentnessStatus: "not-independently-assessed",
    jurisdictionStatus: source?.jurisdiction ? "recorded" : "not-assessed",
    projectApplicabilityStatus: "not-assessed",
    referenceStatus: valid && source ? "valid-document-level-reference" : "not-established",
    conflictStatus: conflictingEvidenceIds.has(record?.id)
      ? "unresolved-conflict"
      : "no-conflict-identified",
    limitations: [
      "Validation checks recorded structure and linkage; it does not authenticate the document or reviewer.",
      "A verified status is an attestation recorded in the source metadata, not independent proof of authenticity or legal currency.",
    ],
  };
}

function assessRetrievalItem(item, evidenceRecords, sourceRecords) {
  if (!isObject(item)) {
    return {
      itemId: null,
      evidenceStatus: "invalid",
      validationStatus: "invalid",
      limitations: ["Retrieval item must be an object."],
    };
  }

  const claimsVerified =
    item.evidenceClass === "verified-source-backed" ||
    item.evidenceStatus === "verified";
  if (!claimsVerified) {
    const isInvalid =
      item.evidenceStatus === "invalid" ||
      item.evidenceClass === "invalid-evidence";
    return {
      itemId: item.id || null,
      evidenceStatus: isInvalid
        ? "invalid"
        : item.evidenceStatus === "unverified" ||
            item.evidenceClass === "retrieved-unverified"
          ? "unverified"
          : "metadata-only",
      validationStatus: isInvalid ? "invalid" : "not-applicable",
      limitations: [],
    };
  }

  const matchingEvidence = evidenceRecords.filter(
    (record) => record?.id === item.evidenceRecordId
  );
  const evidence = matchingEvidence.length === 1 ? matchingEvidence[0] : null;
  const validation = evidence
    ? validateEvidenceRecord(evidence, sourceRecords)
    : { valid: false, errors: ["A unique evidenceRecordId is required."] };
  const valid = validation.valid &&
    matchingEvidence.length === 1 &&
    evidence.evidenceClass === "verified-source-backed";

  return {
    itemId: item.id || null,
    evidenceId: evidence?.id || null,
    evidenceStatus: valid
      ? "verified-source-backed-record"
      : "invalid-verified-claim",
    validationStatus: valid ? "valid" : "invalid",
    validationErrors: valid
      ? []
      : [
          ...validation.errors,
          ...(matchingEvidence.length > 1
            ? ["evidenceRecordId resolves to multiple evidence records"]
            : []),
        ],
    limitations: [
      "Recorded verification metadata is not independent proof of authenticity or legal currency.",
    ],
  };
}

function addGap(gaps, code) {
  if (!gaps.some((gap) => gap.code === code)) {
    gaps.push({
      code,
      status: "unresolved",
      description: KNOWLEDGE_GAPS[code],
    });
  }
}

export function assessKnowledgeEvidence({
  evidenceRecords = [],
  sourceRecords = [],
  retrievalItems = [],
} = {}) {
  if (!Array.isArray(evidenceRecords)) {
    throw new TypeError("evidenceRecords must be an array");
  }
  if (!Array.isArray(sourceRecords)) {
    throw new TypeError("sourceRecords must be an array");
  }
  if (!Array.isArray(retrievalItems)) {
    throw new TypeError("retrievalItems must be an array");
  }

  const conflicts = identifyEvidenceConflicts(evidenceRecords, sourceRecords);
  const conflictingEvidenceIds = new Set(
    conflicts.flatMap((conflict) =>
      conflict.values.flatMap((value) => value.evidenceIds)
    )
  );
  const evidenceAssessments = evidenceRecords.map((record) =>
    assessEvidenceRecord(record, sourceRecords, conflictingEvidenceIds)
  );
  const retrievalAssessments = retrievalItems.map((item) =>
    assessRetrievalItem(item, evidenceRecords, sourceRecords)
  );
  const hasInvalidEvidence = evidenceAssessments.some(
    ({ validationStatus }) => validationStatus === "invalid"
  ) || retrievalAssessments.some(
    ({ validationStatus }) => validationStatus === "invalid"
  );
  const hasValidatedSourceEvidence = evidenceAssessments.some(
    ({ validationStatus, evidenceStatus }) =>
      validationStatus === "valid" &&
      evidenceStatus === "verified-source-backed-record"
  );

  const status = conflicts.length > 0
    ? "unresolved-conflict"
    : hasInvalidEvidence
      ? "invalid-evidence-present"
      : hasValidatedSourceEvidence
        ? "validated-source-records-available"
        : evidenceRecords.length > 0
          ? "unverified-evidence-only"
          : retrievalItems.length > 0
            ? "metadata-only"
            : "no-evidence";

  const knowledgeGaps = [];
  if (!hasValidatedSourceEvidence) {
    addGap(knowledgeGaps, "source-backed-evidence-not-established");
  }
  if (retrievalItems.length > 0 && evidenceRecords.length === 0) {
    addGap(knowledgeGaps, "retrieval-is-metadata-only");
  }
  addGap(knowledgeGaps, "source-authority-not-assessed");
  addGap(knowledgeGaps, "source-currentness-not-assessed");
  addGap(knowledgeGaps, "project-applicability-not-assessed");
  if (evidenceRecords.some(
    (record) => record?.evidenceClass === "verified-source-backed"
  )) {
    addGap(knowledgeGaps, "exact-section-reference-not-supported");
  }
  if (conflicts.length > 0) {
    addGap(knowledgeGaps, "conflicting-claims-unresolved");
  }

  return {
    version: KNOWLEDGE_ASSESSMENT_VERSION,
    status,
    answerability: "not-assessed",
    evidence: evidenceAssessments,
    retrievalItems: retrievalAssessments,
    conflicts,
    knowledgeGaps,
    limitations: [
      "This assessment reports evidence-record integrity, not QS correctness or professional sufficiency.",
      "Source authority, currentness, and project applicability are never inferred from names, categories, or retrieval dates.",
      "Verification metadata is an auditable record of an attestation; it does not independently authenticate a source or reviewer.",
    ],
  };
}
