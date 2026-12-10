import test from "node:test";
import assert from "node:assert/strict";
import { createResearchPostHandler, queryHasResearchLocation } from "./route.js";

const makeRequest = (body, authorization = "Bearer valid-test-token") => new Request("https://thapello.test/api/research", {
  method: "POST",
  headers: { Authorization: authorization, "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const createTestHandler = (options = {}) => createResearchPostHandler({
  getDb: () => ({}),
  verifyToken: async () => ({ uid: "test", authTime: 100 }),
  checkAccountAccess: async () => true,
  reserveUsage: async () => ({ allowed: true }),
  ...options,
});

test("requires a verified Firebase bearer token", async () => {
  let searched = false;
  const handler = createTestHandler({
    verifyToken: async () => null,
    getApiKey: () => "key",
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "cement" }));
  assert.equal(response.status, 401);
  assert.equal(searched, false);
});

test("blocks disabled accounts before reserving usage or searching", async () => {
  let reserved = false;
  let searched = false;
  const handler = createTestHandler({
    getApiKey: () => "key",
    checkAccountAccess: async () => false,
    reserveUsage: async () => { reserved = true; return { allowed: true }; },
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "Find a construction source" }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "account-disabled");
  assert.equal(reserved, false);
  assert.equal(searched, false);
});

test("rejects oversized request bodies before parsing or calling Tavily", async () => {
  let searched = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "cement", unused: "x".repeat(17 * 1024) }));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, "request-too-large");
  assert.equal(searched, false);
});

test("returns an explicit unavailable response when provider credentials are absent", async () => {
  const handler = createTestHandler({ verifyToken: async () => ({ uid: "test" }), getApiKey: () => "" });
  const response = await handler(makeRequest({ query: "cement" }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "research-not-configured");
});

test("asks for location before price research and makes no provider request", async () => {
  let searched = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "Find current cement prices" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).clarificationRequired, true);
  assert.equal(searched, false);
});

test("returns bounded research evidence without exposing credentials", async () => {
  let querySent;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "server-only-secret",
    search: async (query, options) => {
      querySent = { query, apiKey: options.apiKey };
      return [{ title: "Supplier listing", url: "https://example.com", snippet: "Advertised price only" }];
    },
  });
  const response = await handler(makeRequest({ query: "Find cement prices", location: "Johannesburg" }));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(querySent.query, "Find cement prices Johannesburg");
  assert.equal(querySent.apiKey, "server-only-secret");
  assert.equal(payload.ok, true);
  assert.match(payload.message, /not independently verified/);
  assert.equal(JSON.stringify(payload).includes("server-only-secret"), false);
});

test("clearly reports an empty set of usable sources without claiming a research finding", async () => {
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async () => [],
  });
  const response = await handler(makeRequest({ query: "Find a construction method source" }));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.sources, []);
  assert.match(payload.message, /no usable web sources/i);
  assert.match(payload.message, /no .* conclusion has been inferred/i);
});

test("sanitizes upstream provider failures", async () => {
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async () => { throw new Error("provider error with key=secret"); },
  });
  const response = await handler(makeRequest({ query: "Find standard" }));
  const payload = await response.json();
  assert.equal(response.status, 502);
  assert.equal(payload.code, "research-unavailable");
  assert.equal(JSON.stringify(payload).includes("secret"), false);
});

test("reports provider timeouts without claiming research findings", async () => {
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async (_query, { signal }) => {
      assert.ok(signal instanceof AbortSignal);
      const error = new Error("timed out");
      error.name = "AbortError";
      throw error;
    },
  });
  const response = await handler(makeRequest({ query: "Explain contingency" }));
  const payload = await response.json();
  assert.equal(response.status, 504);
  assert.equal(payload.code, "research-timeout");
  assert.match(payload.message, /No findings were produced/);
});

test("requires meaningful location evidence rather than treating generic phrases as places", () => {
  assert.equal(queryHasResearchLocation("Find cement prices in practice"), false);
  assert.equal(queryHasResearchLocation("Explain rates in general"), false);
  assert.equal(queryHasResearchLocation("Find prices in Johannesburg"), true);
  assert.equal(queryHasResearchLocation("Find prices in south africa"), true);
});

test("requires a price location and runs research for an explicit named place", async () => {
  let searched = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async (query) => { searched = query.includes("Johannesburg"); return []; },
  });
  const generic = await handler(makeRequest({ query: "Find cement prices in practice" }));
  assert.equal((await generic.json()).clarificationRequired, true);
  assert.equal(searched, false);
  const located = await handler(makeRequest({ query: "Find cement prices in Johannesburg" }));
  assert.equal(located.status, 200);
  assert.equal(searched, true);
});

test("returns a clear Tavily quota response without calling the provider", async () => {
  let searched = false;
  const handler = createTestHandler({
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    reserveUsage: async () => ({ allowed: false, retryAfterSeconds: 45 }),
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "Find a standard" }));
  const payload = await response.json();
  assert.equal(response.status, 429);
  assert.equal(payload.code, "rate-limit-exceeded");
  assert.equal(payload.retryAfterSeconds, 45);
  assert.equal(searched, false);
});

test("applies the route deadline to provider execution", async () => {
  const handler = createTestHandler({
    timeoutMs: 5,
    verifyToken: async () => ({ uid: "test" }),
    getApiKey: () => "key",
    search: async (_query, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    }),
  });
  const response = await handler(makeRequest({ query: "Find a standard" }));
  assert.equal(response.status, 504);
  assert.equal((await response.json()).code, "research-timeout");
});
