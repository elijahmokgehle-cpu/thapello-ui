import test from "node:test";
import assert from "node:assert/strict";
import { assessConstructionIntelligence } from "./constructionIntelligence.js";

function document(documentId, text) {
  return {
    documentId,
    originalFilename: `${documentId}.pdf`,
    fileFormat: "pdf",
    extractionStatus: "processed",
    extractedContent: [{
      id: `${documentId}:block:1`,
      kind: "paragraph",
      text,
      sourceReference: `document://${documentId}#page=1`,
    }],
    warnings: [],
    unsupportedContent: [],
    limitations: [],
  };
}

test("shares residential project context across scope, information, and document review", () => {
  const result = assessConstructionIntelligence({
    taskId: "boq-preparation",
    projectInformation: {
      projectType: "Residential",
      buildingCategory: "House",
      scopeDescription: "Construct a three-bedroom residential house.",
    },
    relevanceSignals: ["building-project"],
    documents: [document("architectural", "Room dimensions to be confirmed.")],
  });

  assert.equal(result.scope.scopeClassification, "new-building");
  assert.ok(result.scope.knowledgeAssessment.activities.length > 0);
  assert.equal(result.information.taskId, "boq-preparation");
  assert.equal(result.documents.summary.documentCount, 1);
  assert.equal(result.evidencePolicy.documentTextUsedAsConfirmedScope, false);
  assert.ok(result.scope.suggestions.every(({ quantity }) => quantity === null));
});

test("keeps renovation and reinforced-concrete scope interpretations distinct", () => {
  const renovation = assessConstructionIntelligence({
    taskId: "scope-assessment",
    projectInformation: {
      scopeDescription: "Renovate the existing house with floor tiling and painting.",
    },
  });
  const reinforcedConcrete = assessConstructionIntelligence({
    taskId: "scope-assessment",
    projectInformation: {
      scopeDescription:
        "Construct a new residential building with a reinforced concrete frame.",
      constructionMethod: "Reinforced concrete frame",
    },
  });

  assert.deepEqual(
    renovation.scope.suggestions.map(({ item }) => item.id),
    ["ZA-GB-FIN-002", "ZA-GB-FIN-003"]
  );
  assert.ok(
    reinforcedConcrete.scope.suggestions.some(
      ({ item }) => item.id === "ZA-GB-REI-001"
    )
  );
  assert.ok(
    reinforcedConcrete.scope.suggestions.every(({ quantity }) => quantity === null)
  );
});

test("preserves document conflicts and requests missing cost evidence without supplying a rate", () => {
  const result = assessConstructionIntelligence({
    taskId: "rate-analysis",
    projectInformation: {
      projectType: "Residential",
      scopeDescription: "Price the specified concrete.",
    },
    informationRecords: [
      {
        id: "rate-scope",
        fieldId: "rateItem",
        value: "Concrete",
        sourceCategory: "user-provided",
        evidenceClass: "user-supplied",
      },
    ],
    documents: [
      document("specification", "Concrete strength 25 MPa."),
      document("schedule", "Concrete strength 30 MPa."),
    ],
    rateRequest: { description: "Concrete", unit: "m³" },
    benchmarks: [],
  });

  assert.equal(result.documents.summary.possibleConflictCount, 1);
  assert.equal(result.rate.assessment.status, "No Reference");
  assert.equal(result.rate.decision.referenceIndication, null);
  assert.ok(
    result.information.questions.some(({ fieldId }) => fieldId === "rateEvidence")
  );
  assert.equal(result.evidencePolicy.ratesInvented, false);
});

test("reports incomplete scope and pricing inputs without manufacturing quantities or benchmarks", () => {
  const result = assessConstructionIntelligence({
    taskId: "cost-estimating",
    projectInformation: {},
    rateRequest: {},
    benchmarks: [],
  });

  assert.equal(result.scope.scopeClassification, "unclear");
  assert.equal(result.scope.suggestions.length, 0);
  assert.equal(result.information.status, "request-information");
  assert.equal(result.rate.assessment.status, "No Reference");
  assert.equal(result.rate.context.request.quantity, null);
  assert.equal(result.rate.context.request.unit, null);
  assert.equal(result.evidencePolicy.quantitiesInferred, false);
});
