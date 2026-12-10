import test from "node:test";
import assert from "node:assert/strict";
import { createRetentionReleaseTransaction } from "./retentionServerOperations.js";

class Snapshot { constructor(id, value) { this.id = id; this.value = value; this.exists = value !== undefined; } data() { return this.value; } }
class Ref { constructor(db, collection, id) { this.db = db; this.collection = collection; this.id = id; this.path = `${collection}/${id}`; } }
class Query {
  constructor(db, collection, filters = []) { this.db = db; this.collection = collection; this.filters = filters; }
  where(field, op, value) { return new Query(this.db, this.collection, [...this.filters, [field, op, value]]); }
  async get() { return { docs: [...this.db.records.entries()].filter(([path]) => path.startsWith(`${this.collection}/`)).filter(([, row]) => this.filters.every(([field, , expected]) => row[field] === expected)).map(([path, row]) => new Snapshot(path.split("/").at(-1), row)) }; }
}
class MemoryDb {
  constructor() { this.records = new Map(); }
  collection(name) { return { doc: (id) => new Ref(this, name, id), where: (field, op, value) => new Query(this, name).where(field, op, value) }; }
  seed(name, id, value) { this.records.set(`${name}/${id}`, value); }
  async runTransaction(fn) {
    const writes = [];
    const result = await fn({ get: async (ref) => ref instanceof Query ? ref.get() : new Snapshot(ref.id, this.records.get(ref.path)), create: (ref, row) => writes.push([ref, row]) });
    for (const [ref, row] of writes) { if (this.records.has(ref.path)) throw new Error("duplicate document"); this.records.set(ref.path, row); }
    return result;
  }
}
const options = (db, input) => ({ db, uid: "user-a", input, serverTimestamp: () => "server-time", timestampFromDate: (date) => date.toISOString() });
const baseInput = { action: "release", eventId: "release-1", projectId: "project-a", certificateId: "pc-1", amount: "30.00", date: "2026-12-01", reference: "BANK-1", reason: "Retention payment" };

test("partial retention releases are append-only, idempotent and capped by certified withheld retention", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-1", { certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", number: "PC-1", status: "certified", sequence: 1, finance: { retentionAmountCents: 5000 } });
  const result = await createRetentionReleaseTransaction(options(db, baseInput));
  assert.equal(result.outstandingCents, 2000);
  assert.equal(db.records.get("retentionEvents/release-1").recordedBy, "user-a");
  assert.equal((await createRetentionReleaseTransaction(options(db, baseInput))).replayed, true);
  await assert.rejects(createRetentionReleaseTransaction(options(db, { ...baseInput, eventId: "release-2", amount: 21 })), { code: "retention-release-exceeds-balance" });
  assert.equal([...db.records.keys()].filter((key) => key.startsWith("retentionEvents/")).length, 1);
});

test("retention release rejects draft certificates, invalid amounts and foreign projects", async () => {
  const db = new MemoryDb(); db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-1", { certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", status: "draft", sequence: 1, finance: { retentionAmountCents: 5000 } });
  await assert.rejects(createRetentionReleaseTransaction(options(db, baseInput)), { code: "certificate-link-invalid" });
  await assert.rejects(createRetentionReleaseTransaction(options(db, { ...baseInput, certificateId: "", amount: 0 })), { code: "invalid-retention-release" });
  await assert.rejects(createRetentionReleaseTransaction(options(db, { ...baseInput, projectId: "other-project" })), { code: "project-not-found" });
});

test("a certified replacement supplies the active retention balance and prior releases remain deducted", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  const original = { certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", number: "PC-1", status: "certified", sequence: 1, finance: { retentionAmountCents: 5000 } };
  db.seed("paymentCertificates", "pc-1", original);
  db.seed("paymentCertificates", "pc-1-r1", {
    certificateId: "pc-1-r1", ownerId: "user-a", projectId: "project-a", number: "PC-1-R1", status: "certified", sequence: 1,
    replacesCertificateId: "pc-1", correctionRootCertificateId: "pc-1", correctionRootNumber: "PC-1", replacementVersion: 1,
    finance: { retentionAmountCents: 3200 },
  });
  db.seed("retentionEvents", "prior-release", { ownerId: "user-a", projectId: "project-a", eventType: "release", amountCents: 1200, reference: "BANK-OLD" });

  const result = await createRetentionReleaseTransaction(options(db, {
    ...baseInput, eventId: "replacement-release", certificateId: "pc-1-r1", amount: "20.00",
  }));
  assert.equal(result.releasedTotalCents, 3200);
  assert.equal(result.outstandingCents, 0);
  assert.deepEqual(db.records.get("paymentCertificates/pc-1"), original);
  await assert.rejects(createRetentionReleaseTransaction(options(db, {
    ...baseInput, eventId: "over-release", certificateId: "pc-1-r1", amount: "0.01",
  })), { code: "retention-release-exceeds-balance" });
  await assert.rejects(createRetentionReleaseTransaction(options(db, {
    ...baseInput, eventId: "superseded-link", certificateId: "pc-1", amount: "0.01",
  })), { code: "certificate-link-invalid" });
});

