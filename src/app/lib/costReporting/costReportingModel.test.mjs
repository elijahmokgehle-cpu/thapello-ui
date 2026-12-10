import test from "node:test";
import assert from "node:assert/strict";
import { amountCents, applyRegisterAdjustments, buildCostReport, expenseCashOutflowCents, summarizeActualProgress } from "./costReportingModel.js";

const project = { id: "p1", boq: [
  { id: "a", itemNumber: "1", name: "Concrete", unit: "m3", qty: 10, rate: 125.5 },
  { id: "b", itemNumber: "2", name: "Steel", unit: "kg", qty: 100, rate: 2 },
] };
const records = [
  { id: "q", projectId: "p1", kind: "quotation", status: "accepted", snapshot: { finance: { total: 10000 } } },
  { id: "v", projectId: "p1", kind: "variation", status: "approved", snapshot: { finance: { total: 500 } } },
  { id: "i", projectId: "p1", kind: "invoice", status: "issued", snapshot: { invoiceDate: "2026-02-01", finance: { total: 1150 } } },
  { id: "pay", projectId: "p1", kind: "payment", status: "recorded", snapshot: { amount: 500, date: "2026-02-02" } },
  { id: "draft-invoice", projectId: "p1", kind: "invoice", status: "draft", snapshot: { finance: { total: 9999 } } },
  { id: "other", projectId: "p2", kind: "payment", status: "recorded", snapshot: { amount: 9999, date: "2026-02-02" } },
];
const certificates = [{ id: "c1", projectId: "p1", status: "certified", valuationDate: "2026-02-01", finance: { netAmountPayableCents: 100000, currentCumulativeWorkValueCents: 87000, retentionAmountCents: 5000 }, lines: [{ boqItemId: "a", currentCumulativeAmountCents: 87000 }] }];

test("perspectives use the same scoped source records and derive the baseline from original BOQ rates", () => {
  const contractor = buildCostReport({ project, records, certificates, perspective: "contractor" });
  const client = buildCostReport({ project, records, certificates, perspective: "client" });
  assert.equal(contractor.perspective, "contractor");
  assert.equal(client.perspective, "client");
  assert.equal(contractor.baselineContractValueCents, 145500);
  assert.equal(contractor.baselineStatus, "saved-boq");
  assert.equal(contractor.approvedVariationValueCents, 50000);
  assert.equal(contractor.revisedContractValueCents, 195500);
  assert.equal(contractor.workClaimedCents, null);
  assert.equal(contractor.workCertifiedCents, 100000);
  assert.equal(contractor.amountInvoicedCents, 115000);
  assert.equal(contractor.amountPaidCents, 50000);
  assert.equal(contractor.outstandingInvoicedCents, 65000);
  assert.equal(client.amountPaidCents, contractor.amountPaidCents);
});

test("BOQ progress is sourced only from dated actual entries and claimed amounts remain separate", () => {
  const progressEntries = [
    { projectId: "p1", boqItemId: "a", quantity: 2, date: "2026-01-10" },
    { projectId: "p1", boqItemId: "a", quantity: 1, date: "2026-02-10" },
    { projectId: "p2", boqItemId: "a", quantity: 90, date: "2026-02-10" },
  ];
  const report = buildCostReport({ project, records, certificates, progressEntries, startDate: "2026-02-01", endDate: "2026-02-28" });
  assert.equal(report.boqItems[0].actualQuantity, 3);
  assert.equal(report.boqItems[0].remainingQuantity, 7);
  assert.equal(report.boqItems[0].actualValueCents, 37650);
  assert.equal(report.boqItems[0].latestCertifiedCumulativeValueCents, 87000);
  assert.equal(report.period.actualProgressEntryCount, 1);
  assert.equal(report.period.workCompletedCents, 12550);
  assert.deepEqual(summarizeActualProgress(progressEntries, { projectId: "p1", startDate: "2026-02-01" }).byItem, { a: 1 });
});

