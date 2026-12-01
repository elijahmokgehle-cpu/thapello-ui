import test from "node:test";
import assert from "node:assert/strict";
import {
  associateClarificationAnswer,
  confirmProjectFact,
  continueConversationRequest,
  createConversationContext,
  currentTaskChange,
  extractProjectFacts,
} from "./conversationContinuity.js";

test("associates a combined location and area answer with outstanding questions", () => {
  const result = associateClarificationAnswer(
    "Johannesburg, approximately 280 square metres.",
    [
      { fieldId: "location", question: "Provide project location." },
      { fieldId: "area", question: "Provide approximate floor area." },
    ]
  );

  assert.equal(result.answers.location, "Johannesburg");
  assert.equal(result.answers.area, "280");
  assert.deepEqual(result.ambiguous, []);
});

test("partial answer updates only supplied information", () => {
  const result = associateClarificationAnswer(
    "Johannesburg",
    [
      { fieldId: "location", question: "Provide project location." },
      { fieldId: "area", question: "Provide approximate floor area." },
      { fieldId: "constructionMethod", question: "Provide construction method." },
    ]
  );

  assert.deepEqual(result.answers, { location: "Johannesburg" });
});

test("correction replaces the current value and preserves answer history", () => {
  const context = createConversationContext();
  context.taskId = "boq-preparation";
  context.originalRequest = "Prepare a BOQ.";
  context.outstandingQuestions = [
    { fieldId: "area", question: "Provide approximate floor area." },
  ];
  context.establishedAnswers = { area: "280" };

  const result = continueConversationRequest({
    text: "Correction: the floor area is 310 square metres, not 280.",
    conversationContext: context,
  });

  assert.equal(result.accumulatedProject.area, "310");
  assert.equal(result.context.establishedAnswers.area, "310");
  assert.equal(result.context.answerHistory.at(-1).source, "user-correction");
  assert.equal(result.context.answerHistory.at(-1).previousValue, "280");
  assert.equal(
    result.context.projectFactLedger.area.userConfirmationStatus,
    "unconfirmed"
  );
  assert.equal(result.context.projectFactLedger.area.status, "user-corrected");
  assert.equal(
    result.context.projectFactLedger.area.verificationStatus,
    "not-independently-verified"
  );
  const confirmed = confirmProjectFact(result.context, "area");
  assert.equal(
    confirmed.projectFactLedger.area.userConfirmationStatus,
    "confirmed-by-user"
  );
  assert.equal(
    confirmed.projectFactLedger.area.verificationStatus,
    "not-independently-verified"
  );
});

test("correcting one fact does not confirm another fact in the same message", () => {
  const first = continueConversationRequest({
    text: "The floor area is 280 square metres. The project location is Gqeberha.",
  });
  const corrected = continueConversationRequest({
    text: "Correction: the floor area is 310 square metres, not 280. The project location is Pretoria.",
    conversationContext: first.context,
  });

  assert.equal(corrected.context.projectFactLedger.area.status, "user-corrected");
  assert.equal(
    corrected.context.projectFactLedger.area.userConfirmationStatus,
    "unconfirmed"
  );
  assert.equal(
    corrected.context.projectFactLedger.location.status,
    "conflicting-user-statement"
  );
  assert.equal(
    corrected.context.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );
  assert.deepEqual(
    corrected.context.answerHistory.map(({ field }) => field),
    ["area"]
  );

  const confirmed = confirmProjectFact(corrected.context, "area");
  assert.equal(
    confirmed.projectFactLedger.area.userConfirmationStatus,
    "confirmed-by-user"
  );
  assert.equal(
    confirmed.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );
  assert.equal(
    confirmed.projectFactLedger.location.status,
    "conflicting-user-statement"
  );
});

