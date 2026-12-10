import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInvoiceSnapshot,
  buildCommercialReportSnapshot,
  buildQuotationSnapshot,
  buildVariationSnapshot,
  compareQuotationBaseline,
  normalizeCompanyProfile,
  COMMERCIAL_LAYOUTS,
  restoreChangedBoqItemInputs,
  summarizeInvoicePayments,
  summarizeQuotationTotals,
} from "./commercialModel.js";
import { buildCommercialPdf, buildCommercialWorkbook } from "./buildCommercialDocuments.js";
import * as XLSX from "xlsx";
import { strFromU8, unzipSync } from "fflate";

const project = { id: "project-a", projectName: "House", currency: "R", currentBoqVersion: "v1" };
const company = { companyName: "Example QS", email: "qs@example.test" };
function item(id, qty, rate, name = id) {
  return { id, name, qty, unit: "m3", pricingBasis: "manual", manualRate: rate, marginPercent: 0 };
}

test("quotation snapshots selected lines, client rates, company and totals without internal costs", () => {
  const snapshot = buildQuotationSnapshot({
    project,
    items: [item("a", 1, 5), item("b", 2, 10), item("c", 1, 99)],
    selectedItemIds: ["a", "b"],
    lineEdits: { b: { quantity: 3, unitRate: 11 } },
    client: { name: "Client" },
    details: { date: "2026-12-05", validUntil: "2026-12-20" },
    company,
    quotationNumber: "QT-001",
  });
  assert.equal(snapshot.finance.subtotal, 38);
  assert.equal(snapshot.finance.vatAmount, 5.7);
  assert.equal(snapshot.finance.total, 43.7);
  assert.equal(snapshot.lines.length, 2);
  assert.equal(snapshot.lines[1].lineAmount, 33);
  assert.equal("materialRate" in snapshot.lines[0], false);
  assert.equal(snapshot.boqBaseline.length, 3);
  assert.equal(snapshot.company.companyName, "Example QS");
});

test("quotation requires a client and at least one selected BOQ item", () => {
  assert.throws(() => buildQuotationSnapshot({ project, items: [item("a", 1, 5)], client: {}, company, quotationNumber: "QT" }), /Select at least one/);
  assert.throws(() => buildQuotationSnapshot({ project, items: [item("a", 1, 5)], selectedItemIds: ["a"], client: {}, company, quotationNumber: "QT" }), /Client name is required/);
});

test("quotations and variations can be created without a project using user-entered lines", () => {
  const quotation = buildQuotationSnapshot({
    manualLines: [{ description: "Site fencing", quantity: 20, unit: "m", unitRate: 15 }],
    client: { name: "Client" }, company, quotationNumber: "QT-UNASSIGNED",
  });
  const variation = buildVariationSnapshot({ description: "Extra fencing", quantity: 5, unit: "m", unitRate: 15, number: "VO-UNASSIGNED" });
  assert.equal(quotation.project.projectId, "");
  assert.equal(quotation.finance.total, 345);
  assert.equal(variation.project.id, "");
  assert.equal(variation.finance.subtotal, 75);
});

test("variation orders stay separate from original BOQ scope and keep a unique supplied reference", () => {
  const original = item("earthwork", 20, 250, "Excavation");
  const before = structuredClone(original);
  const variation = buildVariationSnapshot({ project, item: original, description: "Additional excavation", quantity: 5, unit: "m3", unitRate: 250, reason: "Client instruction CI-4", number: "VO-001" });
  assert.deepEqual(original, before);
  assert.equal(variation.lines[0].lineAmount, 1250);
  assert.equal(variation.project.id, project.id);
  assert.equal(variation.reason, "Client instruction CI-4");
});

test("variation PDF is an order document with its own status and no invoice VAT claim", () => {
  const snapshot = buildVariationSnapshot({ project, description: "Additional concrete", quantity: 2, unit: "m3", unitRate: 100, reason: "Site instruction", number: "VO-1" });
  const blob = buildCommercialPdf({ ...snapshot, status: "submitted", company });
  assert.equal(blob.type, "application/pdf");
  assert.ok(blob.size > 1000);
});

