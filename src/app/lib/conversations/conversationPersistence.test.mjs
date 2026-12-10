import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConversationTitle,
  restoreConversationTurns,
  serializeConversationContext,
} from "./conversationPersistence.js";

test("builds a bounded conversation title from the first message", () => {
  assert.equal(buildConversationTitle("  Prepare   a BOQ for my house. "), "Prepare a BOQ for my house.");
  assert.equal(buildConversationTitle("x".repeat(100)).length, 80);
  assert.equal(buildConversationTitle(" "), "New conversation");
});

test("restores ordered user and assistant messages as conversation turns", () => {
  const turns = restoreConversationTurns([
    { turnId: "t1", role: "user", content: "Prepare a BOQ" },
    {
      turnId: "t1",
      role: "assistant",
      content: "I can help.",
      followUp: "Where is the project?",
      displayDetails: {
        modelNotice: "The AI request limit was reached; retry later.",
        modelProvenance: [{ id: "deterministic-result", label: "Based on supplied inputs." }],
        externalResearch: {
          ok: true,
          message: "Published results are not independently verified.",
          sources: [{ title: "Source", url: "https://example.com/source", retrievedAt: "2026-12-09T12:00:00.000Z" }],
        },
      },
    },
    { turnId: "t2", role: "user", content: "It is in Durban." },
  ]);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].request, "Prepare a BOQ");
  assert.equal(turns[0].conversationResponse.message, "I can help.");
  assert.equal(turns[0].conversationResponse.followUp, "Where is the project?");
  assert.equal(turns[0].conversationResponse.modelNotice, "The AI request limit was reached; retry later.");
  assert.equal(turns[0].result.modelProvenance[0].label, "Based on supplied inputs.");
  assert.equal(turns[0].result.externalResearch.sources[0].title, "Source");
  assert.equal(turns[0].result.externalResearch.sources[0].url, "https://example.com/source");
  assert.equal(turns[0].result.externalResearch.message, "Published results are not independently verified.");
  assert.equal(turns[1].request, "It is in Durban.");
  assert.equal(turns[1].conversationResponse, undefined);
});

test("serializes conversation context without retaining non-JSON values", () => {
  const context = { projectName: "Test", omitted: undefined };
  assert.deepEqual(serializeConversationContext(context), { projectName: "Test" });
  const cyclic = {};
  cyclic.self = cyclic;
  assert.deepEqual(serializeConversationContext(cyclic), {});
});
