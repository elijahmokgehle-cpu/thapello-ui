import test from "node:test";
import assert from "node:assert/strict";
import {
  CONVERSATION_MODEL_PROVIDER_STATUS,
  composeConversationalResponse,
  preserveResponseWhenModelUnavailable,
  preserveResponseWhenResearchUnavailable,
  shouldAttemptConversationResearch,
  understandConversationIntent,
} from "./conversationAssistant.js";
import { submitConversationRequest } from "./conversationQsService.js";

test("a QS definition receives a direct conversational explanation, not a task report", () => {
  const result = submitConversationRequest({
    text: "What is a Bill of Quantities and how does it help a small contractor price a house?",
  });

  assert.equal(result.intent.intentId, "general-qs-education");
  assert.equal(result.understood, undefined);
  assert.match(result.conversationResponse.message, /schedule of construction work items/i);
  assert.match(result.conversationResponse.message, /tender review and cost tracking/i);
  assert.equal(result.conversationResponse.evidenceClass, "general-construction-knowledge");
});

test("ambiguous PC and partial prime-cost questions request context instead of choosing a meaning", () => {
  for (const text of ["What does PC mean?", "What is prime cost?"]) {
    const result = submitConversationRequest({ text });
    assert.equal(result.intent.route, "education");
    assert.equal(result.intent.resolution, "ambiguous");
    assert.match(result.conversationResponse.followUp, /context|contract|role|amount/i);
  }
});

test("common rate-analysis phrasings route to the existing deterministic rate task", () => {
  const requests = [
    "Can you help me price this?",
    "How much should I allow for this work?",
    "What would be a reasonable rate?",
    "What is the current market rate for concrete?",
    "Can you break down the cost of this activity?",
    "How do I build up a concrete rate?",
  ];

  requests.push(
    "What is a reasonable way to analyse the rate for laying concrete blocks?",
    "What cost components should I consider for this work?",
  );

  for (const text of requests) {
    const intent = understandConversationIntent({ text });
    assert.equal(intent.intentId, "rate-analysis", text);
    assert.equal(intent.route, "qs-task", text);
  }
});

test("rate result explanations distinguish null, undefined, zero, provisional, and final rates", () => {
  const explain = (calculation) => composeConversationalResponse({
    text: "Explain the components in that rate build-up.",
    intent: { intentId: "follow-up", route: "follow-up", followUpKind: "result-explanation" },
    result: {
      status: "assessed",
      understood: { taskId: "rate-analysis" },
      results: { rateAnalysis: { rateBuildUp: { status: "provisional", calculation: { currency: "ZAR", outputUnit: "m2", components: [], ...calculation } } } },
    },
  });

  const nullFinal = explain({ rate: null, provisionalRate: 210 });
  assert.match(nullFinal.message, /provisional ZAR 210\.00 per m2/);
  assert.match(nullFinal.message, /not a confirmed rate/);

  const undefinedFinal = explain({ rate: undefined, provisionalRate: 210 });
  assert.match(undefinedFinal.message, /provisional ZAR 210\.00 per m2/);

  const finalZero = explain({ rate: 0, provisionalRate: null });
  assert.match(finalZero.message, /calculated result was ZAR 0\.00 per m2/);
  assert.doesNotMatch(finalZero.message, /provisional ZAR/);

  const provisionalZero = explain({ rate: null, provisionalRate: 0 });
  assert.match(provisionalZero.message, /provisional ZAR 0\.00 per m2/);

  const noTotal = explain({ rate: null, provisionalRate: undefined });
  assert.match(noTotal.message, /no supported total rate is available/);
  assert.match(noTotal.message, /no value has been inferred/);
});

test("BOQ review and pricing requests route to distinct existing specialist workflows", () => {
  const review = understandConversationIntent({
    text: "Review these BOQ items and identify potential commercial risks.",
  });
  const pricing = understandConversationIntent({
    text: "Check the pricing in my BOQ and identify unpriced items.",
  });

  assert.equal(review.taskId, "boq-review");
  assert.equal(pricing.taskId, "boq-pricing");
});

