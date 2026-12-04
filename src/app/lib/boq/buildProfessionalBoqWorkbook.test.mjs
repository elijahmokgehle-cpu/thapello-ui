import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { strFromU8, unzipSync } from "fflate";
import { buildProfessionalBoqWorkbook } from "./buildProfessionalBoqWorkbook.js";
import { createBoqItem } from "./boqItemContract.js";

function snapshot() {
  return {
    items: [
      createBoqItem({
        id: "line-1",
        name: "A long walling description that must wrap in its workbook cell without losing its original wording",
        qty: 12.5,
        unit: "m²",
        sectionId: "masonry",
        pricingBasis: "manual",
        manualRate: 225.5,
      }),
      createBoqItem({
        id: "line-2",
        name: "Unpriced plastering",
        qty: "",
        unit: "m²",
        sectionId: "finishes",
        pricingBasis: "unresolved",
      }),
    ],
    sections: [
      { id: "masonry", label: "Masonry" },
      { id: "finishes", label: "Finishes" },
    ],
    projectSnapshot: {
      projectName: "Workbook Test House",
      location: "Cape Town",
      area: "120",
      currency: "R",
      projectType: "Residential",
      buildingCategory: "House",
      constructionMethod: "Brick and mortar",
      qualityLevel: "Standard",
    },
    version: { id: "version-4", number: 4, status: "issued", issuedAt: "2026-12-01T10:00:00.000Z" },
    projectInformationConflicts: [],
  };
}

test("professional workbook contains project metadata, sections, values, totals and editable worksheet cells", () => {
  const bytes = buildProfessionalBoqWorkbook(snapshot());
  const workbook = XLSX.read(bytes, { type: "array", cellStyles: true });
  assert.deepEqual(workbook.SheetNames, ["BOQ"]);
  const sheet = workbook.Sheets.BOQ;
  const values = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  const flat = values.flat().map(String);
  assert.ok(flat.includes("BILL OF QUANTITIES"));
  assert.ok(flat.includes("Workbook Test House"));
  assert.ok(flat.includes("Cape Town"));
  assert.ok(flat.includes("Masonry"));
  assert.ok(flat.includes("Finishes"));
  assert.ok(flat.some((value) => value.includes("A long walling description")));
  assert.ok(flat.includes("225.5"));
  assert.ok(flat.includes("Provisional subtotal"));
  assert.ok(flat.includes("Not available"));
});

test("xlsx archive carries explicit styles, widths, wrapped descriptions, four-row freeze panes and print settings", () => {
  const bytes = buildProfessionalBoqWorkbook(snapshot());
  const archive = unzipSync(bytes);
  const styles = strFromU8(archive["xl/styles.xml"]);
  const worksheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);
  const workbook = strFromU8(archive["xl/workbook.xml"]);
  assert.match(styles, /cellXfs count="15"/);
  assert.match(styles, /formatCode="&quot;R&quot; #,##0\.00/);
  assert.match(worksheet, /<pane ySplit="4" topLeftCell="A5"/);
  assert.match(worksheet, /orientation="landscape"/);
  assert.match(worksheet, /fitToWidth="1"/);
  assert.match(workbook, /_xlnm\.Print_Titles/);
  assert.match(worksheet, /<mergeCell ref="A1:I1"/);
  assert.match(workbook, /BOQ'!\$1:\$5/);
  assert.match(worksheet, /<c r="D\d+"[^>]*s="7"/);
  assert.match(worksheet, /<c r="H\d+"[^>]*s="8"/);
});

test("internal workbook includes the shared financial summary and 15 percent VAT", () => {
  const workbook = XLSX.read(buildProfessionalBoqWorkbook(snapshot()), { type: "array" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, raw: true, defval: "" });
  const flat = values.flat().map(String);
  assert.ok(flat.includes("Total material cost"));
  assert.ok(flat.includes("Total labour cost"));
  assert.ok(flat.includes("Total other cost"));
  assert.ok(flat.includes("Total excluding VAT (partial / provisional)"));
  assert.ok(flat.includes("Total VAT (15%) (partial / provisional)"));
  assert.ok(flat.includes("Total including VAT (partial / provisional)"));
  assert.ok(values.flat().includes(3241.5625));
});

test("external workbook presents a client BOQ without internal build-ups", () => {
  const bytes = buildProfessionalBoqWorkbook(snapshot(), { presentation: "external" });
  const workbook = XLSX.read(bytes, { type: "array" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, raw: true, defval: "" });
  const flat = values.flat().map(String);
  const archive = unzipSync(bytes);
  const worksheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);
  assert.deepEqual(values[4], ["No.", "Item description", "Quantity", "Unit", "Final unit rate", "Line amount"]);
  assert.ok(flat.includes("Total excluding VAT (partial / provisional)"));
  assert.ok(flat.includes("Total VAT (15%) (partial / provisional)"));
  assert.equal(flat.some((value) => value === "Total material cost"), false);
  assert.equal(flat.some((value) => value === "Outstanding items"), false);
  assert.match(worksheet, /<pane ySplit="4" topLeftCell="A5"/);
  assert.doesNotMatch(worksheet, /<mergeCell ref="A1:I1"/);
});