test("only explicitly approved variations affect revised value and item allocation requires matching units", () => {
  const report = buildCostReport({ project, records: [
    { projectId: "p1", kind: "variation", status: "submitted", snapshot: { sourceItemId: "a", lines: [{ unit: "m3", quantity: 4, lineAmount: 100 }], finance: { subtotal: 100 } } },
    { projectId: "p1", kind: "variation", status: "accepted", snapshot: { sourceItemId: "a", lines: [{ unit: "m3", quantity: 4, lineAmount: 200 }], finance: { subtotal: 200 } } },
    { projectId: "p1", kind: "variation", status: "approved", snapshot: { sourceItemId: "a", lines: [{ unit: "kg", quantity: 4, lineAmount: 100 }], finance: { subtotal: 100 } } },
  ] });
  assert.equal(report.approvedVariationValueCents, 10000);
  assert.equal(report.revisedContractValueCents, 155500);
  assert.equal(report.boqItems[0].approvedVariationQuantity, null);
  assert.equal(report.boqItems[0].approvedVariationValueCents, null);
});

test("revised contract value adds only approved project variations to the saved BOQ baseline", () => {
  const report = buildCostReport({ project, records: [
    { projectId: "p1", kind: "variation", status: "approved", snapshot: { finance: { subtotal: 300 } } },
    ...["proposed", "submitted", "accepted", "rejected", "unapproved"].map((status) => ({
      projectId: "p1", kind: "variation", status, snapshot: { finance: { subtotal: 900 } },
    })),
    { projectId: "p2", kind: "variation", status: "approved", snapshot: { finance: { subtotal: 50000 } } },
  ] });
  assert.equal(report.baselineContractValueCents, 145500);
  assert.equal(report.approvedVariationValueCents, 30000);
  assert.equal(report.revisedContractValueCents, 175500);
  assert.equal(report.revisedContractValueReason, null);
  assert.equal(report.revisedContractValueBasis, "Saved BOQ baseline plus explicitly approved variations.");

  const noApprovedVariations = buildCostReport({ project, records: [
    { projectId: "p1", kind: "variation", status: "proposed", snapshot: { finance: { subtotal: 500 } } },
  ] });
  assert.equal(noApprovedVariations.approvedVariationValueCents, 0);
  assert.equal(noApprovedVariations.revisedContractValueCents, 145500);
});

test("revised contract value explains missing or invalid source values instead of guessing", () => {
  const noBaseline = buildCostReport({ project: { id: "p1", boq: [] } });
  assert.equal(noBaseline.revisedContractValueCents, null);
  assert.equal(noBaseline.revisedContractValueReason, "No saved BOQ baseline is available.");

  const invalidVariation = buildCostReport({ project, records: [
    { projectId: "p1", kind: "variation", status: "approved", snapshot: { finance: {} } },
  ] });
  assert.equal(invalidVariation.approvedVariationValueCents, null);
  assert.equal(invalidVariation.revisedContractValueCents, null);
  assert.match(invalidVariation.revisedContractValueReason, /approved variations has a missing or invalid amount/);

  const invalidBaseline = buildCostReport({ project: { id: "p1", boq: [{ id: "broken", qty: "unknown", rate: 100 }] } });
  assert.equal(invalidBaseline.baselineContractValueCents, null);
  assert.match(invalidBaseline.revisedContractValueReason, /saved BOQ lines has an invalid or unsupported/);
});

test("expenditure totals and period filtering use expense records only", () => {
  const expenses = [
    { projectId: "p1", date: "2026-01-31", inputAmountCents: 12000, vatTreatment: "not-applicable", vatRatePercent: 0, category: "Materials" },
    { projectId: "p1", date: "2026-02-12", inputAmountCents: 35000, vatTreatment: "not-applicable", vatRatePercent: 0, category: "Labour" },
    { projectId: "p2", date: "2026-02-12", inputAmountCents: 700000, vatTreatment: "not-applicable", vatRatePercent: 0, category: "Materials" },
  ];
  const report = buildCostReport({ project, records, certificates, expenses, startDate: "2026-02-01", endDate: "2026-02-28" });
  assert.equal(report.projectExpenditureCents, 35000);
  assert.equal(report.period.cumulativeExpenditureCents, 47000);
  assert.equal(report.period.periodExpenditureByCategory.Labour, 35000);
});