test("intent routing covers project, document, cost, risk, source, contract, VE and deliverable requests", () => {
  const cases = [
    ["Prepare a BOQ for a residential building.", "boq-preparation"],
    ["Review the drawings and specifications for differences.", "document-project-information-analysis"],
    ["Prepare a project cost estimate.", "cost-planning-estimating"],
    ["Create a cost plan for the project.", "cost-planning-estimating"],
    ["Identify commercial risks in the project.", "risk-identification"],
    ["Find the current standard for this requirement.", "research-source-questions"],
    ["How should I administer the JBCC contract?", "contract-commercial-management"],
    ["Compare options in a value engineering review.", "value-engineering"],
    ["What should I consider before building a small house?", "project-planning"],
    ["Draft an assessment report.", "professional-deliverable"],
    ["Prepare a project brief for this project.", "professional-deliverable"],
    ["How do I place concrete?", "construction-technical-explanation"],
  ];

  for (const [text, expected] of cases) {
    assert.equal(
      understandConversationIntent({ text }).intentId,
      expected,
      text
    );
  }
});

test("external research is explicit and ordinary supported QS definitions stay internal", () => {
  const definition = submitConversationRequest({ text: "What is a Bill of Quantities?" });
  assert.equal(shouldAttemptConversationResearch(definition.intent, "What is a Bill of Quantities?"), false);

  const explicitPriceSearch = submitConversationRequest({
    text: "Find current cement prices in practice.",
  });
  assert.equal(explicitPriceSearch.intent.resolution, "external-research-request");
  assert.equal(shouldAttemptConversationResearch(explicitPriceSearch.intent, "Find current cement prices in practice."), true);
});

test("mixed workflow requests are clarified before either workflow runs", () => {
  const result = submitConversationRequest({
    text: "Review tender documents for scope gaps.",
  });

  assert.equal(result.status, "clarification-required");
  assert.match(result.conversationResponse.followUp, /outcome|which/i);
  assert.equal(result.conversationResponse.evidenceClass, "intent-ambiguous");
});

test("BOQ follow-ups retain the task objective and use the latest message as the engine request", () => {
  const first = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
  });
  const followUp = submitConversationRequest({
    text: "What about roofing?",
    conversationContext: first.conversationContext,
  });

  assert.equal(followUp.understood.taskId, "boq-preparation");
  assert.equal(followUp.requested.text, "What about roofing?");
  assert.match(followUp.conversationResponse.message, /roofing.*candidate for scope review/i);
  assert.match(followUp.conversationResponse.followUp, /drawings or specifications for roofing/i);
  assert.equal(
    followUp.conversationContext.originalRequest,
    "Help me prepare a BOQ for a residential building."
  );
  assert.equal(
    followUp.conversationContext.history.at(-2).text,
    "What about roofing?"
  );
  assert.equal(
    followUp.conversationContext.history.at(-1).text,
    followUp.conversationResponse.message
  );
});

test("BOQ preparation starts collaboratively without requiring drawings", () => {
  const response = submitConversationRequest({
    text: "Please help me prepare a BOQ.",
  }).conversationResponse.message;

  assert.match(response, /Absolutely, I can work through the BOQ with you/i);
  assert.match(response, /step by step/i);
  assert.doesNotMatch(response, /provide .*drawings/i);
});

test("project facts are retained as user-provided and not independently verified", () => {
  const result = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential house in Johannesburg, about 280 square metres.",
  });
  const context = result.conversationContext;

  assert.equal(context.projectInformation.projectType, "Residential");
  assert.equal(context.projectInformation.location, "Johannesburg");
  assert.equal(context.projectInformation.area, "280");
  assert.equal(context.projectFactLedger.location.status, "user-provided");
  assert.equal(
    context.projectFactLedger.location.verificationStatus,
    "not-independently-verified"
  );
});

test("blank form fields do not conflict with project facts supplied in the conversation", () => {
  const result = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential house in Johannesburg.",
    projectContext: {
      projectType: "",
      location: "",
      area: "",
    },
  });

  assert.equal(result.taskResult.understood.taskId, "boq-preparation");
  assert.deepEqual(result.conversationContext.projectConflicts, []);
  assert.equal(result.conversationContext.projectInformation.location, "Johannesburg");
});

test("a changed project detail is clarified instead of silently overriding project context", () => {
  const result = submitConversationRequest({
    text: "Prepare a BOQ for a house in Johannesburg.",
    projectContext: { location: "Pretoria" },
  });

  assert.equal(result.understood, undefined);
  assert.equal(result.conversationContext.projectInformation.location, undefined);
  assert.deepEqual(
    result.conversationContext.projectFactLedger.location.conflictingValues
      .map(({ value }) => value),
    ["Pretoria", "Johannesburg"]
  );
  assert.equal(result.conversationContext.projectConflicts[0].newValue, "Johannesburg");
  assert.match(result.conversationResponse.followUp, /Pretoria.*Johannesburg/);
});

