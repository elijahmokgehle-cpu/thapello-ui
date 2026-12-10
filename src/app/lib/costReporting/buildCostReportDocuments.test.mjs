import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { unzipSync } from "fflate";
import { buildCostReport } from "./costReportingModel.js";
import { buildCostReportCharts } from "./costReportingPresentation.js";
import { buildCostReportPdf, buildCostReportWorkbook } from "./buildCostReportDocuments.js";

function fixture(perspective = "contractor") {
  const project = { id: "p1", projectName: "Library", projectReference: "L-01", currency: "R", boq: [{ id: "b1", itemNumber: "1", name: "Concrete", unit: "m3", qty: 10, rate: 100 }] };
  const records = [{ id: "pay1", projectId: "p1", kind: "payment", status: "recorded", snapshot: { date: "2026-01-15", amount: 20 } }];
  const expenses = [{ id: "e1", projectId: "p1", date: "2026-01-10", category: "Materials", inputAmountCents: 1000, amountCents: 1000, vatTreatment: "inclusive" }];
  const progressEntries = [{ id: "g1", projectId: "p1", date: "2026-01-11", boqItemId: "b1", quantity: 2 }];
  const report = buildCostReport({ project, records, expenses, progressEntries, startDate: "2026-01-01", endDate: "2026-01-31", perspective });
  return { project, records, expenses, progressEntries, report, perspective, period: report.period, company: { companyName: "Thapello" }, charts: buildCostReportCharts({ report, records, expenses, perspective }) };
}

test("Cost Report workbook has expected sheets, project data, and scoped source rows", () => {
  const snapshot = fixture("client");
  snapshot.records.push({ id: "foreign", projectId: "p2", kind: "payment", status: "recorded", snapshot: { date: "2026-01-15", amount: 900 } });
  const sourceBefore = structuredClone(snapshot);
  const bytes = buildCostReportWorkbook(snapshot);
  assert.deepEqual(snapshot, sourceBefore, "export must not mutate the report or source records");
  const workbook = XLSX.read(bytes, { type: "array" });
  assert.deepEqual(workbook.SheetNames, ["Executive Summary", "BOQ Progress", "Actual Progress", "Expenditure", "Cash Flow", "Sources"]);
  const summary = XLSX.utils.sheet_to_json(workbook.Sheets["Executive Summary"], { header: 1 });
  assert.ok(summary.some((row) => row[0] === "Perspective" && row[1] === "Client"));
  assert.deepEqual(summary.find((row) => row[0] === "Original contract baseline").slice(1, 3), [1000, "Saved project BOQ"]);
  assert.deepEqual(summary.find((row) => row[0] === "Revised contract value").slice(1, 3), [1000, "Saved BOQ baseline plus explicitly approved variations."]);
  const sources = XLSX.utils.sheet_to_json(workbook.Sheets.Sources, { header: 1 });
  assert.ok(sources.some((row) => row[1] === "pay1"));
  assert.ok(!sources.some((row) => row[1] === "foreign"));
  assert.ok(unzipSync(new Uint8Array(bytes))["xl/workbook.xml"]);
});

test("Cost Report PDF generation produces a non-empty PDF for period-filtered charts", () => {
  const blob = buildCostReportPdf(fixture("contractor"));
  assert.equal(blob.type, "application/pdf");
  assert.ok(blob.size > 1000);
});

test("PDF and Excel use the same baseline plus approved-variation value and basis", async () => {
  const snapshot = fixture();
  snapshot.records = [
    { id: "approved", projectId: "p1", kind: "variation", status: "approved", snapshot: { finance: { subtotal: 25 } } },
    { id: "proposed", projectId: "p1", kind: "variation", status: "proposed", snapshot: { finance: { subtotal: 900 } } },
    { id: "rejected", projectId: "p1", kind: "variation", status: "rejected", snapshot: { finance: { subtotal: 900 } } },
  ];
  snapshot.report = buildCostReport({ project: snapshot.project, records: snapshot.records });
  snapshot.period = snapshot.report.period;
  snapshot.charts = buildCostReportCharts({ report: snapshot.report, records: snapshot.records });

  const workbook = XLSX.read(buildCostReportWorkbook(snapshot), { type: "array" });
  const summary = XLSX.utils.sheet_to_json(workbook.Sheets["Executive Summary"], { header: 1 });
  assert.deepEqual(summary.find((row) => row[0] === "Original contract baseline").slice(1, 3), [1000, "Saved project BOQ"]);
  assert.deepEqual(summary.find((row) => row[0] === "Approved variations").slice(1, 3), [25, "Approved variation records"]);
  assert.deepEqual(summary.find((row) => row[0] === "Revised contract value").slice(1, 3), [1025, "Saved BOQ baseline plus explicitly approved variations."]);

  const pdf = await buildCostReportPdf(snapshot).text();
  assert.match(pdf, /025,00/);
  assert.match(pdf, /Saved BOQ baseline plus explicitly approved variations/);
});

test("PDF and Excel explain when the revised contract value cannot be established", async () => {
  const snapshot = fixture();
  snapshot.project = { ...snapshot.project, boq: [] };
  snapshot.report = buildCostReport({ project: snapshot.project });
  snapshot.period = snapshot.report.period;
  snapshot.charts = [];

  const workbook = XLSX.read(buildCostReportWorkbook(snapshot), { type: "array" });
  const summary = XLSX.utils.sheet_to_json(workbook.Sheets["Executive Summary"], { header: 1 });
  assert.deepEqual(summary.find((row) => row[0] === "Revised contract value").slice(1, 3), ["Cannot establish", "No saved BOQ baseline is available."]);

  const pdf = await buildCostReportPdf(snapshot).text();
  assert.match(pdf, /Cannot establish/);
  assert.match(pdf, /No saved BOQ baseline is available/);
});

test("Cost Report PDF paginates detailed schedules and chart data", async () => {
  const snapshot = fixture();
  snapshot.progressEntries = Array.from({ length: 90 }, (_, index) => ({ id: `g${index}`, projectId: "p1", date: "2026-01-11", boqItemId: "b1", quantity: 1 }));
  const blob = buildCostReportPdf(snapshot);
  const pdf = await blob.text();
  assert.ok((pdf.match(/\/Type \/Page\b/g) || []).length > 1);
});

test("Cost Report exports reject a mismatched project scope", () => {
  const snapshot = fixture(); snapshot.project = { ...snapshot.project, id: "different" };
  assert.throws(() => buildCostReportPdf(snapshot), /project-scoped/);
  assert.throws(() => buildCostReportWorkbook(snapshot), /project-scoped/);
});
