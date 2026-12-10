import assert from "node:assert/strict";
import test from "node:test";
import { savePaymentCertificateTransaction } from "./paymentCertificateServerOperations.js";

class Snapshot {
  constructor(id, value) { this.id = id; this.value = value; this.exists = value !== undefined; }
  data() { return this.value; }
}

class DocumentRef {
  constructor(db, collection, id) { this.db = db; this.collection = collection; this.id = id; this.path = `${collection}/${id}`; }
}

class Query {
  constructor(db, collection, filters = []) { this.db = db; this.collection = collection; this.filters = filters; }
  where(field, operator, value) { return new Query(this.db, this.collection, [...this.filters, [field, operator, value]]); }
  async get() {
    return {
      docs: [...this.db.records.entries()]
        .filter(([path]) => path.startsWith(`${this.collection}/`))
        .filter(([, value]) => this.filters.every(([field, , expected]) => value[field] === expected))
        .map(([path, value]) => new Snapshot(path.split("/").at(-1), value)),
    };
  }
}

class MemoryFirestore {
  constructor() { this.records = new Map(); this.tail = Promise.resolve(); }
  collection(name) {
    return {
      doc: (id) => new DocumentRef(this, name, id),
      where: (field, operator, value) => new Query(this, name).where(field, operator, value),
    };
  }
  seed(collection, id, value) { this.records.set(`${collection}/${id}`, structuredClone(value)); }
  async runTransaction(callback) {
    let release;
    const previous = this.tail;
    this.tail = new Promise((resolve) => { release = resolve; });
    await previous;
    const writes = [];
    const transaction = {
      get: async (ref) => ref instanceof Query ? ref.get() : new Snapshot(ref.id, this.records.get(ref.path)),
      create: (ref, value) => writes.push(["create", ref, structuredClone(value)]),
      set: (ref, value) => writes.push(["set", ref, structuredClone(value)]),
      update: (ref, value) => writes.push(["update", ref, structuredClone(value)]),
    };
    try {
      const result = await callback(transaction);
      for (const [type, ref, value] of writes) {
        if (type === "create" && this.records.has(ref.path)) throw new Error("Document already exists.");
        if (type === "update" && !this.records.has(ref.path)) throw new Error("Document does not exist.");
        this.records.set(ref.path, type === "update" ? { ...this.records.get(ref.path), ...value } : value);
      }
      return result;
    } finally { release(); }
  }
}

function fixture() {
  const db = new MemoryFirestore();
  db.seed("projects", "project-a", {
    userId: "user-a", projectName: "Brick House", projectReference: "BH-01", currency: "R",
    boq: [{ id: "brickwork", itemNumber: "1.1", name: "Brickwork", qty: 120, unit: "m²", rate: 250 }],
  });
  return db;
}

function input(overrides = {}) {
  return {
    action: "saveDraft", certificateId: "certificate-1", projectId: "project-a", revision: 0,
    expectedSequence: 1, previousCertificateId: null, number: "PC-001", valuationDate: "2026-12-01",
    periodStart: "2026-11-01", periodEnd: "2026-11-30", boqReference: "BH-01", client: { name: "Client" },
    lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: "24" }],
    adjustments: { retentionPercent: "0", materialsOnSite: "0", contraCharges: "0", variationAdjustment: "0", otherAdjustments: "0" },
    vatRatePercent: "15", ...overrides,
  };
}

function options(db) { return { db, uid: "user-a", serverTimestamp: () => "server-time", now: () => 1_800_000_000_000 }; }

test("certification persists the exact unsaved form values atomically", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  const certified = await savePaymentCertificateTransaction({
    ...options(db),
    input: input({ action: "certify", revision: 1, lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: "80" }] }),
  });
  const stored = db.records.get("paymentCertificates/certificate-1");
  assert.equal(stored.status, "certified");
  assert.equal(stored.revision, 2);
  assert.equal(stored.lines[0].currentCumulativeQuantity, 80);
  assert.equal(stored.finance.currentCumulativeWorkValueCents, 2_000_000);
  assert.equal(stored.finance.currentPeriodWorkValueCents, 2_000_000);
  assert.equal(certified.certificate.status, "certified");
});