test("a task change clears task-specific answers but retains reusable project facts", () => {
  const first = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential house in Johannesburg, about 280 square metres.",
  });
  const next = submitConversationRequest({
    text: "Please analyse a contractor's tender quotation.",
    conversationContext: {
      ...first.conversationContext,
      establishedAnswers: { scopeDescription: "House works" },
    },
  });

  assert.equal(next.status, "unsupported");
  assert.deepEqual(next.conversationContext.establishedAnswers, {});
  assert.equal(next.conversationContext.projectInformation.area, "280");
  assert.equal(next.conversationContext.projectInformation.location, "Johannesburg");
});

test("education and ambiguous requests do not silently replace the active task", () => {
  const first = submitConversationRequest({ text: "Prepare a BOQ." });
  const definition = submitConversationRequest({
    text: "What is tender analysis?",
    conversationContext: first.conversationContext,
  });
  assert.equal(definition.taskResult, null);
  assert.equal(definition.conversationContext.taskId, "boq-preparation");
  assert.equal(
    definition.conversationContext.originalRequest,
    "Prepare a BOQ."
  );
  assert.equal(
    definition.conversationContext.latestStatus,
    first.conversationContext.latestStatus
  );

  const ambiguous = submitConversationRequest({
    text: "Review tender documents for scope gaps.",
    conversationContext: definition.conversationContext,
  });
  assert.equal(ambiguous.status, "clarification-required");
  assert.equal(ambiguous.conversationContext.taskId, "boq-preparation");
  assert.equal(
    ambiguous.conversationContext.originalRequest,
    "Prepare a BOQ."
  );
});

test("clarification questions are not repeated after already being asked", () => {
  const first = submitConversationRequest({ text: "Prepare a BOQ." });
  const second = submitConversationRequest({
    text: "I don't have that information yet.",
    conversationContext: first.conversationContext,
  });

  assert.ok(first.conversationResponse.followUp);
  assert.notEqual(
    second.conversationResponse.followUp,
    first.conversationResponse.followUp
  );
});

test("tender evaluation and current-source requests do not overstate available capability", () => {
  const tender = submitConversationRequest({
    text: "Compare the contractor quotations.",
  });
  assert.equal(tender.status, "unsupported");
  assert.match(tender.conversationResponse.message, /does not yet normalize/i);
  assert.doesNotMatch(tender.conversationResponse.message, /recommend(?:ation)? is/i);

  const source = submitConversationRequest({
    text: "Find the current standard for SANS 10400.",
  });
  assert.match(source.conversationResponse.message, /can't confirm|local registry/i);
  assert.match(
    source.conversationResponse.message,
    /individual (?:source )?documents/i
  );
});

test("provider status remains explicit and no model-generated result is implied", () => {
  assert.equal(CONVERSATION_MODEL_PROVIDER_STATUS, "gemini-configurable");
  const result = submitConversationRequest({
    text: "How do I build up a concrete rate?",
  });
  assert.equal(result.conversationResponse.generationMode, "deterministic");
  assert.match(result.conversationResponse.message, /won't add live market prices/i);
});

test("Tavily failure preserves useful internal guidance and states that no search completed", () => {
  const fallback = preserveResponseWhenResearchUnavailable({
    message: "A retention release is recorded separately from a payment.",
    followUp: "Do you have a saved certificate?",
    evidenceClass: "general-construction-knowledge",
  }, "External research could not be completed; no web sources were retrieved.");
  assert.match(fallback.message, /retention release is recorded separately/i);
  assert.equal(fallback.researchNotice, "External research could not be completed; no web sources were retrieved.");
  assert.equal(fallback.followUp, "Do you have a saved certificate?");
  assert.equal(fallback.evidenceClass, "external-research-unavailable");
});

test("Gemini fallback retains the local QS answer and explains that no model answer was produced", () => {
  const fallback = preserveResponseWhenModelUnavailable({
    message: "The deterministic result is provisional.",
    evidenceClass: "rate-analysis-provisional",
  });
  assert.match(fallback.message, /deterministic result is provisional/i);
  assert.match(fallback.modelNotice, /model-assisted explanation could not be completed/i);
  assert.match(fallback.modelNotice, /local QS response remains available/i);
  assert.equal(fallback.evidenceClass, "rate-analysis-provisional");
});
