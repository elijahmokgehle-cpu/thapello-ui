import assert from "node:assert/strict";
import test from "node:test";

import {
  EVIDENCE_CLASSES,
  identifyEvidenceConflicts,
  validateEvidenceRecord,
} from "./evidenceModel.js";
import { assessKnowledgeEvidence } from "./knowledgeAssessment.js";
import {
  listKnowledgeDomains,
  listKnowledgeSubjects,
} from "./knowledgeTaxonomy.js";
import { retrieveKnowledge } from "./retrieveKnowledge.js";
import {
  DOCUMENT_LEVEL_REFERENCE_LIMITATION,
  getSourceAuthorityProfile,
  getSourceFamilyById,
  isKnownSourceFamilyId,
  listSourceFamilies,
  validateSourceRecord,
} from "./sourceRegistry.js";
import {
  listTerminology,
  lookupTerm,
  searchTerms,
} from "./terminologyRegistry.js";

const verifiedSourceFixture = {
  id: "synthetic-test-document",
  sourceFamilyId: "za-government-documents",
  title: "Synthetic test fixture; not a source claim",
  documentType: "legislation",
  sourceCategory: "legislation",
  jurisdiction: "South Africa",
  subjectAreas: ["building-regulations"],
  documentReference: {
    type: "document-id",
    value: "test-only-document-id",
  },
  accessStatus: "public",
  currentStatus: "unknown",
  verificationStatus: "verified",
  copyrightStatus: "not-assessed",
  verification: {
    method: "manual-document-review",
    checkedAt: "2026-12-01",
    checkedBy: {
      id: "test-reviewer",
      role: "test fixture",
    },
    scope: ["document-identity", "document-content"],
    referenceGranularity: "document-only",
    reference: {
      type: "document-id",
      value: "test-only-document-id",
    },
    limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
  },
};

test("knowledge taxonomy separates the initial South African building scope from deferred domains", () => {
  const initialDomains = listKnowledgeDomains({ coverage: "initial" });
  const deferredDomains = listKnowledgeDomains({ coverage: "deferred" });

  assert.ok(initialDomains.some(({ id }) => id === "construction-methods"));
  assert.ok(initialDomains.some(({ id }) => id === "south-african-compliance"));
  assert.ok(deferredDomains.some(({ id }) => id === "civil-infrastructure"));
  assert.ok(
    listKnowledgeSubjects({ domainId: "construction-methods" })
      .some(({ id }) => id === "plumbing-drainage")
  );
  assert.ok(
    listKnowledgeSubjects({ coverage: "deferred" })
      .some(({ id }) => id === "water-infrastructure")
  );
});

test("source-family records retain homepage retrieval status without claiming document verification", () => {
  const sabs = getSourceFamilyById("za-sabs");
  const asaqs = getSourceFamilyById("za-asaqs");

  assert.equal(sabs.homepageFetchStatus, "retrieved");
  assert.equal(sabs.homepageRetrievedAt, "2026-12-01");
  assert.equal(sabs.verificationStatus, "homepage-only");
  assert.equal(sabs.contentAccessStatus, "not-assessed");
  assert.equal(sabs.currentnessStatus, "not-assessed");
  assert.equal(sabs.copyrightStatus, "not-assessed");
  assert.equal(asaqs.homepageFetchStatus, "access-denied-403");
  assert.equal(asaqs.homepageRetrievedAt, null);
  assert.equal(asaqs.verificationStatus, "not-inspected");
});

test("source-family lookup filters by scope and returns defensive copies", () => {
  const sources = listSourceFamilies({ domainId: "south-african-compliance" });
  assert.ok(sources.some(({ id }) => id === "za-government-documents"));
  assert.ok(sources.every(({ domainIds }) =>
    domainIds.includes("south-african-compliance")
  ));

  sources[0].notes.push("mutated caller copy");
  assert.ok(
    !getSourceFamilyById(sources[0].id).notes.includes("mutated caller copy")
  );
});

test("source-family identifiers are restricted to the controlled registry", () => {
  assert.equal(isKnownSourceFamilyId("za-sabs"), true);
  assert.equal(isKnownSourceFamilyId("not-a-source-family"), false);
  assert.equal(isKnownSourceFamilyId("user-project-documents"), true);
});

