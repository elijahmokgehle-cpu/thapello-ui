import assert from "node:assert/strict";
import test from "node:test";
import {
  listSouthAfricanBuildingItems,
} from "../boq/southAfricanBuildingCatalogue.js";
import {
  createGuidedPreparationForIntent,
  confirmGuidedPreparationAnswer,
  confirmGuidedPreparationExistingValue,
  confirmGuidedPreparationStage,
  markGuidedPreparationUnknown,
  reconcileGuidedPreparationContext,
  reviseGuidedPreparationStage,
  skipGuidedPreparationQuestion,
  updateGuidedPreparationAnswer,
} from "./guidedPreparation.js";
import { confirmAndAdvanceProjectPreparation } from "./guidedProjectStages.js";
import {
  buildGuidedConstructionSelections,
  createConstructionSpecificationQuestions,
  listGuidedConstructionCategories,
  markGuidedConstructionForReview,
} from "./guidedConstruction.js";
import { createConversationContext } from "./conversationContinuity.js";
import { submitConversationRequest } from "./conversationQsService.js";

const context = {
  projectIdentity: "project-a",
  projectSessionId: "session-a",
  boqVersionId: "version-a",
  projectContextKey: "facts-a",
  projectValues: {
    projectName: "Example House",
    location: "",
    area: "",
    currency: "R",
    projectType: "",
    buildingCategory: "",
    constructionMethod: "",
    qualityLevel: "",
  },
};

function action(session, questionId, value) {
  return {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
    questionId,
    value,
  };
}

function toConstructionCategories() {
  let session = createGuidedPreparationForIntent({ intentId: "boq-preparation" }, context, {
    sessionId: "construction-flow",
  });
  session = skipGuidedPreparationQuestion(session, action(session, "starting-note"));
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  session = confirmGuidedPreparationExistingValue(session, action(session, "projectName"));
  for (const questionId of ["location", "area"]) {
    session = skipGuidedPreparationQuestion(session, action(session, questionId));
  }
  session = confirmGuidedPreparationExistingValue(session, action(session, "currency"));
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  for (const question of session.cards.at(-1).questions) {
    session = skipGuidedPreparationQuestion(session, action(session, question.id));
  }
  return confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
}

test("guided construction categories use catalogue-backed definitions and label unsupported trades as gaps", () => {
  const catalogueIds = new Set(listSouthAfricanBuildingItems().map(({ id }) => id));
  const categories = listGuidedConstructionCategories();
  assert.equal(categories.length, 16);
  for (const category of categories) {
    for (const item of category.itemIds) assert.ok(catalogueIds.has(item), `${item} must exist in catalogue`);
    assert.equal(category.catalogueSupport === "gap", category.catalogueItems.length === 0);
  }
  assert.equal(categories.find(({ id }) => id === "plumbing").catalogueSupport, "gap");
  assert.equal(categories.find(({ id }) => id === "masonry").catalogueSupport, "provisional-definitions");
});

test("confirmed profile opens category review, where included, excluded, skipped and untouched remain distinct", () => {
  let session = toConstructionCategories();
  assert.equal(session.currentStageId, "construction-categories");
  const categoryQuestion = session.cards.at(-1).questions[0];
  assert.equal(categoryQuestion.type, "category-review");
  assert.equal(session.stages["construction-categories"].implementationStatus, "available");
  session = updateGuidedPreparationAnswer(session, action(session, categoryQuestion.id, {
    masonry: "included",
    plumbing: "excluded",
    electrical: "deliberately-skipped",
  }));
  session = confirmGuidedPreparationAnswer(session, action(session, categoryQuestion.id));
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  assert.equal(session.stages["construction-categories"].status, "complete");
  assert.equal(session.currentStageId, "construction-specifications");
  assert.deepEqual(session.context.constructionSelections.categories.find(({ id }) => id === "masonry").status, "included");
  assert.equal(session.context.constructionSelections.categories.find(({ id }) => id === "plumbing").status, "excluded");
  assert.equal(session.context.constructionSelections.categories.find(({ id }) => id === "electrical").status, "deliberately-skipped");
  assert.equal(session.context.constructionSelections.categories.find(({ id }) => id === "roofing").status, "not-yet-reviewed");
});

