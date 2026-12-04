import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveConstructionRelevanceSignals,
  listQsTaskCapabilities,
  processQsTask,
} from "./qsTaskEngine.js";
import { RATE_BUILD_UP_CATEGORIES } from "./calculateRateBuildUp.js";

function document(documentId, text) {
  return {
    documentId,
    originalFilename: `${documentId}.pdf`,
    fileFormat: "pdf",
    extractionStatus: "processed",
    metadata: {},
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

test("architectural drawings are requested only when preparation explicitly depends on drawings", () => {
  const ordinary = deriveConstructionRelevanceSignals({
    taskId: "boq-preparation",
    requestText: "Prepare a BOQ for a residential building.",
  });
  const drawingBased = deriveConstructionRelevanceSignals({
    taskId: "boq-preparation",
    requestText: "Prepare the BOQ based on the architectural drawings.",
  });

  assert.equal(ordinary.includes("drawing-based-preparation-requested"), false);
  assert.equal(drawingBased.includes("drawing-based-preparation-requested"), true);
});

test("infers residential BOQ preparation, reuses scope intelligence, and keeps provisional definitions ungenerated", () => {
  const result = processQsTask({
    request: "Prepare a BOQ for a new residential building.",
    projectInformation: {
      projectType: "Residential",
      buildingCategory: "House",
    },
    structureId: "flat-manual",
  });

  assert.equal(result.understood.taskId, "boq-preparation");
  assert.equal(result.understood.resolution, "deterministic-request-match");
  assert.equal(result.understood.scopeClassification, "new-building");
  assert.ok(result.results.boqPreparation.scopeSuggestions.length > 0);
  assert.equal(
    result.results.boqPreparation.generation.status,
    "definitions-unavailable"
  );
  assert.equal(result.capability.coverage, "partial");
  assert.ok(result.limitations.some((limitation) => /provisional/i.test(limitation)));
});

test("routes renovation and reinforced-concrete scope work to existing catalogue knowledge", () => {
  const renovation = processQsTask({
    taskId: "construction-scope-assessment",
    request: "Assess the renovation scope.",
    projectInformation: {
      scopeDescription:
        "Renovate the existing house with new floor tiling and painting.",
    },
  });
  const reinforcedConcrete = processQsTask({
    taskId: "scope-assessment",
    projectInformation: {
      scopeDescription:
        "Construct a new residential building with a reinforced concrete frame.",
      constructionMethod: "Reinforced concrete frame",
    },
  });

  assert.deepEqual(
    renovation.results.scope.suggestions.map(({ item }) => item.id),
    ["ZA-GB-FIN-002", "ZA-GB-FIN-003"]
  );
  assert.ok(
    reinforcedConcrete.understood.activityCandidates.some(
      ({ catalogueItemId }) => catalogueItemId === "ZA-GB-REI-001"
    )
  );
  assert.ok(
    reinforcedConcrete.results.scope.suggestions.every(
      ({ quantity }) => quantity === null
    )
  );
});

test("calculates supported dimensions and labels the result separately from supplied dimensions", () => {
  const result = processQsTask({
    taskId: "quantity-measurement",
    items: [{
      name: "Hypothetical slab",
      unit: "m²",
      quantitySource: "dimensions",
      measurement: { dimensions: { length: 5, width: 4 } },
    }],
  });
  const measured = result.results.quantityMeasurement.items[0];

  assert.equal(measured.status, "complete");
  assert.equal(measured.quantity, 20);
  assert.equal(measured.evidenceClass, "calculated");
  assert.equal(measured.inputEvidenceClass, "user-supplied");
  assert.equal(measured.calculation.expression, "length × width");
  assert.equal(measured.calculation.inputUnit, "m");
  assert.equal(measured.calculation.outputUnit, "m²");
  assert.equal(result.status, "request-information");

  const incomplete = processQsTask({
    taskId: "quantity-measurement",
    items: [{
      name: "Concrete slab",
      unit: "m³",
      quantitySource: "dimensions",
      measurement: { dimensions: { length: 5, width: 4 } },
    }],
  });
  const unresolved = incomplete.results.quantityMeasurement.items[0];
  assert.equal(unresolved.status, "incomplete");
  assert.equal(unresolved.quantity, null);
  assert.deepEqual(unresolved.missingDimensions, ["depth"]);
});

test("passes cited document dimensions to quantity review without using them as measurements", () => {
  const source = document(
    "structural-drawing",
    "Slab thickness: 250 mm. SANS 10400-1 is named."
  );
  const result = processQsTask({
    taskId: "quantity-measurement",
    documents: [source],
    items: [{
      name: "Hypothetical slab",
      unit: "m3",
      quantitySource: "dimensions",
      measurement: { dimensions: { length: 5, width: 4 } },
    }],
  });
  const documentEvidence = result.evidence.taskRelevantDocuments;
  const dimension = documentEvidence.measurementCandidates[0];
  const reference = documentEvidence.technicalReferences[0];

  assert.equal(dimension.value, "250 mm");
  assert.equal(dimension.quantity, null);
  assert.equal(dimension.sourceReference, source.extractedContent[0].sourceReference);
  assert.equal(reference.reference, "SANS 10400-1");
  assert.equal(reference.verified, false);
  assert.equal(result.results.quantityMeasurement.items[0].quantity, null);
  assert.match(documentEvidence.limitation, /not automatically applied/i);
});

test("retains document pricing text for rate review without treating it as a benchmark", () => {
  const source = document(
    "tender-pricing",
    "Synthetic tender quote: concrete rate R 123 per m3; not verified."
  );
  const result = processQsTask({
    taskId: "rate-analysis",
    rateRequest: {
      description: "Supply concrete",
      specification: "25 MPa concrete",
      unit: "m3",
      currency: "ZAR",
      pricingDate: "2026-04-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
    documents: [source],
  });
  const pricingEvidence = result.evidence.taskRelevantDocuments.statements.find(
    ({ categoryId }) => categoryId === "commercial-information"
  );

  assert.ok(pricingEvidence);
  assert.equal(pricingEvidence.evidenceStatus, "extracted-unverified");
  assert.equal(pricingEvidence.sourceReference, source.extractedContent[0].sourceReference);
  assert.match(pricingEvidence.text, /R 123 per m3/);
  assert.deepEqual(result.rateAssessment.benchmarkMatches, []);
});

test("coordinates supplied rate build-up and existing manual/component BOQ pricing without claiming verification", () => {
  const location = {
    country: "South Africa",
    province: "Gauteng",
    city: "Johannesburg",
  };
  const request = {
    description: "Supply and place reinforced concrete",
    specification: "30 MPa concrete",
    unit: "m³",
    currency: "ZAR",
    pricingDate: "2026-04-01",
    projectContext: { location },
  };
  const result = processQsTask({
    taskId: "rate-analysis",
    rateRequest: request,
    rateBuildUp: {
      outputQuantity: 10,
      currency: "ZAR",
      pricingDate: "2026-04-01",
      location,
      specification: request.specification,
      componentApplicability: Object.fromEntries(
        RATE_BUILD_UP_CATEGORIES.map((category) => [
          category,
          category === "materials" ? "applicable" : "not_applicable",
        ])
      ),
      components: [{
        category: "materials",
        description: "Supplied concrete material input",
        quantity: 2,
        unit: "m³",
        rateUnit: "m³",
        rate: 500,
        currency: "ZAR",
        pricingDate: "2026-04-01",
        location,
        appliesToSpecification: request.specification,
        sourceName: "User-supplied quotation",
        sourceReference: "quote://supplier/line/1",
      }],
      marginPercent: 20,
    },
    items: [
      {
        name: "Manual BOQ rate",
        qty: 1,
        unit: "m³",
        pricingBasis: "manual",
        manualRate: 60,
      },
      {
        name: "Component BOQ rate",
        qty: 1,
        unit: "m³",
        pricingBasis: "components",
        componentApplicability: {
          materialRate: "applicable",
          labourRate: "applicable",
          otherCost: "not_applicable",
        },
        materialRate: 40,
        labourRate: 20,
      },
    ],
  });
  const analysis = result.results.rateAnalysis;

  assert.equal(analysis.rateBuildUp.status, "calculated");
  assert.equal(analysis.rateBuildUp.calculation.baseRate, 100);
  assert.equal(analysis.rateBuildUp.calculation.rate, 125);
  assert.deepEqual(analysis.rateBuildUp.sourceReferences, [
    "quote://supplier/line/1",
  ]);
  assert.equal(
    analysis.rateBuildUp.verificationStatus,
    "component inputs are not independently verified"
  );
  assert.equal(
    result.informationAssessment.requirements.find(
      ({ field }) => field === "pricingDateLocation"
    ).status,
    "supplied"
  );
  assert.deepEqual(
    analysis.suppliedPricing.map(({ pricingBasis, pricingStatus }) => [
      pricingBasis,
      pricingStatus,
    ]),
    [["manual", "complete"], ["components", "complete"]]
  );
  assert.equal(result.evidence.userProvided.some(
    ({ sourceReference }) => sourceReference === "request.rateBuildUp"
  ), true);
});

test("calculates supplied BOQ costs but keeps incomplete amounts provisional", () => {
  const complete = processQsTask({
    taskId: "construction-cost-estimating",
    items: [{
      name: "Hypothetical measured concrete",
      qty: 10,
      unit: "m³",
      pricingBasis: "manual",
      manualRate: 100,
    }],
  });
  const incomplete = processQsTask({
    taskId: "cost-estimating",
    items: [{
      name: "Unpriced concrete",
      qty: 10,
      unit: "m³",
      pricingBasis: "unresolved",
    }],
  });

  assert.equal(
    complete.results.costEstimate.calculation.confirmedGrandTotal,
    1000
  );
  assert.equal(complete.results.costEstimate.validation.valid, true);
  assert.equal(incomplete.results.costEstimate.calculation.confirmedGrandTotal, null);
  assert.equal(incomplete.results.costEstimate.calculation.provisionalSubtotal, null);
  assert.equal(incomplete.results.costEstimate.status, "qualified");
});

test("flags conflicting extracted document values without selecting an authority", () => {
  const result = processQsTask({
    taskId: "construction-document-review",
    request: "Review the current structural documents for conflicting information.",
    documents: [
      document("specification", "Concrete strength 25 MPa."),
      document("schedule", "Concrete strength 30 MPa."),
    ],
  });
  const conflict = result.documentReview.findings.find(
    ({ kind }) => kind === "possible-conflict"
  );

  assert.ok(conflict);
  assert.equal(conflict.evidenceStatus, "extracted-unverified");
  assert.equal(conflict.sourceReferences.length, 2);
  assert.ok(result.risks.some(({ kind }) => kind === "possible-conflict"));
  assert.equal(
    result.informationAssessment.requirements.find(
      ({ field }) => field === "reviewDocuments"
    ).verificationStatus,
    "not-verified"
  );
});

test("keeps unavailable rate evidence unresolved and identifies required context", () => {
  const result = processQsTask({
    taskId: "rate-analysis-benchmarking",
    request: {
      description: "Concrete",
      unit: "m³",
      projectContext: { location: "Johannesburg" },
    },
    rateRequest: {
      description: "Concrete",
      unit: "m³",
      projectContext: { location: "Johannesburg" },
    },
    benchmarks: [],
  });

  assert.equal(result.results.rateAnalysis.assessment.status, "No Reference");
  assert.equal(result.rateAssessment.decision.referenceIndication, null);
  assert.ok(
    result.missingInformation.some(({ field }) => field === "rateEvidence")
  );
  assert.ok(result.rateAssessment.context.missingFields.length > 0);
});

test("does not claim tender analysis or cost control without the missing professional capability", () => {
  const tender = processQsTask({ taskId: "tender-analysis" });
  const costControl = processQsTask({ taskId: "cost-planning-and-cost-control" });

  assert.equal(tender.status, "unsupported");
  assert.equal(tender.capability.coverage, "unsupported");
  assert.equal(tender.results.tenderAnalysis.status, "unsupported");
  assert.equal(tender.results.tenderAnalysis.comparisonPerformed, false);
  assert.equal(
    tender.results.tenderAnalysis.readiness,
    "information-assessment-only"
  );
  assert.ok(
    tender.informationAssessment.missingInformation.some(
      ({ field }) => field === "tenderSubmissions"
    )
  );
  assert.equal(costControl.capability.coverage, "partial");
  assert.equal(
    costControl.results.costPlanningControl.costPlanComparison,
    "not-supported"
  );
  assert.ok(
    costControl.missingInformation.some(
      ({ field }) => field === "approvedCostPlan"
    )
  );
});

test("BOQ review and pricing tasks use existing validation and calculation rules without mutating items", () => {
  const items = [
    { id: "one", name: "Concrete blinding", qty: 10, unit: "mÂ³", pricingBasis: "manual", manualRate: 100 },
    { id: "two", name: "Concrete blinding", qty: 2, unit: "mÂ³", pricingBasis: "unresolved" },
  ];
  const before = structuredClone(items);
  const review = processQsTask({ taskId: "boq-review", items });
  const pricing = processQsTask({ taskId: "boq-pricing", items });

  assert.ok(review.results.boqReview.findings.some(({ type }) => type === "possible-duplicate-item"));
  assert.ok(review.results.boqReview.findings.some(({ type }) => type === "unpriced-item"));
  assert.equal(pricing.results.boqPricing.pricing.confirmedGrandTotal, null);
  assert.equal(pricing.results.boqPricing.pricing.provisionalSubtotal, 1000);
  assert.deepEqual(items, before);
  assert.equal(review.capability.coverage, "partial");
});

test("requests task clarification for ambiguous intent and exposes actual capability limits", () => {
  const ambiguous = processQsTask({
    request: "Review tender documents for scope gaps.",
  });
  const capabilities = listQsTaskCapabilities();

  assert.equal(ambiguous.status, "clarification-required");
  assert.ok(ambiguous.understood.candidateTasks.length > 1);
  assert.ok(
    capabilities.some(
      ({ id, coverage }) => id === "tender-analysis" && coverage === "unsupported"
    )
  );
  assert.ok(
    capabilities.some(
      ({ id, coverage }) => id === "construction-document-review" && coverage === "partial"
    )
  );
});

test("does not expose an unconnected preliminaries task as supported", () => {
  const result = processQsTask({
    taskId: "preliminaries-assessment",
  });
  const capabilities = listQsTaskCapabilities();

  assert.equal(result.status, "unsupported");
  assert.equal(result.informationAssessment, null);
  assert.equal(
    capabilities.some(({ id }) => id === "preliminaries-assessment"),
    false
  );
});

test("rejects malformed arrays rather than silently treating them as empty", () => {
  const result = processQsTask({
    taskId: "quantity-measurement",
    items: "not-an-array",
  });
  const invalidExistingItems = processQsTask({
    taskId: "scope-assessment",
    existingItems: "not-an-array",
  });
  const invalidSignals = processQsTask({
    taskId: "scope-assessment",
    relevanceSignals: "not-an-array",
  });

  assert.equal(result.status, "invalid-input");
  assert.ok(result.inputErrors.some((error) => /items/.test(error)));
  assert.ok(invalidExistingItems.inputErrors.some((error) => /existingItems/.test(error)));
  assert.ok(invalidSignals.inputErrors.some((error) => /relevanceSignals/.test(error)));
});