test("multiple certified replacements use only the last active certificate's retention", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-1", {
    certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", number: "PC-1", status: "certified", sequence: 1,
    finance: { retentionAmountCents: 5000 },
  });
  db.seed("paymentCertificates", "pc-1-r1", {
    certificateId: "pc-1-r1", ownerId: "user-a", projectId: "project-a", number: "PC-1-R1", status: "certified", sequence: 1,
    replacesCertificateId: "pc-1", correctionRootCertificateId: "pc-1", correctionRootNumber: "PC-1", replacementVersion: 1,
    finance: { retentionAmountCents: 4000 },
  });
  db.seed("paymentCertificates", "pc-1-r2", {
    certificateId: "pc-1-r2", ownerId: "user-a", projectId: "project-a", number: "PC-1-R2", status: "certified", sequence: 1,
    replacesCertificateId: "pc-1-r1", correctionRootCertificateId: "pc-1", correctionRootNumber: "PC-1", replacementVersion: 2,
    finance: { retentionAmountCents: 3500 },
  });
  db.seed("retentionEvents", "prior-release", { ownerId: "user-a", projectId: "project-a", eventType: "release", amountCents: 1000 });

  const result = await createRetentionReleaseTransaction(options(db, {
    ...baseInput, eventId: "last-chain-release", certificateId: "pc-1-r2", amount: "25.00",
  }));
  assert.equal(result.releasedTotalCents, 3500);
  assert.equal(result.outstandingCents, 0);
  assert.equal(db.records.get("paymentCertificates/pc-1").finance.retentionAmountCents, 5000);
  assert.equal(db.records.get("paymentCertificates/pc-1-r1").finance.retentionAmountCents, 4000);
});

test("ambiguous certified replacement branches block a release without changing history", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  const parent = { ownerId: "user-a", projectId: "project-a", number: "PC-1", status: "certified", sequence: 1, finance: { retentionAmountCents: 5000 } };
  db.seed("paymentCertificates", "pc-1", { ...parent, certificateId: "pc-1" });
  for (const [id, version] of [["pc-1-r1a", 1], ["pc-1-r1b", 2]]) {
    db.seed("paymentCertificates", id, {
      certificateId: id, ownerId: "user-a", projectId: "project-a", number: `PC-1-R${version}`, status: "certified", sequence: 1,
      replacesCertificateId: "pc-1", correctionRootCertificateId: "pc-1", correctionRootNumber: "PC-1", replacementVersion: version,
      finance: { retentionAmountCents: 3000 },
    });
  }
  await assert.rejects(createRetentionReleaseTransaction(options(db, baseInput)), { code: "retention-history-ambiguous" });
  assert.equal([...db.records.keys()].filter((key) => key.startsWith("retentionEvents/")).length, 0);
  assert.deepEqual(db.records.get("paymentCertificates/pc-1"), { ...parent, certificateId: "pc-1" });
});

test("incomplete saved retention amounts fail safely without recording a release", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-1", {
    certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", number: "PC-1",
    status: "certified", sequence: 1, finance: {},
  });
  await assert.rejects(createRetentionReleaseTransaction(options(db, baseInput)), { code: "retention-history-ambiguous" });
  assert.equal(db.records.has("retentionEvents/release-1"), false);
});

test("a gap in the certified project sequence fails safely", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-2", {
    certificateId: "pc-2", ownerId: "user-a", projectId: "project-a", number: "PC-2",
    status: "certified", sequence: 2, finance: { retentionAmountCents: 5000 },
  });
  await assert.rejects(createRetentionReleaseTransaction(options(db, baseInput)), { code: "retention-history-ambiguous" });
  assert.equal(db.records.has("retentionEvents/release-1"), false);
});

test("retention balance excludes records outside the signed-in owner's project", async () => {
  const db = new MemoryDb();
  db.seed("projects", "project-a", { userId: "user-a" });
  db.seed("paymentCertificates", "pc-1", {
    certificateId: "pc-1", ownerId: "user-a", projectId: "project-a", number: "PC-1", status: "certified", sequence: 1,
    finance: { retentionAmountCents: 5000 },
  });
  db.seed("paymentCertificates", "foreign", {
    certificateId: "foreign", ownerId: "user-b", projectId: "project-a", number: "PC-X", status: "certified", sequence: 1,
    finance: { retentionAmountCents: 500000 },
  });
  db.seed("retentionEvents", "foreign-release", { ownerId: "user-b", projectId: "project-a", eventType: "release", amountCents: 400000 });
  const result = await createRetentionReleaseTransaction(options(db, { ...baseInput, amount: "50.00" }));
  assert.equal(result.releasedTotalCents, 5000);
  assert.equal(result.outstandingCents, 0);
});