test("correction wording without a meaningful value change does not confirm a fact", () => {
  const first = continueConversationRequest({
    text: "The floor area is 280 square metres.",
  });
  const repeated = continueConversationRequest({
    text: "Actually, the floor area is 280 square metres.",
    conversationContext: first.context,
  });

  assert.equal(repeated.context.projectFactLedger.area.status, "user-provided");
  assert.equal(
    repeated.context.projectFactLedger.area.userConfirmationStatus,
    "unconfirmed"
  );
  assert.equal(repeated.context.answerHistory.length, 0);
});

test("explicit confirmation is distinct from independent verification", () => {
  const first = continueConversationRequest({
    text: "The project is in Gqeberha.",
  });
  const repeated = continueConversationRequest({
    text: "The project is in Gqeberha.",
    conversationContext: first.context,
  });

  assert.equal(
    repeated.context.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );

  const confirmed = confirmProjectFact(repeated.context, "location");
  assert.equal(
    confirmed.projectFactLedger.location.userConfirmationStatus,
    "confirmed-by-user"
  );
  assert.equal(
    confirmed.projectFactLedger.location.verificationStatus,
    "not-independently-verified"
  );
  assert.throws(
    () => confirmProjectFact(confirmed, "missing"),
    /No project fact is available/
  );
});

test("conflicting project values cannot be confirmed until corrected", () => {
  const first = continueConversationRequest({
    text: "The project is in Gqeberha.",
  });
  const conflict = continueConversationRequest({
    text: "The project is in Pretoria.",
    conversationContext: first.context,
  });

  assert.throws(
    () => confirmProjectFact(conflict.context, "location"),
    /must be resolved/
  );
  assert.equal(conflict.context.projectFactLedger.location.status,
    "conflicting-user-statement");

  const corrected = continueConversationRequest({
    text: "Correction: the project location is Pretoria, not Gqeberha.",
    conversationContext: conflict.context,
  });
  assert.equal(corrected.context.projectFactLedger.location.status, "user-corrected");
  assert.equal(
    corrected.context.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );
});

test("ambiguous answers trigger follow-up instead of guessing", () => {
  const result = associateClarificationAnswer(
    "Something in the middle",
    [{ fieldId: "scopeDescription", question: "Clarify scope." }]
  );

  assert.deepEqual(result.answers, {});
  assert.equal(result.ambiguous.length, 1);
});

test("captures explicitly labelled project names and scope without treating them as verified", () => {
  const facts = extractProjectFacts(
    "Project name: Riverside Clinic. Scope of work is replace the roof covering."
  );

  assert.deepEqual(facts, {
    projectName: "Riverside Clinic",
    scopeDescription: "replace the roof covering",
  });
});

test("associates a plain clarification response only with the requested project name", () => {
  const result = associateClarificationAnswer(
    "Riverside Clinic",
    [{ fieldId: "projectName", question: "What is the project name?" }]
  );

  assert.deepEqual(result.answers, { projectName: "Riverside Clinic" });
  assert.deepEqual(result.ambiguous, []);
});

test("recognizes an objective change and prevents incompatible answer inheritance", () => {
  const context = createConversationContext();
  context.taskId = "boq-preparation";
  context.originalRequest = "Prepare a BOQ.";
  context.establishedAnswers = { area: "280", location: "Johannesburg" };

  const changedTask = currentTaskChange(
    "Actually, I want to analyse a contractor's tender quotation.",
    context
  );
  assert.equal(changedTask, "tender-analysis");

  const continuation = continueConversationRequest({
    text: "Actually, I want to analyse a contractor's tender quotation.",
    conversationContext: context,
  });
  assert.equal(continuation.taskChange, "tender-analysis");
  assert.deepEqual(continuation.context.establishedAnswers, {});
});

test("new conversation context contains no carried task or clarification state", () => {
  const context = createConversationContext();
  assert.equal(context.taskId, null);
  assert.equal(context.originalRequest, null);
  assert.deepEqual(context.history, []);
  assert.deepEqual(context.outstandingQuestions, []);
});
