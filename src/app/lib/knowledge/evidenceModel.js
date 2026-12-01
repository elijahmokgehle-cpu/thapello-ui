import {
  DOCUMENT_LEVEL_REFERENCE_LIMITATION,
  validateSourceRecord,
} from "./sourceRegistry.js";

export const EVIDENCE_CLASSES = Object.freeze([
  "verified-source-backed",
  "retrieved-unverified",
  "user-supplied",
  "extracted-unverified",
  "professional-interpretation",
  "general-construction-knowledge",
  "assumption",
  "unverified-market-information",
  "calculated",
]);

export const EVIDENCE_SUPPORT_LEVELS = Object.freeze([
  "direct",
  "contextual",
  "not-established",
]);

const VERIFIED_SOURCE_CLASS = "verified-source-backed";
const SOURCE_LINKED_CLASSES = new Set([
  VERIFIED_SOURCE_CLASS,
  "retrieved-unverified",
  "extracted-unverified",
  "unverified-market-information",
]);
const LIMITATION_REQUIRED_CLASSES = new Set([
  "general-construction-knowledge",
  "assumption",
  "unverified-market-information",
]);
const EVIDENCE_CLASS_SET = new Set(EVIDENCE_CLASSES);
const SUPPORT_LEVEL_SET = new Set(EVIDENCE_SUPPORT_LEVELS);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function evidenceReferenceMatchesSource(reference, source) {
  return isObject(reference) &&
    Object.keys(reference).length === 2 &&
    Object.prototype.hasOwnProperty.call(reference, "type") &&
    Object.prototype.hasOwnProperty.call(reference, "value") &&
    reference.type === "document" &&
    typeof reference.value === "string" &&
    reference.value.trim() !== "" &&
    reference.value === source?.documentReference?.value;
}

export function validateEvidenceRecord(record, sourceRecords = []) {
  const errors = [];
  if (!isObject(record)) {
    return { valid: false, errors: ["evidence record must be an object"] };
  }
  if (typeof record.id !== "string" || record.id.trim() === "") {
    errors.push("id is required");
  }
  if (
    typeof record.statement !== "string" ||
    record.statement.trim() === ""
  ) {
    errors.push("statement is required");
  }
  if (!EVIDENCE_CLASS_SET.has(record.evidenceClass)) {
    errors.push("evidenceClass is not supported");
  }
  if (!SUPPORT_LEVEL_SET.has(record.supportLevel)) {
    errors.push("supportLevel is not supported");
  }
  if (
    !Array.isArray(record.limitations) ||
    record.limitations.some((limitation) => typeof limitation !== "string")
  ) {
    errors.push("limitations must be an array of strings");
  } else if (
    LIMITATION_REQUIRED_CLASSES.has(record.evidenceClass) &&
    record.limitations.length === 0
  ) {
    errors.push(`${record.evidenceClass} evidence requires explicit limitations`);
  }
  if (Object.prototype.hasOwnProperty.call(record, "confidence")) {
    errors.push(
      "numeric or unqualified confidence scores are not supported"
    );
  }

  const sources = Array.isArray(sourceRecords) ? sourceRecords : [];
  const matchingSources = sources.filter(
    (entry) => entry?.id === record.sourceRecordId
  );
  const source = matchingSources.length === 1 ? matchingSources[0] : null;
  if (SOURCE_LINKED_CLASSES.has(record.evidenceClass)) {
    if (matchingSources.length === 0) {
      errors.push("sourceRecordId must identify a supplied source record");
    } else if (matchingSources.length > 1) {
      errors.push("sourceRecordId must identify exactly one source record");
    }
    else if (!validateSourceRecord(source).valid) {
      errors.push("sourceRecordId must identify a valid source record");
    }
    if (!evidenceReferenceMatchesSource(record.sourceReference, source)) {
      errors.push(
        "sourceReference must be a document-level reference matching the source record"
      );
    }
  }
  if (
    record.evidenceClass === VERIFIED_SOURCE_CLASS &&
    source?.verificationStatus !== "verified"
  ) {
    errors.push(
      "verified-source-backed evidence requires a verified source record"
    );
  }
  if (
    record.evidenceClass === VERIFIED_SOURCE_CLASS &&
    (!Array.isArray(record.limitations) ||
      !record.limitations.includes(DOCUMENT_LEVEL_REFERENCE_LIMITATION))
  ) {
    errors.push(
      `verified-source-backed evidence must disclose "${DOCUMENT_LEVEL_REFERENCE_LIMITATION}"`
    );
  }
  if (
    record.evidenceClass === "retrieved-unverified" &&
    source?.verificationStatus === "verified"
  ) {
    errors.push(
      "a verified source must not be labelled retrieved-unverified"
    );
  }
  if (
    record.evidenceClass === "extracted-unverified" &&
    source?.sourceCategory !== "user-project-document"
  ) {
    errors.push(
      "extracted-unverified evidence must reference a user project document"
    );
  }
  if (
    record.evidenceClass === "user-supplied" &&
    (typeof record.provenance !== "string" || record.provenance.trim() === "")
  ) {
    errors.push("user-supplied evidence requires provenance");
  }
  if (
    record.evidenceClass === "professional-interpretation" &&
    (typeof record.reviewerId !== "string" ||
      record.reviewerId.trim() === "" ||
      typeof record.interpretationBasis !== "string" ||
      record.interpretationBasis.trim() === "")
  ) {
    errors.push(
      "professional interpretation requires reviewerId and interpretationBasis"
    );
  }
  if (
    record.evidenceClass === "assumption" &&
    (typeof record.assumptionBasis !== "string" ||
      record.assumptionBasis.trim() === "")
  ) {
    errors.push("assumption evidence requires assumptionBasis");
  }
  if (
    record.evidenceClass === "calculated" &&
    (typeof record.calculationId !== "string" ||
      record.calculationId.trim() === "" ||
      !Array.isArray(record.inputEvidenceIds) ||
      record.inputEvidenceIds.length === 0)
  ) {
    errors.push(
      "calculated evidence requires calculationId and inputEvidenceIds"
    );
  }
  if (
    record.evidenceClass === VERIFIED_SOURCE_CLASS &&
    record.supportLevel === "not-established"
  ) {
    errors.push(
      "verified-source-backed evidence must state direct or contextual support"
    );
  }

  return { valid: errors.length === 0, errors };
}

