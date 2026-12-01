export const TERMINOLOGY_VERSION = "1.0.0";

const TERMS = [
  {
    id: "bill-of-quantities",
    term: "Bill of Quantities",
    aliases: ["BOQ", "BQ", "bill of quantities", "bill of quantity"],
    domainIds: ["qs-commercial-practice"],
    definition:
      "A schedule of construction work items with descriptions and quantities, commonly used to communicate and price work. The applicable measurement and contractual effect depend on the project documents.",
    definitionStatus: "general-explanation-unverified",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    limitations: [
      "General explanation only; no measurement standard or contract is cited.",
      "A BOQ's legal and commercial effect depends on its project and contract context.",
    ],
  },
  {
    id: "quantity-surveyor",
    term: "Quantity Surveyor",
    aliases: ["QS", "quantity surveyor"],
    domainIds: ["qs-commercial-practice"],
    definition:
      "A construction professional whose cost and commercial responsibilities depend on their appointment, project, and applicable professional or contractual context.",
    definitionStatus: "general-explanation-unverified",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    limitations: [
      "This does not define a statutory scope of practice or a particular appointment.",
    ],
  },
  {
    id: "rate-build-up",
    term: "Rate build-up",
    aliases: ["rate build up", "rate analysis"],
    domainIds: ["qs-commercial-practice"],
    definition:
      "A calculation that combines stated inputs into a rate. The included resources, units, pricing date, location, specification, and mark-up basis must be made explicit.",
    definitionStatus: "application-concept-unverified",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    limitations: [
      "This is not a prescribed South African measurement or pricing method.",
      "No market rate or cost component is implied by this definition.",
    ],
  },
  {
    id: "sans",
    term: "SANS",
    aliases: ["South African National Standard", "South African National Standards"],
    domainIds: ["south-african-compliance"],
    definition:
      "The SABS homepage uses the term South African National Standards. This entry does not identify any particular standard, edition, clause, applicability, or current status.",
    definitionStatus: "homepage-context-only",
    evidenceClass: "retrieved-unverified",
    sourceFamilyId: "za-sabs",
    sourceReference: "https://www.sabs.co.za/",
    limitations: [
      "Only the SABS homepage was inspected; no individual SANS publication was accessed.",
      "Access and licensing for individual standards remain unassessed.",
    ],
  },
  {
    id: "asaqs",
    term: "ASAQS",
    aliases: ["Association of South African Quantity Surveyors"],
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    definition: null,
    definitionStatus: "organization-name-from-prompt",
    evidenceClass: "user-supplied",
    sourceFamilyId: "za-asaqs",
    sourceReference: null,
    limitations: [
      "Name follows the source family supplied in the project brief; the homepage request returned HTTP 403.",
    ],
  },
  {
    id: "sabs",
    term: "SABS",
    aliases: ["South African Bureau of Standards"],
    domainIds: ["south-african-compliance"],
    definition: null,
    definitionStatus: "organization-name-from-prompt",
    evidenceClass: "user-supplied",
    sourceFamilyId: "za-sabs",
    sourceReference: "https://www.sabs.co.za/",
    limitations: [
      "The source family homepage was retrieved; no individual standard was accessed or licensed.",
    ],
  },
  {
    id: "nhbrc",
    term: "NHBRC",
    aliases: ["National Home Builders Registration Council"],
    domainIds: ["south-african-compliance", "construction-methods"],
    definition: null,
    definitionStatus: "organization-name-from-prompt",
    evidenceClass: "user-supplied",
    sourceFamilyId: "za-nhbrc",
    sourceReference: "https://www.nhbrc.org.za/",
    limitations: [
      "Organization name follows the project brief; no individual requirement or legal instrument is cited.",
    ],
  },
  {
    id: "cidb",
    term: "CIDB",
    aliases: ["Construction Industry Development Board"],
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    definition: null,
    definitionStatus: "organization-name-from-prompt",
    evidenceClass: "user-supplied",
    sourceFamilyId: "za-cidb",
    sourceReference: "https://www.cidb.org.za/",
    limitations: [
      "No specific CIDB requirement or publication is cited.",
    ],
  },
  {
    id: "jbcc",
    term: "JBCC",
    aliases: ["Joint Building Contracts Committee"],
    domainIds: ["professional-contractual", "qs-commercial-practice"],
    definition: null,
    definitionStatus: "organization-name-from-prompt",
    evidenceClass: "user-supplied",
    sourceFamilyId: "za-jbcc",
    sourceReference: "https://jbcc.co.za/",
    limitations: [
      "No JBCC contract, edition, clause, or licence is included.",
    ],
  },
  {
    id: "saice",
    term: "SAICE",
    aliases: ["South African Institution of Civil Engineering"],
    domainIds: ["professional-contractual", "civil-infrastructure"],
    definition: null,
    definitionStatus: "homepage-context-only",
    evidenceClass: "retrieved-unverified",
    sourceFamilyId: "za-saice",
    sourceReference: "https://saice.org.za/",
    limitations: [
      "The homepage was inspected; no individual guidance publication was retrieved.",
    ],
  },
  {
    id: "pc-amount",
    term: "PC amount",
    aliases: ["PC", "PC amount", "prime cost amount"],
    domainIds: ["qs-commercial-practice", "professional-contractual"],
    definition: null,
    definitionStatus: "requires-contract-context",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    sourceReference: null,
    limitations: [
      "Meaning and treatment must be checked against the applicable contract, edition, and project documents.",
      "No contract wording is included in this glossary.",
    ],
  },
  {
    id: "prime-cost-sum",
    term: "Prime cost sum",
    aliases: ["prime cost sum"],
    domainIds: ["qs-commercial-practice", "professional-contractual"],
    definition: null,
    definitionStatus: "requires-contract-context",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    sourceReference: null,
    limitations: [
      "Meaning and treatment must be checked against the applicable contract, edition, and project documents.",
      "No contract wording is included in this glossary.",
    ],
  },
  {
    id: "principal-contractor",
    term: "Principal contractor",
    aliases: ["principal contractor", "PC"],
    domainIds: ["professional-contractual", "south-african-compliance"],
    definition: null,
    definitionStatus: "requires-regulatory-or-contract-context",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    sourceReference: null,
    limitations: [
      "Role and meaning depend on the applicable regulatory and project context.",
    ],
  },
  ...[
    ["provisional-sum", "Provisional sum", ["provisional sum"]],
    ["variation", "Variation", ["variation", "variations"]],
    ["final-account", "Final account", ["final account"]],
    ["interim-payment-certificate", "Interim payment certificate", ["interim payment certificate", "IPC"]],
    ["tender", "Tender", ["tender", "tendering"]],
    ["preliminaries", "Preliminaries", ["preliminaries"]],
    ["preambles", "Preambles", ["preambles"]],
    ["measured-work", "Measured work", ["measured work"]],
    ["dayworks", "Dayworks", ["dayworks", "day works"]],
    ["labour-constants", "Labour constants", ["labour constants", "labor constants"]],
    ["material-wastage", "Material wastage", ["material wastage", "wastage"]],
    ["plant-equipment", "Plant and equipment", ["plant and equipment"]],
    ["overheads-profit", "Overheads and profit", ["overheads and profit"]],
    ["measurement-rules", "Measurement rules", ["measurement rules"]],
  ].map(([id, term, aliases]) => ({
    id,
    term,
    aliases,
    domainIds: ["qs-commercial-practice"],
    definition: null,
    definitionStatus: "awaiting-source-or-context",
    evidenceClass: "general-construction-knowledge",
    sourceFamilyId: null,
    sourceReference: null,
    limitations: [
      "A source-backed or contract-specific explanation has not been added.",
      "Do not infer a statutory, contractual, or measurement-rule meaning from this term alone.",
    ],
  })),
];

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, copy(entry)])
    );
  }
  return value;
}

