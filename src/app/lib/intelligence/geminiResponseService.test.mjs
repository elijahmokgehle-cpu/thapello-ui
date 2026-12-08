import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GEMINI_MODEL, generateGeminiResponse } from "./geminiResponseService.js";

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