test("retention releases and final forecast are unavailable absent source data", () => {
  const report = buildCostReport({ project, certificates });
  assert.equal(report.retentionWithheldCents, 5000);
  assert.equal(report.retentionReleasedCents, null);
  assert.equal(report.retentionOutstandingCents, null);
  assert.equal(report.forecastFinalCostCents, null);
  assert.equal(report.forecastStatus, "insufficient-data");
});

test("retention releases remain separate and reduce only the recorded retention balance", () => {
  const report = buildCostReport({ project, certificates, retentionEvents: [
    { projectId: "p1", eventType: "release", amountCents: 2000, date: "2026-02-20" },
    { projectId: "p2", eventType: "release", amountCents: 9000, date: "2026-02-20" },
  ] });
  assert.equal(report.retentionReleasedCents, 2000);
  assert.equal(report.retentionOutstandingCents, 3000);
  assert.equal(report.amountPaidCents, 0);
});

test("register adjustments apply corrections and reversals without mutating source records", () => {
  const original = [{ id: "a", projectId: "p1", quantity: 2 }, { id: "b", projectId: "p1", quantity: 1 }];
  const before = structuredClone(original);
  const rows = applyRegisterAdjustments(original, [
    { id: "correction-a", entryType: "progress", targetEntryId: "a", eventType: "correction", replacementData: { quantity: 3 }, reason: "Survey revised" },
    { id: "reverse-b", entryType: "progress", targetEntryId: "b", eventType: "reversal", reason: "Duplicate" },
  ], "progress");
  assert.deepEqual(rows.map((row) => [row.id, row.quantity]), [["a", 3]]);
  assert.equal(rows[0].corrected, true);
  assert.deepEqual(original, before);
});

test("missing records remain unavailable and safe cents reject overflow and fractions of cents", () => {
  const report = buildCostReport({ project });
  assert.equal(report.amountInvoicedCents, 0);
  assert.equal(report.workClaimedCents, null);
  assert.equal(report.retentionWithheldCents, 0);
  assert.equal(amountCents(Number.MAX_SAFE_INTEGER), null);
  assert.equal(amountCents(1.001), null);
  assert.equal(amountCents(1.01), 101);
});

test("aggregate overflow is returned as unavailable instead of wrapping", () => {
  const huge = Number.MAX_SAFE_INTEGER;
  const report = buildCostReport({ project, expenses: [
    { projectId: "p1", date: "2026-01-01", inputAmountCents: huge, vatTreatment: "not-applicable", vatRatePercent: 0 },
    { projectId: "p1", date: "2026-01-02", inputAmountCents: 1, vatTreatment: "not-applicable", vatRatePercent: 0 },
  ] });
  assert.equal(report.projectExpenditureCents, null);
});

test("expenditure VAT treatment deterministically computes the cash outflow without trusting a saved gross total", () => {
  assert.equal(expenseCashOutflowCents({ inputAmountCents: 10000, vatTreatment: "exclusive", vatRatePercent: 15 }), 11500);
  assert.equal(expenseCashOutflowCents({ inputAmountCents: 10000, vatTreatment: "inclusive", vatRatePercent: 15 }), 10000);
  assert.equal(expenseCashOutflowCents({ inputAmountCents: 10000, vatTreatment: "exempt", vatRatePercent: 0 }), 10000);
  assert.equal(expenseCashOutflowCents({ inputAmountCents: Number.MAX_SAFE_INTEGER, vatTreatment: "exclusive", vatRatePercent: 15 }), null);
});

test("BOQ progress valuation keeps sub-cent unit rates precise until the final cent rounding", () => {
  const preciseProject = { id: "precise", boq: [{ id: "line", name: "Precision item", unit: "ea", qty: 10000, rate: 0.015 }] };
  const report = buildCostReport({ project: preciseProject, progressEntries: [{ projectId: "precise", boqItemId: "line", date: "2026-02-01", quantity: 10000 }] });
  assert.equal(report.boqItems[0].originalAmountCents, 15000);
  assert.equal(report.boqItems[0].actualValueCents, 15000);
});