test("source authority classifications distinguish law, contract, professional guidance, and manufacturer data", () => {
  const legislation = getSourceAuthorityProfile("legislation");
  const contract = getSourceAuthorityProfile("contract-document");
  const professional = getSourceAuthorityProfile("professional-guidance");
  const manufacturer = getSourceAuthorityProfile("manufacturer-information");

  assert.notEqual(legislation.label, contract.label);
  assert.match(contract.limitation, /incorporated into the relevant agreement/);
  assert.match(professional.limitation, /not automatically legislation/);
  assert.match(manufacturer.limitation, /not automatically constitute a national standard/);
  assert.equal(getSourceAuthorityProfile("unknown"), null);
});

test("source-record validation accepts a synthetic attestation fixture without claiming currentness", () => {
  assert.deepEqual(validateSourceRecord(verifiedSourceFixture), {
    valid: true,
    errors: [],
  });
});

test("source-record validation distinguishes uninspected records from unsupported categories", () => {
  const validation = validateSourceRecord({
    id: "incomplete",
    sourceFamilyId: "za-sabs",
    title: "Unreviewed source",
    documentType: "standard",
    sourceCategory: "technical-standard",
    jurisdiction: "South Africa",
    subjectAreas: [],
    documentReference: {
      type: "document-id",
      value: "unreviewed-test-document",
    },
    accessStatus: "public",
    currentStatus: "unknown",
    verificationStatus: "not-inspected",
    copyrightStatus: "not-assessed",
  });

  assert.equal(validation.valid, true);
  const missingTitle = validateSourceRecord({
    ...verifiedSourceFixture,
    title: "",
  });
  assert.equal(missingTitle.valid, false);
  assert.ok(missingTitle.errors.includes("title is required"));

  const invalid = validateSourceRecord({
    ...verifiedSourceFixture,
    sourceCategory: "informal-law",
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes("sourceCategory is not supported"));
});

test("source-record validation will not claim a current edition without a dated status reference", () => {
  const validation = validateSourceRecord({
    ...verifiedSourceFixture,
    currentStatus: "current",
  });

  assert.equal(validation.valid, false);
  assert.ok(
    validation.errors.includes(
      "asserted currentness status requires a valid non-future checked date and structured reference"
    )
  );
});

test("source-record validation rejects status-only and malformed verification metadata", () => {
  const statusOnly = validateSourceRecord({
    ...verifiedSourceFixture,
    verification: undefined,
  });
  assert.equal(statusOnly.valid, false);
  assert.ok(statusOnly.errors.includes(
    "verified records require structured verification metadata"
  ));

  const unsubstantiatedVerification = validateSourceRecord({
    ...verifiedSourceFixture,
    verification: {
      ...verifiedSourceFixture.verification,
      method: "caller-asserted",
      checkedBy: { id: 2, role: true },
      reference: { type: "section", value: "invented section" },
    },
  });
  assert.equal(unsubstantiatedVerification.valid, false);
  assert.ok(unsubstantiatedVerification.errors.includes(
    "verification.method is not supported"
  ));
  assert.ok(unsubstantiatedVerification.errors.includes(
    "verification.checkedBy must include non-empty id and role strings"
  ));
  assert.ok(unsubstantiatedVerification.errors.includes(
    "verification.reference must match the source documentReference"
  ));

  const futureVerification = validateSourceRecord({
    ...verifiedSourceFixture,
    verification: {
      ...verifiedSourceFixture.verification,
      checkedAt: "2999-01-01",
    },
  });
  assert.equal(futureVerification.valid, false);
  assert.ok(futureVerification.errors.includes(
    "verification.checkedAt must be a valid non-future ISO date"
  ));
});

test("source-record validation rejects unknown families and mismatched categories", () => {
  const unknownFamily = validateSourceRecord({
    ...verifiedSourceFixture,
    sourceFamilyId: "invented-family",
  });
  assert.equal(unknownFamily.valid, false);
  assert.ok(unknownFamily.errors.includes(
    "sourceFamilyId must identify a registered source family"
  ));

  const categoryMismatch = validateSourceRecord({
    ...verifiedSourceFixture,
    sourceCategory: "contract-document",
  });
  assert.equal(categoryMismatch.valid, false);
  assert.ok(categoryMismatch.errors.some((error) =>
    error.includes("not a candidate category")
  ));
});

test("source-record validation requires typed references for currentness and reuse rights", () => {
  const unreferencedLicense = validateSourceRecord({
    ...verifiedSourceFixture,
    copyrightStatus: "licensed",
    licenseReference: "not a structured reference",
  });
  assert.equal(unreferencedLicense.valid, false);
  assert.ok(unreferencedLicense.errors.includes(
    "copyright status requires a structured licenseReference"
  ));

  const invalidCurrentness = validateSourceRecord({
    ...verifiedSourceFixture,
    currentStatus: "current",
    currentStatusCheckedAt: "2999-01-01",
    currentStatusReference: { type: "url", value: "https://example.invalid" },
  });
  assert.equal(invalidCurrentness.valid, false);
  assert.ok(invalidCurrentness.errors.includes(
    "asserted currentness status requires a valid non-future checked date and structured reference"
  ));
});

test("source-record validation rejects malformed dates and non-HTTP URLs", () => {
  const invalid = validateSourceRecord({
    ...verifiedSourceFixture,
    publicationDate: "2026-02-30",
    url: "javascript:alert(1)",
  });

  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes("publicationDate must be a valid ISO date"));
  assert.ok(invalid.errors.includes("url must be a valid HTTP or HTTPS URL when supplied"));
});

