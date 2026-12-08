import assert from "node:assert/strict";
import test from "node:test";
import { createInvoiceTransaction, createPaymentTransaction, getPaymentBalances, recordCommercialDecisionTransaction } from "./commercialServerOperations.js";
import { createCommercialRecord } from "./commercialFirestore.js";
import { buildQuotationSnapshot, buildVariationSnapshot } from "./commercialModel.js";

class Snapshot {
  constructor(id, value) { this.id = id; this.value = value; this.exists = value !== undefined; }
  data() { return this.value; }
}

class MemoryQuery {
  constructor(db, name, filters = [], max = Infinity) { this.db = db; this.name = name; this.filters = filters; this.max = max; }
  where(field, operator, value) { return new MemoryQuery(this.db, this.name, [...this.filters, [field, operator, value]], this.max); }
  limit(max) { return new MemoryQuery(this.db, this.name, this.filters, max); }
  async get() {
    const docs = [...this.db.records.entries()]
      .filter(([path]) => path.startsWith(`${this.name}/`) && !path.slice(this.name.length + 1).includes("/"))
      .filter(([, value]) => this.filters.every(([field, operator, expected]) => {
        const actual = field.split(".").reduce((item, part) => item?.[part], value);
        return operator === "==" && actual === expected;
      }))
      .slice(0, this.max)
      .map(([path, value]) => new Snapshot(path.split("/").at(-1), value));
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}

class MemoryDocument {
  constructor(db, name, id) { this.db = db; this.name = name; this.id = id; this.path = `${name}/${id}`; }
}

class MemoryFirestore {
  constructor() { this.records = new Map(); this.transactionTail = Promise.resolve(); }
  collection(name) {
    return {
      doc: (id) => new MemoryDocument(this, name, id),
      where: (field, operator, value) => new MemoryQuery(this, name).where(field, operator, value),
    };
  }
  seed(name, id, value) { this.records.set(`${name}/${id}`, structuredClone(value)); }
  async runTransaction(callback) {
    let release;
    const previous = this.transactionTail;
    this.transactionTail = new Promise((resolve) => { release = resolve; });
    await previous;
    const writes = [];
    const transaction = {
      get: async (target) => target instanceof MemoryQuery
        ? target.get()
        : new Snapshot(target.id, this.records.get(target.path)),
      create: (ref, value) => writes.push(["create", ref, structuredClone(value)]),
      update: (ref, value) => writes.push(["update", ref, structuredClone(value)]),
    };
    try {
      const result = await callback(transaction);
      for (const [kind, ref, value] of writes) {
        if (kind === "create") {
          if (this.records.has(ref.path)) throw new Error("document already exists");
          this.records.set(ref.path, value);
        } else {
          if (!this.records.has(ref.path)) throw new Error("document does not exist");
          this.records.set(ref.path, { ...this.records.get(ref.path), ...value });
        }
      }
      return result;
    } finally { release(); }
  }
}

const project = { id: "project-a", projectName: "House", currency: "ZAR" };
const company = { companyName: "Example QS" };
const quoteSnapshot = buildQuotationSnapshot({
  project,
  items: [{ id: "source-line", name: "Concrete", qty: 1, unit: "m3", pricingBasis: "manual", manualRate: 100 }],
  selectedItemIds: ["source-line"],
  client: { name: "Client" },
  company,
  quotationNumber: "QT-1",
});
function invoiceDb({ quoteStatus = "accepted", paidTotalCents, priorPayments = [] } = {}) {
  const db = new MemoryFirestore();
  db.seed("projects", project.id, { ...project, userId: "user-a" });
  db.seed("commercialRecords", "quote-a", {
    ownerId: "user-a", projectId: project.id, kind: "quotation", status: quoteStatus, number: "QT-1", snapshot: quoteSnapshot,
  });
  db.seed("commercialRecords", "invoice-a", {
    ownerId: "user-a", projectId: project.id, kind: "invoice", status: "issued", number: "INV-2026-AAAAAAAAAAAA",
    snapshot: { quotationId: "legacy-quote", finance: { total: 100 } },
    ...(paidTotalCents === undefined ? {} : { paidTotalCents }),
  });
  for (const [id, value] of priorPayments) db.seed("commercialRecords", id, value);
  return db;
}

function decisionDb({ kind = "quotation", status = "issued", ownerId = "user-a", projectId = project.id, snapshotProjectId } = {}) {
  const db = new MemoryFirestore();
  db.seed("projects", project.id, { ...project, userId: "user-a" });
  db.seed("projects", "project-b", { ...project, userId: "user-b" });
  db.seed("commercialRecords", "decision-record", {
    ownerId, projectId, kind, status, number: "QT-DECISION",
    snapshot: { lines: [], ...(snapshotProjectId ? { project: { projectId: snapshotProjectId, id: snapshotProjectId } } : {}) },
  });
  return db;
}

function invoiceInput(overrides = {}) {
  return {
    projectId: "project-a", quotationId: "", variationIds: [],
    invoiceNumber: "INV-2026-BBBBBBBBBBBB", invoiceDate: "2026-12-07", dueDate: "2027-01-07",
    client: { name: "Client" }, company, lines: [{ description: "Concrete", quantity: 1, unit: "m3", unitRate: 100 }], vatRatePercent: 0, layoutId: "site-classic", ...overrides,
  };
}
function paymentInput(overrides = {}) {
  return {
    projectId: "project-a", invoiceId: "invoice-a", paymentNumber: "PAY-2026-CCCCCCCCCCCC",
    amount: 25, date: "2026-12-07", reference: "Transfer 1", notes: "Part payment", ...overrides,
  };
}
const serverTimestamp = () => "server-time";

test("the browser commercial write helper refuses invoice and payment records", async () => {
  for (const kind of ["invoice", "payment"]) {
    await assert.rejects(createCommercialRecord({}, "user-a", {
      projectId: "project-a", kind, status: kind === "invoice" ? "issued" : "recorded", number: `${kind}-1`, snapshot: {},
    }), /authenticated server operations/);
  }
});

test("server invoices validate and snapshot user-entered lines, while rejecting unsupported snapshot injection", async () => {
  const db = invoiceDb();
  await assert.rejects(createInvoiceTransaction({
    db, uid: "user-a", input: invoiceInput({ snapshot: { lines: [{ description: "forged", lineAmount: 1 }] } }), serverTimestamp,
  }), /unsupported fields/);
  const invoice = await createInvoiceTransaction({ db, uid: "user-a", input: invoiceInput({ quotationId: "quote-a" }), serverTimestamp });
  assert.equal(invoice.snapshot.lines[0].description, "Concrete");
  assert.equal(invoice.snapshot.lines[0].lineAmount, 100);
  assert.equal(invoice.paidTotalCents, 0);
});

test("an independent unassigned invoice supports transaction-backed partial payments", async () => {
  const db = invoiceDb();
  const number = "INV-2026-FFFFFFFFFFFF";
  const invoice = await createInvoiceTransaction({
    db, uid: "user-a", input: invoiceInput({ projectId: "", invoiceNumber: number, vatRatePercent: 0 }), serverTimestamp,
  });
  assert.equal(invoice.projectId, null);
  assert.equal(invoice.status, "draft");
  db.records.set(`commercialRecords/${number}`, { ...invoice, status: "issued" });
  const payment = await createPaymentTransaction({
    db, uid: "user-a", input: paymentInput({ projectId: null, invoiceId: number, amount: 35 }),
    idempotencyKey: "unassigned-invoice-payment", serverTimestamp,
  });
  assert.deepEqual(payment, { paymentId: paymentInput().paymentNumber, paymentsReceived: 35, outstanding: 65, replayed: false });
  assert.equal(db.records.get(`commercialRecords/${number}`).paidTotalCents, 3500);
});

test("invoices can be created independently and validate any optional quotation and variation links by owner", async () => {
  const independent = await createInvoiceTransaction({ db: invoiceDb(), uid: "user-a", input: invoiceInput(), serverTimestamp });
  assert.equal(independent.snapshot.quotationId, "");
  assert.equal(independent.snapshot.finance.total, 100);
  await createInvoiceTransaction({ db: invoiceDb({ quoteStatus: "draft" }), uid: "user-a", input: invoiceInput({ invoiceNumber: "INV-2026-DDDDDDDDDDDD", quotationId: "quote-a" }), serverTimestamp });
  await assert.rejects(createInvoiceTransaction({ db: invoiceDb(), uid: "user-a", input: invoiceInput({ projectId: "other-project" }), serverTimestamp }), /not found|does not belong/);
  const db = invoiceDb();
  db.seed("commercialRecords", "variation-a", {
    ownerId: "user-a", projectId: project.id, kind: "variation", status: "submitted", number: "VO-1",
    snapshot: buildVariationSnapshot({ project, description: "Extra work", quantity: 1, unit: "item", unitRate: 10, number: "VO-1" }),
  });
  const invoice = await createInvoiceTransaction({ db, uid: "user-a", input: invoiceInput({ variationIds: ["variation-a"] }), serverTimestamp });
  assert.deepEqual(invoice.snapshot.variationIds, ["variation-a"]);
  await assert.rejects(createInvoiceTransaction({ db, uid: "user-a", input: invoiceInput({ invoiceNumber: "INV-2026-EEEEEEEEEEEE", lines: [] }), serverTimestamp }), /incomplete or invalid/);
});

test("authenticated server operation records quotation acceptance and rejection with audit metadata", async () => {
  const acceptedDb = decisionDb();
  const accepted = await recordCommercialDecisionTransaction({
    db: acceptedDb,
    uid: "user-a",
    input: { recordId: "decision-record", decision: "accepted", note: "Client email dated 2026-12-07" },
    serverTimestamp,
    now: () => new Date("2026-12-07T10:30:00.000Z"),
  });
  assert.equal(accepted.status, "accepted");
  assert.deepEqual(acceptedDb.records.get("commercialRecords/decision-record").decisionHistory, [{
    decision: "accepted",
    recordedAt: "2026-12-07T10:30:00.000Z",
    recordedBy: "user-a",
    note: "Client email dated 2026-12-07",
  }]);

  const rejectedDb = decisionDb({ kind: "variation", status: "submitted" });
  const rejected = await recordCommercialDecisionTransaction({
    db: rejectedDb,
    uid: "user-a",
    input: { recordId: "decision-record", decision: "rejected" },
    serverTimestamp,
    now: () => new Date("2026-12-07T11:00:00.000Z"),
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejectedDb.records.get("commercialRecords/decision-record").decisionHistory[0].recordedBy, "user-a");
});

test("decision operation rejects wrong owners, wrong projects, and invalid lifecycle states", async () => {
  await assert.rejects(recordCommercialDecisionTransaction({
    db: decisionDb({ ownerId: "user-b" }), uid: "user-a",
    input: { recordId: "decision-record", decision: "accepted" }, serverTimestamp,
  }), /unavailable for this account/);
  await assert.rejects(recordCommercialDecisionTransaction({
    db: decisionDb({ projectId: "project-b" }), uid: "user-a",
    input: { recordId: "decision-record", decision: "accepted" }, serverTimestamp,
  }), /unavailable for this account/);
  await assert.rejects(recordCommercialDecisionTransaction({
    db: decisionDb({ snapshotProjectId: "project-b" }), uid: "user-a",
    input: { recordId: "decision-record", decision: "accepted" }, serverTimestamp,
  }), /snapshot does not match its project association/);
  await assert.rejects(recordCommercialDecisionTransaction({
    db: decisionDb({ status: "draft" }), uid: "user-a",
    input: { recordId: "decision-record", decision: "accepted" }, serverTimestamp,
  }), /Only an issued quotation/);
  await assert.rejects(recordCommercialDecisionTransaction({
    db: decisionDb({ kind: "variation", status: "draft" }), uid: "user-a",
    input: { recordId: "decision-record", decision: "rejected" }, serverTimestamp,
  }), /Only a submitted variation/);
});

test("repeated decision requests return the original decision history without rewriting it", async () => {
  const db = decisionDb();
  const input = { recordId: "decision-record", decision: "accepted", note: "Original note" };
  const first = await recordCommercialDecisionTransaction({ db, uid: "user-a", input, serverTimestamp, now: () => new Date("2026-12-07T10:30:00.000Z") });
  const originalHistory = structuredClone(db.records.get("commercialRecords/decision-record").decisionHistory);
  const repeated = await recordCommercialDecisionTransaction({ db, uid: "user-a", input: { ...input, note: "Changed retry note" }, serverTimestamp, now: () => new Date("2026-12-08T10:30:00.000Z") });
  assert.equal(first.replayed, false);
  assert.equal(repeated.replayed, true);
  assert.deepEqual(db.records.get("commercialRecords/decision-record").decisionHistory, originalHistory);
  await assert.rejects(recordCommercialDecisionTransaction({
    db, uid: "user-a", input: { recordId: "decision-record", decision: "rejected" }, serverTimestamp,
  }), /already been recorded/);
});

test("legacy accepted records stay eligible and retries do not invent missing decision metadata", async () => {
  const db = decisionDb({ status: "accepted" });
  const result = await recordCommercialDecisionTransaction({
    db, uid: "user-a", input: { recordId: "decision-record", decision: "accepted", note: "Do not backfill" }, serverTimestamp,
  });
  assert.equal(result.replayed, true);
  assert.equal(result.legacy, true);
  assert.equal(Object.hasOwn(db.records.get("commercialRecords/decision-record"), "decisionHistory"), false);
});

test("linked variation records remain optional associations and do not silently alter entered invoice lines", async () => {
  const db = invoiceDb();
  const variation = {
    ownerId: "user-a", projectId: project.id, kind: "variation", status: "accepted", number: "VO-1",
    snapshot: buildVariationSnapshot({ project, description: "Extra work", quantity: 2, unit: "item", unitRate: 10, number: "VO-1" }),
  };
  db.seed("commercialRecords", "variation-a", variation);
  const withoutSelected = await createInvoiceTransaction({ db: invoiceDb(), uid: "user-a", input: invoiceInput(), serverTimestamp });
  assert.equal(withoutSelected.snapshot.lines.length, 1);
  const withSelected = await createInvoiceTransaction({ db, uid: "user-a", input: invoiceInput({ variationIds: ["variation-a"] }), serverTimestamp });
  assert.equal(withSelected.snapshot.lines.length, 1);
  assert.equal(withSelected.snapshot.finance.subtotal, 100);
  assert.deepEqual(withSelected.snapshot.variationIds, ["variation-a"]);
});

test("invoice transaction prevents duplicate invoice numbers while preserving legacy records", async () => {
  const db = invoiceDb();
  db.seed("commercialRecords", "INV-2026-AAAAAAAAAAAA", { ownerId: "user-a", kind: "invoice", number: "INV-2026-AAAAAAAAAAAA" });
  await assert.rejects(createInvoiceTransaction({ db, uid: "user-a", input: invoiceInput({ invoiceNumber: "INV-2026-AAAAAAAAAAAA" }), serverTimestamp }), /already exists/);
  const fresh = invoiceDb();
  const attempts = await Promise.allSettled([
    createInvoiceTransaction({ db: fresh, uid: "user-a", input: invoiceInput(), serverTimestamp }),
    createInvoiceTransaction({ db: fresh, uid: "user-a", input: invoiceInput(), serverTimestamp }),
  ]);
  assert.equal(attempts.filter((entry) => entry.status === "fulfilled").length, 1);
  assert.equal(fresh.records.has("commercialRecords/invoice-a"), true);
});

test("payment transaction preserves legacy payments, allows partial payments and reports balances", async () => {
  const oldPayment = {
    ownerId: "user-a", projectId: project.id, kind: "payment", status: "recorded",
    snapshot: { invoiceId: "invoice-a", amount: 20 },
  };
  const db = invoiceDb({ priorPayments: [["historical-payment", oldPayment]] });
  const result = await createPaymentTransaction({ db, uid: "user-a", input: paymentInput(), idempotencyKey: "idem-key-0001", serverTimestamp });
  assert.deepEqual(result, { paymentId: paymentInput().paymentNumber, paymentsReceived: 45, outstanding: 55, replayed: false });
  assert.deepEqual(db.records.get("commercialRecords/historical-payment"), oldPayment);
  assert.equal(db.records.get("commercialRecords/invoice-a").paidTotalCents, 4500);
});

test("payment transaction rejects non-positive amounts, wrong owner/project, and overpayment", async () => {
  const db = invoiceDb({ paidTotalCents: 9000 });
  for (const amount of [0, -1]) {
    await assert.rejects(createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ amount }), idempotencyKey: "idem-key-0002", serverTimestamp }), /positive payment/);
  }
  await assert.rejects(createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ amount: 10.01 }), idempotencyKey: "idem-key-0003", serverTimestamp }), /remaining balance/);
  await assert.rejects(createPaymentTransaction({ db, uid: "user-b", input: paymentInput(), idempotencyKey: "idem-key-0004", serverTimestamp }), /unavailable/);
  await assert.rejects(createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ projectId: "wrong-project" }), idempotencyKey: "idem-key-0005", serverTimestamp }), /not found|unavailable/);
  db.seed("projects", "project-b", { id: "project-b", userId: "user-a" });
  db.seed("commercialRecords", "foreign-invoice", {
    ownerId: "user-b", projectId: "project-b", kind: "invoice", status: "issued", number: "INV-FOREIGN",
    snapshot: { finance: { total: 100 } },
  });
  await assert.rejects(createPaymentTransaction({
    db, uid: "user-a", input: paymentInput({ projectId: "project-b", invoiceId: "foreign-invoice" }),
    idempotencyKey: "idem-key-0006", serverTimestamp,
  }), /unavailable/);
});

