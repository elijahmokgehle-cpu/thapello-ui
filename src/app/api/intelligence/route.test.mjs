import test from "node:test";
import assert from "node:assert/strict";
import { createIntelligencePostHandler } from "./route.js";

const request = (body, token = "valid-token") => new Request("https://thapello.test/api/intelligence", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

test("requires a verified Firebase user before calling the model", async () => {
  let generated = false;
  const handler = createIntelligencePostHandler({
    verifyToken: async () => null,
    getApiKey: () => "key",
    generate: async () => { generated = true; },
  });
  const response = await handler(request({ request: "Hello", localResult: {} }));
  assert.equal(response.status, 401);
  assert.equal(generated, false);
});

test("reports missing credentials and keeps the local workflow available", async () => {
  const handler = createIntelligencePostHandler({
    verifyToken: async () => ({ uid: "user-1" }),
    getApiKey: () => "",
    generate: async () => assert.fail("must not call provider"),
  });
  const response = await handler(request({ request: "Explain BOQ", localResult: {} }));
  const payload = await response.json();
  assert.equal(response.status, 503);
  assert.equal(payload.code, "model-not-configured");
  assert.match(payload.message, /local QS response remains available/);
});

test("validates and forwards only an authenticated application request", async () => {
  const called = [];
  const handler = createIntelligencePostHandler({
    verifyToken: async (token) => token === "valid-token" ? { uid: "user-1" } : null,
    getApiKey: () => "secret",
    getModel: () => "gemini-test-model",
    generate: async (args) => {
      called.push(args);
      return { message: "Prepared response", followUp: null, usedEvidenceIds: ["local-response"] };
    },
  });
  const response = await handler(request({ request: "Explain BOQ", localResult: { conversationResponse: { message: "Existing result" } } }));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload.assistantResponse, { message: "Prepared response", followUp: null, usedEvidenceIds: ["local-response"] });
  assert.equal(called.length, 1);
  assert.equal(called[0].apiKey, "secret");
  assert.equal(called[0].model, "gemini-test-model");
  assert.equal(JSON.stringify(payload).includes("secret"), false);
});

test("rejects malformed and oversized requests", async () => {
  const handler = createIntelligencePostHandler({
    verifyToken: async () => ({ uid: "user-1" }),
    getApiKey: () => "key",
    generate: async () => assert.fail("invalid requests must not call provider"),
  });
  assert.equal((await handler(request("{"))).status, 400);
  assert.equal((await handler(request({ request: "", localResult: {} }))).status, 400);
  assert.equal((await handler(request({ request: "x".repeat(2001), localResult: {} }))).status, 400);
  assert.equal((await handler(request("x".repeat(30001)))).status, 413);
});

test("sanitizes provider errors and distinguishes timeout", async () => {
  const server = (generate) => createIntelligencePostHandler({
    verifyToken: async () => ({ uid: "user-1" }),
    getApiKey: () => "key",
    generate,
  });
  const failed = await server(async () => { throw new Error("secret provider response"); })(request({ request: "Help", localResult: {} }));
  assert.equal(failed.status, 502);
  assert.equal((await failed.text()).includes("secret provider"), false);
  const timeout = await server(async () => { const error = new Error("timeout"); error.name = "AbortError"; throw error; })(request({ request: "Help", localResult: {} }));
  assert.equal(timeout.status, 504);
});
