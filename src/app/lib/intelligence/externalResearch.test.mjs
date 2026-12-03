import test from "node:test";
import assert from "node:assert/strict";
import { understandConversationIntent } from "./conversationAssistant.js";
import { submitConversationRequest } from "./conversationQsService.js";

test("recognizes current construction price and supplier research", () => {
  for (const text of [
    "Find current cement prices in Johannesburg",
    "Research brick suppliers and prices in Gauteng",
    "What are the current prices of Y12 reinforcing bars in South Africa?",
    "Find technical information for the specified roofing product",
    "Compare published supplier prices for concrete blocks",
  ]) {
    const intent = understandConversationIntent({ text });
    assert.equal(intent.intentId, "research-source-questions", text);
    assert.equal(intent.resolution, "external-research-request", text);
  }
});

test("keeps ordinary QS education and rate-analysis requests on their existing routes", () => {
  assert.equal(understandConversationIntent({ text: "What is a bill of quantities?" }).route, "education");
  assert.equal(understandConversationIntent({ text: "Prepare a rate analysis for concrete" }).intentId, "rate-analysis");
  assert.equal(understandConversationIntent({ text: "Research cement prices and prepare a BOQ for a house" }).intentId, "boq-preparation");
});

test("routes external research through the current conversation without rate-engine results", () => {
  const result = submitConversationRequest({
    text: "Find current cement prices in Johannesburg",
    projectContext: {},
  });
  assert.equal(result.intent.resolution, "external-research-request");
  assert.equal(result.conversationResponse.intentId, "research-source-questions");
  assert.equal(result.results?.rateAnalysis, undefined);
  assert.match(result.conversationResponse.message, /local registry|current standard|source/i);
});
