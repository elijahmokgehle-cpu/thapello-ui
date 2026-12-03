import test from "node:test";
import assert from "node:assert/strict";
import { updateRateAnalysisDraft } from "./rateAnalysisConversation.js";
import { submitConversationRequest } from "./conversationQsService.js";

test("independent rate requests create a project-free draft with an explicit unit basis", () => {
  const result = submitConversationRequest({
    text: "Prepare a rate analysis for 220 mm brickwork per m2.",
  });
  assert.equal(result.understood.taskId, "rate-analysis");
  assert.equal(result.understood.taskId === "boq-preparation", false);
  assert.equal(result.conversationContext.rateAnalysisDraft.request.description, "220 mm brickwork");
  assert.equal(result.conversationContext.rateAnalysisDraft.request.unit, "m²");
  assert.equal(result.conversationContext.projectInformation.projectType, undefined);
  assert.equal(result.results.rateAnalysis.rateBuildUp.calculation.rate, null);
  assert.match(result.conversationResponse.followUp, /consumption and price/i);
});

test("material consumption, waste, price revisions, markup, and N/A updates recalculate without losing context", () => {
  const initial = submitConversationRequest({
    text: "Prepare a rate analysis for 220 mm brickwork per m2.",
  });
  const supplied = submitConversationRequest({
    text: "50 standard bricks per m2 at R3.50 each.",
    conversationContext: initial.conversationContext,
  });
  let calculation = supplied.results.rateAnalysis.rateBuildUp.calculation;
  assert.equal(calculation.provisionalRate, 175);
  assert.equal(calculation.components[0].quantity, 50);
  assert.equal(calculation.components[0].extendedAmount, 175);

  const repriced = submitConversationRequest({
    text: "Change the brick price to R4.00 each.",
    conversationContext: supplied.conversationContext,
  });
  calculation = repriced.results.rateAnalysis.rateBuildUp.calculation;
  assert.equal(calculation.components[0].rate, 4);
  assert.equal(calculation.provisionalRate, 200);

  const withWaste = submitConversationRequest({
    text: "Increase waste allowance to 5%.",
    conversationContext: repriced.conversationContext,
  });
  calculation = withWaste.results.rateAnalysis.rateBuildUp.calculation;
  assert.equal(calculation.components[0].baseQuantity, 50);
  assert.equal(calculation.components[0].quantity, 52.5);
  assert.equal(calculation.provisionalRate, 210);

  const markup = submitConversationRequest({
    text: "Apply a 15% markup.",
    conversationContext: withWaste.conversationContext,
  });
  const markupBuildUp = markup.results.rateAnalysis.rateBuildUp;
  assert.equal(markupBuildUp.commercialBasis.type, "markup-on-cost");
  assert.ok(Math.abs(markupBuildUp.calculation.marginAmount - 31.5) < 1e-9);
  assert.ok(Math.abs(markupBuildUp.calculation.provisionalRate - 241.5) < 1e-9);

  const notApplicable = submitConversationRequest({
    text: "Remove plant costs.",
    conversationContext: markup.conversationContext,
  });
  assert.equal(
    notApplicable.conversationContext.rateAnalysisDraft.buildUp.componentApplicability.plant,
    "not_applicable"
  );
  assert.equal(notApplicable.conversationContext.rateAnalysisDraft.buildUp.components.length, 1);
});

test("markup and margin knowledge questions preserve the active rate-analysis draft", () => {
  const initial = submitConversationRequest({ text: "Prepare a rate analysis for plastering per m2." });
  const supplied = submitConversationRequest({
    text: "Materials cost R80 per m2.",
    conversationContext: initial.conversationContext,
  });
  const explanation = submitConversationRequest({
    text: "Compare 15% markup with a 15% profit margin.",
    conversationContext: supplied.conversationContext,
  });
  assert.equal(explanation.intent.route, "education");
  assert.equal(explanation.conversationResponse.knowledgeSource, "curated-local-library");
  assert.match(explanation.conversationResponse.message, /15% markup gives a price of 115\.00/i);
  assert.match(explanation.conversationResponse.message, /15% gross margin gives a price of 117\.65/i);
  assert.equal(explanation.conversationContext.taskId, "rate-analysis");
  assert.equal(explanation.conversationContext.rateAnalysisDraft.buildUp.components.length, 1);

  const apply = submitConversationRequest({
    text: "Use a 15% profit margin.",
    conversationContext: explanation.conversationContext,
  });
  assert.equal(apply.results.rateAnalysis.rateBuildUp.commercialBasis.type, "gross-margin-on-selling-price");
  assert.ok(Math.abs(apply.results.rateAnalysis.rateBuildUp.calculation.provisionalRate - 94.11764705882354) < 1e-9);
});

test("unit mismatches are rejected without conversions and unknown scope stays unresolved", () => {
  const draft = updateRateAnalysisDraft({
    text: "Prepare a concrete rate per m3.",
  });
  assert.equal(draft.request.unit, "m³");
  const mismatch = updateRateAnalysisDraft({
    text: "50 bricks per m2 at R3.50 each.",
    previousDraft: draft,
  });
  assert.equal(mismatch.buildUp.components.length, 0);
  assert.match(mismatch.buildUp.inputIssues[0], /does not match/);
  assert.equal(mismatch.buildUp.componentApplicability.labour, "unresolved");
});

test("explicit labour productivity and costs calculate resource time per output unit", () => {
  const draft = updateRateAnalysisDraft({
    text: "Prepare a plastering rate per m2. Labour productivity of 8 m2 per day at R1200 per day.",
  });
  const labour = draft.buildUp.components.find(({ category }) => category === "labour");
  assert.equal(draft.request.unit, "m²");
  assert.equal(labour.quantity, 0.125);
  assert.equal(labour.unit, "day");
  assert.equal(labour.rate, 1200);
});

test("a fully evidenced user-provided build-up calculates a final deterministic unit rate", () => {
  const request = submitConversationRequest({
    text: "Prepare a rate analysis for 220 mm brickwork per m2; specification: 220 mm brickwork; currency ZAR; pricing date: 2026-10-01; location: Johannesburg.",
  });
  const component = submitConversationRequest({
    text: "50 standard bricks per m2 at R3.50 each.",
    conversationContext: request.conversationContext,
  });
  const assessed = submitConversationRequest({
    text: "Component pricing date: 2026-10-01; component pricing location: Johannesburg; component pricing applies to specification: 220 mm brickwork; source reference: supplier quote SQ-1. Labour, plant, transport, waste, subcontractor, other direct costs and overheads are not applicable.",
    conversationContext: component.conversationContext,
  });
  const buildUp = assessed.results.rateAnalysis.rateBuildUp;
  assert.equal(buildUp.status, "calculated");
  assert.equal(buildUp.calculation.rate, 175);
  assert.equal(buildUp.calculation.outputUnit, "m²");
  assert.equal(buildUp.calculation.components[0].sourceReference, "supplier quote SQ-1");
  assert.match(assessed.conversationResponse.message, /Calculated unit rate: ZAR 175.00 per m²/i);
  assert.match(assessed.conversationResponse.message, /not independently verified/i);
});
