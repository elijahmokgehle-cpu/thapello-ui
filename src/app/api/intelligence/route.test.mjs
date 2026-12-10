import test from "node:test";
import assert from "node:assert/strict";
import { createIntelligencePostHandler, requestNeedsCommercialContext } from "./route.js";

const request = (body, token = "valid-token") => new Request("https://thapello.test/api/intelligence", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const createTestHandler = (options = {}) => createIntelligencePostHandler({
  verifyToken: async () => ({ uid: "user-a" }),
  getApiKey: () => "test-key",
  getDb: () => ({}),
  checkAccountAccess: async () => true,
  reserveUsage: async () => ({ allowed: true }),
  getProjectContext: async ({ projectId }) => ({
    projectId,
    projectContext: { projectName: "Saved Clinic" },
    existingItems: [{ id: "saved-item", name: "Concrete", qty: 4, rate: 100 }],
    boqItemCount: 1,
  }),
  ...options,
});

test("requires a verified Firebase user before calling the model", async () => {
  let generated = false;
  const handler = createTestHandler({
    verifyToken: async () => null,
    getApiKey: () => "key",
    generate: async () => { generated = true; },
  });
  const response = await handler(request({ request: "Hello", localResult: {} }));
  assert.equal(response.status, 401);
  assert.equal(generated, false);
});

test("blocks disabled accounts before reserving AI usage or calling the model", async () => {
  let reserved = false;
  const handler = createTestHandler({
    checkAccountAccess: async () => false,
    reserveUsage: async () => { reserved = true; return { allowed: true }; },
    generate: async () => assert.fail("disabled account must not call the model"),
  });
  const response = await handler(request({ request: "Explain BOQ", localResult: {} }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "account-disabled");
  assert.equal(reserved, false);
});

test("reports missing credentials and keeps the local workflow available", async () => {
  const handler = createTestHandler({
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
  const handler = createTestHandler({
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
  const handler = createTestHandler({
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
  const server = (generate) => createTestHandler({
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

test("loads owned project context and persisted conversation history before Gemini", async () => {
  let generated;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "verified-user" }),
    getApiKey: () => "key",
    getDb: () => ({ server: "db" }),
    getConversationContext: async (input) => {
      assert.equal(input.uid, "verified-user");
      assert.equal(input.conversationId, "conversation-1");
      return {
        history: [
          { role: "user", content: "How much retention is recorded for my project?" },
          { role: "assistant", content: "The saved context contains the current retention balance." },
        ],
        projectFacts: [],
        associatedProjectId: "project-1",
      };
    },
    getCommercialContext: async (input) => {
      assert.equal(input.uid, "verified-user");
      assert.equal(input.projectId, "project-1");
      return { totals: { retentionOutstanding: "ZAR 200.00" } };
    },
    generate: async (input) => { generated = input; return { message: "Prepared response" }; },
  });
  const response = await handler(request({
    request: "What about that balance?", localResult: {}, projectId: "project-1",
    conversationId: "conversation-1", turnId: "turn-1",
  }));
  assert.equal(response.status, 200);
  assert.equal(generated.conversationHistory[0].content, "How much retention is recorded for my project?");
  assert.equal(generated.commercialContext.totals.retentionOutstanding, "ZAR 200.00");
});

test("does not call Gemini when selected project ownership cannot be verified", async () => {
  let generated = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "verified-user" }),
    getApiKey: () => "key",
    getDb: () => ({}),
    getCommercialContext: async ({ uid, projectId }) => {
      assert.equal(uid, "verified-user");
      assert.equal(projectId, "project-1");
      const error = new Error("The project is unavailable to this account.");
      error.status = 404;
      error.code = "project-not-found";
      throw error;
    },
    getProjectContext: async () => ({ projectId: "project-1" }),
    generate: async () => { generated = true; },
  });
  const response = await handler(request({ request: "How is this project performing financially?", localResult: {}, projectId: "project-1" }));
  assert.equal(response.status, 404);
  assert.equal(generated, false);
});

test("checks selected project ownership before returning project data for a general question", async () => {
  let generated = false;
  let commercialLoaded = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "user-a" }),
    getProjectContext: async ({ uid, projectId }) => {
      assert.equal(uid, "user-a");
      assert.equal(projectId, "project-b");
      const error = new Error("The project is unavailable to this account.");
      error.status = 404;
      error.code = "project-not-found";
      throw error;
    },
    getCommercialContext: async () => { commercialLoaded = true; },
    generate: async () => { generated = true; },
  });
  const response = await handler(request({
    request: "Explain the saved project",
    projectId: "project-b",
    localResult: { projectWorkflow: { projectContext: { projectName: "Private project" } } },
  }));
  assert.equal(response.status, 404);
  assert.equal(generated, false);
  assert.equal(commercialLoaded, false);
  assert.doesNotMatch(await response.text(), /Private project/);
});

