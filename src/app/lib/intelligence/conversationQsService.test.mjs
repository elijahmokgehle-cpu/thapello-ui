import test from "node:test";
import assert from "node:assert/strict";
import { submitConversationRequest } from "./conversationQsService.js";
import { confirmProjectFact } from "./conversationContinuity.js";
import { getConfirmedBoqScopeHandoff } from "../boq/conversationScopeHandoff.js";
import { RATE_BUILD_UP_CATEGORIES } from "./calculateRateBuildUp.js";
import { buildConversationReport } from "./conversationReportModel.js";

function createFingerprintScenario({ items, projectContext, sections = [] }) {
  return {
    run(text, overrides = {}) {
      return submitConversationRequest({
        text,
        projectContext: overrides.projectContext || projectContext,
        existingItems: overrides.items || items,
        existingSections: overrides.sections || sections,
        workflowContextId: "issued-v2",
        conversationContext: overrides.conversationContext,
      });
    },
  };
}

function assertFingerprintMutationLifecycle({
  scenario,
  baseline,
  changedItems,
  changedProjectContext,
  changedSections,
  changedConversationContext,
  freshRequest,
  label,
}) {
  const baselineKey = baseline.conversationContext.latestResultWorkflowKey;
  const unchanged = scenario.run("Explain that result", {
    conversationContext: baseline.conversationContext,
  });
  assert.equal(unchanged.taskResult, baseline.taskResult, `${label}: same context reuses result`);
  assert.equal(unchanged.conversationContext.latestResultWorkflowKey, baselineKey);

  const changedInputs = {
    items: changedItems,
    projectContext: changedProjectContext,
    sections: changedSections,
  };
  for (const key of Object.keys(changedInputs)) {
    if (changedInputs[key] === undefined) delete changedInputs[key];
  }
  const stale = scenario.run("Explain that result", {
    ...changedInputs,
    conversationContext: changedConversationContext || baseline.conversationContext,
  });
  assert.equal(stale.taskResult, null, `${label}: old result is rejected`);
  assert.match(
    stale.conversationResponse.message,
    /can.t safely reuse that earlier assessment/i,
    `${label}: stale result is clearly disclosed to the user`
  );
  assert.equal(stale.conversationContext.latestResult, null, `${label}: stale result is cleared`);
  assert.equal(stale.conversationContext.latestResultWorkflowKey, null, `${label}: stale key is cleared`);

  const repeated = scenario.run("Explain that result", {
    ...changedInputs,
    conversationContext: stale.conversationContext,
  });
  assert.equal(repeated.taskResult, null, `${label}: repeated follow-up remains rejected`);
  assert.equal(repeated.conversationContext.latestResult, null, `${label}: repeated follow-up does not revive result`);
  assert.equal(repeated.conversationContext.latestResultWorkflowKey, null, `${label}: repeated follow-up does not restore key`);

  const fresh = scenario.run(freshRequest, {
    ...changedInputs,
    conversationContext: repeated.conversationContext,
  });
  assert.ok(fresh.taskResult, `${label}: fresh reassessment runs`);
  assert.notEqual(fresh.conversationContext.latestResultWorkflowKey, baselineKey, `${label}: fingerprint changes`);
  return fresh;
}

function fingerprintRateRow(overrides = {}) {
  return {
    id: "wall-1",
    name: "Concrete blockwork",
    sectionId: "walls",
    unit: "m2",
    qty: 20,
    quantitySource: "manual",
    pricingBasis: "components",
    materialRate: 120,
    labourRate: 80,
    otherCost: 10,
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "applicable",
      otherCost: "applicable",
    },
    marginPercent: 10,
    specification: "190 mm hollow concrete blocks",
    currency: "ZAR",
    pricingDate: "2026-10-01",
    location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" },
    sourceName: "User supplied schedule",
    sourceReference: "boq://wall-1",
    ...overrides,
  };
}

function fingerprintProjectContext() {
  return {
    projectId: "project-1",
    projectName: "Example",
    currency: "ZAR",
    pricingDate: "2026-10-01",
    location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" },
  };
}

function completeRateInputs() {
  const request = {
    description: "laying concrete blocks",
    specification: "190 mm hollow concrete block wall",
    unit: "m2",
    currency: "ZAR",
    pricingDate: "2026-10-01",
    location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" },
  };
  const buildUp = {
    outputQuantity: 1,
    outputUnit: "m2",
    currency: "ZAR",
    pricingDate: request.pricingDate,
    location: request.location,
    componentApplicability: Object.fromEntries(RATE_BUILD_UP_CATEGORIES.map((category) => [category, "applicable"])),
    components: RATE_BUILD_UP_CATEGORIES.map((category) => ({
      category, description: `${category} input`, quantity: 1, unit: "m2", rateUnit: "m2", rate: 10,
      currency: "ZAR", pricingDate: request.pricingDate, location: request.location,
      appliesToSpecification: request.specification,
      sourceName: "User input", sourceReference: `user://rate/${category}`, sourceType: "user-provided",
    })),
  };
  return { request, buildUp };
}

test("conversation rate analysis calculates supplied components through the authoritative engine and explains them", () => {
  const { request, buildUp } = completeRateInputs();
  const result = submitConversationRequest({
    text: "Analyse the rate for laying concrete blocks.",
    projectContext: { currency: "ZAR" },
    rateRequest: request,
    rateBuildUp: buildUp,
  });
  const analysis = result.results.rateAnalysis.rateBuildUp;
  assert.equal(result.intent.intentId, "rate-analysis");
  assert.equal(result.understood.taskId, "rate-analysis");
  assert.equal(analysis.status, "calculated");
  assert.equal(analysis.calculation.knownCostSubtotal, 80);
  assert.equal(analysis.calculation.rate, 80);
  assert.match(result.conversationResponse.message, /ZAR 80.00 per m2/);
  assert.equal(analysis.inputEvidenceClass, "user-supplied");
  assert.equal(analysis.verificationStatus, "component inputs are not independently verified");
});

test("rate analysis without components asks for inputs and does not calculate a rate", () => {
  const result = submitConversationRequest({ text: "Analyse the rate for laying concrete blocks." });
  assert.equal(result.understood.taskId, "rate-analysis");
  assert.equal(result.results.rateAnalysis.rateBuildUp.status, "incomplete");
  assert.equal(result.results.rateAnalysis.rateBuildUp.calculation.rate, null);
  assert.match(result.conversationResponse.message, /No component inputs have been supplied yet/i);
  assert.match(result.conversationResponse.followUp, /consumption and price/i);
});