function normalizeTerm(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function matchesPartialTerm(candidate, query) {
  const candidateTokens = normalizeTerm(candidate).split(" ");
  const queryTokens = query.split(" ");
  if (queryTokens.length === 1) {
    return candidateTokens.some((token) => token.startsWith(query));
  }
  return ` ${candidateTokens.join(" ")} `.includes(
    ` ${queryTokens.join(" ")} `
  );
}

export function listTerminology({ domainId } = {}) {
  return TERMS
    .filter((entry) => !domainId || entry.domainIds.includes(domainId))
    .map(copy);
}

export function lookupTerm(query) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new TypeError("query must be a non-empty string");
  }

  const normalizedQuery = normalizeTerm(query);
  const matches = TERMS.filter((entry) =>
    [entry.term, ...entry.aliases].some(
      (candidate) => normalizeTerm(candidate) === normalizedQuery
    )
  );
  if (matches.length === 0) {
    return { status: "not-found", query, entries: [] };
  }
  return {
    status: matches.length > 1
      ? "ambiguous"
      : matches[0].definition
        ? "found"
        : "definition-unavailable",
    query,
    entries: matches.map(copy),
  };
}

export function searchTerms(query) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new TypeError("query must be a non-empty string");
  }

  const normalizedQuery = normalizeTerm(query);
  const matches = TERMS
    .map((entry) => ({
      entry,
      exact: [entry.term, ...entry.aliases].some(
        (candidate) => normalizeTerm(candidate) === normalizedQuery
      ),
      matches: [entry.term, ...entry.aliases].some((candidate) =>
        matchesPartialTerm(candidate, normalizedQuery)
      ),
    }))
    .filter(({ exact, matches }) => exact || matches)
    .sort((left, right) =>
      Number(right.exact) - Number(left.exact) ||
      left.entry.term.localeCompare(right.entry.term)
    );
  const ambiguityStatus = matches.length > 1 ? "ambiguous" : "single-match";
  return matches.map(({ entry, exact }) => ({
      ...copy(entry),
      matchType: exact ? "exact" : "partial",
      ambiguityStatus,
    }));
}