test("category review rejects unsupported statuses and stale project cards cannot apply choices", () => {
  const session = toConstructionCategories();
  const question = session.cards.at(-1).questions[0];
  const invalid = updateGuidedPreparationAnswer(session, action(session, question.id, {
    masonry: "confirmed-by-engineer",
  }));
  assert.equal(invalid.cards.at(-1).questions[0].status, "not-yet-answered");
  assert.match(invalid.feedback, /Review the construction categories/);

  const stale = reconcileGuidedPreparationContext(session, {
    ...context,
    projectIdentity: "project-b",
  });
  const rejected = updateGuidedPreparationAnswer(stale, action(stale, question.id, {
    masonry: "included",
  }));
  assert.equal(stale.status, "context-changed");
  assert.equal(rejected, stale);
  assert.equal(rejected.cards.at(-1).questions[0].value, "");
});

test("only included categories receive user-entered specification prompts, with unsupported options disclosed", () => {
  const questions = createConstructionSpecificationQuestions({ masonry: "included", plumbing: "included" });
  assert.deepEqual(questions.map(({ categoryId }) => categoryId), ["masonry", "plumbing"]);
  assert.match(questions[0].helpText, /provisional measurement descriptions/);
  assert.match(questions[1].helpText, /Catalogue gap/);
  assert.equal(questions.some(({ options }) => Array.isArray(options) && options.length > 0), false);
});

test("confirmed, unknown and skipped specifications retain distinct provenance and category revisions flag downstream review", () => {
  let session = toConstructionCategories();
  const categoryQuestion = session.cards.at(-1).questions[0];
  session = updateGuidedPreparationAnswer(session, action(session, categoryQuestion.id, {
    masonry: "included",
    roofing: "included",
    foundations: "included",
  }));
  session = confirmGuidedPreparationAnswer(session, action(session, categoryQuestion.id));
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  const masonryId = "specification:masonry";
  const roofingId = "specification:roofing";
  const foundationsId = "specification:foundations";
  session = updateGuidedPreparationAnswer(session, action(session, masonryId, "Clay brick walling; design details to follow"));
  session = confirmGuidedPreparationAnswer(session, action(session, masonryId));
  session = markGuidedPreparationUnknown(session, action(session, foundationsId));
  session = skipGuidedPreparationQuestion(session, action(session, roofingId));
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.cards.at(-1).cardId,
  });
  const stored = session.context.constructionSelections.categories;
  assert.equal(stored.find(({ id }) => id === "masonry").specificationStatus, "confirmed-by-user");
  assert.equal(stored.find(({ id }) => id === "masonry").provenance, "user-provided-unverified");
  assert.equal(stored.find(({ id }) => id === "roofing").specificationStatus, "deliberately-skipped");
  assert.equal(stored.find(({ id }) => id === "roofing").specification, null);
  assert.equal(stored.find(({ id }) => id === "foundations").specificationStatus, "unknown");
  assert.equal(stored.find(({ id }) => id === "foundations").specification, null);
  assert.equal(session.currentStageId, "boq-summary");
  assert.equal(session.status, "in-progress");

  const revised = reviseGuidedPreparationStage(session, "construction-categories");
  assert.equal(revised.stages["construction-specifications"].status, "requires-review");
});

test("a fully skipped category step is retained as skipped and creates no invented specifications", () => {
  let session = toConstructionCategories();
  session = skipGuidedPreparationQuestion(session, action(session, "construction-categories"));
  session = confirmAndAdvanceProjectPreparation(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  assert.equal(session.currentStageId, "boq-summary");
  assert.equal(session.status, "in-progress");
  assert.ok(session.context.constructionSelections.categories.every(({ status }) => status === "deliberately-skipped"));
  assert.ok(session.context.constructionSelections.categories.every(({ specification }) => specification === null));
});

test("subsequent conversation service calls retain the guided construction context", () => {
  const conversationContext = {
    ...createConversationContext(),
    guidedConstruction: {
      categories: [{ id: "masonry", status: "included", specificationStatus: "unknown" }],
    },
  };
  const result = submitConversationRequest({
    text: "What information is still undecided?",
    projectContext: context.projectValues,
    existingItems: [],
    existingSections: [],
    conversationContext,
  });
  assert.deepEqual(result.conversationContext.guidedConstruction, conversationContext.guidedConstruction);
});

test("revising project inputs flags saved construction information for review without erasing its history", () => {
  const prior = buildGuidedConstructionSelections(
    { masonry: "included" },
    [{ categoryId: "masonry", status: "confirmed-by-user", value: "Clay brick" }]
  );
  const revised = markGuidedConstructionForReview(prior, "project-profile-revised");
  const masonry = revised.categories.find(({ id }) => id === "masonry");
  assert.equal(revised.reviewRequired, true);
  assert.equal(revised.reviewReason, "project-profile-revised");
  assert.equal(masonry.specification, "Clay brick");
  assert.equal(masonry.specificationStatus, "requires-review");
  assert.equal(prior.reviewRequired, false);
});