test("rate analysis conservatively derives only supplied components from the matching displayed BOQ row", () => {
  const row = {
    id: "blockwork-1", name: "Concrete blockwork", unit: "m2", qty: 20,
    specification: "190 mm hollow concrete blocks", currency: "ZAR", pricingDate: "2026-10-01",
    pricingBasis: "components", materialRate: 120, labourRate: 80, otherCost: 10,
    componentApplicability: { materialRate: "applicable", labourRate: "applicable", otherCost: "applicable" },
  };
  const result = submitConversationRequest({
    text: "Analyse the rate for Concrete blockwork.", projectContext: { currency: "ZAR" }, existingItems: [row],
  });
  assert.deepEqual(result.rateAnalysisTarget, {
    itemId: "blockwork-1",
    position: 1,
    snapshot: { id: "blockwork-1", name: "Concrete blockwork", qty: 20, unit: "m2", manualRate: undefined, pricingBasis: "components" },
  });
  const buildUp = result.results.rateAnalysis.rateBuildUp;
  assert.equal(buildUp.calculation.knownCostSubtotal, 210);
  assert.equal(buildUp.calculation.provisionalRate, 210);
  assert.equal(buildUp.calculation.rate, null);
  assert.ok(buildUp.calculation.components.every(({ sourceReference }) => /boq\.items\[0\]/.test(sourceReference)));
  assert.match(result.conversationResponse.message, /provisional|not independently verified/i);
});

test("rate build-up explanation reuses the prior calculation without answering its clarification", () => {
  const { request, buildUp } = completeRateInputs();
  const first = submitConversationRequest({
    text: "Analyse the rate for laying concrete blocks.",
    projectContext: { currency: "ZAR" }, rateRequest: request, rateBuildUp: buildUp,
  });
  const priorQuestions = [{ fieldId: "location", question: "Which location applies?" }];
  const context = { ...first.conversationContext, outstandingQuestions: priorQuestions };
  const followUp = submitConversationRequest({
    text: "Explain the components in that rate build-up.",
    projectContext: { currency: "ZAR" }, conversationContext: context,
  });
  assert.equal(followUp.results.rateAnalysis.rateBuildUp, first.results.rateAnalysis.rateBuildUp);
  assert.match(followUp.conversationResponse.message, /materials input/);
  assert.deepEqual(followUp.conversationContext.outstandingQuestions, priorQuestions);
  assert.equal(followUp.conversationContext.projectInformation.location, undefined);
});

test("a stale BOQ result stays rejected across repeated explanations while same-version reuse remains valid", () => {
  const items = [{ id: "wall-1", name: "Wall", unit: "m2", qty: 2, pricingBasis: "manual", manualRate: 5 }];
  const projectContext = { projectName: "Example", currency: "ZAR" };
  const versionA = submitConversationRequest({
    text: "Price the BOQ", existingItems: items, projectContext, workflowContextId: "version-a",
  });
  const sameVersionFollowUp = submitConversationRequest({
    text: "Explain that result", existingItems: items, projectContext, workflowContextId: "version-a",
    conversationContext: versionA.conversationContext,
  });
  assert.equal(sameVersionFollowUp.taskResult, versionA.taskResult);

  const firstStaleAttempt = submitConversationRequest({
    text: "Explain that result", existingItems: items, projectContext, workflowContextId: "version-b",
    conversationContext: versionA.conversationContext,
  });
  assert.equal(firstStaleAttempt.taskResult, null);
  assert.equal(firstStaleAttempt.conversationContext.latestResult, null);
  assert.equal(firstStaleAttempt.conversationContext.latestResultWorkflowKey, null);
  const repeatedStaleAttempt = submitConversationRequest({
    text: "Explain that result", existingItems: items, projectContext, workflowContextId: "version-b",
    conversationContext: firstStaleAttempt.conversationContext,
  });
  assert.equal(repeatedStaleAttempt.taskResult, null);
  assert.equal(repeatedStaleAttempt.conversationContext.latestResult, null);
});

