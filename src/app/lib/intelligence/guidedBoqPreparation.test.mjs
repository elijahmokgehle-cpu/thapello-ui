import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmGuidedPreparationAnswer,
  confirmGuidedPreparationExistingValue,
  createGuidedPreparationForIntent,
  reviseGuidedPreparationStage,
  skipGuidedPreparationQuestion,
  updateGuidedPreparationAnswer,
} from "./guidedPreparation.js";
import { confirmAndAdvanceProjectPreparation } from "./guidedProjectStages.js";
import { buildGuidedScopeDescription } from "./guidedBoqPreparation.js";

const context = {
  projectIdentity: "project-a",
  projectSessionId: "session-a",
  boqVersionId: "version-a",
  projectContextKey: "facts-a",
  projectValues: {
    projectName: "Cedar House",
    location: "Durban",
    area: "150",
    currency: "R",
    projectType: "Residential",
    buildingCategory: "House",
    constructionMethod: "Brick and mortar",
    qualityLevel: "Standard",
  },
};

function action(session, questionId, value) {
  return { sessionId: session.sessionId, cardId: session.activeCardId, questionId, value };
}

function advance(session) {
  return confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
}

function choose(session, questionId, value) {
  session = updateGuidedPreparationAnswer(session, action(session, questionId, value));
  return confirmGuidedPreparationAnswer(session, action(session, questionId));
}

function preparationReadyForSummary() {
  let session = createGuidedPreparationForIntent({ intentId: "boq-preparation" }, context, {
    sessionId: "prompt5-flow",
  });
  session = skipGuidedPreparationQuestion(session, action(session, "starting-note"));
  session = advance(session);
  session = confirmGuidedPreparationExistingValue(session, action(session, "projectName"));
  session = confirmGuidedPreparationExistingValue(session, action(session, "location"));
  session = confirmGuidedPreparationExistingValue(session, action(session, "area"));
  session = confirmGuidedPreparationExistingValue(session, action(session, "currency"));
  session = advance(session);
  for (const question of session.cards.at(-1).questions) {
    session = skipGuidedPreparationQuestion(session, action(session, question.id));
  }
  session = advance(session);
  session = choose(session, "construction-categories", { masonry: "included", plumbing: "excluded" });
  session = advance(session);
  session = choose(session, "specification:masonry", "Clay brick walling; details to be checked against drawings");
  return advance(session);
}

test("the BOQ preparation summary reflects confirmed, excluded, skipped, unreviewed and unresolved inputs", () => {
  const session = preparationReadyForSummary();
  assert.equal(session.currentStageId, "boq-summary");
  const question = session.cards.at(-1).questions[0];
  assert.equal(question.id, "preparation-review-decision");
  assert.equal(question.summary.projectFields.find(({ label }) => label === "Project name").value, "Cedar House");
  assert.deepEqual(question.summary.selectedCategories, ["Masonry and walling"]);
  assert.deepEqual(question.summary.excludedCategories, ["Plumbing and drainage"]);
  assert.ok(question.summary.unreviewedCategories.includes("Roofing"));
  assert.equal(question.summary.specifications[0].status, "confirmed-by-user");
  assert.ok(question.summary.assumptions.some((entry) => /preliminary/.test(entry)));
  assert.equal(session.stages["generation-confirmation"].status, "not-started");
});

test("generation requires explicit review, generation confirmation, rate choice and final handoff confirmation", () => {
  let session = preparationReadyForSummary();
  session = choose(session, "preparation-review-decision", "proceed");
  session = advance(session);
  assert.equal(session.currentStageId, "generation-confirmation");
  session = choose(session, "boq-generation-decision", "generate");
  session = advance(session);
  assert.equal(session.currentStageId, "benchmark-confirmation");
  assert.match(session.cards.at(-1).questions[0].helpText, /No verified benchmark-rate dataset/);
  session = choose(session, "benchmark-rate-decision", "supported-rates");
  session = advance(session);
  assert.equal(session.currentStageId, "boq-handoff");
  assert.equal(session.context.rateChoice, "supported-rates");
  assert.equal(session.context.handoffConfirmed, undefined);
  session = choose(session, "boq-handoff-confirmation", "confirm-handoff");
  session = advance(session);
  assert.equal(session.status, "complete");
  assert.equal(session.context.handoffConfirmed, true);
});

test("choosing not-yet prevents generation and leaves completed stages available to revise", () => {
  let session = preparationReadyForSummary();
  session = choose(session, "preparation-review-decision", "not-yet");
  session = advance(session);
  assert.equal(session.status, "complete");
  assert.equal(session.stages["generation-confirmation"].status, "not-started");
  assert.match(session.feedback, /No BOQ was generated/);
  const revised = reviseGuidedPreparationStage(session, "project-profile");
  assert.equal(revised.currentStageId, "project-profile");
  assert.equal(revised.stages["boq-summary"].status, "requires-review");
});

test("guided scope contains only included categories and user-confirmed preliminary specifications", () => {
  const result = buildGuidedScopeDescription({
    categories: [
      { label: "Masonry", status: "included", specificationStatus: "confirmed-by-user", specification: "Clay brick" },
      { label: "Roofing", status: "included", specificationStatus: "unknown", specification: null },
      { label: "Electrical", status: "excluded", specificationStatus: "not-applicable", specification: "" },
    ],
  });
  assert.match(result, /Masonry — user-provided preliminary information: Clay brick/);
  assert.match(result, /Roofing/);
  assert.doesNotMatch(result, /Electrical/);
  assert.doesNotMatch(result, /unknown/);
});
