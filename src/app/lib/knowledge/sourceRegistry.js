export const SOURCE_REGISTRY_VERSION = "1.0.0";

export const SOURCE_CATEGORIES = Object.freeze([
  "legislation",
  "regulation",
  "technical-standard",
  "contract-document",
  "professional-guidance",
  "industry-guidance",
  "educational-academic",
  "manufacturer-information",
  "user-project-document",
  "market-commercial-information",
  "general-construction-knowledge",
]);

export const SOURCE_ACCESS_STATUSES = Object.freeze([
  "public",
  "restricted",
  "licensed",
  "user-supplied",
  "unavailable",
  "awaiting-verification",
  "not-assessed",
]);

export const SOURCE_CURRENT_STATUSES = Object.freeze([
  "current",
  "superseded",
  "historical",
  "unknown",
  "not-assessed",
]);

export const SOURCE_VERIFICATION_STATUSES = Object.freeze([
  "verified",
  "retrieved-unverified",
  "awaiting-verification",
  "not-inspected",
  "unavailable",
  "unknown",
]);

export const SOURCE_COPYRIGHT_STATUSES = Object.freeze([
  "open-license",
  "public-domain",
  "licensed",
  "permission-confirmed",
  "license-required",
  "user-rights-unverified",
  "not-assessed",
]);

export const SOURCE_REFERENCE_TYPES = Object.freeze([
  "url",
  "document-id",
]);

export const SOURCE_VERIFICATION_METHODS = Object.freeze([
  "manual-document-review",
  "official-record-cross-check",
]);

export const SOURCE_VERIFICATION_SCOPES = Object.freeze([
  "document-identity",
  "document-content",
]);

export const DOCUMENT_LEVEL_REFERENCE_LIMITATION =
  "Exact section-level verification is not supported.";

export const SOURCE_AUTHORITY_PROFILES = Object.freeze([
  {
    category: "legislation",
    label: "Legislation",
    limitation:
      "Supports the text of the identified instrument only; jurisdiction, commencement, amendments, and applicability must be checked.",
  },
  {
    category: "regulation",
    label: "Regulation or regulatory notice",
    limitation:
      "Applicability depends on the issuing authority, enabling instrument, jurisdiction, and effective status.",
  },
  {
    category: "technical-standard",
    label: "Technical standard",
    limitation:
      "A standard's edition, scope, contractual adoption, legal status, access rights, and project applicability must be established separately.",
  },
  {
    category: "contract-document",
    label: "Contract document",
    limitation:
      "Applies only where incorporated into the relevant agreement and must be read with its edition, amendments, and project particulars.",
  },
  {
    category: "professional-guidance",
    label: "Professional-body guidance",
    limitation:
      "Guidance is not automatically legislation, a contract term, or a universal professional conclusion.",
  },
  {
    category: "industry-guidance",
    label: "Industry guidance or convention",
    limitation:
      "A convention is not automatically a statutory or contractual requirement.",
  },
  {
    category: "educational-academic",
    label: "Educational or academic material",
    limitation:
      "Educational material can explain concepts but does not by itself establish a legal, contractual, or project requirement.",
  },
  {
    category: "manufacturer-information",
    label: "Manufacturer technical information",
    limitation:
      "Product-specific instructions do not automatically constitute a national standard or general construction requirement.",
  },
  {
    category: "user-project-document",
    label: "User-supplied project document",
    limitation:
      "The document is not automatically authentic, current, complete, contractually authoritative, or verified against its source.",
  },
  {
    category: "market-commercial-information",
    label: "Market or commercial information",
    limitation:
      "Applicability depends on source, date, location, currency, specification, scope, and commercial conditions; it is not automatically a verified benchmark.",
  },
  {
    category: "general-construction-knowledge",
    label: "General construction knowledge",
    limitation:
      "General explanation is not proof of a specific legal, standards, contract, or project requirement.",
  },
]);