test("rate result reuse fingerprints authoritative BOQ inputs and canonicalizes property order", () => {
  const originalRow = {
    id: "wall-1",
    name: "Concrete blockwork",
    sectionId: "walls",
    unit: "m2",
    qty: 20,
    quantitySource: "manual",
    pricingBasis: "components",
    manualRate: null,
    materialRate: 120,
    labourRate: 80,
    otherCost: 10,
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "applicable",
      otherCost: "applicable",
    },
    marginPercent: 10,
    specification: "190 mm hollow concrete blocks",
    currency: "ZAR",
    pricingDate: "2026-10-01",
    location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" },
    measurement: { dimensions: { length: 5, height: 4 } },
    sourceName: "User supplied schedule",
    sourceReference: "boq://wall-1",
  };
  const projectContext = {
    projectName: "Example",
    currency: "ZAR",
    pricingDate: "2026-10-01",
    location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" },
  };
  const sections = [{ id: "walls", label: "Walls", description: "Masonry work" }];
  const run = (
    text,
    row,
    conversationContext,
    context = projectContext,
    sectionList = sections
  ) => submitConversationRequest({
    text,
    projectContext: context,
    existingItems: [row],
    existingSections: sectionList,
    workflowContextId: "issued-v2",
    conversationContext,
  });
  const mutations = [
    ["specification", (row) => ({ ...row, specification: "215 mm solid block wall" })],
    ["currency", (row) => ({ ...row, currency: "USD" })],
    ["pricingDate", (row) => ({ ...row, pricingDate: "2026-11-01" })],
    ["componentApplicability", (row) => ({
      ...row,
      componentApplicability: { ...row.componentApplicability, materialRate: "not_applicable" },
    })],
    ["marginPercent", (row) => ({ ...row, marginPercent: 12 })],
    ["name", (row) => ({ ...row, name: "Concrete blockwork revised" })],
    ["unit", (row) => ({ ...row, unit: "m3" })],
    ["qty", (row) => ({ ...row, qty: 24 })],
    ["quantitySource and dimensions", (row) => ({
      ...row,
      quantitySource: "dimensions",
      measurement: { dimensions: { ...row.measurement.dimensions, height: 5 } },
    })],
    ["materialRate", (row) => ({ ...row, materialRate: 125 })],
    ["labourRate", (row) => ({ ...row, labourRate: 85 })],
    ["otherCost", (row) => ({ ...row, otherCost: 15 })],
    ["row location", (row) => ({
      ...row,
      location: { ...row.location, city: "Pretoria" },
    })],
    ["pricing basis", (row) => ({ ...row, pricingBasis: "manual", manualRate: 210 })],
    ["section assignment", (row) => ({ ...row, sectionId: "finishes" })],
    ["source reference", (row) => ({ ...row, sourceReference: "boq://wall-1/revised" })],
  ];

  const initial = run("Analyse the rate for Concrete blockwork.", originalRow);
  assert.ok(initial.results.rateAnalysis.rateBuildUp?.calculation);
  assert.equal(initial.conversationContext.latestResultWorkflowKey !== null, true);

  const unchanged = run(
    "Explain that result",
    originalRow,
    initial.conversationContext
  );
  assert.equal(unchanged.taskResult, initial.taskResult);
  assert.equal(
    unchanged.conversationContext.latestResultWorkflowKey,
    initial.conversationContext.latestResultWorkflowKey
  );

  for (const [field, mutate] of mutations) {
    const changedRow = mutate(originalRow);
    const stale = run("Explain that result", changedRow, initial.conversationContext);
    assert.equal(stale.taskResult, null, `${field}: old result must not be reused`);
    assert.equal(stale.conversationContext.latestResult, null, `${field}: stale result cleared`);
    assert.equal(stale.conversationContext.latestResultWorkflowKey, null, `${field}: stale key cleared`);

    const repeated = run("Explain that result", changedRow, stale.conversationContext);
    assert.equal(repeated.taskResult, null, `${field}: repeated explanation must stay rejected`);
    assert.equal(repeated.conversationContext.latestResult, null, `${field}: no stale result revived`);

    const fresh = run(
      `Analyse the rate for ${changedRow.name}.`,
      changedRow,
      repeated.conversationContext
    );
    assert.ok(fresh.taskResult, `${field}: fresh analysis runs`);
    assert.notEqual(fresh.taskResult, initial.taskResult, `${field}: fresh assessment replaces old result`);
    if (field !== "pricing basis") {
      assert.ok(fresh.results.rateAnalysis?.rateBuildUp?.calculation, `${field}: fresh calculation is present`);
    }
    assert.notEqual(
      fresh.conversationContext.latestResultWorkflowKey,
      initial.conversationContext.latestResultWorkflowKey,
      `${field}: authoritative input changes the key`
    );
  }

  const reorderedRow = {
    sourceReference: originalRow.sourceReference,
    sourceName: originalRow.sourceName,
    measurement: { dimensions: { height: 4, length: 5 } },
    location: { city: "Johannesburg", province: "Gauteng", country: "South Africa" },
    pricingDate: originalRow.pricingDate,
    currency: originalRow.currency,
    specification: originalRow.specification,
    marginPercent: originalRow.marginPercent,
    componentApplicability: {
      otherCost: "applicable",
      labourRate: "applicable",
      materialRate: "applicable",
    },
    otherCost: originalRow.otherCost,
    labourRate: originalRow.labourRate,
    materialRate: originalRow.materialRate,
    manualRate: null,
    pricingBasis: originalRow.pricingBasis,
    quantitySource: originalRow.quantitySource,
    qty: originalRow.qty,
    unit: originalRow.unit,
    sectionId: originalRow.sectionId,
    name: originalRow.name,
    id: originalRow.id,
  };
  const reordered = run("Explain that result", reorderedRow, initial.conversationContext);
  assert.equal(reordered.taskResult, initial.taskResult);
  assert.equal(
    reordered.conversationContext.latestResultWorkflowKey,
    initial.conversationContext.latestResultWorkflowKey
  );

  const projectChanged = run(
    "Explain that result",
    originalRow,
    initial.conversationContext,
    { ...projectContext, projectName: "Different project" }
  );
  assert.equal(projectChanged.taskResult, null);
  assert.equal(projectChanged.conversationContext.latestResult, null);
  assert.equal(projectChanged.conversationContext.latestResultWorkflowKey, null);

  const sectionChanged = run(
    "Explain that result",
    originalRow,
    initial.conversationContext,
    projectContext,
    [{ ...sections[0], label: "Structural masonry" }]
  );
  assert.equal(sectionChanged.taskResult, null);
  assert.equal(sectionChanged.conversationContext.latestResult, null);
  assert.equal(sectionChanged.conversationContext.latestResultWorkflowKey, null);

  const valueVariants = [
    { ...originalRow, materialRate: 0 },
    { ...originalRow, materialRate: null },
    { ...originalRow, materialRate: "" },
    { ...originalRow, materialRate: undefined },
    Object.fromEntries(Object.entries(originalRow).filter(([key]) => key !== "materialRate")),
  ];
  const variantKeys = valueVariants.map((row) => run(
    "Analyse the rate for Concrete blockwork.",
    row
  ).conversationContext.latestResultWorkflowKey);
  assert.equal(new Set(variantKeys).size, valueVariants.length);
});

test("rate result lifecycle rejects a changed BOQ row identity", () => {
  const row = fingerprintRateRow();
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext: fingerprintProjectContext(),
    sections: [{ id: "walls", label: "Walls" }],
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  assert.ok(baseline.results.rateAnalysis.rateBuildUp?.calculation);

  assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedItems: [fingerprintRateRow({ id: "wall-2" })],
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "row identity",
  });
});

test("rate result lifecycle rejects changed BOQ row ordering", () => {
  const first = fingerprintRateRow();
  const second = fingerprintRateRow({
    id: "lintel-1",
    name: "Concrete lintel",
    unit: "m",
    qty: 4,
    specification: "Precast concrete lintel",
    sourceReference: "boq://lintel-1",
  });
  const scenario = createFingerprintScenario({
    items: [first, second],
    projectContext: fingerprintProjectContext(),
    sections: [{ id: "walls", label: "Walls" }],
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  assert.ok(baseline.results.rateAnalysis.rateBuildUp?.calculation);

  assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedItems: [second, first],
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "row ordering",
  });
});

