import test from "node:test";
import assert from "node:assert/strict";
import { loadOwnedProjectContext, loadProjectCommercialContext } from "./projectCommercialContext.js";

function fakeDb({ project, collections = {} }) {
  const reads = [];
  return {
    reads,
    collection(name) {
      return {
        doc(id) {
          return { async get() { return { exists: Boolean(project) && id === "project-a", id, data: () => project }; } };
        },
        where(field, _operator, value) {
          const filters = [[field, value]];
          const query = {
            where(nextField, _nextOperator, nextValue) { filters.push([nextField, nextValue]); return this; },
            limit(maximum) { this.maximum = maximum; return this; },
            async get() {
              reads.push(name);
              const docs = (collections[name] || [])
                .filter((row) => filters.every(([key, expected]) => row[key] === expected))
                .slice(0, this.maximum || undefined)
                .map((row, index) => ({ id: row.id || `${name}-${index}`, data: () => row }));
              return { docs };
            },
          };
          return query;
        },
      };
    },
  };
}

const project = {
  userId: "user-a", projectName: "Clinic", currency: "ZAR", scopeDescription: "New clinic",
  boq: [{ id: "item-1", name: "Concrete", qty: 10, rate: 100, unit: "m3" }],
  boqWorkflow: {
    schemaVersion: 1, boqId: "boq-a", currentVersion: { id: "version-a", number: 1, status: "issued" },
    sections: [], events: [],
    issuedVersions: [{ id: "version-a", number: 1, status: "issued", items: [{ id: "item-1", name: "Concrete", qty: 10, rate: 100, unit: "m3" }] }],
  },
};

test("returns project-scoped deterministic summaries with financial categories kept distinct", async () => {
  const db = fakeDb({ project, collections: {
    actualProgressEntries: [
      { id: "progress-a", ownerId: "user-a", projectId: "project-a", boqItemId: "item-1", quantity: 2, date: "2026-12-01" },
      { id: "progress-other", ownerId: "user-b", projectId: "project-a", boqItemId: "item-1", quantity: 900, date: "2026-12-01" },
    ],
    paymentCertificates: [
      { id: "pc-1", ownerId: "user-a", projectId: "project-a", sequence: 1, number: "PC-1", status: "certified", valuationDate: "2026-11-01", finance: { netAmountPayableCents: 9000, retentionAmountCents: 2000 } },
      { id: "pc-2", ownerId: "user-a", projectId: "project-a", sequence: 1, replacementVersion: 1, number: "PC-2-R1", status: "certified", replacesCertificateId: "pc-1", replacesCertificateNumber: "PC-1", valuationDate: "2026-11-01", finance: { netAmountPayableCents: 7000, retentionAmountCents: 1000 } },
    ],
    commercialRecords: [
      { id: "var-approved", ownerId: "user-a", projectId: "project-a", kind: "variation", number: "VO-1", status: "approved", snapshot: { finance: { total: 30 } } },
      { id: "var-proposed", ownerId: "user-a", projectId: "project-a", kind: "variation", number: "VO-2", status: "submitted", snapshot: { finance: { total: 500 } } },
      { id: "invoice-a", ownerId: "user-a", projectId: "project-a", kind: "invoice", number: "INV-1", status: "issued", paidTotalCents: 2000, snapshot: { finance: { total: 100 }, invoiceDate: "2026-11-02" } },
      { id: "payment-a", ownerId: "user-a", projectId: "project-a", kind: "payment", number: "PAY-1", status: "recorded", snapshot: { amount: 20, invoiceId: "invoice-a", date: "2026-11-05" } },
      { id: "quote-a", ownerId: "user-a", projectId: "project-a", kind: "quotation", number: "QT-1", status: "issued", snapshot: { finance: { total: 200 } } },
      { id: "invoice-other", ownerId: "user-a", projectId: "project-b", kind: "invoice", number: "INV-OTHER", status: "issued", snapshot: { finance: { total: 9999 } } },
    ],
    projectExpenses: [{ id: "expense-a", ownerId: "user-a", projectId: "project-a", amountCents: 5000, inputAmountCents: 5000, vatTreatment: "inclusive", category: "Materials", date: "2026-11-05" }],
    retentionEvents: [{ id: "release-a", ownerId: "user-a", projectId: "project-a", eventType: "release", amountCents: 200, releaseDate: "2026-11-06" }],
    registerAdjustments: [],
  } });

  const result = await loadProjectCommercialContext({ db, uid: "user-a", projectId: "project-a" });
  assert.deepEqual(result.totals, {
    savedBoqBaseline: "ZAR 1000.00", approvedVariationValue: "ZAR 30.00", revisedContractValue: "ZAR 1030.00",
    actualProgressValue: "ZAR 200.00", certifiedNetPayable: "ZAR 70.00", invoiced: "ZAR 100.00",
    recordedPayments: "ZAR 20.00", outstandingInvoiced: "ZAR 80.00", retentionWithheld: "ZAR 10.00",
    retentionReleased: "ZAR 2.00", retentionOutstanding: "ZAR 8.00", expenditure: "ZAR 50.00", forecastFinalCost: null,
    workClaimed: null, commitments: null,
  });
  assert.equal(result.activeCertificateNumbers[0], "PC-2-R1");
  assert.equal(result.certificates.find((row) => row.number === "PC-1").status, "superseded");
  assert.equal(result.unapprovedVariations[0].number, "VO-2");
  assert.equal(result.totals.revisedContractValue, "ZAR 1030.00");
  assert.ok(result.verifiedNumericEvidence.some((entry) =>
    entry.id === "commercial-total:revisedContractValue" && entry.value === "ZAR 1030.00"
  ));
  assert.equal(result.projectWorkflowContext.projectId, "project-a");
  assert.equal(result.projectWorkflowContext.existingItems[0].rate, 100);
  assert.equal(result.invoices[0].paidTotal, "ZAR 20.00");
  assert.equal(result.invoices[0].outstanding, "ZAR 80.00");
  assert.equal(result.counts.actualProgressEntries, 1);
  assert.equal(result.limitations.includes("retention releases"), false);
  assert.ok(result.limitations.some((item) => item.includes("no separate commitment register")));
  assert.ok(db.reads.every((collection) => ["commercialRecords", "paymentCertificates", "actualProgressEntries", "projectExpenses", "retentionEvents", "registerAdjustments"].includes(collection)));
});