const SOURCE_FAMILIES = [
  {
    id: "za-government-documents",
    name: "South African Government documents portal",
    homepageUrl: "https://www.gov.za/documents",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["south-african-compliance"],
    candidateCategories: ["legislation", "regulation"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The retrieved page provides document-category navigation, including Acts and notices.",
      "No individual Act, regulation, edition, effective date, or legal status was inspected.",
    ],
  },
  {
    id: "za-sabs",
    name: "South African Bureau of Standards (SABS)",
    homepageUrl: "https://www.sabs.co.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["south-african-compliance"],
    candidateCategories: ["technical-standard"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The retrieved homepage describes SABS standards services and South African National Standards.",
      "No individual standard was retrieved; access, licensing, edition, and current status remain unassessed.",
    ],
  },
  {
    id: "za-nhbrc",
    name: "National Home Builders Registration Council (NHBRC)",
    homepageUrl: "https://www.nhbrc.org.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["south-african-compliance", "construction-methods"],
    candidateCategories: ["regulation", "industry-guidance"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The retrieved homepage describes the NHBRC's home-building and consumer-protection role.",
      "No individual requirement or legal instrument was inspected or independently verified.",
    ],
  },
  {
    id: "za-cidb",
    name: "Construction Industry Development Board (CIDB)",
    homepageUrl: "https://www.cidb.org.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    candidateCategories: ["regulation", "professional-guidance", "industry-guidance"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The homepage was reachable; no specific CIDB requirement, publication, or edition was inspected.",
    ],
  },
  {
    id: "za-jbcc",
    name: "Joint Building Contracts Committee (JBCC)",
    homepageUrl: "https://jbcc.co.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    candidateCategories: ["contract-document", "professional-guidance"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The retrieved homepage identifies the JBCC and its construction-contract role.",
      "No JBCC contract, edition, licence, or contractual provision was retrieved.",
    ],
  },
  {
    id: "za-saice",
    name: "South African Institution of Civil Engineering (SAICE)",
    homepageUrl: "https://saice.org.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["professional-contractual", "civil-infrastructure"],
    candidateCategories: ["professional-guidance", "educational-academic"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The retrieved homepage describes SAICE as a civil-engineering professional body.",
      "Relevant publications and their applicability to building QS work were not assessed.",
    ],
  },
  {
    id: "za-asaqs",
    name: "Association of South African Quantity Surveyors (ASAQS)",
    homepageUrl: "https://www.asaqs.co.za/",
    homepageFetchStatus: "access-denied-403",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: null,
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    candidateCategories: ["professional-guidance", "educational-academic"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "not-inspected",
    notes: [
      "The homepage request returned HTTP 403; the page and publications were not inspected.",
      "The organization name comes from the source family identified in the project brief.",
    ],
  },
  {
    id: "za-employment-labour",
    name: "Department of Employment and Labour",
    homepageUrl: "https://www.labour.gov.za/",
    homepageFetchStatus: "no-readable-content",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: null,
    domainIds: ["south-african-compliance"],
    candidateCategories: ["legislation", "regulation"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "not-inspected",
    notes: [
      "The homepage request returned no useful readable page content in this inspection.",
      "No legislation, regulation, or departmental publication was inspected.",
    ],
  },
  {
    id: "za-public-works-infrastructure",
    name: "Department of Public Works and Infrastructure",
    homepageUrl: "https://www.publicworks.gov.za/",
    homepageFetchStatus: "retrieved",
    homepageCheckedAt: "2026-12-01",
    homepageRetrievedAt: "2026-12-01",
    domainIds: ["south-african-compliance", "professional-contractual"],
    candidateCategories: ["regulation", "industry-guidance"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "homepage-only",
    notes: [
      "The page returned homepage banner content; no procurement or works publication was inspected.",
    ],
  },
  {
    id: "za-local-authorities",
    name: "Provincial and municipal authorities",
    homepageUrl: null,
    homepageFetchStatus: "not-checked",
    homepageCheckedAt: null,
    homepageRetrievedAt: null,
    domainIds: ["south-african-compliance"],
    candidateCategories: ["legislation", "regulation"],
    contentAccessStatus: "not-assessed",
    currentnessStatus: "not-assessed",
    copyrightStatus: "not-assessed",
    verificationStatus: "not-inspected",
    notes: [
      "The applicable authority depends on project location; no authority or document has been selected.",
    ],
  },
  {
    id: "user-project-documents",
    name: "User-supplied project documents (project-specific)",
    homepageUrl: null,
    homepageFetchStatus: "not-applicable",
    homepageCheckedAt: null,
    homepageRetrievedAt: null,
    domainIds: [],
    candidateCategories: ["user-project-document"],
    contentAccessStatus: "user-supplied",
    currentnessStatus: "not-assessed",
    copyrightStatus: "user-rights-unverified",
    verificationStatus: "not-applicable",
    notes: [
      "This is a provenance category, not an external publisher or verified source.",
    ],
  },
];

const VALID_ACCESS_STATUSES = new Set(SOURCE_ACCESS_STATUSES);
const VALID_CURRENT_STATUSES = new Set(SOURCE_CURRENT_STATUSES);
const VALID_VERIFICATION_STATUSES = new Set(SOURCE_VERIFICATION_STATUSES);
const VALID_COPYRIGHT_STATUSES = new Set(SOURCE_COPYRIGHT_STATUSES);
const VALID_CATEGORIES = new Set(SOURCE_CATEGORIES);
const VALID_REFERENCE_TYPES = new Set(SOURCE_REFERENCE_TYPES);
const VALID_VERIFICATION_METHODS = new Set(SOURCE_VERIFICATION_METHODS);
const VALID_VERIFICATION_SCOPES = new Set(SOURCE_VERIFICATION_SCOPES);
const SOURCE_FAMILY_IDS = new Set(SOURCE_FAMILIES.map(({ id }) => id));
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, copy(entry)])
    );
  }
  return value;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidDate(value) {
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function isNotFutureDate(value) {
  return isValidDate(value) &&
    value <= new Date().toISOString().slice(0, 10);
}

function isValidReference(reference) {
  if (
    !isObject(reference) ||
    Object.keys(reference).length !== 2 ||
    !Object.prototype.hasOwnProperty.call(reference, "type") ||
    !Object.prototype.hasOwnProperty.call(reference, "value") ||
    !VALID_REFERENCE_TYPES.has(reference.type) ||
    typeof reference.value !== "string" ||
    reference.value.trim() === ""
  ) {
    return false;
  }
  if (reference.type === "url") {
    return /^https?:\/\//i.test(reference.value) &&
      URL.canParse(reference.value);
  }
  return true;
}

function sameReference(left, right) {
  return isValidReference(left) &&
    isValidReference(right) &&
    left.type === right.type &&
    left.value === right.value;
}

function validateVerificationMetadata(verification, documentReference, errors) {
  if (!isObject(verification)) {
    errors.push("verification must be an object");
    return;
  }

  if (!VALID_VERIFICATION_METHODS.has(verification.method)) {
    errors.push("verification.method is not supported");
  }
  if (!isNotFutureDate(verification.checkedAt)) {
    errors.push("verification.checkedAt must be a valid non-future ISO date");
  }
  if (
    !isObject(verification.checkedBy) ||
    typeof verification.checkedBy.id !== "string" ||
    verification.checkedBy.id.trim() === "" ||
    typeof verification.checkedBy.role !== "string" ||
    verification.checkedBy.role.trim() === ""
  ) {
    errors.push("verification.checkedBy must include non-empty id and role strings");
  }
  if (
    !Array.isArray(verification.scope) ||
    verification.scope.some((scope) => !VALID_VERIFICATION_SCOPES.has(scope)) ||
    !verification.scope.includes("document-identity") ||
    !verification.scope.includes("document-content")
  ) {
    errors.push(
      "verification.scope must include document-identity and document-content"
    );
  }
  if (verification.referenceGranularity !== "document-only") {
    errors.push(
      "verification.referenceGranularity must be document-only"
    );
  }
  if (!sameReference(verification.reference, documentReference)) {
    errors.push(
      "verification.reference must match the source documentReference"
    );
  }
  if (
    !Array.isArray(verification.limitations) ||
    !verification.limitations.includes(DOCUMENT_LEVEL_REFERENCE_LIMITATION)
  ) {
    errors.push(
      `verification.limitations must include "${DOCUMENT_LEVEL_REFERENCE_LIMITATION}"`
    );
  }
}

export function listSourceFamilies({ domainId, homepageFetchStatus } = {}) {
  return SOURCE_FAMILIES
    .filter((source) => !domainId || source.domainIds.includes(domainId))
    .filter((source) =>
      !homepageFetchStatus ||
      source.homepageFetchStatus === homepageFetchStatus
    )
    .map(copy);
}

export function getSourceFamilyById(id) {
  const source = SOURCE_FAMILIES.find((entry) => entry.id === id);
  return source ? copy(source) : null;
}

export function isKnownSourceFamilyId(id) {
  return SOURCE_FAMILY_IDS.has(id);
}

export function getSourceAuthorityProfile(category) {
  const profile = SOURCE_AUTHORITY_PROFILES.find(
    (entry) => entry.category === category
  );
  return profile ? copy(profile) : null;
}

export function validateSourceRecord(record) {
  const errors = [];
  if (!isObject(record)) {
    return { valid: false, errors: ["source record must be an object"] };
  }

  const requiredStrings = [
    "id",
    "sourceFamilyId",
    "title",
    "documentType",
    "sourceCategory",
    "jurisdiction",
    "accessStatus",
    "currentStatus",
    "verificationStatus",
    "copyrightStatus",
  ];
  requiredStrings.forEach((field) => {
    if (typeof record[field] !== "string" || record[field].trim() === "") {
      errors.push(`${field} is required`);
    }
  });

  const sourceFamily = SOURCE_FAMILIES.find(
    (family) => family.id === record.sourceFamilyId
  );
  if (!sourceFamily) {
    errors.push("sourceFamilyId must identify a registered source family");
  }

  if (
    typeof record.sourceCategory === "string" &&
    !VALID_CATEGORIES.has(record.sourceCategory)
  ) {
    errors.push("sourceCategory is not supported");
  }
  if (
    sourceFamily &&
    typeof record.sourceCategory === "string" &&
    !sourceFamily.candidateCategories.includes(record.sourceCategory)
  ) {
    errors.push(
      "sourceCategory is not a candidate category for the registered source family"
    );
  }
  if (
    typeof record.accessStatus === "string" &&
    !VALID_ACCESS_STATUSES.has(record.accessStatus)
  ) {
    errors.push("accessStatus is not supported");
  }
  if (
    typeof record.currentStatus === "string" &&
    !VALID_CURRENT_STATUSES.has(record.currentStatus)
  ) {
    errors.push("currentStatus is not supported");
  }
  if (
    typeof record.verificationStatus === "string" &&
    !VALID_VERIFICATION_STATUSES.has(record.verificationStatus)
  ) {
    errors.push("verificationStatus is not supported");
  }
  if (
    typeof record.copyrightStatus === "string" &&
    !VALID_COPYRIGHT_STATUSES.has(record.copyrightStatus)
  ) {
    errors.push("copyrightStatus is not supported");
  }

  if (!Array.isArray(record.subjectAreas) ||
      record.subjectAreas.some((subject) => typeof subject !== "string")) {
    errors.push("subjectAreas must be an array of strings");
  }
  if (
    record.url !== undefined &&
    record.url !== null &&
    (typeof record.url !== "string" ||
      !/^https?:\/\//i.test(record.url) ||
      !URL.canParse(record.url))
  ) {
    errors.push("url must be a valid HTTP or HTTPS URL when supplied");
  }
  if (!isValidReference(record.documentReference)) {
    errors.push(
      "documentReference must be a valid URL or document-id reference"
    );
  }

  [
    "publicationDate",
    "effectiveDate",
    "retrievalDate",
    "currentStatusCheckedAt",
  ].forEach((field) => {
    if (record[field] !== undefined && !isValidDate(record[field])) {
      errors.push(`${field} must be a valid ISO date`);
    }
  });

  if (
    ["verificationDate", "verificationMethod", "sourceReference"].some(
      (field) => Object.prototype.hasOwnProperty.call(record, field)
    )
  ) {
    errors.push(
      "verification metadata must use the structured verification object"
    );
  }
  if (record.verification !== undefined) {
    validateVerificationMetadata(
      record.verification,
      record.documentReference,
      errors
    );
  }
  if (
    record.verificationStatus === "verified" &&
    record.verification === undefined
  ) {
    errors.push("verified records require structured verification metadata");
  }
  if (
    ["current", "superseded", "historical"].includes(record.currentStatus) &&
    (!isNotFutureDate(record.currentStatusCheckedAt) ||
      !isValidReference(record.currentStatusReference))
  ) {
    errors.push(
      "asserted currentness status requires a valid non-future checked date and structured reference"
    );
  }
  if (
    [
      "licensed",
      "permission-confirmed",
      "open-license",
      "public-domain",
    ].includes(
      record.copyrightStatus
    ) &&
    !isValidReference(record.licenseReference)
  ) {
    errors.push(
      "copyright status requires a structured licenseReference"
    );
  }
  return { valid: errors.length === 0, errors };
}