test("BOQ pricing result lifecycle rejects an independently changed manual rate", () => {
  const row = fingerprintRateRow({
    pricingBasis: "manual",
    manualRate: 25,
    materialRate: undefined,
    labourRate: undefined,
    otherCost: undefined,
    componentApplicability: undefined,
    marginPercent: undefined,
  });
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext: fingerprintProjectContext(),
    sections: [{ id: "walls", label: "Walls" }],
  });
  const baseline = scenario.run("Price the BOQ");
  assert.equal(baseline.results.boqPricing.pricing.confirmedGrandTotal, 500);

  assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedItems: [{ ...row, manualRate: 30 }],
    freshRequest: "Price the BOQ",
    label: "manual rate",
  });
});

test("rate result lifecycle rejects a changed project conflict without changing project or BOQ selection", () => {
  const row = fingerprintRateRow();
  const projectContext = fingerprintProjectContext();
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext,
    sections: [{ id: "walls", label: "Walls" }],
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  assert.ok(baseline.results.rateAnalysis.rateBuildUp?.calculation);
  const changedConversationContext = {
    ...baseline.conversationContext,
    projectFactLedger: {
      ...baseline.conversationContext.projectFactLedger,
      projectName: {
        value: "Alternative project name",
        previousValue: "Example",
        status: "conflicting-user-statement",
        conflictingValues: [
          { value: "Example", source: "project-context" },
          { value: "Alternative project name", source: "user-message" },
        ],
      },
    },
  };

  const fresh = assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedConversationContext,
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "project conflict",
  });
  assert.equal(projectContext.projectId, "project-1");
  assert.equal(fresh.conversationContext.projectConflicts[0]?.field, "projectName");
});

test("project fact mutation completes the stale-result lifecycle at the same project and version ids", () => {
  const row = fingerprintRateRow();
  const projectContext = fingerprintProjectContext();
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext,
    sections: [{ id: "walls", label: "Walls" }],
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  const fresh = assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedProjectContext: { ...projectContext, projectName: "Example Annex" },
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "project fact",
  });
  assert.equal(fresh.conversationContext.projectContextSnapshot.projectId, "project-1");
});

test("BOQ section assignment mutation completes the stale-result lifecycle", () => {
  const row = fingerprintRateRow({ sectionId: "walls" });
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext: fingerprintProjectContext(),
    sections: [
      { id: "walls", label: "Walls" },
      { id: "finishes", label: "Finishes" },
    ],
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  const fresh = assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedItems: [{ ...row, sectionId: "finishes" }],
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "section assignment",
  });
  assert.equal(fresh.results.rateAnalysis.rateBuildUp?.calculation !== undefined, true);
});

test("BOQ section label mutation completes the stale-result lifecycle", () => {
  const row = fingerprintRateRow({ sectionId: "walls" });
  const sections = [{ id: "walls", label: "Walls" }];
  const scenario = createFingerprintScenario({
    items: [row],
    projectContext: fingerprintProjectContext(),
    sections,
  });
  const baseline = scenario.run("Analyse the rate for Concrete blockwork.");
  const fresh = assertFingerprintMutationLifecycle({
    scenario,
    baseline,
    changedSections: [{ id: "walls", label: "Structural masonry" }],
    freshRequest: "Analyse the rate for Concrete blockwork.",
    label: "section label",
  });
  assert.equal(fresh.results.rateAnalysis.rateBuildUp?.calculation !== undefined, true);
});

test("an education question preserves a pending location clarification and a town answer resolves it", () => {
  const row = {
    id: "blockwork-1", name: "Concrete blockwork", unit: "m2", qty: 20,
    specification: "190 mm hollow concrete blocks", currency: "ZAR", pricingDate: "2026-10-01",
    pricingBasis: "components", materialRate: 120, labourRate: 80, otherCost: 10,
    componentApplicability: { materialRate: "applicable", labourRate: "applicable", otherCost: "applicable" },
  };
  const first = submitConversationRequest({
    text: "Analyse the rate for Concrete blockwork.", projectContext: { currency: "ZAR" }, existingItems: [row],
  });
  assert.ok(first.conversationContext.outstandingQuestions.some(({ fieldId }) => /location/i.test(fieldId)));

  const education = submitConversationRequest({
    text: "What is a Bill of Quantities?", projectContext: { currency: "ZAR" }, existingItems: [row],
    conversationContext: first.conversationContext,
  });
  assert.equal(education.intent.route, "education");
  assert.match(education.conversationResponse.message, /schedule of construction work items/i);
  assert.equal(education.conversationContext.projectInformation.location, undefined);
  assert.ok(education.conversationContext.outstandingQuestions.some(({ fieldId }) => /location/i.test(fieldId)));

  const location = submitConversationRequest({
    text: "Johannesburg", projectContext: { currency: "ZAR" }, existingItems: [row],
    conversationContext: education.conversationContext,
  });
  assert.equal(location.conversationContext.projectInformation.location, "Johannesburg");
  assert.equal(location.conversationContext.establishedAnswers.location, "Johannesburg");
  assert.ok(location.conversationContext.answerHistory.some(({ field, value, source }) =>
    field === "location" && value === "Johannesburg" && source === "user-answer"
  ));
});

test("BOQ-derived provisional rate explanations retain the actual provisional amount", () => {
  const row = {
    id: "blockwork-1", name: "Concrete blockwork", unit: "m2", qty: 20,
    specification: "190 mm hollow concrete blocks", currency: "ZAR", pricingDate: "2026-10-01",
    pricingBasis: "components", materialRate: 120, labourRate: 80, otherCost: 10,
    componentApplicability: { materialRate: "applicable", labourRate: "applicable", otherCost: "applicable" },
  };
  const first = submitConversationRequest({
    text: "Analyse the rate for Concrete blockwork.", projectContext: { currency: "ZAR" }, existingItems: [row],
  });
  const followUp = submitConversationRequest({
    text: "Explain the components in that rate build-up.", projectContext: { currency: "ZAR" }, existingItems: [row],
    conversationContext: first.conversationContext,
  });
  assert.equal(first.results.rateAnalysis.rateBuildUp.calculation.provisionalRate, 210);
  assert.equal(followUp.results.rateAnalysis.rateBuildUp.calculation.rate, null);
  assert.match(followUp.conversationResponse.message, /provisional ZAR 210\.00 per m2/i);
  assert.doesNotMatch(followUp.conversationResponse.message, /ZAR 0\.00 per m2/i);
  assert.match(followUp.conversationResponse.message, /not a confirmed rate/i);
});

