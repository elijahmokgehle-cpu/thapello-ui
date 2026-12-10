import assert from "node:assert/strict";
import test from "node:test";
import {
  createAdminAccountsGetHandler,
  createAdminAccountsPatchHandler,
  createAdminAuditGetHandler,
  createAdminCustomerDataGetHandler,
  createAdminSettingsPatchHandler,
} from "./adminRouteHandlers.js";
import { assignPlatformRole } from "./roleAssignment.js";
import { listCommercialRecordsForOwner } from "../commercial/commercialServerOperations.js";

class FakeDocumentReference {
  constructor(db, collectionName, id) {
    this.db = db;
    this.collectionName = collectionName;
    this.id = id;
    this.path = `${collectionName}/${id}`;
  }

  async get() {
    const value = this.db.collections.get(this.collectionName)?.get(this.id);
    return {
      id: this.id,
      exists: value !== undefined,
      data: () => value,
    };
  }

  async set(value, options = {}) {
    let collection = this.db.collections.get(this.collectionName);
    if (!collection) {
      collection = new Map();
      this.db.collections.set(this.collectionName, collection);
    }
    collection.set(this.id, options.merge ? { ...(collection.get(this.id) || {}), ...value } : value);
  }

  async update(value) {
    if (this.collectionName === "adminAuditLogs" && this.db.failAuditUpdates > 0) {
      this.db.failAuditUpdates -= 1;
      throw Object.assign(new Error("audit-write-unavailable"), { code: "unavailable" });
    }
    const collection = this.db.collections.get(this.collectionName);
    if (!collection?.has(this.id)) throw new Error("document-missing");
    collection.set(this.id, { ...collection.get(this.id), ...value });
  }
}

class FakeQuery {
  constructor(db, collectionName, filters = [], maximum = Infinity) {
    this.db = db;
    this.collectionName = collectionName;
    this.filters = filters;
    this.maximum = maximum;
  }

  doc(id = `generated-${this.db.nextId++}`) {
    return new FakeDocumentReference(this.db, this.collectionName, id);
  }

  where(field, operator, value) {
    return new FakeQuery(this.db, this.collectionName, [...this.filters, [field, operator, value]], this.maximum);
  }

  orderBy() {
    return this;
  }

  limit(maximum) {
    return new FakeQuery(this.db, this.collectionName, this.filters, maximum);
  }

  async get() {
    const values = [...(this.db.collections.get(this.collectionName) || new Map()).entries()]
      .filter(([, value]) => this.filters.every(([field, operator, expected]) =>
        operator === "==" && value[field] === expected
      ))
      .slice(0, this.maximum);
    return {
      docs: values.map(([id, value]) => ({
        id,
        exists: true,
        data: () => value,
      })),
    };
  }
}

class FakeFirestore {
  constructor() {
    this.collections = new Map();
    this.nextId = 1;
    this.transactionQueue = Promise.resolve();
    this.failAuditUpdates = 0;
  }

  collection(name) {
    return new FakeQuery(this, name);
  }