test("returns only the authenticated saved project context instead of client-supplied values", async () => {
  const context = await loadOwnedProjectContext({
    db: fakeDb({ project }),
    uid: "user-a",
    projectId: "project-a",
  });
  assert.equal(context.projectContext.projectName, "Clinic");
  assert.equal(context.existingItems[0].qty, 10);
  assert.equal(context.existingItems[0].rate, 100);
});

test("rejects projects not owned by the verified UID before reading commercial collections", async () => {
  const db = fakeDb({ project: { ...project, userId: "user-b" } });
  await assert.rejects(loadProjectCommercialContext({ db, uid: "user-a", projectId: "project-a" }), (error) => error.status === 404);
  assert.deepEqual(db.reads, []);
});

test("marks oversized record sets incomplete and withholds partial financial totals", async () => {
  const manyProgressRows = Array.from({ length: 501 }, (_, index) => ({ id: String(index), ownerId: "user-a", projectId: "project-a", boqItemId: "item-1", quantity: 1, date: "2026-12-01" }));
  const db = fakeDb({ project, collections: { actualProgressEntries: manyProgressRows } });
  const result = await loadProjectCommercialContext({ db, uid: "user-a", projectId: "project-a" });
  assert.match(result.dataCompleteness, /^partial-records/);
  assert.equal(result.totals, null);
});

test("reports unsupported totals and missing retention releases as unavailable", async () => {
  const result = await loadProjectCommercialContext({
    db: fakeDb({ project }),
    uid: "user-a",
    projectId: "project-a",
  });

  test("fails safely when saved certificate replacement history is ambiguous", async () => {
    const db = fakeDb({
      project,
      collections: {
        paymentCertificates: [
          { id: "certificate-a", ownerId: "user-a", projectId: "project-a", sequence: 1, status: "certified" },
          { id: "certificate-b", ownerId: "user-a", projectId: "project-a", sequence: 1, status: "certified", replacesCertificateId: "missing-parent" },
        ],
      },
    });
    await assert.rejects(loadProjectCommercialContext({
      db, uid: "user-a", projectId: "project-a",
    }), (error) => error.status === 409 && error.code === "certificate-history-ambiguous");
  });
  assert.equal(result.totals.workClaimed, null);
  assert.equal(result.totals.commitments, null);
  assert.equal(result.totals.retentionReleased, null);
  assert.ok(result.limitations.includes("No retention release records are saved; retention outstanding cannot be confirmed."));
  assert.ok(result.limitations.some((item) => item.includes("no separate commitment register")));
});