function normalizeClaimValue(value) {
  if (typeof value === "string") {
    return `string:${value.trim().replace(/\s+/g, " ").toLowerCase()}`;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return `number:${Object.is(value, -0) ? "0" : value}`;
  }
  if (typeof value === "boolean") return `boolean:${value}`;
  throw new TypeError("claimValue must be a string, finite number, or boolean");
}

export function identifyEvidenceConflicts(records = [], sourceRecords = []) {
  if (!Array.isArray(records)) {
    throw new TypeError("records must be an array");
  }
  if (!Array.isArray(sourceRecords)) {
    throw new TypeError("sourceRecords must be an array");
  }

  const claims = new Map();
  records.forEach((record) => {
    if (
      !isObject(record) ||
      typeof record.claimKey !== "string" ||
      record.claimKey.trim() === "" ||
      record.claimValue === undefined ||
      record.claimValue === null ||
      record.claimValue === "" ||
      (typeof record.claimValue === "string" &&
        record.claimValue.trim() === "")
    ) {
      return;
    }

    const key = record.claimKey.trim();
    const normalizedValue = normalizeClaimValue(record.claimValue);
    if (!claims.has(key)) claims.set(key, new Map());
    const values = claims.get(key);
    if (!values.has(normalizedValue)) values.set(normalizedValue, []);
    values.get(normalizedValue).push(record);
  });

  return [...claims.entries()]
    .filter(([, values]) => values.size > 1)
    .map(([claimKey, values]) => ({
      claimKey,
      status: "unresolved-conflict",
      values: [...values.values()].map((evidence) => ({
        value: evidence[0].claimValue,
        evidenceIds: evidence.map((record) => record.id).filter(Boolean),
        sourceRecordIds: evidence
          .map((record) => record.sourceRecordId)
          .filter(Boolean),
        evidenceStatus: evidence.map((record) => {
          if (!EVIDENCE_CLASS_SET.has(record.evidenceClass)) {
            return {
              evidenceId: record.id || null,
              evidenceClass: "unclassified",
              evidenceStatus: "unclassified",
              validationStatus: "not-validated",
              sourceVerificationStatus: "not-assessed",
            };
          }
          const validation = validateEvidenceRecord(record, sourceRecords);
          const source = sourceRecords.find(
            (entry) => entry?.id === record.sourceRecordId
          );
          const sourceValidation = source
            ? validateSourceRecord(source)
            : null;
          return {
            evidenceId: record.id || null,
            evidenceClass: record.evidenceClass,
            evidenceStatus: !validation.valid
              ? "invalid"
              : record.evidenceClass === VERIFIED_SOURCE_CLASS
                ? "verified-source-backed"
                : record.evidenceClass === "retrieved-unverified"
                  ? "unverified"
                  : "not-source-verified",
            validationStatus: validation.valid ? "valid" : "invalid",
            sourceVerificationStatus:
              sourceValidation?.valid
                ? source.verificationStatus
                : source
                  ? "invalid-source-record"
                  : "not-linked",
          };
        }),
      })),
      selectedValue: null,
      resolutionRequired: true,
    }))
    .sort((left, right) => left.claimKey.localeCompare(right.claimKey));
}