  runTransaction(callback) {
    const execute = async () => {
      const writes = [];
      const transaction = {
        get: (reference) => reference.get(),
        set: (reference, value) => writes.push({ type: "set", reference, value }),
        delete: (reference) => writes.push({ type: "delete", reference }),
      };
      const result = await callback(transaction);
      for (const write of writes) {
        if (write.type === "delete") {
          this.collections.get(write.reference.collectionName)?.delete(write.reference.id);
        } else {
          await write.reference.set(write.value);
        }
      }
      return result;
    };
    const result = this.transactionQueue.then(execute);
    this.transactionQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  seed(collectionName, id, value) {
    if (!this.collections.has(collectionName)) this.collections.set(collectionName, new Map());
    this.collections.get(collectionName).set(id, value);
  }
}

function makeAuth(users, tokenIdentities = {}) {
  const updatedUsers = [];
  const claimsUpdates = [];
  const revokedUids = [];
  return {
    updatedUsers,
    claimsUpdates,
    revokedUids,
    async verifyIdToken(token, checkRevoked) {
      assert.equal(checkRevoked, true);
      if (token === "revoked-token" || token === "expired-token" || !tokenIdentities[token]) {
        throw new Error("invalid-or-revoked-token");
      }
      return tokenIdentities[token];
    },
    async listUsers(maximum, pageToken) {
      const start = pageToken ? Number(pageToken) : 0;
      const page = users.slice(start, start + maximum);
      const next = start + maximum < users.length ? String(start + maximum) : undefined;
      return { users: page, pageToken: next };
    },
    async getUser(uid) {
      const user = users.find((entry) => entry.uid === uid);
      if (!user) throw Object.assign(new Error("not-found"), { code: "auth/user-not-found" });
      return user;
    },
    async updateUser(uid, changes) {
      const user = users.find((entry) => entry.uid === uid);
      if (!user) throw Object.assign(new Error("not-found"), { code: "auth/user-not-found" });
      Object.assign(user, changes);
      updatedUsers.push({ uid, changes });
      return user;
    },
    async setCustomUserClaims(uid, customClaims) {
      const user = users.find((entry) => entry.uid === uid);
      if (!user) throw Object.assign(new Error("not-found"), { code: "auth/user-not-found" });
      user.customClaims = { ...customClaims };
      claimsUpdates.push({ uid, customClaims: { ...customClaims } });
    },
    async revokeRefreshTokens(uid) {
      revokedUids.push(uid);
      const user = users.find((entry) => entry.uid === uid);
      if (user) user.tokensValidAfterTime = new Date().toISOString();
    },
  };
}

function makeRequest(path, { method = "GET", token = "admin-token", body, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  return new Request(`http://localhost${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const timestamp = () => new Date("2026-12-10T12:00:00.000Z");

function authUsers() {
  return [
    { uid: "customer-a", email: "a@example.test", customClaims: { platformRole: "CUSTOMER" }, disabled: false, metadata: {} },
    { uid: "customer-b", email: "b@example.test", customClaims: {}, disabled: false, metadata: {} },
    { uid: "platform-admin", email: "ops@example.test", customClaims: { platformRole: "PLATFORM_ADMIN" }, disabled: false, metadata: {} },
    { uid: "super-a", email: "owner@example.test", customClaims: { platformRole: "PLATFORM_SUPER_ADMIN" }, disabled: false, metadata: {} },
  ];
}

function identities() {
  return {
    "admin-token": { uid: "super-a", platformRole: "PLATFORM_SUPER_ADMIN" },
    "platform-token": { uid: "platform-admin", platformRole: "PLATFORM_ADMIN" },
    "customer-token": { uid: "customer-a" },
  };
}

test("admin endpoints reject missing, invalid, expired, and revoked tokens", async () => {
  const auth = makeAuth(authUsers(), identities());
  const handler = createAdminAccountsGetHandler({
    getAuth: () => auth,
    getDb: () => new FakeFirestore(),
    serverTimestamp: timestamp,
  });

  for (const token of [null, "unknown-token", "expired-token", "revoked-token"]) {
    const response = await handler(makeRequest("/api/admin/accounts", { token }));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "unauthorized");
  }
});

test("only trusted administrator claims allow the account API and account results are audit logged", async () => {
  const auth = makeAuth(authUsers(), identities());
  const db = new FakeFirestore();
  const handler = createAdminAccountsGetHandler({
    getAuth: () => auth,
    getDb: () => db,
    serverTimestamp: timestamp,
  });

  const customerResponse = await handler(makeRequest("/api/admin/accounts", { token: "customer-token" }));
  assert.equal(customerResponse.status, 403);
  const response = await handler(makeRequest("/api/admin/accounts"));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.accounts.find((account) => account.uid === "super-a").platformRole, "PLATFORM_SUPER_ADMIN");
  assert.equal(payload.accounts.find((account) => account.uid === "customer-b").platformRole, "CUSTOMER");
  const audit = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "accounts.list");
  assert.equal(audit.actorUid, "super-a");
  assert.equal(audit.actorRole, "PLATFORM_SUPER_ADMIN");
  assert.equal(audit.outcome, "SUCCEEDED");
  assert.deepEqual(audit.details.accountUids.length, 4);
});

test("account API rejects attempts to change roles and limits delegated admins to customer accounts", async () => {
  const users = authUsers();
  const auth = makeAuth(users, identities());
  const db = new FakeFirestore();
  const handler = createAdminAccountsPatchHandler({
    getAuth: () => auth,
    getDb: () => db,
    serverTimestamp: timestamp,
  });

  const roleChange = await handler(makeRequest("/api/admin/accounts", {
    method: "PATCH",
    body: { uid: "customer-a", disabled: true, reason: "Customer security review", role: "PLATFORM_SUPER_ADMIN" },
  }));
  assert.equal(roleChange.status, 400);
  assert.equal(users.find((user) => user.uid === "customer-a").customClaims.platformRole, "CUSTOMER");
  assert.equal(auth.updatedUsers.length, 0);

  const restricted = await handler(makeRequest("/api/admin/accounts", {
    method: "PATCH",
    token: "platform-token",
    body: { uid: "super-a", disabled: true, reason: "Customer security review" },
  }));
  assert.equal(restricted.status, 403);
  assert.equal(auth.updatedUsers.length, 0);

  const updated = await handler(makeRequest("/api/admin/accounts", {
    method: "PATCH",
    token: "platform-token",
    body: { uid: "customer-a", disabled: true, reason: "Confirmed account compromise" },
  }));
  assert.equal(updated.status, 200);
  const updatedPayload = await updated.json();
  assert.equal(updatedPayload.account.disabled, true);
  assert.equal(updatedPayload.changed, true);
  assert.equal(auth.revokedUids.includes("customer-a"), true);
  const accountAccess = db.collections.get("adminAccountAccess").get("customer-a");
  assert.equal(accountAccess.enabled, false);
  assert.ok(Number.isFinite(accountAccess.validAfterSeconds));
  const event = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "accounts.disable");
  assert.equal(event.actorUid, "platform-admin");
  assert.equal(event.actorRole, "PLATFORM_ADMIN");
  assert.equal(event.customerId, "customer-a");
  assert.equal(event.outcome, "SUCCEEDED");
  assert.equal(event.reason, "Confirmed account compromise");

  const enabled = await handler(makeRequest("/api/admin/accounts", {
    method: "PATCH",
    token: "platform-token",
    body: { uid: "customer-a", disabled: false, reason: "Customer access restored" },
  }));
  assert.equal(enabled.status, 200);
  assert.equal((await enabled.json()).account.disabled, false);
  assert.equal(db.collections.get("adminAccountAccess").get("customer-a").enabled, true);
});

test("administrators cannot disable their own account", async () => {
  const users = authUsers();
  const auth = makeAuth(users, identities());
  const handler = createAdminAccountsPatchHandler({
    getAuth: () => auth,
    getDb: () => new FakeFirestore(),
    serverTimestamp: timestamp,
  });
  const response = await handler(makeRequest("/api/admin/accounts", {
    method: "PATCH",
    body: { uid: "super-a", disabled: true, reason: "Routine access review" },
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "self-management-denied");
  assert.equal(auth.updatedUsers.length, 0);
});

test("concurrent super-admin status changes cannot remove the last active super administrator", async () => {
  const users = [
    { uid: "super-a", customClaims: { platformRole: "PLATFORM_SUPER_ADMIN" }, disabled: false, metadata: {} },
    { uid: "super-b", customClaims: { platformRole: "PLATFORM_SUPER_ADMIN" }, disabled: false, metadata: {} },
  ];
  const auth = makeAuth(users, {
    "admin-a-token": { uid: "super-a", platformRole: "PLATFORM_SUPER_ADMIN" },
    "admin-b-token": { uid: "super-b", platformRole: "PLATFORM_SUPER_ADMIN" },
  });
  const db = new FakeFirestore();
  const handler = createAdminAccountsPatchHandler({
    getAuth: () => auth,
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const [disableA, disableB] = await Promise.all([
    handler(makeRequest("/api/admin/accounts", {
      method: "PATCH",
      token: "admin-b-token",
      body: { uid: "super-a", disabled: true, reason: "Security incident response" },
    })),
    handler(makeRequest("/api/admin/accounts", {
      method: "PATCH",
      token: "admin-a-token",
      body: { uid: "super-b", disabled: true, reason: "Security incident response" },
    })),
  ]);
  const statuses = [disableA.status, disableB.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const responseBodies = await Promise.all([disableA.json(), disableB.json()]);
  assert.equal(responseBodies.some((body) => body.code === "last-super-admin" || body.code === "super-admin-update-busy"), true);
  assert.equal(users.filter((user) => !user.disabled && user.customClaims.platformRole === "PLATFORM_SUPER_ADMIN").length, 1);
});

test("super-admin project oversight is audited and cannot be invoked by delegated admins or customers", async () => {
  const auth = makeAuth(authUsers(), identities());
  const db = new FakeFirestore();
  db.seed("projects", "customer-a-project", {
    userId: "customer-a",
    projectName: "Customer residence",
    boq: [{ id: "roof", name: "Roof", qty: 12, unit: "m2", rate: 250 }],
  });
  db.seed("projects", "customer-b-project", { userId: "customer-b", projectName: "Other project", boq: [] });
  db.seed("commercialRecords", "quote-a", {
    ownerId: "customer-a", projectId: "customer-a-project", kind: "quotation", number: "QT-1",
  });
  db.seed("commercialRecords", "quote-b", {
    ownerId: "customer-b", projectId: "customer-b-project", kind: "quotation", number: "QT-2",
  });

  const handler = createAdminCustomerDataGetHandler({
    getAuth: () => auth,
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const query = "?customerId=customer-a&projectId=customer-a-project";
  const deniedAdmin = await handler(makeRequest(`/api/admin/customer-data${query}`, {
    token: "platform-token",
    headers: { "X-Admin-Reason": "Investigate customer support issue" },
  }));
  assert.equal(deniedAdmin.status, 403);
  const deniedCustomer = await handler(makeRequest(`/api/admin/customer-data${query}`, {
    token: "customer-token",
    headers: { "X-Admin-Reason": "Investigate customer support issue" },
  }));
  assert.equal(deniedCustomer.status, 403);

  const response = await handler(makeRequest(`/api/admin/customer-data${query}`, {
    headers: { "X-Admin-Reason": "Investigate customer support issue" },
  }));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.project.userId, "customer-a");
  assert.deepEqual(payload.records.commercialRecords.map((record) => record.id), ["quote-a"]);
  const event = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "customer-project.read");
  assert.equal(event.actorUid, "super-a");
  assert.equal(event.actorRole, "PLATFORM_SUPER_ADMIN");
  assert.equal(event.customerId, "customer-a");
  assert.equal(event.projectId, "customer-a-project");
  assert.equal(event.reason, "Investigate customer support issue");
  assert.equal(event.visibility, "PLATFORM_SUPER_ADMIN");
  assert.equal(event.outcome, "SUCCEEDED");

  const foreignProject = await handler(makeRequest("/api/admin/customer-data?customerId=customer-a&projectId=customer-b-project", {
    headers: { "X-Admin-Reason": "Investigate customer support issue" },
  }));
  assert.equal(foreignProject.status, 404);
  const missingReason = await handler(makeRequest(`/api/admin/customer-data${query}`));
  assert.equal(missingReason.status, 400);
});

test("delegated administrators cannot read super-admin customer-data audit entries", async () => {
  const db = new FakeFirestore();
  db.seed("adminAuditLogs", "account-event", {
    visibility: "PLATFORM_ADMIN", action: "accounts.disable", createdAt: timestamp(),
  });
  db.seed("adminAuditLogs", "project-event", {
    visibility: "PLATFORM_SUPER_ADMIN", action: "customer-project.read", createdAt: timestamp(),
  });
  const handler = createAdminAuditGetHandler({
    getAuth: () => makeAuth(authUsers(), identities()),
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const platformResponse = await handler(makeRequest("/api/admin/audit", { token: "platform-token" }));
  const platformEvents = (await platformResponse.json()).entries;
  assert.deepEqual(platformEvents.filter((entry) => entry.action !== "admin-audit.read").map((entry) => entry.id), ["account-event"]);

  const superResponse = await handler(makeRequest("/api/admin/audit"));
  const superEvents = (await superResponse.json()).entries;
  assert.deepEqual(new Set(superEvents.filter((entry) => entry.action !== "admin-audit.read").map((entry) => entry.id)), new Set(["account-event", "project-event"]));
});

test("platform settings changes require a reason and create separate administrator audit history", async () => {
  const db = new FakeFirestore();
  const handler = createAdminSettingsPatchHandler({
    getAuth: () => makeAuth(authUsers(), identities()),
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const response = await handler(makeRequest("/api/admin/settings", {
    method: "PATCH",
    token: "platform-token",
    body: { supportContactEmail: "help@example.test", reason: "Update customer support contact" },
  }));
  assert.equal(response.status, 200);
  assert.equal(db.collections.get("platformSettings").get("general").supportContactEmail, "help@example.test");
  const event = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "platform-settings.update");
  assert.equal(event.actorRole, "PLATFORM_ADMIN");
  assert.equal(event.reason, "Update customer support contact");
  assert.equal(event.outcome, "SUCCEEDED");
});

test("completed settings changes explicitly record audit finalization failures", async () => {
  const db = new FakeFirestore();
  db.failAuditUpdates = 3;
  const handler = createAdminSettingsPatchHandler({
    getAuth: () => makeAuth(authUsers(), identities()),
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const response = await handler(makeRequest("/api/admin/settings", {
    method: "PATCH",
    token: "platform-token",
    body: { supportContactEmail: "help@example.test", reason: "Update customer support contact" },
  }));
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.equal(payload.code, "audit-finalization-failed");
  assert.match(payload.message, /action completed.*before retrying/i);
  assert.equal(db.collections.get("platformSettings").get("general").supportContactEmail, "help@example.test");
  const event = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "platform-settings.update");
  assert.equal(event.outcome, "AUDIT_FINALIZATION_FAILED");
  assert.equal(event.intendedOutcome, "SUCCEEDED");
  assert.equal(event.finalizationErrorCode, "unavailable");
});

test("writes a recovery audit event when the original audit record cannot be finalized", async () => {
  const db = new FakeFirestore();
  db.failAuditUpdates = 6;
  const handler = createAdminSettingsPatchHandler({
    getAuth: () => makeAuth(authUsers(), identities()),
    getDb: () => db,
    serverTimestamp: timestamp,
  });
  const response = await handler(makeRequest("/api/admin/settings", {
    method: "PATCH",
    token: "platform-token",
    body: { supportContactEmail: "help@example.test", reason: "Update customer support contact" },
  }));
  const payload = await response.json();
  const entries = [...db.collections.get("adminAuditLogs").values()];
  const recovery = entries.find((entry) => entry.action === "admin.audit-finalization-failed");

  assert.equal(response.status, 503);
  assert.equal(payload.code, "audit-finalization-failed");
  assert.equal(db.collections.get("platformSettings").get("general").supportContactEmail, "help@example.test");
  assert.equal(recovery.outcome, "AUDIT_FINALIZATION_FAILED");
  assert.equal(recovery.intendedOutcome, "SUCCEEDED");
  assert.equal(recovery.details.affectedAction, "platform-settings.update");
  assert.ok(recovery.relatedAuditId);
});

test("operator role assignment requires an explicit bootstrap and audits the trusted bootstrap identity", async () => {
  const users = [{ uid: "owner", customClaims: { unrelatedClaim: true }, disabled: false, metadata: {} }];
  const auth = makeAuth(users);
  const db = new FakeFirestore();
  await assert.rejects(assignPlatformRole({
    auth, db, uid: "owner", role: "PLATFORM_SUPER_ADMIN", actorUid: "owner",
    reason: "Initial owner role assignment", bootstrap: false, serverTimestamp: timestamp,
  }), /explicit bootstrap/);
  assert.equal(users[0].customClaims.platformRole, undefined);

  await assignPlatformRole({
    auth, db, uid: "owner", role: "PLATFORM_SUPER_ADMIN", actorUid: "owner",
    reason: "Initial owner role assignment", bootstrap: true, serverTimestamp: timestamp,
  });
  assert.deepEqual(users[0].customClaims, { unrelatedClaim: true, platformRole: "PLATFORM_SUPER_ADMIN" });
  assert.deepEqual(auth.revokedUids, ["owner"]);
  const event = [...db.collections.get("adminAuditLogs").values()].find((entry) => entry.action === "accounts.role.assign");
  assert.equal(event.actorUid, "owner");
  assert.equal(event.actorRole, "OPERATOR_BOOTSTRAP");
  assert.equal(event.customerId, "owner");
  assert.equal(event.outcome, "SUCCEEDED");
});

test("operator role assignment protects the last super administrator and rejects non-super-admin operators", async () => {
  const users = [{ uid: "only-super", customClaims: { platformRole: "PLATFORM_SUPER_ADMIN" }, disabled: false, metadata: {} }];
  const auth = makeAuth(users);
  const db = new FakeFirestore();
  await assert.rejects(assignPlatformRole({
    auth, db, uid: "only-super", role: "CUSTOMER", actorUid: "other-user",
    reason: "Remove administrative access", serverTimestamp: timestamp,
  }), (error) => error.code === "last-super-admin");
  assert.equal(auth.claimsUpdates.length, 0);

  users.push({ uid: "customer", customClaims: {}, disabled: false, metadata: {} });
  await assert.rejects(assignPlatformRole({
    auth, db, uid: "customer", role: "PLATFORM_SUPER_ADMIN", actorUid: "customer",
    reason: "Promote customer account", serverTimestamp: timestamp,
  }), /different active super administrator/);
  assert.equal(auth.claimsUpdates.length, 0);
});

test("platform administrators remain owner-scoped in existing commercial record operations", async () => {
  const db = new FakeFirestore();
  db.seed("commercialRecords", "customer-record", { ownerId: "customer-a", projectId: "p", kind: "quotation" });
  const records = await listCommercialRecordsForOwner({ db, uid: "platform-admin" });
  assert.deepEqual(records, []);
});