test("successive certificates use the latest cumulative BOQ valuation without adding cumulative snapshots", () => {
  const nextCertificate = { id: "c2", projectId: "p1", status: "certified", sequence: 2, valuationDate: "2026-03-01", finance: { netAmountPayableCents: 25000, currentCumulativeWorkValueCents: 12550, retentionAmountCents: 1000 }, lines: [{ boqItemId: "a", currentCumulativeAmountCents: 12550 }] };
  const report = buildCostReport({ project, certificates: [...certificates, nextCertificate] });
  assert.equal(report.boqItems[0].latestCertifiedCumulativeValueCents, 12550);
  assert.equal(report.workCertifiedCents, 125000);
});

test("certified replacements replace prior certificates in current totals and remain traceable", () => {
  const replacement = { id: "c1-r1", projectId: "p1", status: "certified", sequence: 1, replacesCertificateId: "c1", valuationDate: "2026-02-01", finance: { netAmountPayableCents: 80000, currentCumulativeWorkValueCents: 70000, retentionAmountCents: 4000 }, lines: [{ boqItemId: "a", currentCumulativeAmountCents: 70000 }] };
  const report = buildCostReport({ project, certificates: [...certificates, replacement] });
  assert.equal(report.workCertifiedCents, 80000);
  assert.equal(report.retentionWithheldCents, 4000);
  assert.equal(report.boqItems[0].latestCertifiedCumulativeValueCents, 70000);
  assert.equal(report.sourceCounts.supersededCertificates, 1);
});

test("legacy position-based progress references are not mapped to a reordered BOQ item", () => {
  const legacyProject = { id: "legacy", currency: "R", boq: [{ name: "First row", qty: 10, unit: "m3", rate: 100 }] };
  const report = buildCostReport({ project: legacyProject, progressEntries: [{ id: "old-progress", projectId: "legacy", boqItemId: "index:0", quantity: 4, date: "2026-02-01" }] });
  assert.equal(report.boqItems[0].boqItemId, null);
  assert.equal(report.boqItems[0].actualQuantity, null);
  assert.equal(report.workCompletedCents, null);
});

test("actual progress stays attached to permanent BOQ identifiers after row reordering", () => {
  const rows = [
    { id: "line-a", name: "A", qty: 10, unit: "m3", rate: 100 },
    { id: "line-b", name: "B", qty: 10, unit: "m3", rate: 200 },
  ];
  const report = buildCostReport({ project: { id: "reordered", currency: "R", boq: [rows[1], rows[0]] }, progressEntries: [
    { projectId: "reordered", boqItemId: "line-a", quantity: 3, date: "2026-02-01" },
  ] });
  assert.equal(report.boqItems.find((item) => item.boqItemId === "line-a").actualQuantity, 3);
  assert.equal(report.boqItems.find((item) => item.boqItemId === "line-b").actualQuantity, 0);
});

test("period totals use the payment's own date and keep invoices and certificates distinct", () => {
  const report = buildCostReport({ project, records, certificates, startDate: "2026-02-01", endDate: "2026-02-28" });
  assert.equal(report.period.invoicedCents, 115000);
  assert.equal(report.period.amountReceivedCents, 50000);
  assert.equal(report.period.certifiedCents, 100000);
  assert.equal(report.period.claimedCents, null);
});

test("BOQ allocations use explicit saved item references and never allocate project payments", () => {
  const linkedRecords = [
    ...records,
    { id: "linked-invoice", projectId: "p1", kind: "invoice", status: "issued", snapshot: { lines: [{ sourceItemId: "a", unit: "m3", lineAmount: 350 }] } },
    { id: "linked-variation", projectId: "p1", kind: "variation", status: "approved", snapshot: { sourceItemId: "a", lines: [{ quantity: 2, unit: "m3", lineAmount: 200 }], finance: { subtotal: 200 } } },
  ];
  const report = buildCostReport({ project, records: linkedRecords, certificates });
  assert.equal(report.boqItems[0].approvedVariationQuantity, 2);
  assert.equal(report.boqItems[0].approvedVariationValueCents, 20000);
  assert.equal(report.boqItems[0].revisedQuantity, 12);
  assert.equal(report.boqItems[0].revisedValueCents, 145500);
  assert.equal(report.boqItems[0].invoicedValueCents, 35000);
  assert.equal(Object.hasOwn(report.boqItems[0], "paidValueCents"), false);
});
