import assert from "node:assert/strict";
import test from "node:test";
import { createCostReportingEntryTransaction, createRegisterAdjustmentTransaction } from "./costReportingServerOperations.js";

class Snapshot {
  constructor(id, value) { this.id = id; this.value = value; this.exists = value !== undefined; }
  data() { return this.value; }
}

class DocumentRef {
  constructor(db, collection, id) { this.db = db; this.collection = collection; this.id = id; this.path = `${collection}/${id}`; }
}

class MemoryFirestore {
  constructor() { this.records = new Map(); this.tail = Promise.resolve(); }
  collection(name) { return { doc: (id) => new DocumentRef(this, name, id) }; }
  seed(collection, id, value) { this.records.set(`${collection}/${id}`, structuredClone(value)); }
  async runTransaction(callback) {
    let release;
    const previous = this.tail;
    this.tail = new Promise((resolve) => { release = resolve; });
    await previous;
    const writes = [];
    const transaction = {
      get: async (ref) => new Snapshot(ref.id, this.records.get(ref.path)),
      create: (ref, value) => writes.push([ref, structuredClone(value)]),
    };
    try {
      const result = await callback(transaction);
      for (const [ref, value] of writes) {
        if (this.records.has(ref.path)) throw new Error("Document already exists.");
        this.records.set(ref.path, value);
      }
      return result;
    } finally { release(); }
  }
}

function fixture() {
  const db = new MemoryFirestore();
  db.seed("projects", "project-a", {
    userId: "user-a", projectName: "House", boq: [{ id: "item-a", name: "Concrete", unit: "m3", qty: 50, rate: 100 }],
  });
  return db;
}

const serverOptions = (db) => ({
  db, uid: "user-a", serverTimestamp: () => "server-time",
  timestampFromDate: (date) => ({ seconds: Math.floor(date.getTime() / 1000) }),
});

test("server validates BOQ item ownership and records dated actual progress", async () => {
  const db = fixture();
  const result = await createCostReportingEntryTransaction({ ...serverOptions(db), input: {
    action: "progress", entryId: "progress-1", projectId: "project-a", date: "2026-12-03",
    boqItemId: "item-a", quantity: "2.5", notes: "Measured work",
  } });
  const entry = db.records.get("actualProgressEntries/progress-1");
  assert.equal(result.replayed, false);
  assert.equal(entry.ownerId, "user-a");
  assert.equal(entry.quantity, 2.5);
  assert.equal(entry.itemDescription, "Concrete");
  assert.equal(entry.date.seconds, Math.floor(Date.parse("2026-12-03T00:00:00.000Z") / 1000));
});

test("expense transaction derives VAT-inclusive cash outflow in safe integer cents", async () => {
  const db = fixture();
  await createCostReportingEntryTransaction({ ...serverOptions(db), input: {
    action: "expense", entryId: "expense-1", projectId: "project-a", date: "2026-12-03",
    description: "Cement", category: "Materials", supplier: "Supply Co", reference: "REF-1",
    amount: "100.00", vatTreatment: "exclusive", notes: "",
  } });
  const entry = db.records.get("projectExpenses/expense-1");
  assert.equal(entry.inputAmountCents, 10000);
  assert.equal(entry.amountCents, 11500);
  assert.equal(entry.vatRatePercent, 15);
  assert.equal(entry.ownerId, "user-a");
});

test("entry IDs provide idempotent retries and reject reuse with changed data", async () => {
  const db = fixture();
  const input = { action: "progress", entryId: "progress-1", projectId: "project-a", date: "2026-12-03", boqItemId: "item-a", quantity: 1, notes: "" };
  const first = await createCostReportingEntryTransaction({ ...serverOptions(db), input });
  const retry = await createCostReportingEntryTransaction({ ...serverOptions(db), input });
  assert.equal(first.replayed, false);
  assert.equal(retry.replayed, true);
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...input, quantity: 2 } }), { code: "cost-entry-conflict" });
  assert.equal(db.records.size, 2);
});