test("conversational BOQ pricing assesses actual displayed rows without changing them", () => {
  const items = [
    { id: "a", name: "Blockwork", unit: "m2", qty: 10, pricingBasis: "manual", manualRate: 25 },
    { id: "b", name: "Excavation", unit: "m3", qty: 2 },
  ];
  const before = structuredClone(items);
  const result = submitConversationRequest({ text: "Price the BOQ", existingItems: items });
  assert.equal(result.understood.taskId, "boq-pricing");
  assert.equal(result.results.boqPricing.pricing.items.length, 2);
  assert.equal(result.results.boqPricing.pricing.provisionalSubtotal, 250);
  assert.deepEqual(items, before);
  assert.match(result.conversationResponse.message, /provisional subtotal|confirmed calculated total/i);
});

test("BOQ preparation and later conversational pricing retain the same selected rows and version context", () => {
  const items = [{ id: "wall-1", name: "Blockwork", unit: "m2", qty: 10, pricingBasis: "manual", manualRate: 25 }];
  const prepared = submitConversationRequest({
    text: "Prepare a BOQ for the defined work.", existingItems: items,
    projectContext: { projectName: "Riverside", currency: "ZAR" }, workflowContextId: "issued-v2",
  });
  const priced = submitConversationRequest({
    text: "Price the BOQ", existingItems: items,
    projectContext: { projectName: "Riverside", currency: "ZAR" }, workflowContextId: "issued-v2",
    conversationContext: prepared.conversationContext,
  });
  assert.equal(prepared.understood.taskId, "boq-preparation");
  assert.equal(priced.understood.taskId, "boq-pricing");
  assert.equal(priced.results.boqPricing.pricing.items[0].id, "wall-1");
  assert.equal(priced.results.boqPricing.pricing.confirmedGrandTotal, 250);
  const changedVersionFollowUp = submitConversationRequest({
    text: "Explain that result", existingItems: items,
    projectContext: { projectName: "Riverside", currency: "ZAR" }, workflowContextId: "issued-v3",
    conversationContext: priced.conversationContext,
  });
  assert.equal(changedVersionFollowUp.taskResult, null);
  assert.match(changedVersionFollowUp.conversationResponse.message, /can’t safely reuse/i);
});

test("a general QS question does not route through BOQ review after a specialist task", () => {
  const previous = submitConversationRequest({ text: "Review the BOQ", existingItems: [{ name: "Wall", unit: "m2", qty: 2 }] });
  const answer = submitConversationRequest({ text: "What is a Bill of Quantities?", existingItems: [{ name: "Wall", unit: "m2", qty: 2 }], conversationContext: previous.conversationContext });
  assert.equal(answer.intent.route, "education");
  assert.equal(answer.taskResult, null);
  assert.equal(answer.results?.boqReview, undefined);
});

test("conversational BOQ review findings reflect possible duplicates and pricing classifications", () => {
  const items = [
    { name: "Concrete blockwork", unit: "m2", qty: 10, pricingBasis: "manual", manualRate: 20 },
    { name: "Concrete blockwork", unit: "m2", qty: 2, pricingBasis: "manual", manualRate: 20 },
    { name: "Provisional excavation", unit: "m3", qty: 3, pricingBasis: "components", materialRate: 15, componentApplicability: { materialRate: "applicable", labourRate: "unresolved", otherCost: "not_applicable" } },
    { name: "Unpriced cartage", unit: "item", qty: 1 },
  ];
  const result = submitConversationRequest({ text: "Review the BOQ", existingItems: items });
  const findings = result.results.boqReview.findings;
  assert.equal(result.results.boqReview.sectionTotals.length, 1);
  assert.ok(findings.some(({ type }) => type === "possible-duplicate-item"));
  assert.ok(findings.some(({ type }) => type === "unpriced-item"));
  assert.ok(findings.some(({ type }) => type === "provisional-pricing"));
  assert.equal(findings.some(({ type }) => /omission/i.test(type)), false);
});

test("specialist BOQ reports require assessed rows and include actual review findings", () => {
  const unavailable = buildConversationReport({ text: "BOQ review report", existingItems: [] });
  assert.equal(unavailable.available, false);
  const result = submitConversationRequest({
    text: "Review the BOQ", projectContext: { projectName: "Riverside", currency: "ZAR" },
    existingItems: [{ name: "Unpriced work", unit: "m2", qty: 1, sectionId: "masonry" }],
    existingSections: [{ id: "masonry", label: "Masonry" }], workflowContextId: "issued-v2",
  });
  const report = buildConversationReport({
    text: "Prepare a BOQ review report", result, projectContext: { projectName: "Riverside", currency: "ZAR" },
    existingItems: [{ name: "Unpriced work", unit: "m2", qty: 1, sectionId: "masonry" }],
    existingSections: [{ id: "masonry", label: "Masonry" }], workflowContextId: "issued-v2",
  });
  assert.equal(report.available, true);
  assert.ok(report.sections.some(({ title }) => title === "BOQ review findings"));
  assert.ok(report.sections.some(({ title, items }) => title === "Selected project and BOQ context" && items.some(({ label, value }) => label === "Selected BOQ version" && value === "issued-v2")));
  assert.ok(report.sections.some(({ title, items: reportItems }) => title === "Selected BOQ sections" && reportItems.some(({ label, value }) => label === "Masonry" && /item Count: 1/.test(value))));
});

test("BOQ pricing report reflects authoritative totals and row findings", () => {
  const items = [{ name: "Wall", unit: "m2", qty: 4, sectionId: "masonry", pricingBasis: "manual", manualRate: 50 }];
  const sections = [{ id: "masonry", label: "Masonry" }];
  const result = submitConversationRequest({ text: "Price the BOQ", existingItems: items, existingSections: sections });
  const report = buildConversationReport({ text: "Prepare a BOQ pricing report", result, existingItems: items, existingSections: sections, projectContext: { currency: "ZAR" } });
  assert.equal(report.available, true);
  assert.ok(report.sections.some(({ title, items: sectionItems }) => title === "Authoritative pricing assessment" && sectionItems.some(({ label, value }) => label === "Confirmed total" && value === "200")));
  assert.ok(report.sections.some(({ title, items: sectionItems }) => title === "Selected BOQ sections" && sectionItems.some(({ label }) => label === "Masonry")));
});

