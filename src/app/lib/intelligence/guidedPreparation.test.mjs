import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmGuidedPreparationAnswer,
  confirmGuidedPreparationStage,
  confirmGuidedPreparationSuggestion,
  createGuidedPreparationSession,
  createGuidedPreparationForIntent,
  listGuidedPreparationStages,
  markGuidedPreparationNotApplicable,
  presentGuidedPreparationStage,
  reconcileGuidedPreparationContext,
  reviseGuidedPreparationStage,
  skipGuidedPreparationQuestion,
  supersedeGuidedPreparationSession,
  updateGuidedPreparationAnswer,
} from "./guidedPreparation.js";
import { submitConversationRequest } from "./conversationQsService.js";

const context = {
  projectIdentity: "project-a",
  projectSessionId: "session-a",
  boqVersionId: "version-a",
  projectContextKey: "project-facts-a",
};

function presentWelcome(sessionId = "prep-a", questions = [
  { id: "note", label: "Starting note", type: "text", required: false },
]) {
  return presentGuidedPreparationStage(
    createGuidedPreparationSession(context, { sessionId }),
    {
      stageId: "welcome",
      title: "Introduction",
      introduction: "Begin the preparation",
      questions,
    }
  );
}

function actionIds(session, questionId) {
  return {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
    questionId,
  };
}

function completeOptionalWelcome(session) {
  session = skipGuidedPreparationQuestion(session, {
    ...actionIds(session, "note"),
  });
  return confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
}

test("creates uniquely identified preparation sessions with explicit active and planned stages", () => {
  const first = createGuidedPreparationSession(context);
  const second = createGuidedPreparationSession(context);
  assert.notEqual(first.sessionId, second.sessionId);
  assert.deepEqual(first.context, { ...context, projectValues: {} });
  assert.equal(first.status, "not-started");
  assert.equal(first.currentStageId, null);
  assert.deepEqual(listGuidedPreparationStages().map(({ id }) => id), [
    "welcome",
    "project-details",
    "project-profile",
    "construction-categories",
    "construction-specifications",
    "boq-summary",
    "generation-confirmation",
    "benchmark-confirmation",
    "boq-handoff",
  ]);
  assert.equal(first.stages["project-details"].implementationStatus, "available");
  assert.equal(first.stages["construction-categories"].implementationStatus, "available");
  assert.equal(first.stages["construction-specifications"].implementationStatus, "available");
});

test("presents one in-chat stage and prevents a later stage from appearing early", () => {
  const session = presentWelcome();
  assert.equal(session.currentStageId, "welcome");
  assert.equal(session.cards.length, 1);
  assert.equal(session.cards[0].status, "active");
  const premature = presentGuidedPreparationStage(session, {
    stageId: "project-details",
    questions: [],
  });
  assert.equal(premature.activeCardId, session.activeCardId);
  assert.match(premature.feedback, /current stage/);
});

test("a real BOQ-preparation conversation intent opens the guided card, while a general QS answer does not", () => {
  const boqResult = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
    projectContext: {},
    existingItems: [],
    existingSections: [],
  });
  const guided = createGuidedPreparationForIntent(boqResult.intent, context, {
    sessionId: "service-integration-session",
  });
  assert.equal(boqResult.intent.intentId, "boq-preparation");
  assert.equal(guided.status, "in-progress");
  assert.equal(guided.currentStageId, "welcome");
  assert.equal(guided.cards[0].questions[0].required, false);

  const generalResult = submitConversationRequest({
    text: "What does a bill of quantities contain?",
    projectContext: {},
    existingItems: [],
    existingSections: [],
  });
  assert.equal(createGuidedPreparationForIntent(generalResult.intent, context), null);
});

test("an unimplemented later stage cannot be presented as an empty completed step", () => {
  let session = completeOptionalWelcome(presentWelcome("planned-stage-session"));
  session = presentGuidedPreparationStage(session, {
    stageId: "project-details",
    questions: [],
  });
  assert.equal(session.activeCardId, null);
  assert.equal(session.stages["project-details"].status, "not-started");
  assert.match(session.feedback, /not ready yet/);
});