test("evidence classes include all required origins without numeric confidence", () => {
  for (const evidenceClass of [
    "verified-source-backed",
    "retrieved-unverified",
    "user-supplied",
    "extracted-unverified",
    "professional-interpretation",
    "general-construction-knowledge",
    "assumption",
    "unverified-market-information",
    "calculated",
  ]) {
    assert.ok(EVIDENCE_CLASSES.includes(evidenceClass));
  }
});

test("verified-source-backed evidence requires a valid source and document-level reference", () => {
  const evidence = {
    id: "claim-1",
    statement: "A statement supported by a document-level record.",
    evidenceClass: "verified-source-backed",
    supportLevel: "direct",
    sourceRecordId: verifiedSourceFixture.id,
    sourceReference: {
      type: "document",
      value: verifiedSourceFixture.documentReference.value,
    },
    limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
  };
  assert.equal(
    validateEvidenceRecord(evidence, [verifiedSourceFixture]).valid,
    true
  );
  assert.equal(validateEvidenceRecord(evidence, []).valid, false);

  const unverifiedSource = {
    ...verifiedSourceFixture,
    verificationStatus: "retrieved-unverified",
    verification: undefined,
  };
  assert.ok(
    validateEvidenceRecord(evidence, [unverifiedSource]).errors.some(
      (error) => error.includes("requires a verified source")
    )
  );
  assert.ok(
    validateEvidenceRecord(evidence, [{
      ...verifiedSourceFixture,
      verification: {
        ...verifiedSourceFixture.verification,
        checkedBy: { id: "", role: "test fixture" },
      },
    }]).errors.some((error) =>
      error.includes("valid source record")
    )
  );
});

test("evidence rejects invented sections and document references that do not match the source", () => {
  const baseEvidence = {
    id: "claim-reference-test",
    statement: "A document-level claim.",
    evidenceClass: "verified-source-backed",
    supportLevel: "direct",
    sourceRecordId: verifiedSourceFixture.id,
    limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
  };
  const inventedSection = validateEvidenceRecord(
    {
      ...baseEvidence,
      sourceReference: { type: "section", value: "Clause 99.99" },
    },
    [verifiedSourceFixture]
  );
  assert.equal(inventedSection.valid, false);
  assert.ok(inventedSection.errors.some((error) =>
    error.includes("document-level reference matching")
  ));

  const mismatchedDocument = validateEvidenceRecord(
    {
      ...baseEvidence,
      sourceReference: { type: "document", value: "another-document-id" },
    },
    [verifiedSourceFixture]
  );
  assert.equal(mismatchedDocument.valid, false);

  const sectionSmuggledIntoDocumentReference = validateEvidenceRecord(
    {
      ...baseEvidence,
      sourceReference: {
        type: "document",
        value: verifiedSourceFixture.documentReference.value,
        section: "Invented section 99",
      },
    },
    [verifiedSourceFixture]
  );
  assert.equal(sectionSmuggledIntoDocumentReference.valid, false);

  const noLimitation = validateEvidenceRecord(
    {
      ...baseEvidence,
      sourceReference: {
        type: "document",
        value: verifiedSourceFixture.documentReference.value,
      },
      limitations: [],
    },
    [verifiedSourceFixture]
  );
  assert.equal(noLimitation.valid, false);
  assert.ok(noLimitation.errors.some((error) =>
    error.includes("Exact section-level verification is not supported")
  ));
});