test("rate analysis report contains calculated components and cannot use a generic task result", () => {
  const unavailable = buildConversationReport({ text: "Rate analysis report", result: { understood: { taskId: "rate-analysis" }, results: {} } });
  assert.equal(unavailable.available, false);
  const { request, buildUp } = completeRateInputs();
  const result = submitConversationRequest({ text: "Analyse the rate for laying concrete blocks.", rateRequest: request, rateBuildUp: buildUp });
  const report = buildConversationReport({ text: "Rate analysis report", result, projectContext: { currency: "ZAR" } });
  assert.equal(report.available, true);
  assert.ok(report.sections.some(({ title, items }) => title === "Supplied rate build-up and calculation" && items.some(({ label }) => label === "Calculated rate")));
});

test("unrelated education clears specialist result reuse and project-scope conflicts remain blocking", () => {
  const { request, buildUp } = completeRateInputs();
  const rated = submitConversationRequest({ text: "Analyse the rate for laying concrete blocks.", projectContext: { currency: "ZAR" }, rateRequest: request, rateBuildUp: buildUp });
  const education = submitConversationRequest({ text: "What is a Bill of Quantities?", conversationContext: rated.conversationContext });
  assert.equal(education.intent.route, "education");
  assert.equal(education.conversationContext.latestResult, null);
  const conflicted = submitConversationRequest({
    text: "Review the BOQ", projectContext: {}, existingItems: [{ name: "Wall", unit: "m2", qty: 5 }],
    conversationContext: {
      ...rated.conversationContext,
      projectFactLedger: { scopeDescription: { status: "conflicting-user-statement", conflictingValues: [{ value: "A" }, { value: "B" }] } },
    },
  });
  assert.equal(conflicted.results.boqReview.status, "blocked-conflicting-project-information");
  assert.equal(conflicted.conversationResponse.evidenceClass, "conflicting-user-provided-information");
});

test("adapter submits a supported natural-language BOQ request to the existing task engine", () => {
  const result = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
    projectContext: {
      projectName: "Riverside House",
      projectType: "Residential",
      buildingCategory: "House",
    },
  });

  assert.equal(result.understood.taskId, "boq-preparation");
  assert.equal(result.understood.resolution, "deterministic-request-match");
  assert.equal(result.capability.coverage, "partial");
});

test("conversation BOQ assessment uses only the explicitly selected structure", () => {
  const result = submitConversationRequest({
    text: "Prepare a BOQ. Scope of work: replace the roof covering.",
    projectContext: {
      projectName: "Riverside House",
      area: "280",
      location: "Johannesburg",
      projectType: "Residential",
      buildingCategory: "House",
      selectedBoqStructureId: "flat-manual",
    },
  });

  assert.equal(result.understood.taskId, "boq-preparation");
  assert.notEqual(
    result.results.task.generation.status,
    "structure-selection-required"
  );
  assert.equal(
    getConfirmedBoqScopeHandoff({
      result,
      projectFactLedger: result.conversationContext.projectFactLedger,
    }),
    null
  );
});

test("adapter preserves missing-information and clarification responses", () => {
  const result = submitConversationRequest({
    text: "Prepare a BOQ.",
  });

  assert.equal(result.status, "request-information");
  assert.ok(result.missingInformation.length > 0);
  assert.ok(result.limitations.length > 0);

  const clarification = submitConversationRequest({
    text: "Review tender documents for scope gaps.",
  });
  assert.equal(clarification.status, "clarification-required");
  assert.ok(clarification.understood.candidateTasks.length > 0);
});

