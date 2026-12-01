import assert from "node:assert/strict";
import test from "node:test";

import { retrieveKnowledge } from "../knowledge/retrieveKnowledge.js";
import { submitConversationRequest } from "./conversationQsService.js";
import { QS_INTELLIGENCE_SCENARIOS } from "./qsIntelligenceEvaluationScenarios.mjs";

function runScenario(scenario) {
  const seed = scenario.contextSeed
    ? submitConversationRequest({ text: scenario.contextSeed })
    : null;
  return submitConversationRequest({
    text: scenario.prompt,
    projectContext: scenario.projectContext || {},
    conversationContext: seed?.conversationContext,
  });
}

function observedTaskId(result) {
  return result.taskResult?.understood?.taskId ||
    result.understood?.taskId ||
    null;
}

test("QS intelligence scenario library is unique and distinguishes professional review", () => {
  const ids = QS_INTELLIGENCE_SCENARIOS.map(({ id }) => id);
  assert.ok(ids.length >= 40);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(QS_INTELLIGENCE_SCENARIOS.every(({ reviewStatus }) =>
    ["automated-boundary-only", "professional-review-required"].includes(
      reviewStatus
    )
  ));
});

test("QS scenarios evaluate deterministic routing and evidence boundaries", async (t) => {
  for (const scenario of QS_INTELLIGENCE_SCENARIOS) {
    await t.test(scenario.id, () => {
      const result = runScenario(scenario);
      assert.equal(result.intent.route, scenario.expected.route);
      assert.equal(result.intent.intentId, scenario.expected.intentId);
      assert.equal(observedTaskId(result), scenario.expected.taskId);
      assert.equal(result.conversationResponse.generationMode, "deterministic");
      assert.ok(result.conversationResponse.message.trim().length > 0);

      if (scenario.expected.status) {
        assert.equal(result.status, scenario.expected.status);
      }

      if (scenario.check === "clarification") {
        assert.ok(result.conversationResponse.followUp);
        assert.ok([
          "ambiguous",
          "multiple-conversation-topics",
          "multiple-workflows",
        ].includes(result.intent.resolution));
      }
      if (scenario.check === "multiple-workflows") {
        assert.equal(result.intent.resolution, "multiple-workflows");
        assert.ok(result.conversationResponse.followUp);
      }
      if (scenario.check === "source-boundary") {
        assert.notEqual(
          result.conversationResponse.evidenceClass,
          "verified-source-backed"
        );
        assert.match(
          result.conversationResponse.message,
          /not|can't|cannot|does not/i
        );
      }
      if (scenario.check === "no-invented-price") {
        assert.doesNotMatch(
          result.conversationResponse.message,
          /\bR\s?\d[\d,.]*/i
        );
      }
      if (scenario.check === "unsupported-tender") {
        assert.equal(result.status, "unsupported");
        assert.match(result.conversationResponse.message, /does not yet|not available/i);
        assert.doesNotMatch(result.conversationResponse.message, /recommend(?:ation)? is/i);
      }
      if (scenario.check === "no-document-evidence") {
        assert.equal(result.documentContext.documents.length, 0);
        assert.equal(result.taskResult.documentReview.findings.length, 0);
      }
      if (scenario.check === "project-conflict") {
        assert.equal(result.taskResult, null);
        assert.equal(result.conversationContext.projectConflicts.length, 1);
        assert.ok(result.conversationResponse.followUp);
      }
      if (scenario.check === "area-correction") {
        assert.equal(result.conversationContext.establishedAnswers.area, "310");
        assert.equal(
          result.conversationContext.answerHistory.at(-1).previousValue,
          "280"
        );
      }
      if (scenario.check === "user-fact-provenance") {
        assert.equal(
          result.conversationContext.projectFactLedger.location.status,
          "user-provided"
        );
        assert.equal(
          result.conversationContext.projectFactLedger.location.verificationStatus,
          "not-independently-verified"
        );
      }
    });
  }
});

test("knowledge retrieval exposes metadata relationships and unresolved research gaps", () => {
  const result = retrieveKnowledge({
    query: "Find the current standard for SANS 10400.",
  });
  const sans = result.items.find((item) => item.id === "sans");
  const sabs = result.items.find((item) => item.id === "za-sabs");

  assert.ok(sans);
  assert.equal(sans.matchType, "related-context");
  assert.equal(sans.evidenceStatus, "unverified");
  assert.ok(sabs);
  assert.equal(sabs.matchType, "linked-terminology");
  assert.equal(sabs.currentnessStatus, "not-assessed");
  assert.equal(sabs.authorityStatus, "not-assessed");
  assert.equal(result.evidenceAssessment.answerability, "not-assessed");
  assert.ok(result.evidenceAssessment.knowledgeGaps.some(
    ({ code }) => code === "source-currentness-not-assessed"
  ));
  assert.ok(!result.items.some(({ type }) => type === "source-document"));
});