test("commercial context routing recognizes project questions and contextual follow-ups", () => {
  assert.equal(requestNeedsCommercialContext("What is retention?"), false);
  assert.equal(requestNeedsCommercialContext("How much retention has been withheld on my project?"), true);
  assert.equal(requestNeedsCommercialContext("How much work has been completed?"), true);
  assert.equal(requestNeedsCommercialContext("Are there unpaid invoices?"), true);
  assert.equal(requestNeedsCommercialContext("What about that balance?", [
    { role: "user", content: "How much retention is recorded for my project?" },
  ]), true);
  assert.equal(requestNeedsCommercialContext("What about that balance?", [
    { role: "user", content: "What is retention?" },
  ]), false);
  assert.equal(requestNeedsCommercialContext("And retention?", [
    { role: "user", content: "How much retention is recorded for my project?" },
  ]), true);
  assert.equal(requestNeedsCommercialContext("What is retention?", [
    { role: "user", content: "How much retention is recorded for my project?" },
  ]), true);
  assert.equal(requestNeedsCommercialContext("And the definition?", [
    { role: "user", content: "How much retention is recorded for my project?" },
  ]), false);
});

test("replaces tampered client project context with the verified saved project before Gemini", async () => {
  let generated;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "verified-user" }),
    generate: async (input) => { generated = input; return { message: "Saved context used." }; },
  });
  const response = await handler(request({
    request: "Explain the saved BOQ",
    projectId: "project-1",
    localResult: {
      projectWorkflow: {
        projectId: "other-project",
        projectContext: { projectName: "Forged project", currency: "USD" },
        existingItems: [{ name: "Forged item", qty: 999, rate: 9999 }],
      },
    },
  }));
  assert.equal(response.status, 200);
  assert.equal(generated.localResult.projectWorkflow.projectContext.projectName, "Saved Clinic");
  assert.equal(generated.localResult.projectWorkflow.existingItems[0].rate, 100);
  assert.match(generated.projectContextProvenance, /authenticated saved project records/);
});

test("recomputes supplied rate inputs server-side instead of trusting client calculation output", async () => {
  let generated;
  const location = { country: "South Africa", province: "Gauteng" };
  const rateRequest = {
    description: "Supply concrete",
    unit: "m2",
    specification: "25 MPa concrete",
    currency: "ZAR",
    pricingDate: "2026-12-01",
    location,
  };
  const rateBuildUp = {
    outputQuantity: 1,
    outputUnit: "m2",
    specification: "25 MPa concrete",
    currency: "ZAR",
    pricingDate: "2026-12-01",
    location,
    componentApplicability: {
      materials: "applicable",
      labour: "not_applicable",
      plant: "not_applicable",
      transport: "not_applicable",
      waste: "not_applicable",
      subcontractor: "not_applicable",
      "other-direct": "not_applicable",
      overheads: "not_applicable",
    },
    components: [{
      category: "materials",
      description: "Ready-mix concrete",
      quantity: 2,
      unit: "m3",
      rateUnit: "m3",
      rate: 50,
      currency: "ZAR",
      pricingDate: "2026-12-01",
      location,
      appliesToSpecification: "25 MPa concrete",
      sourceReference: "user-supplied quote",
    }],
  };
  const handler = createTestHandler({
    generate: async (input) => { generated = input; return { message: "Recomputed." }; },
  });
  const response = await handler(request({
    request: "Explain the rate",
    localResult: {
      taskResult: {
        understood: { taskId: "rate-analysis" },
        results: { rateAnalysis: { rateBuildUp: { calculation: { rate: 9999 } } } },
      },
    },
    deterministicInputs: { taskId: "rate-analysis", rateRequest, rateBuildUp },
  }));
  assert.equal(response.status, 200);
  assert.notEqual(generated.localResult.taskResult.results.rateAnalysis.rateBuildUp.calculation.rate, 9999);
  assert.equal(generated.localResult.taskResult.results.rateAnalysis.rateBuildUp.calculation.knownCostSubtotal, 100);
  assert.ok(generated.serverCalculationEvidence.some((entry) =>
    entry.label === "known cost subtotal" && entry.value === "ZAR 100"
  ));
});

test("returns a clear per-user rate limit and does not call Gemini", async () => {
  let generated = false;
  const handler = createTestHandler({
    reserveUsage: async () => ({ allowed: false, retryAfterSeconds: 30 }),
    generate: async () => { generated = true; },
  });
  const response = await handler(request({ request: "Explain BOQ", localResult: {} }));
  const payload = await response.json();
  assert.equal(response.status, 429);
  assert.equal(payload.code, "rate-limit-exceeded");
  assert.equal(payload.retryAfterSeconds, 30);
  assert.equal(generated, false);
});

test("bounds the full route deadline, including database context setup", async () => {
  const handler = createTestHandler({
    timeoutMs: 5,
    getDb: () => new Promise((resolve) => setTimeout(() => resolve({}), 40)),
    generate: async () => assert.fail("provider must not be called after the route deadline"),
  });
  const response = await handler(request({ request: "Explain BOQ", localResult: {} }));
  assert.equal(response.status, 504);
  assert.equal((await response.json()).code, "model-timeout");
});