test("a valid user answer must be confirmed before the stage completes", () => {
  let session = presentWelcome("answer-session", [
    { id: "project-name", label: "Project name", type: "text", required: true },
  ]);
  const originalCardId = session.activeCardId;
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "project-name"),
    value: "Riverside House",
  });
  assert.equal(session.cards[0].questions[0].status, "answered-by-user");
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "project-name"));
  assert.equal(session.cards[0].questions[0].status, "confirmed-by-user");
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: originalCardId,
  });
  assert.equal(session.stages.welcome.status, "complete");
  assert.equal(session.activeCardId, null);
});

test("editing a confirmed answer retains its earlier value and marks the replacement unconfirmed", () => {
  let session = presentWelcome("answer-history-session", [
    { id: "name", label: "Project name", type: "text", required: true },
  ]);
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "name"),
    value: "First name",
  });
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "name"));
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "name"),
    value: "Revised name",
  });
  assert.equal(session.cards[0].questions[0].value, "Revised name");
  assert.equal(session.cards[0].questions[0].status, "answered-by-user");
  assert.equal(session.cards[0].questions[0].userConfirmed, false);
  assert.equal(session.cards[0].questions[0].answerHistory[0].value, "First name");
});

test("optional questions can be skipped but required questions cannot", () => {
  let session = presentWelcome("skip-session", [
    { id: "required", label: "Required answer", type: "text", required: true },
    { id: "optional", label: "Optional answer", type: "text", required: false },
  ]);
  session = skipGuidedPreparationQuestion(session, actionIds(session, "required"));
  assert.match(session.feedback, /required/);
  assert.equal(session.cards[0].questions[0].status, "not-yet-answered");
  session = skipGuidedPreparationQuestion(session, actionIds(session, "optional"));
  assert.equal(session.cards[0].questions[1].status, "deliberately-skipped");
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  assert.equal(session.stages.welcome.status, "in-progress");
  assert.match(session.feedback, /required/i);
});

test("a user can explicitly mark an optional question not applicable", () => {
  let session = presentWelcome();
  session = markGuidedPreparationNotApplicable(session, actionIds(session, "note"));
  assert.equal(session.cards[0].questions[0].status, "not-applicable");
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  assert.equal(session.stages.welcome.status, "complete");
});

test("suggested values remain unconfirmed until the user confirms them", () => {
  let session = presentWelcome("suggestion-session", [
    {
      id: "location",
      label: "Location",
      type: "select",
      required: false,
      options: ["Cape Town", "Johannesburg"],
      suggestedValue: "Cape Town",
      suggestionQualification: "Based on supplied project context",
    },
  ]);
  assert.equal(session.cards[0].questions[0].status, "suggested-unconfirmed");
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  assert.match(session.feedback, /suggested value/);
  assert.equal(session.stages.welcome.status, "in-progress");
  session = confirmGuidedPreparationSuggestion(session, actionIds(session, "location"));
  assert.equal(session.cards[0].questions[0].status, "confirmed-by-user");
  assert.equal(session.cards[0].questions[0].source, "suggested");
  assert.equal(session.cards[0].questions[0].userConfirmed, true);
});

test("selection controls validate values and multiple-choice answers", () => {
  let session = presentWelcome("selection-session", [
    { id: "method", label: "Method", type: "single-choice", required: true, options: ["Brick", "Steel"] },
    { id: "trades", label: "Trades", type: "multiple-choice", required: false, options: ["Concrete", "Roofing"] },
  ]);
  const cardId = session.activeCardId;
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "method"),
    value: "Timber",
  });
  assert.match(session.feedback, /available options/);
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "method"),
    value: "Brick",
  });
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "method"));
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "trades"),
    value: ["Concrete", "Roofing"],
  });
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "trades"));
  session = confirmGuidedPreparationStage(session, { sessionId: session.sessionId, cardId });
  assert.equal(session.stages.welcome.status, "complete");
});

