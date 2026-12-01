import {
  EVIDENCE_CLASSES,
  validateEvidenceRecord,
} from "./evidenceModel.js";
import { assessKnowledgeEvidence } from "./knowledgeAssessment.js";
import { listKnowledgeSubjects } from "./knowledgeTaxonomy.js";
import {
  listSourceFamilies,
} from "./sourceRegistry.js";
import {
  listTerminology,
  searchTerms,
} from "./terminologyRegistry.js";

const RETRIEVAL_LIMITATIONS = Object.freeze([
  "Retrieval searches local taxonomy, glossary, and source-family metadata only.",
  "No legislation, standards, contracts, professional publications, or full-text documents are indexed.",
  "Matching is literal and deterministic; this is not semantic search or legal-currentness verification.",
]);

const CONTEXT_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "by",
  "can",
  "do",
  "for",
  "from",
  "how",
  "in",
  "is",
  "it",
  "me",
  "of",
  "on",
  "or",
  "please",
  "the",
  "to",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
]);

function normalize(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function includesQuery(values, query) {
  return values.some((value) =>
    typeof value === "string" && normalize(value).includes(query)
  );
}

function terminologyMatches(query) {
  const directMatches = searchTerms(query);
  if (directMatches.length > 0) return directMatches;

  const terms = listTerminology();
  const knownShortAliases = new Set(
    terms
      .flatMap((term) => term.aliases)
      .map(normalize)
      .filter((alias) => alias.length <= 3)
  );
  const tokens = [...new Set(normalize(query).split(" "))]
    .filter((token) =>
      !CONTEXT_STOP_WORDS.has(token) &&
      (token.length >= 3 || knownShortAliases.has(token))
    );
  const matchesById = new Map();
  tokens.forEach((token) => {
    searchTerms(token).forEach((term) => {
      if (!matchesById.has(term.id)) {
        matchesById.set(term.id, term);
      }
    });
  });
  const matches = [...matchesById.values()];
  return matches.map((term) => ({
    ...term,
    matchType: "related-context",
    ambiguityStatus: matches.length > 1
      ? "ambiguous"
      : "contextual-candidate",
  }));
}

function getTermEvidence(term, sourceRecords) {
  if (!EVIDENCE_CLASSES.includes(term.evidenceClass)) {
    return {
      evidenceClass: "invalid-evidence",
      evidenceStatus: "invalid",
      definition: null,
      definitionStatus: "invalid-evidence",
      sourceReference: null,
      evidenceRecordId: null,
      limitations: [
        ...term.limitations,
        "The term has an unsupported evidence classification.",
      ],
    };
  }

  if (term.evidenceClass !== "verified-source-backed") {
    return {
      evidenceClass: term.evidenceClass,
      evidenceStatus: term.evidenceClass === "retrieved-unverified"
        ? "unverified"
        : "not-source-verified",
      definition: term.definition,
      definitionStatus: term.definitionStatus,
      sourceReference: term.sourceReference,
      evidenceRecordId: term.evidenceRecord?.id || null,
      limitations: term.limitations,
    };
  }

  const evidenceRecord = term.evidenceRecord;
  const source = sourceRecords.find(
    (entry) => entry?.id === evidenceRecord?.sourceRecordId
  );
  const validation = evidenceRecord
    ? validateEvidenceRecord(evidenceRecord, sourceRecords)
    : { valid: false, errors: ["verified evidence record is missing"] };
  if (
    !validation.valid ||
    !source ||
    source.sourceFamilyId !== term.sourceFamilyId ||
    evidenceRecord.statement !== term.definition
  ) {
    return {
      evidenceClass: "invalid-evidence",
      evidenceStatus: "invalid",
      definition: null,
      definitionStatus: "invalid-evidence",
      sourceReference: null,
      evidenceRecordId: evidenceRecord?.id || null,
      limitations: [
        ...term.limitations,
        "Claimed verified evidence failed source, reference, or statement validation.",
      ],
    };
  }

  return {
    evidenceClass: "verified-source-backed",
    evidenceStatus: "verified",
    definition: term.definition,
    definitionStatus: term.definitionStatus,
    sourceReference: evidenceRecord.sourceReference,
    evidenceRecordId: evidenceRecord.id,
    limitations: term.limitations,
  };
}

export function retrieveKnowledge({
  query = "",
  domainId,
  sourceFamilyId,
  sourceRecords = [],
  evidenceRecords = [],
} = {}) {
  if (typeof query !== "string") {
    throw new TypeError("query must be a string");
  }
  if (
    query.trim() === "" &&
    typeof domainId !== "string" &&
    typeof sourceFamilyId !== "string"
  ) {
    throw new TypeError(
      "Provide a query, domainId, or sourceFamilyId to retrieve knowledge"
    );
  }
  if (domainId !== undefined && typeof domainId !== "string") {
    throw new TypeError("domainId must be a string when supplied");
  }
  if (sourceFamilyId !== undefined && typeof sourceFamilyId !== "string") {
    throw new TypeError("sourceFamilyId must be a string when supplied");
  }
  if (!Array.isArray(sourceRecords)) {
    throw new TypeError("sourceRecords must be an array when supplied");
  }
  if (!Array.isArray(evidenceRecords)) {
    throw new TypeError("evidenceRecords must be an array when supplied");
  }

  const normalizedQuery = normalize(query);
  const termResults = query.trim()
    ? terminologyMatches(query)
        .filter((term) => !domainId || term.domainIds.includes(domainId))
        .filter((term) =>
          !sourceFamilyId || term.sourceFamilyId === sourceFamilyId
        )
        .map((term) => {
          const evidence = getTermEvidence(term, sourceRecords);
          return {
            id: term.id,
            type: "terminology",
            title: term.term,
            matchType: term.matchType,
            ambiguityStatus: term.ambiguityStatus,
            definition: evidence.definition,
            definitionStatus: evidence.definitionStatus,
            evidenceClass: evidence.evidenceClass,
            evidenceStatus: evidence.evidenceStatus,
            sourceFamilyId: term.sourceFamilyId,
            sourceReference: evidence.sourceReference,
            evidenceRecordId: evidence.evidenceRecordId,
            limitations: evidence.limitations,
          };
        })
    : [];

  const relatedSourceFamilyIds = new Set(
    termResults
      .map(({ sourceFamilyId: relatedId }) => relatedId)
      .filter(Boolean)
  );
  const familyResults = listSourceFamilies({
    ...(domainId ? { domainId } : {}),
  })
    .filter((source) =>
      !sourceFamilyId || source.id === sourceFamilyId
    )
    .filter((source) => {
      if (!normalizedQuery) return true;
      const directMatch = includesQuery(
        [
          source.id,
          source.name,
          ...source.domainIds,
          ...source.candidateCategories,
          ...source.notes,
        ],
        normalizedQuery
      );
      return directMatch || relatedSourceFamilyIds.has(source.id);
    })
    .map((source) => {
      const directlyMatched = !normalizedQuery || includesQuery(
        [
          source.id,
          source.name,
          ...source.domainIds,
          ...source.candidateCategories,
          ...source.notes,
        ],
        normalizedQuery
      );
      return {
        id: source.id,
        type: "source-family",
        title: source.name,
        matchType: directlyMatched
          ? "direct-metadata"
          : "linked-terminology",
        homepageUrl: source.homepageUrl,
        homepageFetchStatus: source.homepageFetchStatus,
        homepageRetrievedAt: source.homepageRetrievedAt,
        verificationStatus: source.verificationStatus,
        contentAccessStatus: source.contentAccessStatus,
        currentnessStatus: source.currentnessStatus,
        copyrightStatus: source.copyrightStatus,
        authorityStatus: "not-assessed",
        applicabilityStatus: "not-assessed",
        candidateCategories: source.candidateCategories,
        notes: source.notes,
      };
    });

  const subjectResults = listKnowledgeSubjects({
    ...(domainId ? { domainId } : {}),
  })
    .filter((subject) =>
      !normalizedQuery ||
      includesQuery([subject.id, subject.label], normalizedQuery)
    )
    .map((subject) => ({
      id: subject.id,
      type: "subject",
      title: subject.label,
      domainId: subject.domainId,
      coverage: subject.coverage,
      evidenceClass: "taxonomy-only",
    }));

  const items = [
    ...termResults,
    ...familyResults,
    ...subjectResults,
  ].sort((left, right) =>
    left.type.localeCompare(right.type) ||
    left.title.localeCompare(right.title)
  );
  const evidenceAssessment = assessKnowledgeEvidence({
    evidenceRecords,
    sourceRecords,
    retrievalItems: items,
  });

  return {
    status: items.length > 0 ? "metadata-results" : "no-results",
    query,
    domainId: domainId || null,
    sourceFamilyId: sourceFamilyId || null,
    items,
    evidenceAssessment,
    limitations: [...RETRIEVAL_LIMITATIONS],
  };
}