test("concurrent payment attempts cannot exceed the invoice total", async () => {
  const db = invoiceDb({ paidTotalCents: 8000 });
  const attempts = await Promise.allSettled([
    createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ amount: 15 }), idempotencyKey: "idem-key-0101", serverTimestamp }),
    createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ amount: 15, paymentNumber: "PAY-2026-DDDDDDDDDDDD" }), idempotencyKey: "idem-key-0102", serverTimestamp }),
  ]);
  assert.equal(attempts.filter((entry) => entry.status === "fulfilled").length, 1);
  assert.equal(db.records.get("commercialRecords/invoice-a").paidTotalCents, 9500);
  const payments = [...db.records.entries()].filter(([path, record]) => path.startsWith("commercialRecords/") && record.kind === "payment");
  assert.equal(payments.reduce((sum, [, record]) => sum + Math.round(record.snapshot.amount * 100), 0), 1500);
});

test("payment idempotency returns one payment for retries and rejects key reuse with different details", async () => {
  const db = invoiceDb({ paidTotalCents: 0 });
  const input = paymentInput();
  const first = await createPaymentTransaction({ db, uid: "user-a", input, idempotencyKey: "idem-key-0201", serverTimestamp });
  const retry = await createPaymentTransaction({ db, uid: "user-a", input, idempotencyKey: "idem-key-0201", serverTimestamp });
  assert.equal(first.paymentId, retry.paymentId);
  assert.equal(retry.replayed, true);
  assert.equal(db.records.get("commercialRecords/invoice-a").paidTotalCents, 2500);
  await assert.rejects(createPaymentTransaction({ db, uid: "user-a", input: paymentInput({ amount: 20 }), idempotencyKey: "idem-key-0201", serverTimestamp }), /different payment details/);
});

