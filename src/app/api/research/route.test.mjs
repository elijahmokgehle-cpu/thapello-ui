import test from "node:test";
import assert from "node:assert/strict";
import { createResearchPostHandler } from "./route.js";

const makeRequest = (body, authorization = "Bearer valid-test-token") => new Request("https://thapello.test/api/research", {
  method: "POST",
  headers: { Authorization: authorization, "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

test("requires a verified Firebase bearer token", async () => {
  let searched = false;
  const handler = createResearchPostHandler({
    verifyToken: async () => null,
    getApiKey: () => "key",
    search: async () => { searched = true; return []; },
  });
  const response = await handler(makeRequest({ query: "cement" }));
  assert.equal(response.status, 401);
  assert.equal(searched, false);
});

test("rejects oversized request bodies before parsing or calling Tavily", async () => {
  let searched = false;
  const handler = createResearchPostHandler({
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
  const handler = createResearchPostHandler({ verifyToken: async () => ({ uid: "test" }), getApiKey: () => "" });
  const response = await handler(makeRequest({ query: "cement" }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "research-not-configured");
});

test("asks for location before price research and makes no provider request", async () => {
  let searched = false;
  const handler = createResearchPostHandler({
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
  const handler = createResearchPostHandler({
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

test("sanitizes upstream provider failures", async () => {
  const handler = createResearchPostHandler({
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
  const handler = createResearchPostHandler({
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
