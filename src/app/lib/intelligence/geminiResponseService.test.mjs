import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GEMINI_MODEL, generateGeminiResponse } from "./geminiResponseService.js";
import { prepareAssistantContext } from "./openaiResponseService.js";

const validResponse = (overrides = {}) => ({
  intentCategory: "other",
  usedCapabilities: [],
  message: "Prepared response",
  followUp: null,
  usedEvidenceIds: ["local-response"],
  ...overrides,
});

const providerResponse = (value, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }),
});

test("uses Gemini generateContent with server authentication and structured JSON", async () => {
  let sent;
  const result = await generateGeminiResponse({
    request: " Explain this BOQ ",
    localResult: { conversationResponse: { message: "Local response" } },
    apiKey: "server-key",
    fetchImpl: async (url, options) => {
      sent = { url, options, body: JSON.parse(options.body) };
      return providerResponse(validResponse());
    },
  });

  assert.equal(sent.url, `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
  assert.equal(sent.options.method, "POST");
  assert.equal(sent.options.headers["x-goog-api-key"], "server-key");
  assert.equal(sent.options.headers.Authorization, undefined);
  assert.equal(sent.url.includes("server-key"), false);
  assert.equal(sent.options.cache, "no-store");
  assert.match(sent.body.systemInstruction.parts[0].text, /deterministic engine remains authoritative/i);
  assert.match(sent.body.systemInstruction.parts[0].text, /practical English/i);
  assert.match(sent.body.systemInstruction.parts[0].text, /never imply a successful search/i);
  assert.match(sent.body.contents[0].parts[0].text, /Explain this BOQ/);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(sent.body.generationConfig.responseJsonSchema.required, [
    "intentCategory", "usedCapabilities", "message", "followUp", "usedEvidenceIds",
  ]);
  assert.equal(result.message, "Prepared response");
  assert.deepEqual(result.usedEvidenceIds, ["local-response"]);
});

test("validates structured output against Thapello capabilities and evidence", async () => {
  const result = await generateGeminiResponse({
    request: "Explain the supplied answer",
    localResult: { conversationResponse: { message: "A provisional sum is an allowance." } },
    apiKey: "server-key",
    fetchImpl: async () => providerResponse(validResponse({
      message: " A provisional sum is an allowance. ",
      usedEvidenceIds: ["local-response", "local-response"],
    })),
  });
  assert.equal(result.message, "A provisional sum is an allowance.");
  assert.deepEqual(result.usedEvidenceIds, ["local-response"]);
});

test("passes verified external sources and internal QS knowledge separately into Gemini", async () => {
  let requestBody;
  await generateGeminiResponse({
    request: "What is a contingency?",
    localResult: {
      intent: { intentId: "general-qs-education" },
      conversationResponse: { message: "No sufficiently specific local entry was found." },
      knowledgeRetrieval: { entries: [{ id: "internal-a", topic: "QS guidance", definition: "Internal definition" }] },
      externalResearch: { ok: true, sources: [{
        title: "Published guidance",
        publisher: "example.org",
        url: "https://example.org/contingency",
        snippet: "Published description",
        publishedDate: "2026-11-30",
        retrievedAt: "2026-12-07T00:00:00.000Z",
        sourceType: "published web source; not independently verified",
      }] },
    },
    apiKey: "server-key",
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return providerResponse(validResponse({ usedEvidenceIds: ["local-response"] }));
    },
  });
  const context = JSON.parse(requestBody.contents[0].parts[0].text).applicationContext;
  assert.equal(context.knowledgeEntries[0].id, "internal-a");
  assert.equal(context.externalSources[0].url, "https://example.org/contingency");
  assert.equal(context.externalSources[0].publisher, "example.org");
  assert.equal(context.externalSources[0].publishedDate, "2026-11-30");
  assert.equal(context.externalSources[0].retrievedAt, "2026-12-07T00:00:00.000Z");
  assert.equal(context.externalSources[0].sourceType, "published web source; not independently verified");
  assert.ok(context.availableCapabilities.includes("qs-knowledge"));
  assert.ok(context.availableCapabilities.includes("external-research"));
});

test("sends bounded recent conversation facts and deterministic commercial context", async () => {
  let applicationContext;
  await generateGeminiResponse({
    request: "What about the previous certificate?",
    localResult: { intent: { intentId: "project-commercial-context" }, conversationResponse: { message: "I have the saved position." } },
    conversationHistory: [
      { role: "user", content: "Prepare the report." },
      { role: "assistant", content: "The report is ready for review." },
    ],
    projectFacts: [{ field: "location", value: "Johannesburg", source: "user-message", userConfirmationStatus: "confirmed-by-user", verificationStatus: "not-independently-verified" }],
    commercialContext: {
      asAt: "2026-12-09", period: "All saved records", totals: { certifiedNetPayable: "ZAR 800.00" },
      certificates: [{ number: "PC-2", status: "certified", replaces: "PC-1" }],
      limitations: ["Forecast final cost is unavailable."],
    },
    apiKey: "server-key",
    fetchImpl: async (_url, options) => {
      applicationContext = JSON.parse(options.body).contents[0].parts[0].text;
      return providerResponse(validResponse({ usedEvidenceIds: ["local-response", "saved-project-commercial-context"] }));
    },
  });
  const context = JSON.parse(applicationContext).applicationContext;
  assert.equal(context.recentConversation.length, 2);
  assert.equal(context.confirmedConversationFacts[0].verificationStatus, "not-independently-verified");
  assert.equal(context.savedProjectCommercialContext.totals.certifiedNetPayable, "ZAR 800.00");
  assert.ok(context.availableCapabilities.includes("project-commercial-context"));
});

test("keeps local guidance and deterministic results when external research is unavailable", async () => {
  let applicationContext;
  await generateGeminiResponse({
    request: "Explain the saved calculation",
    localResult: {
      intent: { intentId: "rate-analysis" },
      conversationResponse: { message: "The deterministic result is provisional." },
      internalKnowledge: { entries: [{ id: "local-entry", topic: "Rate analysis", definition: "Build a rate from measured inputs." }] },
      externalResearch: { ok: false, code: "research-timeout", message: "External research timed out. No findings were produced." },
      taskResult: {
        status: "assessed",
        understood: { taskId: "rate-analysis" },
        results: { rateAnalysis: { rateBuildUp: { status: "provisional", calculation: { currency: "ZAR", outputUnit: "m2", provisionalRate: 210, components: [] } } } },
      },
    },
    apiKey: "server-key",
    fetchImpl: async (_url, options) => {
      applicationContext = JSON.parse(options.body).contents[0].parts[0].text;
      return providerResponse(validResponse());
    },
  });
  const context = JSON.parse(applicationContext).applicationContext;
  assert.equal(context.localResponse, "The deterministic result is provisional.");
  assert.equal(context.knowledgeEntries[0].id, "local-entry");
  assert.equal(context.taskSummary.rateAnalysis.provisionalRate, 210);
  assert.deepEqual(context.externalSources, []);
  assert.deepEqual(context.externalResearchStatus, {
    status: "unavailable",
    sourceCount: 0,
    message: "External research timed out. No findings were produced.",
  });
});

test("bounds conversation history and rejects oversized commercial context", async () => {
  const context = prepareAssistantContext({
    localResult: { projectWorkflow: {
      projectId: "project-a", workflowContextId: "version-2", projectContext: { projectName: "Clinic", currency: "ZAR" },
      boqItemCount: 40,
      existingItems: Array.from({ length: 40 }, (_, index) => ({ id: `item-${index}`, name: `Item ${index}`, qty: index + 1, rate: 100 })),
    } },
    conversationHistory: Array.from({ length: 15 }, (_, index) => ({ role: "user", content: `turn-${index}` })),
  }).context;
  assert.equal(context.recentConversation.length, 10);
  assert.equal(context.recentConversation[0].content, "turn-5");
  assert.equal(context.currentProjectWorkflowContext.boqItemCount, 40);
  assert.equal(context.currentProjectWorkflowContext.boqItems.length, 20);
  assert.equal(context.currentProjectWorkflowContext.project.name, "Clinic");
  assert.throws(() => prepareAssistantContext({ localResult: {}, commercialContext: { data: "x".repeat(10001) } }), /commercial-context-too-large/);
});

test("keeps up to ten complete conversation exchanges for Gemini", () => {
  const history = [];
  for (let turn = 1; turn <= 12; turn += 1) {
    history.push(
      { turnId: `turn-${turn}`, role: "user", content: `User question ${turn}` },
      { turnId: `turn-${turn}`, role: "assistant", content: `Assistant answer ${turn}` },
    );
  }
  const context = prepareAssistantContext({ localResult: {}, conversationHistory: history }).context;
  assert.equal(context.recentConversation.length, 20);
  assert.equal(context.recentConversation[0].content, "User question 3");
  assert.equal(context.recentConversation.at(-1).content, "Assistant answer 12");
});

test("parses the response text without incorporating Gemini thought parts", async () => {
  const result = await generateGeminiResponse({
    request: "Help",
    localResult: {},
    apiKey: "server-key",
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [
        { thought: true, text: "internal reasoning that must not be surfaced" },
        { text: JSON.stringify(validResponse()) },
      ] } }] }),
    }),
  });
  assert.equal(result.message, "Prepared response");
});

test("rejects malformed, unsupported, and numerically unsupported responses", async () => {
  const generate = (payload) => generateGeminiResponse({
    request: "Explain the supplied answer",
    localResult: { conversationResponse: { message: "A provisional sum is an allowance." } },
    apiKey: "server-key",
    fetchImpl: async () => ({ ok: true, json: async () => payload }),
  });
  await assert.rejects(generate({ candidates: [{ content: { parts: [{ text: "not json" }] } }] }), /invalid-model-response/);
  await assert.rejects(generate({ candidates: [{ content: { parts: [{ text: JSON.stringify(validResponse({ usedCapabilities: ["guided-boq"] })) }] } }] }), /invalid-model-response/);
  await assert.rejects(generate({ candidates: [{ content: { parts: [{ text: JSON.stringify(validResponse({ message: "The rate is 42." })) }] } }] }), /unsupported-model-numeric-claim/);
});

test("unrelated conversation, project and BOQ numbers cannot authorize an unsupported claim", async () => {
  const taskContext = {
    intent: { intentId: "rate-analysis" },
    conversationResponse: { message: "The supplied calculation needs review." },
    taskResult: {
      status: "assessed",
      understood: { taskId: "rate-analysis" },
      results: { rateAnalysis: { rateBuildUp: {
        calculation: { currency: "ZAR", outputUnit: "m2", provisionalRate: 42, components: [] },
      } } },
    },
    projectWorkflow: {
      projectId: "project-a",
      projectContext: { projectName: "Project with unrelated area 42" },
      existingItems: [{ id: "item-42", name: "Concrete", qty: 42, rate: 42 }],
    },
  };
  await assert.rejects(generateGeminiResponse({
    request: "What is my confirmed rate?",
    localResult: taskContext,
    conversationHistory: [
      { role: "user", content: "The site area is 42 and another figure is 120." },
      { role: "assistant", content: "Those figures were user-provided." },
    ],
    apiKey: "server-key",
    fetchImpl: async () => providerResponse(validResponse({
      message: "The confirmed rate is 42 per m2.",
      usedEvidenceIds: ["local-response", "rate-analysis-calculation"],
    })),
  }), /unsupported-model-numeric-claim/);
});

test("allows a commercial figure only when its matching server evidence is cited", async () => {
  const commercialContext = {
    dataCompleteness: "complete",
    totals: { retentionOutstanding: "ZAR 800.00", revisedContractValue: "ZAR 4200.00" },
    verifiedNumericEvidence: [
      { id: "commercial-total:retentionOutstanding", label: "retentionOutstanding", value: "ZAR 800.00" },
      { id: "commercial-total:revisedContractValue", label: "revisedContractValue", value: "ZAR 4200.00" },
    ],
  };
  const result = await generateGeminiResponse({
    request: "How much retention is recorded?",
    localResult: { conversationResponse: { message: "The saved balance is available." } },
    commercialContext,
    apiKey: "server-key",
    fetchImpl: async () => providerResponse(validResponse({
      message: "The recorded retention outstanding is ZAR 800.00.",
      usedEvidenceIds: ["saved-project-commercial-context", "commercial-total:retentionOutstanding"],
    })),
  });
  assert.match(result.message, /ZAR 800\.00/);
  await assert.rejects(generateGeminiResponse({
    request: "How much retention is recorded?",
    localResult: { conversationResponse: { message: "The saved balance is available." } },
    commercialContext,
    apiKey: "server-key",
    fetchImpl: async () => providerResponse(validResponse({
      message: "The recorded retention outstanding is ZAR 4200.00.",
      usedEvidenceIds: ["saved-project-commercial-context", "commercial-total:retentionOutstanding"],
    })),
  }), /unsupported-model-numeric-claim/);
});

test("labels server-recomputed rate figures as based on unverified user inputs", async () => {
  let applicationContext;
  const result = await generateGeminiResponse({
    request: "Explain the supplied rate build-up",
    localResult: { conversationResponse: { message: "A provisional rate was calculated." } },
    serverCalculationEvidence: [{
      id: "server-calculation:rate",
      label: "provisional rate",
      value: "ZAR 100",
      verificationStatus: "server-recalculated from user-supplied inputs; source prices and applicability are not independently verified",
    }],
    apiKey: "server-key",
    fetchImpl: async (_url, options) => {
      applicationContext = JSON.parse(options.body).contents[0].parts[0].text;
      return providerResponse(validResponse({
        message: "Thapello recomputed a provisional rate of ZAR 100.00 from your supplied inputs; source prices remain unverified.",
        usedEvidenceIds: ["local-response", "server-calculation:rate"],
      }));
    },
  });
  const context = JSON.parse(applicationContext).applicationContext;
  assert.equal(context.verifiedNumericEvidence[0].verificationStatus.includes("not independently verified"), true);
  assert.match(result.message, /ZAR 100\.00/);
});

test("sanitizes provider errors while preserving status for the route", async () => {
  await assert.rejects(generateGeminiResponse({
    request: "Help",
    localResult: {},
    apiKey: "server-key",
    fetchImpl: async () => ({ ok: false, status: 429, text: async () => "private provider details" }),
  }), (error) => {
    assert.equal(error.message, "model-provider-request-failed");
    assert.equal(error.status, 429);
    assert.equal(error.message.includes("private provider details"), false);
    return true;
  });
});

test("propagates aborts and does not call the provider without an API key", async () => {
  let called = false;
  await assert.rejects(generateGeminiResponse({ request: "Help", localResult: {}, fetchImpl: async () => { called = true; } }), /model-not-configured/);
  assert.equal(called, false);

  const abortError = new Error("aborted");
  abortError.name = "AbortError";
  await assert.rejects(generateGeminiResponse({
    request: "Help",
    localResult: {},
    apiKey: "server-key",
    signal: AbortSignal.abort(),
    fetchImpl: async (_url, options) => {
      assert.equal(options.signal.aborted, true);
      throw abortError;
    },
  }), (error) => error.name === "AbortError");
});
