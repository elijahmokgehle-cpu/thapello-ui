import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";

import {
  assertGeneratedReportArtifact,
  generateConversationReportExcel,
  generateConversationReportPdf,
} from "./conversationReportExports.js";
import {
  buildConversationReport,
  isExportableConversationReport,
} from "./conversationReportModel.js";

const report = buildConversationReport({
  text: "Prepare a project brief.",
  projectContext: {
    projectName: "Riverside Clinic",
    location: "Cape Town",
  },
});

test("PDF export returns a real non-empty PDF blob", async () => {
  const artifact = generateConversationReportPdf(report);
  const bytes = new Uint8Array(await artifact.blob.arrayBuffer());

  assert.equal(artifact.filename, "Thapello_Project_Brief.pdf");
  assert.equal(artifact.contentType, "application/pdf");
  assert.ok(bytes.length > 1000);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");
});

test("Excel export contains the report sections, source labels, and limitations", async () => {
  const artifact = generateConversationReportExcel(report);
  const workbook = XLSX.read(
    new Uint8Array(await artifact.blob.arrayBuffer()),
    { type: "array" }
  );
  const sectionName = workbook.SheetNames.find((name) =>
    name.startsWith("Project information supplied")
  );
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sectionName], {
    header: 1,
  });
  const allValues = rows.flat().join(" ");

  assert.equal(artifact.filename, "Thapello_Project_Brief.xlsx");
  assert.ok(artifact.blob.size > 0);
  assert.match(allValues, /Cape Town/);
  assert.match(allValues, /user-supplied/);
  assert.match(
    XLSX.utils.sheet_to_json(workbook.Sheets.Summary, { header: 1 }).flat().join(" "),
    /not independently verified/i
  );
});

test("export generators refuse previews that are not marked available", () => {
  assert.throws(
    () => generateConversationReportPdf({ ...report, available: false }),
    /not ready to export/
  );
  assert.throws(
    () => generateConversationReportExcel({ ...report, available: false }),
    /not ready to export/
  );
});

test("export generators reject forged, cloned, and unsupported report objects", () => {
  const forged = {
    ...report,
    available: true,
    type: "unsupported-report",
  };
  assert.equal(isExportableConversationReport(forged), false);
  assert.throws(() => generateConversationReportPdf(forged), /not ready to export/);
  assert.throws(() => generateConversationReportExcel({ ...report }), /not ready to export/);
});

test("artifact validation rejects the wrong MIME type and filename extension", () => {
  assert.throws(
    () => assertGeneratedReportArtifact({
      filename: "report.xlsx",
      contentType: "application/pdf",
      blob: new Blob(["data"], { type: "application/pdf" }),
    }, "pdf"),
    /valid file/
  );
  assert.throws(
    () => assertGeneratedReportArtifact({
      filename: "report.pdf",
      contentType: "application/pdf",
      blob: new Blob(["data"], { type: "application/pdf" }),
    }, "excel"),
    /valid file/
  );
});

test("report construction and export do not mutate supplied project information", () => {
  const projectContext = Object.freeze({
    projectName: "Riverside Clinic",
    location: "Cape Town",
  });
  const before = { ...projectContext };
  const frozenReport = buildConversationReport({
    text: "Prepare a project brief.",
    projectContext,
  });

  assert.equal(frozenReport.available, true);
  assert.doesNotThrow(() => generateConversationReportPdf(frozenReport));
  assert.deepEqual(projectContext, before);
});
