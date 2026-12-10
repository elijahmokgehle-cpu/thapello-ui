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
  assert.match(worksheet, /<mergeCell ref="A1:K1"/);
  assert.match(workbook, /BOQ'!\$1:\$5/);
  assert.match(workbook, /fullCalcOnLoad="1"/);
  assert.match(worksheet, /<c r="D\d+"[^>]*s="7"/);
  assert.match(worksheet, /<c r="H\d+"[^>]*s="8"/);
  assert.match(worksheet, /min="12"[^>]*hidden="true"/);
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
  assert.match(workbook.Sheets.BOQ.I7.f, /VALUE\(D7\)\*VALUE\(H7\)/);
  assert.equal(workbook.Sheets.BOQ.I10.v, "Not available");
  const excludingRow = values.findIndex((row) => String(row[2] || "").startsWith("Total excluding VAT")) + 1;
  const vatRow = values.findIndex((row) => String(row[2] || "").startsWith("Total VAT")) + 1;
  const includingRow = values.findIndex((row) => String(row[2] || "").startsWith("Total including VAT")) + 1;
  assert.match(workbook.Sheets.BOQ[`I${excludingRow}`].f, /^SUM\(/);
  assert.equal(workbook.Sheets.BOQ[`I${vatRow}`].f, `I${excludingRow}*15/100`);
  assert.equal(workbook.Sheets.BOQ[`I${includingRow}`].f, `I${excludingRow}+I${vatRow}`);
  assert.match(workbook.Sheets.BOQ.I8.f, /^IF\(COUNT\(I7\)=0,"Not available",SUM\(I7\)\)$/);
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
  assert.equal(values[4].some((header) => /margin/i.test(String(header))), false);
  assert.equal(flat.some((value) => value === "Outstanding items"), false);
  const excludingRow = values.findIndex((row) => String(row[0] || "").startsWith("Total excluding VAT")) + 1;
  const vatRow = values.findIndex((row) => String(row[0] || "").startsWith("Total VAT")) + 1;
  const includingRow = values.findIndex((row) => String(row[0] || "").startsWith("Total including VAT")) + 1;
  assert.match(workbook.Sheets.BOQ[`B${excludingRow}`].f, /^SUM\(/);
  assert.equal(workbook.Sheets.BOQ[`B${vatRow}`].f, `B${excludingRow}*15/100`);
  assert.equal(workbook.Sheets.BOQ[`B${includingRow}`].f, `B${excludingRow}+B${vatRow}`);
  assert.match(workbook.Sheets.BOQ.F6.f, /VALUE\(C6\)\*VALUE\(E6\)/);
  assert.equal(workbook.Sheets.BOQ.F7.v, "Not confirmed");
  assert.match(worksheet, /<pane ySplit="4" topLeftCell="A5"/);
  assert.doesNotMatch(worksheet, /<mergeCell ref="A1:K1"/);
});

test("internal workbook places each line's margin percentage beside its margin amount", () => {
  const bytes = buildProfessionalBoqWorkbook({
    ...snapshot(),
    items: [createBoqItem({
      id: "margin-line",
      name: "Margin-bearing work",
      qty: 2,
      unit: "m",
      pricingBasis: "manual",
      manualRate: 100,
      marginPercent: 10,
    })],
  });
  const workbook = XLSX.read(bytes, { type: "array" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, raw: true, defval: "" });
  const headers = values[4];
  assert.equal(headers[9], "Margin");
  assert.equal(headers[10], "Margin %");
  assert.equal(values[6][9], 11.11111111111111);
  assert.equal(values[6][10], "10.00%");
});

test("workbook project metadata includes optional descriptions for Other selections", () => {
  const workbook = XLSX.read(buildProfessionalBoqWorkbook({
    ...snapshot(),
    projectSnapshot: {
      ...snapshot().projectSnapshot,
      projectType: "Other",
      projectTypeOtherDescription: "Public transport facility",
      constructionMethod: "Other",
      constructionMethodOtherDescription: "Precast modular panels",
    },
  }), { type: "array" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, raw: true, defval: "" });
  assert.ok(values.flat().includes("Other: Public transport facility"));
  assert.ok(values.flat().includes("Other: Precast modular panels"));
});

test("internal formulas total only actual material, labour, and other component inputs", () => {
  const data = snapshot();
  data.items = [{
    id: "component-line",
    name: "Concrete work",
    qty: 2,
    unit: "m3",
    pricingBasis: "components",
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "applicable",
      otherCost: "applicable",
    },
    materialRate: 100,
    labourRate: 25,
    otherCost: 10,
  }];
  const workbook = XLSX.read(buildProfessionalBoqWorkbook(data), { type: "array" });
  const sheet = workbook.Sheets.BOQ;
  assert.equal(sheet.M7.f, "IFERROR(VALUE(D7)*VALUE(L7),0)");
  assert.equal(sheet.O7.f, "IFERROR(VALUE(D7)*VALUE(N7),0)");
  assert.equal(sheet.Q7.f, "IFERROR(VALUE(D7)*VALUE(P7),0)");
  const values = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  for (const [label, column, amount] of [
    ["Total material cost", "M", 200],
    ["Total labour cost", "O", 50],
    ["Total other cost", "Q", 20],
  ]) {
    const row = values.findIndex((entry) => entry[2] === label) + 1;
    assert.equal(sheet[`I${row}`].f, `SUM(${column}7)`);
    assert.equal(sheet[`I${row}`].v, amount);
  }
  assert.equal(values.flat().some((value) => String(value).includes("Plant")), false);
  assert.equal(values.flat().some((value) => String(value).includes("Subcontractor")), false);
});

