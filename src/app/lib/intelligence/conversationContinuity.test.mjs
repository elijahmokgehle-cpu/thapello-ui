import test from "node:test";
import assert from "node:assert/strict";
import {
  associateClarificationAnswer,
  continueConversationRequest,
  createConversationContext,
  currentTaskChange,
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
});

test("ambiguous answers trigger follow-up instead of guessing", () => {
  const result = associateClarificationAnswer(
    "Something in the middle",
    [{ fieldId: "scopeDescription", question: "Clarify scope." }]
  );

  assert.deepEqual(result.answers, {});
  assert.equal(result.ambiguous.length, 1);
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