test("a subsequent draft carries forward the previous certified quantity and amount", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({
    ...options(db), input: input({ action: "certify", revision: 1, lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: 80 }] }),
  });
  await savePaymentCertificateTransaction({
    ...options(db), input: input({
      certificateId: "certificate-2", expectedSequence: 2, previousCertificateId: "certificate-1",
      number: "PC-002", periodStart: "2026-12-01", periodEnd: "2026-12-31", valuationDate: "2026-12-31",
      lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: 100 }],
    }),
  });
  const second = db.records.get("paymentCertificates/certificate-2");
  assert.equal(second.lines[0].previousCumulativeQuantity, 80);
  assert.equal(second.lines[0].currentPeriodQuantity, 20);
  assert.equal(second.lines[0].previousCumulativeAmountCents, 2_000_000);
  assert.equal(second.lines[0].currentPeriodAmountCents, 500_000);
});

test("stale draft revisions cannot be certified", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ revision: 1, number: "PC-001-EDITED" }) });
  await assert.rejects(savePaymentCertificateTransaction({
    ...options(db), input: input({ action: "certify", revision: 1 }),
  }), (error) => error.code === "stale-certificate");
  assert.equal(db.records.get("paymentCertificates/certificate-1").status, "draft");
});

test("concurrent attempts to create the next sequence cannot both commit", async () => {
  const db = fixture();
  const results = await Promise.allSettled([
    savePaymentCertificateTransaction({ ...options(db), input: input({ certificateId: "certificate-a" }) }),
    savePaymentCertificateTransaction({ ...options(db), input: input({ certificateId: "certificate-b", number: "PC-002" }) }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal([...db.records.keys()].filter((path) => path.startsWith("paymentCertificates/")).length, 1);
});

test("concurrent certification attempts leave one immutable certified result", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  const results = await Promise.allSettled([1, 2].map(() => savePaymentCertificateTransaction({
    ...options(db), input: input({ action: "certify", revision: 1 }),
  })));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(db.records.get("paymentCertificates/certificate-1").status, "certified");
});

test("replacement certificates preserve the original snapshot and audit a separately certified correction", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input({ signatures: [{ designation: "Project Manager", date: "2026-12-02" }, { designation: "Client Representative", date: "" }] }) });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  const originalBefore = structuredClone(db.records.get("paymentCertificates/certificate-1"));
  const replacementResult = await savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId: "certificate-replacement-1", projectId: "project-a",
    replacesCertificateId: "certificate-1", correctionReason: "Quantity was overstated",
  } });
  assert.equal(replacementResult.certificate.number, "PC-001-R1");
  assert.equal(replacementResult.certificate.status, "draft");
  assert.equal(replacementResult.certificate.sequence, originalBefore.sequence);
  assert.equal(replacementResult.certificate.replacesCertificateId, "certificate-1");
  assert.equal(replacementResult.certificate.correctionInitiatedBy, "user-a");
  const replacementDraft = input({
    certificateId: "certificate-replacement-1", expectedSequence: 1, revision: 0,
    number: "PC-001-R1", replacesCertificateId: "certificate-1", correctionReason: "Quantity was overstated",
    lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: "18" }],
    signatures: [{ designation: "Project Manager", date: "2026-12-02" }, { designation: "Client Representative", date: "" }],
  });
  await savePaymentCertificateTransaction({ ...options(db), input: replacementDraft });
  const corrected = await savePaymentCertificateTransaction({ ...options(db), input: { ...replacementDraft, action: "certify", revision: 1 } });
  assert.equal(corrected.certificate.status, "certified");
  assert.equal(corrected.certificate.lines[0].currentCumulativeQuantity, 18);
  assert.equal(corrected.certificate.signatures[0].designation, "Project Manager");
  assert.deepEqual(db.records.get("paymentCertificates/certificate-1"), originalBefore);
  assert.equal(db.records.get("paymentCertificateHeads/project-a").latestCertificateId, "certificate-replacement-1");
  assert.equal(db.records.get("paymentCertificates/certificate-replacement-1").correctionReason, "Quantity was overstated");
});