test("retrieved and extracted evidence retain their distinct unverified provenance", () => {
  const retrievedSource = {
    ...verifiedSourceFixture,
    verificationStatus: "retrieved-unverified",
    verification: undefined,
  };
  const retrievedEvidence = {
    id: "retrieved-claim",
    statement: "Retrieved wording awaiting review.",
    evidenceClass: "retrieved-unverified",
    supportLevel: "contextual",
    sourceRecordId: retrievedSource.id,
    sourceReference: {
      type: "document",
      value: retrievedSource.documentReference.value,
    },
    limitations: ["The document has not been independently checked."],
  };
  assert.equal(
    validateEvidenceRecord(retrievedEvidence, [retrievedSource]).valid,
    true
  );

  const userDocument = {
    ...verifiedSourceFixture,
    sourceFamilyId: "user-project-documents",
    sourceCategory: "user-project-document",
    verificationStatus: "retrieved-unverified",
    verification: undefined,
  };
  assert.equal(
    validateEvidenceRecord(
      {
        ...retrievedEvidence,
        id: "extracted-claim",
        evidenceClass: "extracted-unverified",
        sourceRecordId: userDocument.id,
      },
      [userDocument]
    ).valid,
    true
  );
  assert.equal(
    validateEvidenceRecord(
      { ...retrievedEvidence, evidenceClass: "extracted-unverified" },
      [retrievedSource]
    ).valid,
    false
  );
});

test("user-supplied, professional, and calculated evidence require provenance", () => {
  const base = {
    id: "evidence",
    statement: "Evidence statement.",
    supportLevel: "contextual",
    limitations: ["Scope is limited."],
  };
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "user-supplied",
      provenance: "user message",
    }).valid,
    true
  );
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "professional-interpretation",
      reviewerId: "reviewer-1",
      interpretationBasis: "reviewed project documents",
    }).valid,
    true
  );
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "calculated",
      calculationId: "calc-1",
      inputEvidenceIds: ["evidence-input-1"],
    }).valid,
    true
  );
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "calculated",
      calculationId: "calc-2",
    }).valid,
    false
  );
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "assumption",
      assumptionBasis: "Temporary allowance pending drawing review.",
    }).valid,
    true
  );
  assert.equal(
    validateEvidenceRecord({
      ...base,
      evidenceClass: "assumption",
    }).valid,
    false
  );
});

test("evidence validation rejects numeric confidence scores", () => {
  const validation = validateEvidenceRecord({
    id: "general-claim",
    statement: "General explanation.",
    evidenceClass: "general-construction-knowledge",
    supportLevel: "contextual",
    confidence: 0.94,
    limitations: ["Not source-verified."],
  });

  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) =>
    error.includes("confidence scores are not supported")
  ));
});

test("explicit conflicting claim values are surfaced without selecting a winner", () => {
  const conflicts = identifyEvidenceConflicts([
    { id: "e1", claimKey: "project.area", claimValue: "120 m2" },
    { id: "e2", claimKey: "project.area", claimValue: " 120   M2 " },
    { id: "e3", claimKey: "project.area", claimValue: "140 m2" },
  ]);

  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].status, "unresolved-conflict");
  assert.equal(conflicts[0].values.length, 2);
  assert.equal(conflicts[0].selectedValue, null);
  assert.equal(conflicts[0].resolutionRequired, true);
});

test("conflict matching preserves value types and rejects unstructured values", () => {
  const conflicts = identifyEvidenceConflicts([
    { id: "number", claimKey: "project.count", claimValue: 1 },
    { id: "text", claimKey: "project.count", claimValue: "1" },
  ]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].values.length, 2);
  assert.throws(
    () => identifyEvidenceConflicts([
      { id: "object", claimKey: "project.location", claimValue: { town: "X" } },
    ]),
    TypeError
  );
});

test("unstructured statements are not silently compared as factual conflicts", () => {
  assert.deepEqual(
    identifyEvidenceConflicts([
      { id: "e1", statement: "The building may need more work." },
      { id: "e2", statement: "The building may need less work." },
    ]),
    []
  );
  assert.throws(() => identifyEvidenceConflicts({}), TypeError);
});

