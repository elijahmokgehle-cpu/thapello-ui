import assert from "node:assert/strict";
import test from "node:test";
import { createCommercialGetHandler, createCommercialPostHandler } from "./commercialRouteHandlers.js";
import { recordCommercialDecisionTransaction } from "./commercialServerOperations.js";

function request(body, headers = {}) {
  return new Request("http://localhost/api/commercial/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("commercial route rejects missing and invalid or expired Firebase tokens", async () => {
  const handler = createCommercialPostHandler({
    getAuth: () => ({ verifyIdToken: async () => { throw new Error("bad or expired token"); } }),
    getDb: () => ({}),
    operation: async () => assert.fail("must not run"),
  });
  const missing = await handler(request({}));
  assert.equal(missing.status, 401);
  const invalid = await handler(request({}, { Authorization: "Bearer invalid-token" }));
  assert.equal(invalid.status, 401);
  assert.equal((await invalid.json()).code, "unauthorized");
});

test("commercial route derives the owner from verified identity and sanitizes the request", async () => {
  let received;
  const handler = createCommercialPostHandler({
    getAuth: () => ({ verifyIdToken: async (token, checkRevoked) => {
      assert.equal(token, "valid-token");
      assert.equal(checkRevoked, true);
      return { uid: "verified-user" };
    } }),
    getDb: () => ({ marker: true }),
    mode: "payment",
    operation: async (args) => { received = args; return { paymentId: "PAY-1" }; },
  });
  const response = await handler(request({ ownerId: "forged-user", paymentAmount: 100 }, {
    Authorization: "Bearer valid-token", "Idempotency-Key": "retry-token-123",
  }));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(received, {
    db: { marker: true }, uid: "verified-user", input: { ownerId: "forged-user", paymentAmount: 100 },
    idempotencyKey: "retry-token-123",
  });
});

test("commercial route reports missing server credentials without exposing configuration", async () => {
  const handler = createCommercialPostHandler({
    getAuth: () => { throw new Error("FIREBASE_ADMIN_PRIVATE_KEY=secret-value"); },
    getDb: () => ({}),
    operation: async () => assert.fail("must not run"),
  });
  const response = await handler(request({}, { Authorization: "Bearer valid-token" }));
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /secret-value/);
});

test("commercial route rejects malformed and oversized request bodies", async () => {
  const handler = createCommercialPostHandler({
    getAuth: () => ({ verifyIdToken: async () => ({ uid: "user-a" }) }),
    getDb: () => ({}),
    operation: async () => assert.fail("must not run"),
  });
  const malformed = await handler(request("{", { Authorization: "Bearer valid-token" }));
  assert.equal(malformed.status, 400);
  const oversized = new Request("http://localhost/api/commercial/payments", {
    method: "POST", headers: { Authorization: "Bearer valid-token", "Content-Length": "20001" }, body: "{}",
  });
  assert.equal((await handler(oversized)).status, 413);
});

test("commercial balance reads require a verified user and use the verified UID", async () => {
  let requestedUid;
  const handler = createCommercialGetHandler({
    getAuth: () => ({ verifyIdToken: async () => ({ uid: "balance-owner" }) }),
    getDb: () => ({ marker: true }),
    operation: async ({ uid }) => { requestedUid = uid; return { "invoice-1": { paidTotalCents: 2500 } }; },
  });
  const response = await handler(new Request("http://localhost/api/commercial/payments", {
    headers: { Authorization: "Bearer valid-token" },
  }));
  assert.equal(response.status, 200);
  assert.equal(requestedUid, "balance-owner");
  assert.deepEqual((await response.json()).balances["invoice-1"], { paidTotalCents: 2500 });
});

test("authenticated decision requests record the verified user as the decision author", async () => {
  const records = new Map([
    ["projects/project-a", { userId: "verified-owner", projectName: "Test" }],
    ["commercialRecords/quote-a", { ownerId: "verified-owner", projectId: "project-a", kind: "quotation", status: "issued", snapshot: {} }],
  ]);
  const db = {
    collection: (name) => ({ doc: (id) => ({ id, path: `${name}/${id}` }) }),
    runTransaction: async (callback) => callback({
      get: async (ref) => ({ id: ref.id, exists: records.has(ref.path), data: () => records.get(ref.path) }),
      update: (ref, update) => records.set(ref.path, { ...records.get(ref.path), ...update }),
    }),
  };
  const handler = createCommercialPostHandler({
    getAuth: () => ({ verifyIdToken: async (token, checkRevoked) => {
      assert.equal(token, "decision-token");
      assert.equal(checkRevoked, true);
      return { uid: "verified-owner" };
    } }),
    getDb: () => db,
    mode: "decision",
    operation: (args) => recordCommercialDecisionTransaction({
      ...args,
      serverTimestamp: () => "server-time",
      now: () => new Date("2026-12-07T10:30:00.000Z"),
    }),
  });
  const response = await handler(request({ recordId: "quote-a", decision: "accepted", note: "Client email" }, {
    Authorization: "Bearer decision-token",
  }));
  const result = await response.json();
  assert.equal(response.status, 201);
  assert.equal(result.ok, true);
  assert.equal(records.get("commercialRecords/quote-a").decisionHistory[0].recordedBy, "verified-owner");
});
