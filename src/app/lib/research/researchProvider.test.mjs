import test from "node:test";
import assert from "node:assert/strict";
import { normalizeResearchResults, searchResearchProvider } from "./researchProvider.js";

test("normalizes safe source links and retains available source dates and evidence", () => {
  const sources = normalizeResearchResults([
    {
      title: "Advertised blocks",
      url: "https://www.example.co.za/blocks",
      content: "R12.50 per block; delivery excluded and VAT not stated.",
      published_date: "2026-11-30",
      price: 12.5,
    },
    { title: "Unsafe", url: "javascript:alert(1)", content: "ignored" },
  ], "2026-12-02T10:00:00.000Z");
  assert.equal(sources.length, 1);
  assert.equal(sources[0].publisher, "example.co.za");
  assert.equal(sources[0].publishedDate, "2026-11-30");
  assert.match(sources[0].snippet, /delivery excluded/);
  assert.equal(sources[0].retrievedAt, "2026-12-02T10:00:00.000Z");
  assert.equal(sources[0].price, undefined);
  assert.equal(sources[0].priceStatus, "No verified market rate established");
});

test("drops source records without descriptive content", () => {
  assert.deepEqual(normalizeResearchResults([
    { title: "", url: "https://example.com/empty", content: "" },
    { title: "A title without a result snippet", url: "https://example.com/title", content: " " },
  ]), []);
});

test("uses Tavily server authentication and requests bounded snippets without provider answers", async () => {
  let sent;
  const sources = await searchResearchProvider("cement Johannesburg", {
    apiKey: "test-secret",
    fetchImpl: async (url, options) => {
      sent = { url, options };
      return { ok: true, json: async () => ({ results: [{ url: "https://example.com", content: "Source text" }] }) };
    },
  });
  assert.equal(sent.url, "https://api.tavily.com/search");
  assert.equal(sent.options.headers.Authorization, "Bearer test-secret");
  assert.deepEqual(JSON.parse(sent.options.body), {
    query: "cement Johannesburg",
    max_results: 6,
    search_depth: "basic",
    include_answer: false,
    include_raw_content: false,
  });
  assert.equal(JSON.stringify(sources).includes("test-secret"), false);
});

test("reports missing provider credentials without making a request", async () => {
  await assert.rejects(
    searchResearchProvider("cement", { fetchImpl: () => assert.fail("must not fetch") }),
    /not-configured/
  );
});