test("conflicts retain invalid and unverified evidence status without selecting a winner", () => {
  const retrievedSource = {
    ...verifiedSourceFixture,
    id: "retrieved-test-document",
    documentReference: {
      type: "document-id",
      value: "retrieved-test-document-id",
    },
    verificationStatus: "retrieved-unverified",
    verification: undefined,
  };
  const conflicts = identifyEvidenceConflicts(
    [
      {
        id: "invalid-verified-claim",
        statement: "Claim with an invented section.",
        claimKey: "test.value",
        claimValue: "A",
        evidenceClass: "verified-source-backed",
        supportLevel: "direct",
        sourceRecordId: verifiedSourceFixture.id,
        sourceReference: { type: "section", value: "Invented section 99" },
        limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
      },
      {
        id: "retrieved-unverified-claim",
        statement: "Unverified retrieved claim.",
        claimKey: "test.value",
        claimValue: "B",
        evidenceClass: "retrieved-unverified",
        supportLevel: "contextual",
        sourceRecordId: retrievedSource.id,
        sourceReference: {
          type: "document",
          value: retrievedSource.documentReference.value,
        },
        limitations: ["The document has not been independently checked."],
      },
    ],
    [verifiedSourceFixture, retrievedSource]
  );

  assert.equal(conflicts[0].status, "unresolved-conflict");
  assert.equal(conflicts[0].selectedValue, null);
  const evidenceStatuses = conflicts[0].values
    .flatMap(({ evidenceStatus }) => evidenceStatus);
  assert.ok(evidenceStatuses.some(({ evidenceId, validationStatus }) =>
    evidenceId === "invalid-verified-claim" &&
    validationStatus === "invalid"
  ));
  assert.ok(evidenceStatuses.some(({ evidenceId, evidenceStatus }) =>
    evidenceId === "invalid-verified-claim" &&
    evidenceStatus === "invalid"
  ));
  assert.ok(evidenceStatuses.some(({ evidenceId, evidenceClass, validationStatus }) =>
    evidenceId === "retrieved-unverified-claim" &&
    evidenceClass === "retrieved-unverified" &&
    validationStatus === "valid"
  ));
  assert.ok(evidenceStatuses.some(({ evidenceId, evidenceStatus }) =>
    evidenceId === "retrieved-unverified-claim" &&
    evidenceStatus === "unverified"
  ));
});

test("evidence assessment reports categorical provenance without a credibility score", () => {
  const evidence = {
    id: "assessment-claim",
    statement: "A statement supported by a document-level record.",
    evidenceClass: "verified-source-backed",
    supportLevel: "direct",
    sourceRecordId: verifiedSourceFixture.id,
    sourceReference: {
      type: "document",
      value: verifiedSourceFixture.documentReference.value,
    },
    limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
  };
  const assessment = assessKnowledgeEvidence({
    evidenceRecords: [evidence],
    sourceRecords: [verifiedSourceFixture],
  });

  assert.equal(assessment.status, "validated-source-records-available");
  assert.equal(assessment.answerability, "not-assessed");
  assert.equal(assessment.evidence[0].evidenceStatus, "verified-source-backed-record");
  assert.equal(assessment.evidence[0].sourceVerificationStatus, "verified-in-record");
  assert.equal(assessment.evidence[0].sourceAuthorityStatus, "not-assessed");
  assert.equal(assessment.evidence[0].currentnessStatus, "not-independently-assessed");
  assert.equal(assessment.evidence[0].projectApplicabilityStatus, "not-assessed");
  assert.equal("confidence" in assessment, false);
  assert.equal("score" in assessment, false);
});

test("evidence assessment does not promote a retrieval item that merely claims verification", () => {
  const assessment = assessKnowledgeEvidence({
    retrievalItems: [{
      id: "fabricated-result",
      evidenceClass: "verified-source-backed",
      evidenceStatus: "verified",
      evidenceRecordId: "missing-evidence-record",
    }],
  });

  assert.equal(assessment.status, "invalid-evidence-present");
  assert.equal(
    assessment.retrievalItems[0].evidenceStatus,
    "invalid-verified-claim"
  );
  assert.ok(assessment.retrievalItems[0].validationErrors.length > 0);
});