test("revising a confirmed answer creates a new card and flags completed downstream stages", () => {
  let session = presentWelcome("revision-session", [
    { id: "note", label: "Starting note", type: "text", required: true },
  ]);
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "note"),
    value: "Original scope",
  });
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "note"));
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  session = presentGuidedPreparationStage(session, {
    stageId: "project-details",
    title: "Project details",
    questions: [{ id: "name", label: "Name", type: "text", required: true }],
  });
  session = updateGuidedPreparationAnswer(session, {
    ...actionIds(session, "name"),
    value: "Riverside House",
  });
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "name"));
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  const oldCardId = session.cards[0].cardId;
  session = reviseGuidedPreparationStage(session, "welcome");
  assert.notEqual(session.activeCardId, oldCardId);
  assert.equal(session.cards[0].status, "complete");
  assert.equal(session.cards.at(-1).questions[0].status, "requires-confirmation");
  assert.equal(session.stages["project-details"].status, "requires-review");
  assert.equal(session.stages["project-details"].reviewRequired, true);
  session = confirmGuidedPreparationAnswer(session, actionIds(session, "note"));
  session = confirmGuidedPreparationStage(session, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
  });
  session = presentGuidedPreparationStage(session, {
    stageId: "project-details",
    title: "Review project details",
    questions: [{ id: "name", label: "Name", type: "text", required: true }],
  });
  assert.equal(session.cards.at(-1).questions[0].value, "Riverside House");
  assert.equal(session.cards.at(-1).questions[0].status, "requires-confirmation");
  assert.equal(
    session.cards.find((card) => card.stageId === "project-details" && card.cardId !== session.activeCardId).status,
    "requires-review"
  );
});

test("stale cards and old session identifiers cannot update a current preparation", () => {
  let session = presentWelcome("current-session");
  const activeCardId = session.activeCardId;
  const unchanged = updateGuidedPreparationAnswer(session, {
    sessionId: "old-session",
    cardId: activeCardId,
    questionId: "note",
    value: "Stale input",
  });
  assert.equal(unchanged, session);
  session = completeOptionalWelcome(session);
  session = reviseGuidedPreparationStage(session, "welcome");
  const staleCardId = session.cards[0].cardId;
  const afterStaleAction = updateGuidedPreparationAnswer(session, {
    sessionId: session.sessionId,
    cardId: staleCardId,
    questionId: "note",
    value: "Should not replace the newer card",
  });
  assert.equal(afterStaleAction, session);
});

test("project identity, session, BOQ version, and project facts invalidate the session", () => {
  for (const changed of [
    { ...context, projectIdentity: "project-b" },
    { ...context, projectSessionId: "session-b" },
    { ...context, boqVersionId: "version-b" },
    { ...context, projectContextKey: "project-facts-b" },
  ]) {
    const session = presentWelcome("context-session");
    const invalidated = reconcileGuidedPreparationContext(session, changed);
    assert.equal(invalidated.status, "context-changed");
    assert.equal(invalidated.activeCardId, null);
    assert.equal(invalidated.cards[0].status, "context-changed");
    assert.equal(invalidated.context.boqVersionId, changed.boqVersionId);
    assert.equal(updateGuidedPreparationAnswer(invalidated, {
      sessionId: session.sessionId,
      cardId: session.activeCardId,
      questionId: "note",
      value: "Late update",
    }), invalidated);
  }
});

test("unchanged project and BOQ context preserves active preparation and superseding freezes history", () => {
  const session = presentWelcome("same-context");
  assert.equal(reconcileGuidedPreparationContext(session, { ...context }), session);
  const superseded = supersedeGuidedPreparationSession(session);
  assert.equal(superseded.status, "superseded");
  assert.equal(superseded.activeCardId, null);
  assert.equal(superseded.cards[0].status, "superseded");
  assert.equal(updateGuidedPreparationAnswer(superseded, {
    sessionId: session.sessionId,
    cardId: session.activeCardId,
    questionId: "note",
    value: "Late update",
  }), superseded);
});