test("adapter preserves unsupported tender-task status", () => {
  const result = submitConversationRequest({
    text: "Tender analysis.",
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.understood.taskId, "tender-analysis");
  assert.equal(result.capability.coverage, "unsupported");
});

test("adapter rejects empty input safely", () => {
  const result = submitConversationRequest({ text: "  " });

  assert.equal(result.status, "invalid-input");
  assert.equal(result.understood.taskId, null);
  assert.match(result.limitations[0], /empty/i);
});

test("adapter rejects malformed context shapes", () => {
  assert.throws(
    () => submitConversationRequest({
      text: "Assess scope.",
      projectContext: "not-an-object",
    }),
    /projectContext/
  );
});

function syntheticDocument(overrides = {}) {
  return {
    documentId: "doc-001",
    originalFilename: "Architectural Specification.pdf",
    fileFormat: "pdf",
    extractionStatus: "processed",
    extractedContent: [{
      id: "doc-001:block:1",
      kind: "paragraph",
      text: "Concrete strength: 30 MPa.",
      sourceReference: "document://doc-001#page=3",
      location: { page: 3 },
    }],
    warnings: [],
    unsupportedContent: [],
    limitations: ["Text extraction is not verification."],
    ...overrides,
  };
}

test("shared document context reaches a document-supported QS task with source traceability", () => {
  const document = syntheticDocument();
  const result = submitConversationRequest({
    text: "Review the documents I uploaded.",
    taskId: "construction-document-review",
    documentContext: {
      status: "available",
      documents: [document],
    },
  });

  assert.equal(result.documentContext.status, "partially-extracted");
  assert.ok(
    result.documentReview.categories.some((category) =>
      category.statements.some((statement) =>
        statement.filename === "Architectural Specification.pdf" &&
        statement.sourceReference === "document://doc-001#page=3"
      )
    )
  );
});

test("conflicting document findings retain both source references", () => {
  const first = syntheticDocument();
  const second = syntheticDocument({
    documentId: "doc-002",
    originalFilename: "Structural Schedule.docx",
    fileFormat: "docx",
    extractedContent: [{
      id: "doc-002:block:1",
      kind: "table-row",
      text: "Concrete strength: 25 MPa.",
      sourceReference: "document://doc-002#table=1&row=2&documentOrder=2",
      location: { table: 1, row: 2, documentOrder: 2 },
    }],
  });
  const result = submitConversationRequest({
    text: "Are there conflicting concrete specifications?",
    taskId: "construction-document-review",
    documentContext: {
      status: "available",
      documents: [first, second],
    },
  });

  const conflict = result.documentReview.findings.find(
    ({ kind }) => kind === "possible-conflict"
  );
  assert.ok(conflict);
  assert.equal(conflict.evidenceStatus, "extracted-unverified");
  assert.equal(conflict.sourceReferences.length, 2);
  assert.deepEqual(
    conflict.sourceReferences.map(({ documentId }) => documentId).sort(),
    ["doc-001", "doc-002"]
  );
  assert.ok(conflict.sourceReferences.every(({ sourceReference }) =>
    typeof sourceReference === "string" &&
    sourceReference.startsWith(`document://${sourceReference.includes("doc-002") ? "doc-002" : "doc-001"}#`)
  ));
  assert.equal(conflict.selectedSource, undefined);
  assert.equal(
    conflict.sourceReferences.every(
      ({ userConfirmationStatus }) => userConfirmationStatus === "unconfirmed"
    ),
    true
  );
});

test("document context never supplies evidence when no document exists", () => {
  const result = submitConversationRequest({
    text: "Review the documents I uploaded.",
    documentContext: {
      status: "not-supplied",
      documents: [],
    },
  });

  assert.equal(result.documentContext.status, "not-supplied");
  assert.equal(result.documentReview.findings.length, 0);
  assert.ok(result.limitations.some((limitation) =>
    /No project documents have been supplied/i.test(limitation)
  ));
});

test("processing and failed document states are not presented as reviewed evidence", () => {
  for (const status of ["processing", "failed", "rejected-or-failed"]) {
    const result = submitConversationRequest({
      text: "Review documents for exclusions.",
      taskId: "construction-document-review",
      documentContext: {
        status,
        documents: status === "rejected-or-failed"
          ? [syntheticDocument({ extractionStatus: "rejected" })]
          : [],
      },
    });
    assert.equal(result.documentReview.findings.length, 0);
    assert.ok(result.limitations.some((limitation) =>
      /documents|document/i.test(limitation)
    ));
  }
});

test("unsupported tender requests do not claim document analysis", () => {
  const result = submitConversationRequest({
    text: "Analyse the tender documents.",
    documentContext: {
      status: "available",
      documents: [syntheticDocument()],
    },
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.documentReview.findings.length, 0);
});

test("removed and reset document context cannot retain stale evidence", () => {
  const removed = submitConversationRequest({
    text: "Review uploaded documents.",
    taskId: "construction-document-review",
    documentContext: {
      status: "not-supplied",
      documents: [],
    },
  });
  assert.equal(removed.documentContext.documents.length, 0);
  assert.equal(removed.documentReview.findings.length, 0);

  const reset = submitConversationRequest({
    text: "Review uploaded documents.",
    taskId: "construction-document-review",
    documentContext: {
      sessionKey: 2,
      status: "not-supplied",
      documents: [],
    },
  });
  assert.equal(reset.documentContext.sessionKey, 2);
  assert.equal(reset.documentReview.findings.length, 0);
});

test("continuing service retains the original task objective and established answers", () => {
  const first = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
  });
  const firstContext = first.conversationContext;

  const second = submitConversationRequest({
    text: "Johannesburg, approximately 280 square metres.",
    conversationContext: {
      ...firstContext,
      outstandingQuestions: [
        { fieldId: "location", question: "Provide project location." },
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
    },
  });

  assert.equal(second.conversationContext.originalRequest,
    "Help me prepare a BOQ for a residential building.");
  assert.equal(second.conversationContext.establishedAnswers.location, "Johannesburg");
  assert.equal(second.conversationContext.establishedAnswers.area, "280");
  assert.equal(second.conversationContext.taskId, "boq-preparation");
});

test("partial clarification preserves unanswered requirements", () => {
  const result = submitConversationRequest({
    text: "Johannesburg",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      taskLabel: "BOQ preparation and generation",
      projectInformation: {},
      history: [],
      outstandingQuestions: [
        { fieldId: "location", question: "Provide project location." },
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: {},
      answerHistory: [],
    },
  });

  assert.equal(result.conversationContext.establishedAnswers.location, "Johannesburg");
  assert.equal(result.conversationContext.establishedAnswers.area, undefined);
});

test("correction replaces area while retaining earlier history", () => {
  const result = submitConversationRequest({
    text: "Correction: the floor area is 310 square metres, not 280.",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      outstandingQuestions: [
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: { area: "280" },
      history: [],
      answerHistory: [],
    },
  });

  assert.equal(result.conversationContext.establishedAnswers.area, "310");
  assert.equal(result.conversationContext.answerHistory.at(-1).previousValue, "280");
});

test("task change clears incompatible task-specific answers", () => {
  const result = submitConversationRequest({
    text: "Actually, I want to analyse a contractor's tender quotation.",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      taskLabel: "BOQ preparation",
      projectInformation: { area: "280", location: "Johannesburg" },
      outstandingQuestions: [
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: { area: "280", location: "Johannesburg" },
      history: [],
      answerHistory: [],
    },
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.understood.taskId, "tender-analysis");
  assert.deepEqual(result.conversationContext.establishedAnswers, {});
});

test("professional project briefs retain explicit message facts with user-supplied provenance", () => {
  const result = submitConversationRequest({
    text: "Prepare a project brief. Project name: Riverside Clinic. Scope is replace the roof covering.",
    projectContext: {},
  });

  assert.equal(result.conversationContext.projectInformation.projectName, "Riverside Clinic");
  assert.equal(
    result.conversationContext.projectInformation.scopeDescription,
    "replace the roof covering"
  );
  assert.equal(
    result.conversationContext.projectFactLedger.projectName.status,
    "user-provided"
  );
  assert.equal(
    result.conversationContext.projectFactLedger.projectName.verificationStatus,
    "not-independently-verified"
  );
});

function createScopeConflictConversation() {
  const first = submitConversationRequest({
    text: "Prepare a BOQ. Scope of work: replace the roof covering.",
  });
  const second = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining.",
    conversationContext: first.conversationContext,
  });
  return { first, second };
}