test("evidence assessment preserves invalid retrieval status", () => {
  const assessment = assessKnowledgeEvidence({
    retrievalItems: [{
      id: "invalid-term-result",
      evidenceClass: "invalid-evidence",
      evidenceStatus: "invalid",
    }],
  });

  assert.equal(assessment.status, "invalid-evidence-present");
  assert.equal(assessment.retrievalItems[0].evidenceStatus, "invalid");
  assert.equal(assessment.retrievalItems[0].validationStatus, "invalid");
});

test("evidence assessment reports malformed records instead of crashing", () => {
  const assessment = assessKnowledgeEvidence({
    evidenceRecords: [null],
  });

  assert.equal(assessment.status, "invalid-evidence-present");
  assert.equal(assessment.evidence[0].validationStatus, "invalid");
});

test("duplicate source identifiers cannot satisfy evidence provenance", () => {
  const evidence = {
    id: "duplicate-source-claim",
    statement: "A document-level claim.",
    evidenceClass: "verified-source-backed",
    supportLevel: "direct",
    sourceRecordId: verifiedSourceFixture.id,
    sourceReference: {
      type: "document",
      value: verifiedSourceFixture.documentReference.value,
    },
    limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
  };
  const validation = validateEvidenceRecord(evidence, [
    verifiedSourceFixture,
    { ...verifiedSourceFixture },
  ]);

  assert.equal(validation.valid, false);
  assert.ok(validation.errors.includes(
    "sourceRecordId must identify exactly one source record"
  ));
});

test("evidence assessment preserves invalid and unverified conflicts without selecting a value", () => {
  const unverifiedSource = {
    ...verifiedSourceFixture,
    id: "unverified-assessment-source",
    documentReference: {
      type: "document-id",
      value: "unverified-assessment-source-id",
    },
    verificationStatus: "retrieved-unverified",
    verification: undefined,
  };
  const assessment = assessKnowledgeEvidence({
    evidenceRecords: [
      {
        id: "conflicted-verified-claim",
        statement: "Claim with an invented section.",
        claimKey: "test.quantity",
        claimValue: "10 m2",
        evidenceClass: "verified-source-backed",
        supportLevel: "direct",
        sourceRecordId: verifiedSourceFixture.id,
        sourceReference: { type: "section", value: "Invented section 8" },
        limitations: [DOCUMENT_LEVEL_REFERENCE_LIMITATION],
      },
      {
        id: "conflicted-unverified-claim",
        statement: "Retrieved claim awaiting review.",
        claimKey: "test.quantity",
        claimValue: "12 m2",
        evidenceClass: "retrieved-unverified",
        supportLevel: "contextual",
        sourceRecordId: unverifiedSource.id,
        sourceReference: {
          type: "document",
          value: unverifiedSource.documentReference.value,
        },
        limitations: ["The document has not been independently checked."],
      },
    ],
    sourceRecords: [verifiedSourceFixture, unverifiedSource],
  });

  assert.equal(assessment.status, "unresolved-conflict");
  assert.equal(assessment.conflicts[0].selectedValue, null);
  assert.ok(assessment.knowledgeGaps.some(
    ({ code }) => code === "conflicting-claims-unresolved"
  ));
  assert.deepEqual(
    assessment.evidence.map(({ evidenceStatus }) => evidenceStatus),
    ["invalid", "unverified"]
  );
});

test("terminology lookup supports aliases and leaves unsourced contract terms undefined", () => {
  const boq = lookupTerm("BQ");
  const provisionalSum = lookupTerm("provisional sum");

  assert.equal(boq.status, "found");
  assert.equal(boq.entries[0].term, "Bill of Quantities");
  assert.equal(
    boq.entries[0].evidenceClass,
    "general-construction-knowledge"
  );
  assert.equal(provisionalSum.status, "definition-unavailable");
  assert.equal(provisionalSum.entries[0].definition, null);
  assert.match(
    provisionalSum.entries[0].limitations.join(" "),
    /contractual/
  );
});

test("ambiguous abbreviations return all matches and do not choose a meaning", () => {
  const result = lookupTerm("PC");

  assert.equal(result.status, "ambiguous");
  assert.ok(result.entries.some(({ id }) => id === "pc-amount"));
  assert.ok(result.entries.some(({ id }) => id === "principal-contractor"));
});