test("internal category formulas sum quantity-extended amounts across BOQ lines", () => {
  const data = snapshot();
  data.items = [
    {
      id: "material-one",
      name: "Item 1",
      qty: 1,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { materialRate: "applicable", labourRate: "not_applicable", otherCost: "not_applicable" },
      materialRate: 5,
    },
    {
      id: "material-two",
      name: "Item 2",
      qty: 2,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { materialRate: "applicable", labourRate: "not_applicable", otherCost: "not_applicable" },
      materialRate: 10,
    },
  ];
  const workbook = XLSX.read(buildProfessionalBoqWorkbook(data), { type: "array" });
  const sheet = workbook.Sheets.BOQ;

  assert.equal(sheet.M7.f, "IFERROR(VALUE(D7)*VALUE(L7),0)");
  assert.equal(sheet.M7.v, 5);
  assert.equal(sheet.M8.f, "IFERROR(VALUE(D8)*VALUE(L8),0)");
  assert.equal(sheet.M8.v, 20);
  const values = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  const materialSummaryRow = values.findIndex((row) => row[2] === "Total material cost") + 1;

  assert.equal(sheet[`I${materialSummaryRow}`].f, "SUM(M7,M8)");
  assert.equal(sheet[`I${materialSummaryRow}`].v, 25);
});

test("external formula totals reconcile with the client-visible confirmed line amounts", () => {
  const data = snapshot();
  data.items = [
    createBoqItem({
      id: "confirmed-line",
      name: "Confirmed work",
      qty: 2,
      unit: "m2",
      pricingBasis: "manual",
      manualRate: 100,
    }),
    {
      id: "provisional-line",
      name: "Provisional work",
      qty: 3,
      unit: "m2",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "applicable",
        labourRate: "unresolved",
        otherCost: "not_applicable",
      },
      materialRate: 10,
    },
  ];
  const workbook = XLSX.read(buildProfessionalBoqWorkbook(data, { presentation: "external" }), { type: "array" });
  const values = XLSX.utils.sheet_to_json(workbook.Sheets.BOQ, { header: 1, raw: true, defval: "" });
  const subtotalRow = values.findIndex((row) => String(row[0] || "").startsWith("Total excluding VAT")) + 1;
  const vatRow = values.findIndex((row) => String(row[0] || "").startsWith("Total VAT")) + 1;
  const includingRow = values.findIndex((row) => String(row[0] || "").startsWith("Total including VAT")) + 1;
  assert.equal(workbook.Sheets.BOQ.F7.v, "Not confirmed");
  assert.equal(workbook.Sheets.BOQ[`B${subtotalRow}`].v, 200);
  assert.equal(workbook.Sheets.BOQ[`B${vatRow}`].v, 30);
  assert.equal(workbook.Sheets.BOQ[`B${includingRow}`].v, 230);
  assert.match(workbook.Sheets.BOQ[`B${subtotalRow}`].f, /^SUM\(/);
});
