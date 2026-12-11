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

function accountAccessDb(accessRecord, expectedUid) {
  return {
    collection(name) {
      assert.equal(name, "adminAccountAccess");
      return {
        doc(uid) {
          assert.equal(uid, expectedUid);
          return {
            get: async () => ({
              exists: accessRecord !== null,
              data: () => accessRecord,
            }),
          };
        },
      };
    },
  };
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
  let accessCheck;
  const handler = createCommercialPostHandler({
    getAuth: () => ({ verifyIdToken: async (token, checkRevoked) => {
      assert.equal(token, "valid-token");
      assert.equal(checkRevoked, true);
      return { uid: "verified-user", auth_time: 123 };
    } }),
    getDb: () => ({ marker: true }),
    checkAccountAccess: async (...args) => { accessCheck = args; return true; },
    mode: "payment",
    operation: async (args) => { received = args; return { paymentId: "PAY-1" }; },
  });
  const response = await handler(request({ ownerId: "forged-user", paymentAmount: 100 }, {
    Authorization: "Bearer valid-token", "Idempotency-Key": "retry-token-123",
  }));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(accessCheck, [{ marker: true }, "verified-user", 123]);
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

test("commercial route logs a sanitized Firebase Admin initialization category", async () => {
  const secret = "-----BEGIN PRIVATE KEY-----private-material";
  const failure = Object.assign(new Error(`Failed to parse private key: ${secret}`), {
    code: "app/invalid-credential",
  });
  failure.name = "FirebaseAppError";
  const handler = createCommercialPostHandler({
    getAuth: () => { throw failure; },
    getDb: () => assert.fail("Firebase Admin initialization must stop the request"),
    operation: async () => assert.fail("must not run"),
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);

  let response;
  try {
    response = await handler(request({}, { Authorization: "Bearer valid-token" }));
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "server-not-configured");
  assert.deepEqual(logs, [[
    "Commercial Firebase Admin initialization failed",
    {
      type: "FirebaseAppError",
      code: "app/invalid-credential",
      message: "Firebase Admin private key parsing failed.",
    },
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /private-material|BEGIN PRIVATE KEY/);
});

test("commercial route logs bounded sanitized initialization cause details", async () => {
  const cause = Object.assign(new TypeError("internal detail containing a credential"), {
    code: "ERR_INVALID_ARG_TYPE",
  });
  const failure = new Error("Firebase Admin initialization failed.", { cause });
  failure.name = "FirebaseAdminInitializationError";
  failure.code = "firebase-admin/auth-initialization-failed";
  const handler = createCommercialGetHandler({
    getAuth: () => { throw failure; },
    getDb: () => assert.fail("Firebase Admin initialization must stop the request"),
    operation: async () => assert.fail("must not run"),
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);

  let response;
  try {
    response = await handler(new Request("http://localhost/api/commercial/records", {
      headers: { Authorization: "Bearer valid-token" },
    }));
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 503);
  assert.deepEqual(logs, [[
    "Commercial Firebase Admin initialization failed",
    {
      type: "FirebaseAdminInitializationError",
      code: "firebase-admin/auth-initialization-failed",
      message: "Firebase Admin auth instance initialization failed.",
      cause: {
        type: "TypeError",
        code: "ERR_INVALID_ARG_TYPE",
        message: "Firebase Admin rejected the configured credential.",
      },
    },
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /internal detail containing a credential/);
});

test("commercial route identifies sanitized Firebase Admin initialization stages", async () => {
  const rawCause = new Error("runtime detail with opaque-token");
  const stageFailure = new Error("Firebase Admin initialization failed.", { cause: rawCause });
  stageFailure.name = "FirebaseAdminInitializationError";
  stageFailure.code = "firebase-admin/auth-module-load-failed";
  const failure = new Error("Firebase Admin initialization failed.", { cause: stageFailure });
  failure.name = "FirebaseAdminInitializationError";
  failure.code = "firebase-admin/auth-initialization-failed";
  const handler = createCommercialGetHandler({
    getAuth: () => { throw failure; },
    getDb: () => assert.fail("Firebase Admin initialization must stop the request"),
    operation: async () => assert.fail("must not run"),
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);

  try {
    await handler(new Request("http://localhost/api/commercial/records", {
      headers: { Authorization: "Bearer valid-token" },
    }));
  } finally {
    console.error = originalError;
  }

  assert.deepEqual(logs, [[
    "Commercial Firebase Admin initialization failed",
    {
      type: "FirebaseAdminInitializationError",
      code: "firebase-admin/auth-initialization-failed",
      message: "Firebase Admin auth instance initialization failed.",
      cause: {
        type: "FirebaseAdminInitializationError",
        code: "firebase-admin/auth-module-load-failed",
        message: "Firebase Admin Auth SDK module loading failed.",
        cause: {
          type: "Error",
          code: "unknown",
          message: "Firebase Admin initialization failed.",
        },
      },
    },
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /runtime detail with opaque-token/);
});

test("commercial balance reads suppress unsafe initialization error details", async () => {
  const failure = new Error("FIREBASE_ADMIN_PRIVATE_KEY=secret-value");
  failure.name = "FIREBASE_ADMIN_PRIVATE_KEY";
  failure.code = "secret-value";
  const handler = createCommercialGetHandler({
    getAuth: () => { throw failure; },
    getDb: () => assert.fail("Firebase Admin initialization must stop the request"),
    operation: async () => assert.fail("must not run"),
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);

  let response;
  try {
    response = await handler(new Request("http://localhost/api/commercial/records", {
      headers: { Authorization: "Bearer valid-token" },
    }));
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "server-not-configured");
  assert.deepEqual(logs, [[
    "Commercial Firebase Admin initialization failed",
    {
      type: "Error",
      code: "unknown",
      message: "Firebase Admin initialization failed.",
    },
  ]]);
  assert.doesNotMatch(JSON.stringify(logs), /FIREBASE_ADMIN_PRIVATE_KEY|secret-value/);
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
    getAuth: () => ({ verifyIdToken: async () => ({ uid: "balance-owner", auth_time: 300 }) }),
    getDb: () => accountAccessDb(null, "balance-owner"),
    operation: async ({ uid }) => { requestedUid = uid; return { "invoice-1": { paidTotalCents: 2500 } }; },
  });
  const response = await handler(new Request("http://localhost/api/commercial/payments", {
    headers: { Authorization: "Bearer valid-token" },
  }));
  assert.equal(response.status, 200);
  assert.equal(requestedUid, "balance-owner");
  assert.deepEqual((await response.json()).balances["invoice-1"], { paidTotalCents: 2500 });
});

test("commercial reads and writes reject disabled accounts before performing operations", async () => {
  const db = accountAccessDb({ enabled: false, validAfterSeconds: 100 }, "locked-user");
  const getAuth = () => ({
    verifyIdToken: async () => ({ uid: "locked-user", auth_time: 200 }),
  });
  const operation = async () => assert.fail("disabled account operation must not run");
  const getHandler = createCommercialGetHandler({ getAuth, getDb: () => db, operation });
  const postHandler = createCommercialPostHandler({ getAuth, getDb: () => db, operation });

  const getResponse = await getHandler(new Request("http://localhost/api/commercial/records", {
    headers: { Authorization: "Bearer valid-token" },
  }));
  const postResponse = await postHandler(request({ kind: "quotation" }, {
    Authorization: "Bearer valid-token",
  }));

  assert.equal(getResponse.status, 403);
  assert.equal((await getResponse.json()).code, "account-disabled");
  assert.equal(postResponse.status, 403);
  assert.equal((await postResponse.json()).code, "account-disabled");
});

test("commercial routes fail closed when account access cannot be checked", async () => {
  const handler = createCommercialGetHandler({
    getAuth: () => ({ verifyIdToken: async () => ({ uid: "user-a", auth_time: 200 }) }),
    getDb: () => ({}),
    checkAccountAccess: async () => { throw new Error("private database detail"); },
    operation: async () => assert.fail("must not run"),
  });
  const response = await handler(new Request("http://localhost/api/commercial/records", {
    headers: { Authorization: "Bearer valid-token" },
  }));

  assert.equal(response.status, 503);
  const body = await response.text();
  assert.equal(JSON.parse(body).code, "account-access-unavailable");
  assert.doesNotMatch(body, /private database detail/);
});

test("commercial account access diagnostics do not log unrecognized error codes", async () => {
  const secret = "credential-like-error-code";
  const failure = Object.assign(new Error("private diagnostic detail"), { code: secret });
  const handler = createCommercialGetHandler({
    getAuth: () => ({ verifyIdToken: async () => ({ uid: "user-a", auth_time: 200 }) }),
    getDb: () => { throw failure; },
    operation: async () => assert.fail("must not run"),
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args);

  let response;
  try {
    response = await handler(new Request("http://localhost/api/commercial/records", {
      headers: { Authorization: "Bearer valid-token" },
    }));
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "account-access-unavailable");
  assert.deepEqual(logs, [["Commercial account access check failed", "unknown"]]);
  assert.doesNotMatch(JSON.stringify(logs), /credential-like-error-code|private diagnostic detail/);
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
      return { uid: "verified-owner", auth_time: 300 };
    } }),
    getDb: () => db,
    checkAccountAccess: async () => true,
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