test("partial terminology matches explicitly mark multiple possible meanings as ambiguous", () => {
  const pcMatches = searchTerms("PC");
  const primeCostMatches = searchTerms("prime cost");

  assert.equal(pcMatches.length, 2);
  assert.ok(pcMatches.every(({ ambiguityStatus }) =>
    ambiguityStatus === "ambiguous"
  ));
  assert.equal(primeCostMatches.length, 2);
  assert.ok(primeCostMatches.every(({ ambiguityStatus }) =>
    ambiguityStatus === "ambiguous"
  ));
  assert.equal(lookupTerm("prime cost").status, "not-found");
  assert.ok(primeCostMatches.every(({ definition }) => definition === null));
});

test("terminology search is literal and stable", () => {
  assert.equal(searchTerms("daywork")[0].id, "dayworks");
  assert.equal(lookupTerm("SANS 10400").status, "not-found");
  assert.throws(() => lookupTerm("  "), TypeError);
  assert.ok(
    listTerminology({ domainId: "south-african-compliance" })
      .some(({ id }) => id === "sans")
  );
});

test("knowledge retrieval returns local metadata with explicit limitations", () => {
  const result = retrieveKnowledge({ query: "BOQ" });

  assert.equal(result.status, "metadata-results");
  assert.ok(result.items.some((item) =>
    item.type === "terminology" && item.id === "bill-of-quantities"
  ));
  assert.ok(result.items.some((item) =>
    item.id === "bill-of-quantities" &&
    item.evidenceStatus === "not-source-verified"
  ));
  assert.ok(result.items.every((item) =>
    !("documentText" in item) && !("verifiedContent" in item)
  ));
  assert.ok(result.limitations.some((limitation) =>
    limitation.includes("not semantic search")
  ));
});

test("retrieval preserves ambiguity and explicitly unverified source-family status", () => {
  const pcResult = retrieveKnowledge({ query: "PC" });
  const pcTerms = pcResult.items.filter((item) => item.type === "terminology");
  assert.equal(pcTerms.length, 2);
  assert.ok(pcTerms.every(({ ambiguityStatus }) =>
    ambiguityStatus === "ambiguous"
  ));

  const sansResult = retrieveKnowledge({ query: "SANS" });
  const sans = sansResult.items.find((item) => item.id === "sans");
  assert.equal(sans.evidenceClass, "retrieved-unverified");
  assert.equal(sans.evidenceStatus, "unverified");
});

test("source-specific retrieval returns source family status, not a document claim", () => {
  const result = retrieveKnowledge({ sourceFamilyId: "za-sabs" });
  const source = result.items.find((item) => item.type === "source-family");

  assert.equal(result.status, "metadata-results");
  assert.equal(source.homepageFetchStatus, "retrieved");
  assert.equal(source.contentAccessStatus, "not-assessed");
  assert.equal(source.currentnessStatus, "not-assessed");
  assert.equal(source.copyrightStatus, "not-assessed");
  assert.equal(source.authorityStatus, "not-assessed");
  assert.equal(source.applicabilityStatus, "not-assessed");
});

test("uninspected standards are not returned as specific source documents", () => {
  const result = retrieveKnowledge({ query: "SANS 10400" });

  const term = result.items.find((item) => item.id === "sans");
  const sourceFamily = result.items.find(
    (item) => item.id === "za-sabs"
  );

  assert.equal(result.status, "metadata-results");
  assert.equal(term.matchType, "related-context");
  assert.equal(term.evidenceStatus, "unverified");
  assert.equal(sourceFamily.matchType, "linked-terminology");
  assert.equal(sourceFamily.verificationStatus, "homepage-only");
  assert.equal(sourceFamily.authorityStatus, "not-assessed");
  assert.equal(sourceFamily.currentnessStatus, "not-assessed");
  assert.ok(!result.items.some((item) => item.type === "source-document"));
  assert.equal(result.evidenceAssessment.status, "metadata-only");
  assert.ok(result.evidenceAssessment.knowledgeGaps.some(
    ({ code }) => code === "retrieval-is-metadata-only"
  ));
});

test("knowledge retrieval requires a query or scope filter", () => {
  assert.throws(() => retrieveKnowledge(), TypeError);
  assert.throws(() => retrieveKnowledge({ query: 42 }), TypeError);
  assert.throws(
    () => retrieveKnowledge({ query: "BOQ", sourceRecords: {} }),
    TypeError
  );
  assert.throws(
    () => retrieveKnowledge({ query: "BOQ", evidenceRecords: {} }),
    TypeError
  );
});
