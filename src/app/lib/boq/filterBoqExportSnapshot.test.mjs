import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { filterBoqExportSnapshot } from "./filterBoqExportSnapshot.js";
import { summarizeBoqFinancials } from "./summarizeBoqFinancials.js";
import { buildBoqPdfPresentation } from "./buildBoqPdfPresentation.js";
import { buildProfessionalBoqWorkbook } from "./buildProfessionalBoqWorkbook.js";

function snapshot() {
  return {
    type: "boq-version",
    items: [
      { id: "visible-a", name: "Visible A", qty: 2, unit: "m", pricingBasis: "manual", manualRate: 10 },
      { id: "hidden-b", name: "Hidden B", qty: 3, unit: "m", pricingBasis: "manual", manualRate: 20, hidden: true },
      { id: "visible-c", name: "Visible C", qty: 1, unit: "m", pricingBasis: "manual", manualRate: 5 },
    ],
    sections: [],
    projectSnapshot: { projectName: "Scope test", currency: "R" },
    version: { id: "v1", number: 1, status: "issued", issuedAt: "now" },
    projectInformationConflicts: [],
  };
}

test("all export scopes filter cloned snapshots and preserve the source", () => {
  const source = snapshot();
  const scopes = [
    ["visible", ["visible-a", "visible-c"]],
    ["hidden", ["hidden-b"]],
    ["all", ["visible-a", "hidden-b", "visible-c"]],
    ["selected", ["hidden-b", "visible-c"], ["index:1", "index:2"]],
  ];
  for (const [scope, expected, selected] of scopes) {
    const filtered = filterBoqExportSnapshot(source, scope, selected || []);
    assert.deepEqual(filtered.items.map(({ id }) => id), expected);
    assert.notEqual(filtered.items, source.items);
    assert.equal(filtered.isExtract, scope === "selected" || scope === "visible" || scope === "hidden");
  }
  assert.deepEqual(source.items.map(({ id }) => id), ["visible-a", "hidden-b", "visible-c"]);
  assert.throws(() => filterBoqExportSnapshot(source, "selected", []), /Select at least one/);
});

test("selected issued extract totals match its selected rows and is marked as an extract", () => {
  const filtered = filterBoqExportSnapshot(snapshot(), "selected", ["index:2"]);
  assert.equal(filtered.version.exportLabel, "Selected extract from issued version 1");
  assert.equal(summarizeBoqFinancials(filtered.items).excludingVat.amount, 5);
  assert.equal(buildBoqPdfPresentation({ items: filtered.items, presentation: "internal" }).rows.length, 1);
  assert.equal(buildBoqPdfPresentation({ items: filtered.items, presentation: "external" }).rows.length, 1);
  for (const presentation of ["internal", "external"]) {
    const workbook = XLSX.read(buildProfessionalBoqWorkbook(filtered, { presentation }), { type: "array" });
    const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, defval: "" }).flat().map(String);
    assert.ok(values.some((value) => value.includes("Selected extract from issued version 1")));
    assert.ok(values.some((value) => value.includes("Total excluding VAT")));
    assert.ok(values.includes("Visible C"));
    assert.ok(!values.includes("Hidden B"));
    if (presentation === "external") assert.ok(!values.includes("Total material cost"));
  }
});

test("hidden scope exports hidden lines in both presentation modes", () => {
  const filtered = filterBoqExportSnapshot(snapshot(), "hidden");
  assert.deepEqual(buildBoqPdfPresentation({ items: filtered.items, presentation: "internal" }).rows.map((row) => row[2]), ["Hidden B"]);
  assert.deepEqual(buildBoqPdfPresentation({ items: filtered.items, presentation: "external" }).rows.map((row) => row[1]), ["Hidden B"]);
  for (const presentation of ["internal", "external"]) {
    const workbook = XLSX.read(buildProfessionalBoqWorkbook(filtered, { presentation }), { type: "array" });
    const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, defval: "" }).flat().map(String);
    assert.ok(values.includes("Hidden B"));
    assert.ok(!values.includes("Visible A"));
  }
});
