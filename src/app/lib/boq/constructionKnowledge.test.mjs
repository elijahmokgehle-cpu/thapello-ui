import test from "node:test";
import assert from "node:assert/strict";
import {
  assessConstructionScopeKnowledge,
  getConstructionKnowledgeBase,
  getRelatedActivityCandidates,
  validateConstructionKnowledgeBase,
} from "./constructionKnowledge.js";
import {
  generateBoqItems,
  mergeGeneratedBoqItems,
  suggestBoqItemsForScope,
} from "./generateBoqItems.js";

test("knowledge structure validates catalogue-backed activities and source traceability", () => {
  const knowledge = getConstructionKnowledgeBase();
  const validation = validateConstructionKnowledgeBase(knowledge);

  assert.deepEqual(validation, { valid: true, errors: [] });
  assert.equal(knowledge.activities.length, 24);
  assert.ok(knowledge.terms.length >= knowledge.activities.length);
  assert.ok(
    knowledge.activities.every(
      ({ definitionStatus, sourceId, sourceLocator, measurement }) =>
        definitionStatus === "provisional" &&
        sourceId &&
        measurement.methodId &&
        measurement.unit
    )
  );
  assert.ok(
    knowledge.sources.every((source) =>
      source.verificationStatus.includes("not-reverified")
    )
  );
  assert.ok(
    knowledge.safeguards.some((statement) =>
      statement.includes("never establishes a project requirement")
    )
  );
});

test("knowledge validation rejects broken references and unconditional inferred requirements", () => {
  const knowledge = getConstructionKnowledgeBase();
  knowledge.relationships[0].activityId = "activity:missing";
  knowledge.relationships[1].requirementStatus = "required";

  const validation = validateConstructionKnowledgeBase(knowledge);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => /unknown activity/i.test(error)));
  assert.ok(validation.errors.some((error) => /conditional/i.test(error)));
});

test("knowledge validation reports malformed records without throwing", () => {
  const knowledge = getConstructionKnowledgeBase();
  knowledge.terms[0] = null;

  assert.doesNotThrow(() => validateConstructionKnowledgeBase(knowledge));
  assert.equal(validateConstructionKnowledgeBase(knowledge).valid, false);
});

test("related activities are explicitly conditional and preserve existing clarification rules", () => {
  const candidates = getRelatedActivityCandidates("boundary-wall");

  assert.deepEqual(
    candidates.map(({ itemId }) => itemId),
    ["ZA-GB-EAR-002", "ZA-GB-CON-001", "ZA-GB-MAS-001"]
  );
  assert.ok(
    candidates.every(
      ({ item, reason, clarifications, id }) =>
        item.status === "provisional" &&
        id.length > 0 &&
        reason.length > 0 &&
        clarifications.length > 0
    )
  );
  assert.equal(getRelatedActivityCandidates("unknown-context").length, 0);
});

test("scope assessment separates user statements from conditional relationships and lists unresolved inputs", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "Build a boundary wall using brick walling.",
  });
  const assessment = result.knowledgeAssessment;
  const explicit = assessment.activities.find(
    ({ catalogueItemId }) => catalogueItemId === "ZA-GB-MAS-001"
  );
  const conditional = assessment.activities.find(
    ({ catalogueItemId }) => catalogueItemId === "ZA-GB-EAR-002"
  );

  assert.equal(explicit.scopeStatus, "explicitly-mentioned-not-externally-verified");
  assert.equal(explicit.evidence.classId, "user-supplied");
  assert.equal(explicit.evidence.confidence, "explicit-rule-match");
  assert.ok(explicit.requiredInformation.length > 0);
  assert.ok(
    explicit.requiredInformation.every(
      ({ status }) => status === "not-assessed-from-scope-text"
    )
  );
  assert.equal(conditional.scopeStatus, "conditional-candidate-to-investigate");
  assert.equal(conditional.evidence.classId, "suggested-or-estimated");
  assert.equal(conditional.evidence.verificationStatus, "unverified");
  assert.equal(
    assessment.potentialScopeGaps.find(
      ({ catalogueItemId }) => catalogueItemId === "ZA-GB-EAR-002"
    ).requirementStatus,
    "not-established"
  );
  assert.equal(assessment.evidenceDistinctions.quantityCalculated, false);
  assert.equal(assessment.evidenceDistinctions.ratesEstimated, false);
  assert.ok(
    conditional.unresolvedQuestions.every(
      ({ status, evidenceClassId }) =>
        status === "unresolved" && evidenceClassId === "unresolved"
    )
  );
});

test("empty or ambiguous interpretation produces no knowledge activities or invented requirements", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "I am reviewing a project budget.",
  });

  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(result.knowledgeAssessment.activities, []);
  assert.deepEqual(result.knowledgeAssessment.potentialScopeGaps, []);
  assert.equal(result.knowledgeAssessment.evidenceDistinctions.externalResearchVerified, false);
});

test("knowledge foundation reuses the current generation safeguards and non-destructive merge", () => {
  const generation = generateBoqItems({
    selectedStructure: { id: "flat-manual" },
  });
  const existing = [{ name: "Existing manual row", qty: 3, unit: "m", rate: 10 }];
  const merged = mergeGeneratedBoqItems(existing, generation.items);

  assert.equal(generation.status, "definitions-unavailable");
  assert.deepEqual(merged.map(({ name }) => name), ["Existing manual row"]);
});

test("knowledge assessment does not invent activity, quantity, or rate values", () => {
  const assessment = assessConstructionScopeKnowledge({
    suggestions: [],
    scopeDescription: "Construct a house.",
  });

  assert.deepEqual(assessment.activities, []);
  assert.deepEqual(assessment.potentialScopeGaps, []);
  assert.equal(assessment.evidenceDistinctions.quantityCalculated, false);
  assert.equal(assessment.evidenceDistinctions.ratesEstimated, false);
});