test("balance summaries include all owner payments and prefer the server-maintained paid total", async () => {
  const historical = {
    ownerId: "user-a", projectId: project.id, kind: "payment", status: "recorded",
    snapshot: { invoiceId: "invoice-a", amount: 20 },
  };
  const db = invoiceDb({ priorPayments: [["historical-payment", historical]] });
  db.seed("commercialRecords", "foreign-payment", {
    ...historical, ownerId: "user-b", snapshot: { invoiceId: "invoice-a", amount: 500 },
  });
  assert.deepEqual(await getPaymentBalances({ db, uid: "user-a" }), {
    "invoice-a": { invoiceTotalCents: 10000, paidTotalCents: 2000, outstandingCents: 8000 },
  });
  db.seed("commercialRecords", "invoice-a", { ...db.records.get("commercialRecords/invoice-a"), paidTotalCents: 4000 });
  assert.deepEqual(await getPaymentBalances({ db, uid: "user-a" }), {
    "invoice-a": { invoiceTotalCents: 10000, paidTotalCents: 4000, outstandingCents: 6000 },
  });
  db.seed("commercialRecords", "mislinked-payment", {
    ...historical, projectId: "other-project", snapshot: { invoiceId: "invoice-a", amount: 5 },
  });
  await assert.rejects(getPaymentBalances({ db, uid: "user-a" }), /relationships need review/);
});