test("concurrent replacement attempts cannot take over the same certificate sequence", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  const attempts = await Promise.allSettled(["replacement-a", "replacement-b"].map((certificateId) => savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId, projectId: "project-a", replacesCertificateId: "certificate-1", correctionReason: `Correction ${certificateId}`,
  } })));
  assert.equal(attempts.filter((entry) => entry.status === "fulfilled").length, 1);
  assert.equal(attempts.filter((entry) => entry.status === "rejected").length, 1);
});

test("cancelling a replacement preserves its audit record and restores the original sequence head", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  const original = structuredClone(db.records.get("paymentCertificates/certificate-1"));
  await savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId: "replacement-cancel", projectId: "project-a", replacesCertificateId: "certificate-1", correctionReason: "Wrong period quantity",
  } });
  const cancelled = await savePaymentCertificateTransaction({ ...options(db), input: { action: "cancelReplacement", certificateId: "replacement-cancel", projectId: "project-a" } });
  assert.equal(cancelled.certificate.status, "cancelled");
  assert.equal(cancelled.certificate.cancelledBy, "user-a");
  assert.equal(db.records.get("paymentCertificateHeads/project-a").latestCertificateId, "certificate-1");
  assert.deepEqual(db.records.get("paymentCertificates/certificate-1"), original);
  assert.equal((await savePaymentCertificateTransaction({ ...options(db), input: { action: "cancelReplacement", certificateId: "replacement-cancel", projectId: "project-a" } })).replayed, true);
});

test("a cancelled replacement keeps its version and the next certificate follows the restored head", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  const original = structuredClone(db.records.get("paymentCertificates/certificate-1"));

  const firstReplacementInput = {
    action: "createReplacement", certificateId: "replacement-cancelled-1", projectId: "project-a",
    replacesCertificateId: "certificate-1", correctionReason: "Correct the first valuation",
  };
  const firstReplacement = await savePaymentCertificateTransaction({ ...options(db), input: firstReplacementInput });
  assert.equal(firstReplacement.certificate.number, "PC-001-R1");
  await savePaymentCertificateTransaction({ ...options(db), input: { action: "cancelReplacement", certificateId: firstReplacement.certificate.id, projectId: "project-a" } });
  assert.equal(db.records.get("paymentCertificates/replacement-cancelled-1").status, "cancelled");
  assert.deepEqual(db.records.get("paymentCertificates/certificate-1"), original);
  assert.equal(db.records.get("paymentCertificateHeads/project-a").latestCertificateId, "certificate-1");

  const secondReplacement = await savePaymentCertificateTransaction({ ...options(db), input: {
    ...firstReplacementInput, certificateId: "replacement-cancelled-2", correctionReason: "Correct the second valuation",
  } });
  assert.equal(secondReplacement.certificate.number, "PC-001-R2");
  assert.equal(secondReplacement.certificate.replacementVersion, 2);
  await savePaymentCertificateTransaction({ ...options(db), input: {
    action: "cancelReplacement", certificateId: secondReplacement.certificate.id, projectId: "project-a",
  } });

  const nextCertificate = await savePaymentCertificateTransaction({ ...options(db), input: input({
    certificateId: "certificate-2", expectedSequence: 2, previousCertificateId: "certificate-1",
    number: "PC-002", periodStart: "2027-01-01", periodEnd: "2027-01-31", valuationDate: "2027-01-31",
    lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: "40" }],
  }) });
  assert.equal(nextCertificate.certificate.sequence, 2);
  assert.equal(nextCertificate.certificate.previousCertificateId, "certificate-1");
  assert.equal(db.records.get("paymentCertificateHeads/project-a").latestCertificateId, "certificate-2");
  assert.equal(db.records.get("paymentCertificates/replacement-cancelled-1").number, "PC-001-R1");
});

