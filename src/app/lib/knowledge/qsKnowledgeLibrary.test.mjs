import test from "node:test";
import assert from "node:assert/strict";
import {
  getQsKnowledgeEntriesByIds,
  listQsKnowledgeEntries,
  searchQsKnowledge,
} from "./qsKnowledgeLibrary.js";
import { submitConversationRequest } from "../intelligence/conversationQsService.js";

test("local QS library entries are structured, attributed, and defensively copied", () => {
  const entries = listQsKnowledgeEntries();
  assert.ok(entries.length >= 25 && entries.length <= 40);
  assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
  for (const entry of entries) {
    assert.ok(entry.id && entry.category && entry.topic && entry.definition);
    assert.ok(entry.application && Array.isArray(entry.aliases) && Array.isArray(entry.keywords));
    assert.ok(entry.considerations && entry.relatedConcepts && entry.source?.name);
    assert.equal(entry.source.type, "curated-editorial");
    assert.equal(entry.source.reference, null);
    assert.equal(entry.verificationStatus, "not-independently-verified");
    assert.equal(entry.professionalReviewStatus, "awaiting-professional-review");
  }
  entries[0].aliases.push("mutated");
  assert.equal(listQsKnowledgeEntries()[0].aliases.includes("mutated"), false);
});

test("deterministic retrieval covers QS, BOQ, measurement, construction, and commercial topics", () => {
  for (const [query, id] of [
    ["What is a bill of quantities?", "bill-of-quantities"],
    ["How do I assess project scope?", "scope-of-work"],
    ["Explain provisional sums", "provisional-sums"],
    ["markup versus margin", "markup-and-margin"],
    ["rate analysis methodology", "rate-build-up-methodology"],
    ["reinforcement in concrete", "reinforcement"],
  ]) {
    const result = searchQsKnowledge(query);
    assert.equal(result.status, "found", query);
    assert.ok(result.entries.some((entry) => entry.id === id), query);
  }
  assert.equal(searchQsKnowledge("abracadabra zyxwv").status, "no-results");
  assert.equal(getQsKnowledgeEntriesByIds(["missing"]).length, 0);
});

test("ranks the main topic first and returns Priority 5-ready source and relevance metadata", () => {
  const result = searchQsKnowledge("How should I assess a subcontractor quotation?");
  assert.equal(result.status, "found");
  assert.equal(result.intent, "internal-qs-knowledge-retrieval");
  assert.equal(result.topic, "tender-analysis");
  assert.equal(result.entries[0].id, "tender-analysis");
  assert.equal(result.rankedEntries[0].entryId, "tender-analysis");
  assert.ok(result.rankedEntries[0].relevanceScore > 0);
  assert.ok(result.rankedEntries[0].sourceIds.includes("thapello-qs-editorial-library"));
  assert.equal(result.rankedEntries[0].verificationStatus, "not-independently-verified");
  assert.ok(result.limitations.length > 0);
});

test("recognizes QS alternatives and retrieves related subject entries", () => {
  const prelims = searchQsKnowledge("What are prelims?");
  assert.ok(prelims.entries.some((entry) => entry.id === "preliminaries"));
  const pcSum = searchQsKnowledge("What does a PC sum mean?");
  assert.ok(pcSum.entries.some((entry) => entry.id === "prime-cost-sums"));
  const masonry = searchQsKnowledge("Explain masonry work");
  assert.ok(masonry.entries.some((entry) => entry.id === "brickwork-and-blockwork"));
  const related = searchQsKnowledge("How do I analyse a brickwork rate?");
  assert.ok(related.entries.some((entry) => entry.id === "brickwork-and-blockwork"));
  assert.ok(related.entries.some((entry) => entry.id === "rate-analysis" || entry.id === "rate-build-up-methodology"));
});

test("education answers use curated entries and preserve entry provenance for follow-ups", () => {
  const first = submitConversationRequest({ text: "Explain preliminaries in a BOQ." });
  assert.equal(first.conversationResponse.knowledgeSource, "curated-local-library");
  assert.ok(first.conversationResponse.knowledgeEntryIds.includes("preliminaries"));
  assert.match(first.conversationResponse.message, /not independently verified/i);

  const followUp = submitConversationRequest({
    text: "Give me an example.",
    conversationContext: first.conversationContext,
  });
  assert.equal(followUp.conversationResponse.knowledgeSource, "curated-local-library");
  assert.match(followUp.conversationResponse.message, /site office/i);
});

test("follow-up education can change to a specific related concept without repeating the old topic", () => {
  const first = submitConversationRequest({ text: "Explain rate analysis." });
  const followUp = submitConversationRequest({
    text: "What about labour productivity?",
    conversationContext: first.conversationContext,
  });
  assert.equal(followUp.conversationResponse.knowledgeSource, "curated-local-library");
  assert.ok(followUp.conversationResponse.knowledgeEntryIds.includes("productivity"));

  const newTopic = submitConversationRequest({
    text: "What is a BOQ?",
    conversationContext: first.conversationContext,
  });
  assert.ok(newTopic.conversationResponse.knowledgeEntryIds.includes("bill-of-quantities"));
});

test("keeps internal knowledge separate while combining a QS explanation with Priority 3 research", () => {
  const result = submitConversationRequest({
    text: "Explain how cement is used in a concrete rate analysis and research current supplier prices.",
  });
  assert.equal(result.intent.resolution, "external-research-request");
  assert.equal(result.knowledgeRetrieval.intent, "internal-qs-knowledge-retrieval");
  assert.ok(result.knowledgeRetrieval.entries.length > 0);
  assert.ok(result.internalKnowledge.entries.length > 0);
  assert.equal(result.internalKnowledge.entries[0].source.type, "curated-editorial");
  assert.equal(result.internalKnowledge.entries[0].verificationStatus, "not-independently-verified");
  assert.equal(result.results?.rateAnalysis, undefined);
});

test("natural QS explanations answer from relevant entries and disclose knowledge gaps", () => {
  for (const [text, entryId] of [
    ["Explain a provisional sum.", "provisional-sums"],
    ["What is the difference between markup and margin?", "markup-and-margin"],
    ["What information do I need before measuring brickwork?", "brickwork-and-blockwork"],
  ]) {
    const response = submitConversationRequest({ text }).conversationResponse;
    assert.equal(response.knowledgeSource, "curated-local-library", text);
    assert.ok(response.knowledgeEntryIds.includes(entryId), text);
  }

  const unknown = submitConversationRequest({ text: "What is a quasar coefficient?" }).conversationResponse;
  assert.equal(unknown.evidenceClass, "not-established");
  assert.match(unknown.message, /don't have a sufficiently specific local QS knowledge entry/i);
  assert.doesNotMatch(unknown.message, /SANS\s*\d|JBCC\s*\d|standard\s+clause/i);
});

test("curated explanations do not intercept explicit BOQ preparation or rate build-up tasks", () => {
  const boq = submitConversationRequest({ text: "Prepare a BOQ for a small house." });
  const rate = submitConversationRequest({ text: "How do I build up a concrete rate?" });
  assert.equal(boq.understood.taskId, "boq-preparation");
  assert.equal(rate.understood.taskId, "rate-analysis");
});