test("concurrent requests with the same idempotency reference create one register entry", async () => {
  const db = fixture();
  const input = { action: "expense", entryId: "expense-1", projectId: "project-a", date: "2026-12-03", description: "Cement", category: "Materials", amount: 100, vatTreatment: "inclusive" };
  const results = await Promise.all([
    createCostReportingEntryTransaction({ ...serverOptions(db), input }),
    createCostReportingEntryTransaction({ ...serverOptions(db), input }),
  ]);
  assert.deepEqual(results.map((result) => result.replayed).sort(), [false, true]);
  assert.equal([...db.records.keys()].filter((key) => key.startsWith("projectExpenses/")).length, 1);
});

test("server rejects foreign or archived projects and BOQ references outside the project", async () => {
  const db = fixture();
  db.seed("projects", "foreign-project", { userId: "user-b", boq: [{ id: "item-a" }] });
  db.seed("projects", "archived-project", { userId: "user-a", archivedAt: "archived", boq: [{ id: "item-a" }] });
  const progress = { action: "progress", entryId: "progress-1", projectId: "project-a", date: "2026-12-03", boqItemId: "missing", quantity: 1 };
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...progress, boqItemId: "missing" } }), { code: "boq-item-not-found" });
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...progress, entryId: "progress-2", projectId: "foreign-project", boqItemId: "item-a" } }), { code: "project-not-found" });
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...progress, entryId: "progress-3", projectId: "archived-project", boqItemId: "item-a" } }), { code: "project-not-found" });
});

test("server rejects invalid dates, unsafe expenses and client-supplied derived fields", async () => {
  const db = fixture();
  const base = { action: "expense", entryId: "expense-1", projectId: "project-a", date: "2026-02-30", description: "Cement", category: "Materials", amount: 10, vatTreatment: "exclusive" };
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: base }), { code: "invalid-cost-entry" });
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...base, date: "2026-12-03", amount: Number.MAX_SAFE_INTEGER } }), { code: "invalid-cost-entry" });
  await assert.rejects(createCostReportingEntryTransaction({ ...serverOptions(db), input: { ...base, date: "2026-12-03", amount: 10, amountCents: 1000 } }), { code: "invalid-cost-entry" });
});

test("register corrections are append-only, auditable, idempotent and exclusive per source", async () => {
  const db = fixture();
  db.seed("actualProgressEntries", "progress-1", { ownerId: "user-a", projectId: "project-a", boqItemId: "item-a", quantity: 2, date: "original-date" });
  const input = { action: "correctProgress", projectId: "project-a", entryId: "progress-1", effectiveDate: "2026-12-05", quantity: "3.5", reason: "Measured twice" };
  const first = await createRegisterAdjustmentTransaction({ ...serverOptions(db), input });
  const retry = await createRegisterAdjustmentTransaction({ ...serverOptions(db), input });
  assert.equal(first.replayed, false);
  assert.equal(retry.replayed, true);
  assert.equal(db.records.get("actualProgressEntries/progress-1").quantity, 2);
  assert.equal(db.records.get(`registerAdjustments/${first.adjustmentId}`).replacementData.quantity, 3.5);
  await assert.rejects(createRegisterAdjustmentTransaction({ ...serverOptions(db), input: { ...input, quantity: "4" } }), { code: "register-adjustment-exists" });
});

test("register reversal preserves source evidence and rejects foreign project entries", async () => {
  const db = fixture();
  db.seed("projectExpenses", "expense-1", { ownerId: "user-a", projectId: "project-a", inputAmountCents: 500, amountCents: 500 });
  const input = { action: "reverseExpense", projectId: "project-a", entryId: "expense-1", effectiveDate: "2026-12-05", reason: "Duplicate entry" };
  const result = await createRegisterAdjustmentTransaction({ ...serverOptions(db), input });
  assert.equal(db.records.get("projectExpenses/expense-1").amountCents, 500);
  assert.equal(db.records.get(`registerAdjustments/${result.adjustmentId}`).eventType, "reversal");
  await assert.rejects(createRegisterAdjustmentTransaction({ ...serverOptions(db), input: { ...input, projectId: "missing-project" } }), { code: "project-not-found" });
});
