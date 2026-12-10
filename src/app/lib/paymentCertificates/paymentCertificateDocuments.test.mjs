import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { buildPaymentCertificatePdf, buildPaymentCertificateWorkbook } from "./paymentCertificateDocuments.js";

const certificate = {
  certificateId: "pc1", number: "PC-2026-001", status: "certified", sequence: 1, previousCertificateId: null,
  valuationDate: "2026-01-31", periodStart: "2026-01-01", periodEnd: "2026-01-31", boqReference: "BOQ-1",
  project: { projectName: "Library", projectReference: "L-01", currency: "R" }, client: { name: "Client Ltd" },
  lines: [{ itemNumber: "1", description: "Concrete", unit: "m3", contractQuantity: 10, contractRate: 100, previousCumulativeQuantity: 0, previousCumulativeAmountCents: 0, currentCumulativeQuantity: 2, currentCumulativeAmountCents: 20000, currentPeriodQuantity: 2, currentPeriodAmountCents: 20000 }],
  finance: { currentPeriodWorkValueCents: 20000, currentCumulativeWorkValueCents: 20000, previousCertifiedValueCents: 0, variationAdjustmentCents: 0, materialsOnSiteCents: 0, contraChargesCents: 0, otherAdjustmentsCents: 0, subtotalBeforeVatCents: 20000, retentionAmountCents: 1000, retentionPercent: 5, vatAmountCents: 2850, vatRatePercent: 15, netAmountPayableCents: 21850 },
};

test("Payment Certificate workbook preserves saved amounts and status", () => {
  const before = structuredClone(certificate);
  const bytes = buildPaymentCertificateWorkbook(certificate, { company: { companyName: "Thapello" } });
  assert.deepEqual(certificate, before, "export must not modify the saved certificate snapshot");
  const workbook = XLSX.read(bytes, { type: "array" });
  assert.deepEqual(workbook.SheetNames, ["Certificate Summary", "Valuation Schedule"]);
  const summary = XLSX.utils.sheet_to_json(workbook.Sheets["Certificate Summary"], { header: 1 });
  assert.ok(summary.some((row) => row[0] === "Status" && row[1] === "CERTIFIED"));
  assert.ok(summary.some((row) => row[0] === "Net amount payable" && row[1] === 218.5));
  const schedule = XLSX.utils.sheet_to_json(workbook.Sheets["Valuation Schedule"], { header: 1 });
  assert.equal(schedule[1][8], 200);
  assert.equal(schedule[1][10], 200);
});

test("Payment Certificate PDF exports the saved valuation snapshot", () => {
  const blob = buildPaymentCertificatePdf(certificate, { company: { companyName: "Thapello" } });
  assert.equal(blob.type, "application/pdf");
  assert.ok(blob.size > 1000);
});

test("signature designations, dates and replacement history are preserved in exports", async () => {
  const corrected = {
    ...certificate, number: "PC-2026-001-R1", replacesCertificateId: "pc1", replacesCertificateNumber: certificate.number,
    correctionReason: "Corrected measured quantity", signatures: [
      { designation: "Project Manager", date: "2026-02-02" },
      { designation: "Client Representative", date: "2026-02-03" },
    ],
  };
  const workbook = XLSX.read(buildPaymentCertificateWorkbook(corrected), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets["Certificate Summary"], { header: 1 });
  assert.ok(rows.some((row) => row[0] === "Replacement of" && row[1] === certificate.number));
  assert.ok(rows.some((row) => row[0] === "Signature block 1 designation" && row[1] === "Project Manager"));
  const originalRows = XLSX.utils.sheet_to_json(XLSX.read(buildPaymentCertificateWorkbook({ ...certificate, supersededByNumber: corrected.number }), { type: "array" }).Sheets["Certificate Summary"], { header: 1 });
  assert.ok(originalRows.some((row) => row[0] === "Document lineage" && row[1] === `Superseded by ${corrected.number}`));
  const pdf = await buildPaymentCertificatePdf(corrected).text();
  assert.match(pdf, /Project Manager/);
  assert.match(pdf, /2026-02-02/);
  assert.match(pdf, /REPLACEMENT/);
  assert.match(pdf, /Corrected measured quantity/);
  assert.match(await buildPaymentCertificatePdf({ ...certificate, supersededByNumber: corrected.number }).text(), /SUPERSEDED ORIGINAL/);
});

test("Payment Certificate PDF paginates a long valuation schedule", async () => {
  const long = { ...certificate, lines: Array.from({ length: 80 }, (_, index) => ({ ...certificate.lines[0], itemNumber: String(index + 1), description: `Concrete line ${index + 1}` })) };
  const pdf = await buildPaymentCertificatePdf(long, { company: { companyName: "Thapello" } }).text();
  assert.ok((pdf.match(/\/Type \/Page\b/g) || []).length > 1);
});

test("Payment Certificate exports reject unsaved or incomplete records", () => {
  assert.throws(() => buildPaymentCertificatePdf({ ...certificate, certificateId: undefined }), /saved payment certificate/);
  assert.throws(() => buildPaymentCertificateWorkbook({ certificateId: "pc2" }), /saved payment certificate/);
});
