import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { isExportableConversationReport } from "./conversationReportModel.js";

const OUTPUT_FORMATS = Object.freeze({
  pdf: {
    contentType: "application/pdf",
    extension: ".pdf",
  },
  excel: {
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: ".xlsx",
  },
});

function assertExportableReport(report) {
  if (!isExportableConversationReport(report)) {
    throw new Error("The report preview is not ready to export.");
  }
}

export function assertGeneratedReportArtifact(artifact, format) {
  const expected = OUTPUT_FORMATS[format];
  if (!expected) {
    throw new Error("The generated document format is not supported.");
  }
  if (
    !artifact ||
    !(artifact.blob instanceof Blob) ||
    artifact.blob.size === 0 ||
    artifact.blob.type !== expected.contentType ||
    artifact.contentType !== expected.contentType ||
    typeof artifact.filename !== "string" ||
    !artifact.filename.toLowerCase().endsWith(expected.extension)
  ) {
    throw new Error("The document generator did not return a valid file.");
  }
  return artifact;
}

function filenameFor(report, extension) {
  const base = String(report.filenameBase || "Thapello_Report")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[_\.]+|[_\.]+$/g, "");
  return `${base || "Thapello_Report"}.${extension}`;
}

function reportRows(section) {
  return (section.items || []).map((entry) => [
    entry.label || "Information",
    entry.value || "Not available",
    [
      entry.evidenceClass,
      entry.userConfirmationStatus,
      entry.verificationStatus,
    ]
      .filter(Boolean)
      .join(" · ") || "Not established",
    entry.sourceReference || "No source reference recorded",
  ]);
}

export function generateConversationReportPdf(report) {
  assertExportableReport(report);
  const document = new jsPDF();
  const left = 14;
  const pageWidth = document.internal.pageSize.getWidth();
  const maxWidth = pageWidth - left * 2;

  document.setFontSize(18);
  document.text(report.title, left, 20, { maxWidth });
  document.setFontSize(10);
  document.text(`Project: ${report.projectName || "Not specified"}`, left, 29);
  document.text(report.summary || "", left, 36, { maxWidth });
  let cursorY = 44;

  for (const section of report.sections) {
    if (cursorY > 265) {
      document.addPage();
      cursorY = 20;
    }
    document.setFontSize(12);
    document.text(section.title, left, cursorY, { maxWidth });
    autoTable(document, {
      startY: cursorY + 4,
      margin: { left, right: left },
      head: [["Item", "Information", "Evidence status", "Source reference"]],
      body: reportRows(section),
      styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: [34, 52, 69] },
      columnStyles: {
        0: { cellWidth: 34 },
        1: { cellWidth: 76 },
        2: { cellWidth: 32 },
        3: { cellWidth: "auto" },
      },
    });
    cursorY = (document.lastAutoTable?.finalY || cursorY + 8) + 10;
  }

  if (report.limitations?.length > 0) {
    if (cursorY > 265) {
      document.addPage();
      cursorY = 20;
    }
    document.setFontSize(12);
    document.text("Limitations and review notes", left, cursorY, { maxWidth });
    autoTable(document, {
      startY: cursorY + 4,
      margin: { left, right: left },
      body: report.limitations.map((limitation) => [limitation]),
      styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
    });
  }

  const blob = document.output("blob");
  return assertGeneratedReportArtifact({
    filename: filenameFor(report, "pdf"),
    contentType: "application/pdf",
    blob,
    projectName: report.projectName || "",
    documentTitle: report.title,
  }, "pdf");
}

function safeSheetName(name, usedNames) {
  const base = String(name || "Report")
    .replace(/[\[\]:*?\/\\]/g, " ")
    .trim()
    .slice(0, 31) || "Report";
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    const tail = ` ${suffix}`;
    candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
    suffix += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

export function generateConversationReportExcel(report) {
  assertExportableReport(report);
  const workbook = XLSX.utils.book_new();
  const usedNames = new Set();
  const summaryRows = [
    ["Report", report.title],
    ["Project", report.projectName || "Not specified"],
    ["Preview basis", report.summary || ""],
    ["Document review status", report.documentReviewStatus || "not-assessed"],
    [],
    ["Limitations and review notes"],
    ...report.limitations.map((limitation) => [limitation]),
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(summaryRows),
    safeSheetName("Summary", usedNames)
  );

  for (const section of report.sections) {
    const rows = [
      ["Item", "Information", "Evidence status", "Source reference"],
      ...reportRows(section),
    ];
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      safeSheetName(section.title, usedNames)
    );
  }

  const workbookData = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array",
  });
  const blob = new Blob([workbookData], {
    type: OUTPUT_FORMATS.excel.contentType,
  });
  return assertGeneratedReportArtifact({
    filename: filenameFor(report, "xlsx"),
    contentType: OUTPUT_FORMATS.excel.contentType,
    blob,
    projectName: report.projectName || "",
    documentTitle: report.title,
  }, "excel");
}