test("a later BOQ task assesses persistent scope conflicts and blocks scope-based generation", () => {
  const { first, second } = createScopeConflictConversation();
  const third = submitConversationRequest({
    text: "Prepare a BOQ.",
    conversationContext: second.conversationContext,
  });
  const scopeRequirement = third.informationAssessment.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const scopeRecords = third.informationAssessment.evidenceRegister.filter(
    ({ fieldId }) => fieldId === "scopeDescription"
  );

  assert.equal(first.conversationContext.projectInformation.scopeDescription,
    "replace the roof covering");
  assert.deepEqual(
    second.conversationContext.projectFactLedger.scopeDescription.conflictingValues
      .map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(second.conversationContext.projectInformation.scopeDescription, undefined);
  assert.equal(second.conversationContext.projectConflicts.length, 1);
  assert.equal(third.conversationContext.projectConflicts.length, 1);
  assert.equal(third.conversationContext.projectInformation.scopeDescription, undefined);
  assert.equal(scopeRequirement.status, "conflicting");
  assert.equal(scopeRequirement.sufficientForRequestedTask, false);
  assert.deepEqual(scopeRecords.map(({ value }) => value), [
    "replace the roof covering",
    "replace the ceiling lining",
  ]);
  assert.equal(third.status, "request-information");
  assert.equal(third.blockedByProjectConflicts, true);
  assert.equal(
    third.results.task.status,
    "blocked-conflicting-project-information"
  );
  assert.equal(third.results.task.generation, undefined);
  assert.match(third.conversationResponse.followUp, /roof covering/);
  assert.match(third.conversationResponse.followUp, /ceiling lining/);
});

test("an unrelated conversational turn does not clear an unresolved conflict", () => {
  const { second } = createScopeConflictConversation();
  const unrelated = submitConversationRequest({
    text: "What does a quantity surveyor do?",
    conversationContext: second.conversationContext,
  });

  assert.equal(
    unrelated.conversationContext.projectFactLedger.scopeDescription.status,
    "conflicting-user-statement"
  );
  assert.equal(unrelated.conversationContext.projectConflicts.length, 1);
  assert.equal(unrelated.conversationContext.projectInformation.scopeDescription, undefined);
});

test("repeating either disputed scope value does not silently resolve the conflict", () => {
  const { second } = createScopeConflictConversation();
  for (const repeatedValue of [
    "replace the roof covering",
    "replace the ceiling lining",
  ]) {
    const repeatedMessage = `Scope of work: ${repeatedValue}.`;
    const repeated = submitConversationRequest({
      text: repeatedMessage,
      conversationContext: second.conversationContext,
    });
    const fact = repeated.conversationContext.projectFactLedger.scopeDescription;

    assert.equal(fact.status, "conflicting-user-statement");
    assert.deepEqual(
      fact.conflictingValues.map(({ value }) => value),
      ["replace the roof covering", "replace the ceiling lining"]
    );
    assert.deepEqual(
      fact.conflictHistory.map(({ message }) => message),
      [
        "Prepare a BOQ. Scope of work: replace the roof covering.",
        "Scope of work: replace the ceiling lining.",
        repeatedMessage,
      ]
    );
    assert.equal(fact.resolutionHistory, undefined);
    assert.equal(repeated.conversationContext.projectInformation.scopeDescription, undefined);
  }
});

test("an ambiguous field-specific resolution attempt retains the conflict and asks a targeted question", () => {
  const { second } = createScopeConflictConversation();
  const ambiguous = submitConversationRequest({
    text: "Correction: Scope of work: either replace the roof covering or replace the ceiling lining.",
    conversationContext: second.conversationContext,
  });
  const fact = ambiguous.conversationContext.projectFactLedger.scopeDescription;

  assert.equal(fact.status, "conflicting-user-statement");
  assert.equal(fact.resolutionHistory, undefined);
  assert.equal(fact.resolutionAttempts.length, 1);
  assert.match(ambiguous.conversationResponse.followUp, /Which value should I use for scopeDescription/);
  assert.equal(ambiguous.conversationContext.projectInformation.scopeDescription, undefined);
});

test("explicit field-specific resolution affects only that conflict and remains unconfirmed and unverified", () => {
  const first = submitConversationRequest({
    text: "Prepare a BOQ. Project name: Riverside Clinic. Scope of work: replace the roof covering. Project location: Gqeberha.",
  });
  const second = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining. Project location: Pretoria.",
    conversationContext: first.conversationContext,
  });
  const resolved = submitConversationRequest({
    text: "Correction: Scope of work: replace the ceiling lining.",
    conversationContext: second.conversationContext,
  });
  const scopeFact = resolved.conversationContext.projectFactLedger.scopeDescription;
  const locationFact = resolved.conversationContext.projectFactLedger.location;

  assert.equal(scopeFact.status, "user-corrected");
  assert.equal(scopeFact.conflictResolutionStatus, "resolved-by-user");
  assert.equal(scopeFact.value, "replace the ceiling lining");
  assert.deepEqual(
    scopeFact.conflictingValues.map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(
    resolved.conversationContext.projectInformation.projectName,
    "Riverside Clinic"
  );
  assert.equal(scopeFact.userConfirmationStatus, "unconfirmed");
  assert.equal(scopeFact.verificationStatus, "not-independently-verified");
  assert.equal(scopeFact.resolutionHistory.at(-1).message,
    "Correction: Scope of work: replace the ceiling lining.");
  assert.equal(
    resolved.conversationContext.answerHistory.at(-1).source,
    "user-conflict-resolution"
  );
  assert.equal(locationFact.status, "conflicting-user-statement");
  assert.equal(resolved.conversationContext.projectConflicts.length, 1);
  assert.equal(
    resolved.conversationContext.projectConflicts[0].field,
    "location"
  );

  const repeatedResolution = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining.",
    conversationContext: resolved.conversationContext,
  });
  assert.deepEqual(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .conflictingValues.map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .resolutionHistory.length,
    1
  );
  assert.equal(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .conflictResolutionStatus,
    "resolved-by-user"
  );

  const explicitlyConfirmed = confirmProjectFact(
    repeatedResolution.conversationContext,
    "scopeDescription"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.scopeDescription.userConfirmationStatus,
    "confirmed-by-user"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.scopeDescription.verificationStatus,
    "not-independently-verified"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );
});
