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

test("xlsx archive carries explicit styles, widths, wrapped descriptions, freeze panes and print settings", () => {
  const bytes = buildProfessionalBoqWorkbook(snapshot());
  const archive = unzipSync(bytes);
  const styles = strFromU8(archive["xl/styles.xml"]);
  const worksheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);
  const workbook = strFromU8(archive["xl/workbook.xml"]);
  assert.match(styles, /cellXfs count="15"/);
  assert.match(styles, /formatCode="&quot;R&quot; #,##0\.00/);
  assert.match(worksheet, /<pane ySplit="9" topLeftCell="A10"/);
  assert.match(worksheet, /orientation="landscape"/);
  assert.match(worksheet, /fitToWidth="1"/);
  assert.match(workbook, /_xlnm\.Print_Titles/);
  assert.match(worksheet, /<mergeCell ref="A1:I1"/);
  assert.match(worksheet, /<c r="D\d+"[^>]*s="7"/);
  assert.match(worksheet, /<c r="H\d+"[^>]*s="8"/);
});
