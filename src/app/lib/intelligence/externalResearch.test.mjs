import test from "node:test";
import assert from "node:assert/strict";
import { hasUsableExternalResearchSources, shouldAttemptConversationResearch, understandConversationIntent } from "./conversationAssistant.js";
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

test("automatically researches eligible QS education only when local knowledge is insufficient", () => {
  const contingency = submitConversationRequest({ text: "What is a contingency?" });
  assert.equal(contingency.intent.resolution, "not-found");
  assert.equal(shouldAttemptConversationResearch(contingency.intent), true);

  for (const text of [
    "What is a provisional sum?",
    "What is a prime cost sum?",
    "What are the differences between a variation and a daywork?",
    "What are current construction cost considerations?",
  ]) {
    const result = submitConversationRequest({ text });
    const shouldSearch = !["found", "curated-found"].includes(result.intent.resolution);
    assert.equal(shouldAttemptConversationResearch(result.intent, text), shouldSearch, text);
  }

  const answered = submitConversationRequest({ text: "What is a bill of quantities?" });
  assert.equal(shouldAttemptConversationResearch(answered.intent), false);
});

test("preserves explicit research requests and excludes greetings, calculations, drafting and BOQ edits", () => {
  const explicit = understandConversationIntent({ text: "Please research current construction regulations" });
  assert.equal(shouldAttemptConversationResearch(explicit), true);

  for (const text of [
    "Hello there",
    "What is 2 + 2?",
    "Calculate a rate analysis for concrete",
    "Draft a quotation for this work",
    "Add a wall item to my BOQ",
  ]) {
    const intent = understandConversationIntent({ text });
    assert.equal(shouldAttemptConversationResearch(intent, text), false, text);
  }
});

test("only usable source URLs with descriptive snippets count as external research", () => {
  assert.equal(hasUsableExternalResearchSources([
    { title: "Published guidance", url: "https://example.com/guidance", snippet: "Relevant guidance text" },
  ]), true);
  for (const sources of [
    [],
    [{ title: "Published guidance", url: "javascript:alert(1)", snippet: "Text" }],
    [{ title: "Untitled source", url: "https://example.com", snippet: "" }],
  ]) assert.equal(hasUsableExternalResearchSources(sources), false);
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