test("replacement versions remain sequential across multiple certified replacements", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });

  const first = await savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId: "replacement-chain-1", projectId: "project-a",
    replacesCertificateId: "certificate-1", correctionReason: "First correction",
  } });
  const firstDraft = input({
    certificateId: first.certificate.id, revision: 0, number: first.certificate.number,
    replacesCertificateId: first.certificate.replacesCertificateId, correctionReason: first.certificate.correctionReason,
    lines: [{ boqItemId: "brickwork", currentCumulativeQuantity: "18" }],
  });
  await savePaymentCertificateTransaction({ ...options(db), input: firstDraft });
  await savePaymentCertificateTransaction({ ...options(db), input: { ...firstDraft, action: "certify", revision: 1 } });

  const second = await savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId: "replacement-chain-2", projectId: "project-a",
    replacesCertificateId: "replacement-chain-1", correctionReason: "Second correction",
  } });
  assert.equal(second.certificate.number, "PC-001-R2");
  assert.equal(second.certificate.replacementVersion, 2);
  assert.equal(second.certificate.replacesCertificateId, "replacement-chain-1");
  assert.equal(second.certificate.correctionRootCertificateId, "certificate-1");
  assert.equal(db.records.get("paymentCertificates/certificate-1").status, "certified");
  assert.equal(db.records.get("paymentCertificates/replacement-chain-1").status, "certified");
});

test("repeating the same replacement request is idempotent", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  const request = {
    action: "createReplacement", certificateId: "replacement-idempotent", projectId: "project-a",
    replacesCertificateId: "certificate-1", correctionReason: "Correct the valuation",
  };
  const first = await savePaymentCertificateTransaction({ ...options(db), input: request });
  const replay = await savePaymentCertificateTransaction({ ...options(db), input: request });
  assert.equal(first.certificate.number, "PC-001-R1");
  assert.equal(replay.replayed, true);
  assert.equal(replay.certificate.number, "PC-001-R1");
  assert.equal([...db.records.keys()].filter((path) => path.startsWith("paymentCertificates/")).length, 2);
});

test("incomplete historical replacement versions block allocation instead of guessing", async () => {
  const db = fixture();
  await savePaymentCertificateTransaction({ ...options(db), input: input() });
  await savePaymentCertificateTransaction({ ...options(db), input: input({ action: "certify", revision: 1 }) });
  db.seed("paymentCertificates", "legacy-replacement-r2", {
    certificateId: "legacy-replacement-r2", ownerId: "user-a", projectId: "project-a",
    number: "PC-001-R2", status: "cancelled", sequence: 1, replacesCertificateId: "certificate-1",
    correctionRootCertificateId: "certificate-1", correctionRootNumber: "PC-001", replacementVersion: 2,
  });
  await assert.rejects(savePaymentCertificateTransaction({ ...options(db), input: {
    action: "createReplacement", certificateId: "replacement-after-gap", projectId: "project-a",
    replacesCertificateId: "certificate-1", correctionReason: "Do not infer the missing version",
  } }), { code: "certificate-replacement-history-ambiguous" });
  assert.equal(db.records.has("paymentCertificates/replacement-after-gap"), false);
  assert.equal(db.records.get("paymentCertificates/legacy-replacement-r2").number, "PC-001-R2");
});

test("signature designations and dates are validated and persisted with the draft snapshot", async () => {
  const db = fixture();
  const saved = await savePaymentCertificateTransaction({ ...options(db), input: input({ signatures: [{ designation: "Architect", date: "2026-12-02" }, { designation: "Client Rep", date: "" }] }) });
  assert.deepEqual(saved.certificate.signatures, [{ designation: "Architect", date: "2026-12-02" }, { designation: "Client Rep", date: "" }]);
  await assert.rejects(savePaymentCertificateTransaction({ ...options(fixture()), input: input({ signatures: [{ designation: "", date: "2026-99-99" }, {}] }) }), /Signature date 1 is invalid/);
});

test("server operation rejects foreign project ownership and client-supplied calculations", async () => {
  const db = fixture();
  await assert.rejects(savePaymentCertificateTransaction({ ...options(db), uid: "user-b", input: input() }), (error) => error.code === "project-not-found");
  await assert.rejects(savePaymentCertificateTransaction({ ...options(db), input: input({ finance: { netAmountPayableCents: 1 } }) }), /unsupported fields/);
});