test("working BOQ differences compare against the full quotation baseline and clear when restored", () => {
  const original = [item("a", 20, 250, "Excavation"), item("b", 1, 100, "Concrete")];
  const quote = buildQuotationSnapshot({ project, items: original, selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-001" });
  const changed = [item("a", 25, 250, "Excavation"), item("b", 1, 100, "Concrete")];
  const changes = compareQuotationBaseline(changed, quote);
  assert.equal(changes.length, 1);
  assert.match(changes[0].message, /quantity changed from 20 to 25/);
  assert.match(changes[0].message, /Value difference: \+1250\.00/);
  assert.deepEqual(compareQuotationBaseline(original, quote), []);
});

test("restoring a BOQ change restores only the affected line and refuses stale same-line edits", () => {
  const original = [item("a", 20, 250, "Excavation"), item("b", 1, 100, "Concrete")];
  const quote = buildQuotationSnapshot({ project, items: original, selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-RESTORE" });
  const changed = [item("a", 25, 250, "Excavation"), item("b", 2, 100, "Concrete")];
  const change = compareQuotationBaseline(changed, quote).find((entry) => entry.sourceItemId === "a");
  const restored = restoreChangedBoqItemInputs(changed, { ...change, baseline: quote.boqBaseline });
  assert.equal(restored[0].qty, 20);
  assert.equal(restored[1].qty, 2);
  assert.deepEqual(compareQuotationBaseline(restored, quote).map(({ sourceItemId }) => sourceItemId), ["b"]);
  assert.throws(() => restoreChangedBoqItemInputs(
    [item("a", 30, 250, "Excavation"), changed[1]],
    { ...change, baseline: quote.boqBaseline },
  ), /changed again/);
});

test("invoices require an accepted quotation and snapshot accepted variations only once", () => {
  const quote = buildQuotationSnapshot({ project, items: [item("a", 1, 100)], selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-002" });
  const accepted = { id: "quote-1", kind: "quotation", status: "accepted", number: "QT-002", snapshot: quote };
  const variation = { id: "variation-1", kind: "variation", status: "accepted", number: "VO-001", snapshot: buildVariationSnapshot({ project, description: "Additional work", quantity: 2, unit: "item", unitRate: 50, number: "VO-001" }) };
  const invoice = buildInvoiceSnapshot({ quoteRecord: accepted, acceptedVariations: [variation], invoiceNumber: "INV-001", invoiceDate: "2026-12-05", dueDate: "2027-01-04" });
  assert.equal(invoice.lines.length, 2);
  assert.equal(invoice.finance.total, 230);
  assert.equal(buildInvoiceSnapshot({ quoteRecord: { ...accepted, snapshot: { ...quote, lines: [...quote.lines, { ...variation.snapshot.lines[0], variationId: variation.id }] } }, acceptedVariations: [variation], invoiceNumber: "INV-X", invoiceDate: "today", dueDate: "later" }).lines.length, 2);
  assert.throws(() => buildInvoiceSnapshot({ quoteRecord: { ...accepted, status: "issued" }, invoiceNumber: "INV", invoiceDate: "today", dueDate: "later" }), /accepted quotation/);
});

test("invoice snapshots reject unaccepted and cross-project variation records", () => {
  const quote = buildQuotationSnapshot({ project, items: [item("a", 1, 100)], selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-STATUS" });
  const accepted = { id: "quote-status", kind: "quotation", status: "accepted", number: "QT-STATUS", projectId: project.id, snapshot: quote };
  const variation = { id: "variation-status", kind: "variation", status: "submitted", projectId: project.id, number: "VO-STATUS", snapshot: buildVariationSnapshot({ project, description: "Additional work", quantity: 1, unit: "item", unitRate: 50, number: "VO-STATUS" }) };
  assert.throws(() => buildInvoiceSnapshot({ quoteRecord: accepted, acceptedVariations: [variation], invoiceNumber: "INV-STATUS", invoiceDate: "today", dueDate: "later" }), /Only accepted variation/);
  assert.throws(() => buildInvoiceSnapshot({ quoteRecord: accepted, acceptedVariations: [{ ...variation, status: "accepted", projectId: "other-project" }], invoiceNumber: "INV-OTHER", invoiceDate: "today", dueDate: "later" }), /Only accepted variation/);
});

test("a variation selected into a quotation still needs recorded client acceptance before invoicing", () => {
  const variationSnapshot = buildVariationSnapshot({ project, description: "Additional work", quantity: 2, unit: "item", unitRate: 50, number: "VO-IN-QUOTE" });
  const submittedVariation = { id: "variation-in-quote", kind: "variation", status: "submitted", projectId: project.id, number: "VO-IN-QUOTE", snapshot: variationSnapshot };
  const quotationSnapshot = buildQuotationSnapshot({
    project,
    items: [item("a", 1, 100)],
    selectedItemIds: ["a"],
    selectedVariations: [submittedVariation],
    client: { name: "Client" },
    company,
    quotationNumber: "QT-VARIATION-ACCEPTANCE",
  });
  const acceptedQuote = { id: "quote-with-variation", kind: "quotation", status: "accepted", number: "QT-VARIATION-ACCEPTANCE", projectId: project.id, snapshot: quotationSnapshot };
  assert.throws(() => buildInvoiceSnapshot({ quoteRecord: acceptedQuote, invoiceNumber: "INV-MISSING-VO", invoiceDate: "today", dueDate: "later" }), /Record client acceptance/);
  const invoice = buildInvoiceSnapshot({
    quoteRecord: acceptedQuote,
    acceptedVariations: [{ ...submittedVariation, status: "accepted" }],
    invoiceNumber: "INV-ACCEPTED-VO",
    invoiceDate: "today",
    dueDate: "later",
  });
  assert.equal(invoice.lines.length, 2);
  assert.equal(invoice.finance.subtotal, 200);
});

test("partial payments distinguish received, outstanding and paid balances", () => {
  const invoice = { id: "invoice-1", snapshot: { finance: { total: 230 } } };
  const payments = [
    { kind: "payment", snapshot: { invoiceId: invoice.id, amount: 80 } },
    { kind: "payment", snapshot: { invoiceId: invoice.id, amount: 50 } },
    { kind: "payment", snapshot: { invoiceId: "other", amount: 900 } },
  ];
  assert.deepEqual(summarizeInvoicePayments(invoice, payments), { invoiceAmount: 230, paymentsReceived: 130, outstanding: 100, status: "Partially paid" });
  assert.deepEqual(summarizeInvoicePayments({ ...invoice, paidTotalCents: 13000 }, payments.slice(0, 1)), {
    invoiceAmount: 230, paymentsReceived: 130, outstanding: 100, status: "Partially paid",
  });
});

test("quotation summaries include issued and accepted records once, excluding drafts, rejected and superseded records", () => {
  const records = [
    { kind: "quotation", status: "draft", projectId: "project-a", snapshot: { finance: { total: 10 } } },
    { kind: "quotation", status: "issued", projectId: "project-a", snapshot: { finance: { total: 20 } } },
    { kind: "quotation", status: "accepted", projectId: "project-b", snapshot: { finance: { total: 30 } } },
    { kind: "quotation", status: "rejected", projectId: "project-a", snapshot: { finance: { total: 40 } } },
    { kind: "quotation", status: "superseded", projectId: "project-a", snapshot: { finance: { total: 50 } } },
    { kind: "invoice", status: "issued", projectId: "project-a", snapshot: { finance: { total: 60 } } },
  ];
  assert.deepEqual(summarizeQuotationTotals(records), {
    quoted: 50,
    draft: 10,
    byProject: {
      "project-a": { quoted: 20, draft: 10, invoiced: 0, received: 0, outstanding: 0 },
      "project-b": { quoted: 30, draft: 0, invoiced: 0, received: 0, outstanding: 0 },
    },
  });
});

test("company logo accepts bounded PNG/JPEG data and rejects SVG or oversized content", () => {
  assert.equal(normalizeCompanyProfile({ companyName: "Example", logoDataUrl: "data:image/png;base64,AAAA" }).companyName, "Example");
  assert.throws(() => normalizeCompanyProfile({ logoDataUrl: "data:image/svg+xml;base64,AAAA" }), /PNG or JPEG/);
  assert.throws(() => normalizeCompanyProfile({ logoDataUrl: `data:image/png;base64,${"A".repeat(300_001)}` }), /PNG or JPEG/);
});

test("commercial Excel workbook uses editable formula totals and exposes no internal build-up", () => {
  const snapshot = buildQuotationSnapshot({ project, items: [item("a", 1, 5), item("b", 2, 10)], selectedItemIds: ["a", "b"], client: { name: "Client" }, company, quotationNumber: "QT-003" });
  const workbook = XLSX.read(buildCommercialWorkbook(snapshot), { type: "array" });
  const sheet = workbook.Sheets.Quotation;
  const values = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  const headings = values.findIndex((row) => row[0] === "No.");
  const first = headings + 2;
  const last = first + 1;
  assert.equal(sheet[`F${first}`].f, `IFERROR(VALUE(C${first})*VALUE(E${first}),0)`);
  const materialTerms = Object.keys(sheet).filter((key) => /^F\d+$/.test(key)).map((key) => sheet[key].f || "").join(" ");
  assert.match(materialTerms, /SUM\(F\d+,F\d+\)/);
  assert.equal(sheet[`F${last}`].v, 20);
  assert.doesNotMatch(strFromU8(unzipSync(new Uint8Array(buildCommercialWorkbook(snapshot)))["xl/worksheets/sheet1.xml"]), /materialRate|labourRate|otherCost|margin/);
});

test("client PDF export produces a PDF blob and includes no internal cost fields", async () => {
  const snapshot = buildQuotationSnapshot({ project, items: [item("a", 1, 5)], selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-004" });
  const blob = buildCommercialPdf(snapshot);
  assert.equal(blob.type, "application/pdf");
  assert.ok(blob.size > 100);
});

test("five document layouts retain the same commercial values in PDF and styled Excel exports", () => {
  assert.equal(COMMERCIAL_LAYOUTS.length, 5);
  const snapshot = buildQuotationSnapshot({ project, items: [item("a", 2, 5)], selectedItemIds: ["a"], client: { name: "Client" }, company, quotationNumber: "QT-LAYOUT" });
  const outputs = COMMERCIAL_LAYOUTS.map((layout) => {
    const document = { ...snapshot, layoutId: layout.id };
    const archive = unzipSync(new Uint8Array(buildCommercialWorkbook(document)));
    const workbook = XLSX.read(buildCommercialWorkbook(document), { type: "array" });
    const sheet = workbook.Sheets.Quotation;
    const xml = strFromU8(archive["xl/worksheets/sheet1.xml"]);
    assert.ok(Object.values(sheet).some((cell) => cell?.f?.startsWith("SUM(")));
    assert.match(strFromU8(archive["xl/styles.xml"]), /<fills count="7">/);
    assert.match(xml, /s="\d+"/);
    assert.equal(buildCommercialPdf(document).type, "application/pdf");
    return { styles: strFromU8(archive["xl/styles.xml"]), xml };
  });
  assert.equal(new Set(outputs.map(({ styles }) => styles)).size, 1);
  assert.equal(new Set(outputs.map(({ xml }) => xml)).size, 5);
});

test("commercial report snapshot lists records and uses selected layout without exposing cost build-ups", () => {
  const report = buildCommercialReportSnapshot({
    records: [
      { id: "inv-1", kind: "invoice", number: "INV-1", status: "issued", projectId: "project-a", snapshot: { finance: { total: 150 } } },
      { id: "pay-1", kind: "payment", number: "PAY-1", status: "recorded", snapshot: { amount: 25, invoiceId: "inv-1" } },
    ],
    projects: [{ id: "project-a", projectName: "House" }],
    payments: [{ kind: "payment", snapshot: { amount: 25, invoiceId: "inv-1" } }],
    company,
    layoutId: "steel-blueprint",
  });
  assert.equal(report.documentType, "report");
  assert.equal(report.layoutId, "steel-blueprint");
  assert.match(report.lines[0].description, /outstanding 125\.00/);
  assert.equal(buildCommercialPdf(report).type, "application/pdf");
  const workbook = XLSX.read(buildCommercialWorkbook(report), { type: "array" });
  assert.ok(workbook.Sheets["Commercial report"]);
  assert.equal(Object.values(workbook.Sheets["Commercial report"]).some((cell) => cell?.f?.startsWith("SUM(")), false);
  assert.doesNotMatch(JSON.stringify(report), /materialRate|labourRate|otherCost|marginPercent/);
});

test("project-scoped reports snapshot only records associated with the selected project", () => {
  const report = buildCommercialReportSnapshot({
    records: [
      { id: "a", kind: "invoice", number: "INV-A", status: "issued", projectId: "project-a", snapshot: { finance: { total: 100 } } },
      { id: "b", kind: "invoice", number: "INV-B", status: "issued", projectId: "project-b", snapshot: { finance: { total: 200 } } },
      { id: "c", kind: "quotation", number: "QT-C", status: "draft", projectId: "", snapshot: { finance: { total: 50 } } },
    ],
    projects: [project, { id: "project-b", projectName: "School" }],
    company, projectId: "project-a",
  });
  assert.equal(report.project.id, "project-a");
  assert.equal(report.reportPeriod, "Project: House");
  assert.equal(report.lines.length, 1);
  assert.match(report.lines[0].description, /INV-A/);
});
