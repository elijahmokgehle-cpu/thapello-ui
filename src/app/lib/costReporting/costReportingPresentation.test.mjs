import test from "node:test";
import assert from "node:assert/strict";
import { buildCostReportCharts } from "./costReportingPresentation.js";

function report(overrides = {}) {
  return {
    projectId: "p1", perspective: "contractor", project: { currency: "R" },
    period: { startDate: "2026-01-01", endDate: "2026-03-31", invoicedCents: 50000, amountReceivedCents: 20000, periodExpenditureByCategory: { Materials: 15000 } },
    sourceCounts: { invoices: 1, payments: 1 },
    boqItems: [{ itemNumber: "1", contractQuantity: 10, actualQuantity: 4, progressEntryCount: 1 }],
    ...overrides,
  };
}

test("charts include only supported project, period and perspective data", () => {
  const charts = buildCostReportCharts({
    report: report(), perspective: "client",
    records: [{ projectId: "p1", kind: "payment", status: "recorded", snapshot: { date: "2026-02-01", amount: 200 } }],
    expenses: [{ projectId: "p1", date: "2026-03-05", amountCents: 2500 }],
  });
  assert.deepEqual(charts.map(({ id }) => id), ["expenditure-category", "invoiced-payments", "monthly-cash-flow", "boq-progress"]);
  assert.equal(charts.find(({ id }) => id === "invoiced-payments").series[1].label, "Payments made");
  assert.deepEqual(charts.find(({ id }) => id === "monthly-cash-flow").rows.map((row) => row.label), ["2026-02", "2026-03"]);
  assert.equal(charts.find(({ id }) => id === "monthly-cash-flow").rows[0].values[1], 200);
  assert.equal(charts.find(({ id }) => id === "monthly-cash-flow").rows[1].values[0], 25);
});

test("unavailable claims, contract baseline and retention releases never produce fabricated charts", () => {
  const charts = buildCostReportCharts({ report: report({
    baselineContractValueCents: null, workClaimedCents: null, retentionReleasedCents: null,
    period: { startDate: "", endDate: "", invoicedCents: 0, amountReceivedCents: 0, periodExpenditureByCategory: {} },
    sourceCounts: { invoices: 0, payments: 0 }, boqItems: [],
  }) });
  assert.deepEqual(charts, []);
});

test("cash flow ignores foreign projects, unrecorded payment dates and dates outside the selected range", () => {
  const charts = buildCostReportCharts({
    report: report({ period: { ...report().period, periodExpenditureByCategory: {} }, boqItems: [] }),
    records: [
      { projectId: "p1", kind: "payment", status: "recorded", snapshot: { date: "2025-12-31", amount: 80 } },
      { projectId: "p2", kind: "payment", status: "recorded", snapshot: { date: "2026-02-01", amount: 90 } },
      { projectId: "p1", kind: "payment", status: "recorded", snapshot: { amount: 99 } },
    ],
    expenses: [{ projectId: "p2", date: "2026-02-01", amountCents: 9000 }],
  });
  assert.deepEqual(charts, []);
});
