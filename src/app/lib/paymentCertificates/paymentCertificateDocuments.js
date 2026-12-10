import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { setAutoFilter, setCurrency, workbookBytes } from "../reporting/workbookTools.js";

const DISCLAIMER = "This is a commercial claim / valuation record for review and approval by the responsible parties. It is not a statement that Thapello has legally certified the work or that the client has paid.";

function money(cents) {
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}

function dateLabel(value) { return value || "Not recorded"; }

function companyRows(company = {}) {
  return [
    ["Company", company.companyName || "Company not recorded"],
    ["Registration", company.registrationNumber || "Not recorded"],
    ["Address", company.physicalAddress || "Not recorded"],
    ["Telephone", company.telephone || "Not recorded"],
    ["Email", company.email || "Not recorded"],
    ["VAT number", company.vatNumber || "Not recorded"],
  ];
}

export function buildPaymentCertificateWorkbook(certificate = {}, { company = {} } = {}) {
  if (!certificate?.certificateId || !Array.isArray(certificate.lines)) throw new TypeError("A saved payment certificate is required for export.");
  const project = certificate.project || {};
  const symbol = project.currency || "R";
  const summary = [
    [company.companyName || "Company not recorded"],
    ...companyRows(company),
    [], ["PAYMENT CERTIFICATE / VALUATION RECORD"],
    ["Certificate number", certificate.number || "Not recorded"], ["Status", String(certificate.status || "draft").toUpperCase()],
    ["Project", project.projectName || "Not recorded"], ["Project reference", project.projectReference || "Not recorded"],
    ["Client", certificate.client?.name || "Not recorded"], ["Valuation date", dateLabel(certificate.valuationDate)],
    ["Reporting period", `${dateLabel(certificate.periodStart)} to ${dateLabel(certificate.periodEnd)}`],
    ["BOQ reference", certificate.boqReference || "Not recorded"],
    ["Previous certificate", certificate.previousCertificateId || "None"],
    ...(certificate.supersededByNumber ? [["Document lineage", `Superseded by ${certificate.supersededByNumber}`]] : []),
    ...(certificate.replacesCertificateId ? [["Replacement of", certificate.replacesCertificateNumber || certificate.replacesCertificateId], ["Correction reason", certificate.correctionReason || "Not recorded"]] : []),
    [], ["Valuation summary", "Saved amount", "Basis"],
    ["Previous certified work value", money(certificate.finance?.previousCertifiedValueCents), "Saved certificate calculation"],
    ["Current cumulative work value", money(certificate.finance?.currentCumulativeWorkValueCents), "Saved certificate calculation"],
    ["Current-period work value", money(certificate.finance?.currentPeriodWorkValueCents), "Saved certificate calculation"],
    ["Variation adjustment", money(certificate.finance?.variationAdjustmentCents), "Explicit adjustment"],
    ["Materials on site", money(certificate.finance?.materialsOnSiteCents), "Explicit adjustment"],
    ["Contra charges", money(certificate.finance?.contraChargesCents), "Deduction"],
    ["Other adjustments", money(certificate.finance?.otherAdjustmentsCents), "Explicit adjustment"],
    ["Subtotal before VAT", money(certificate.finance?.subtotalBeforeVatCents), "Saved certificate calculation"],
    ["Retention", money(certificate.finance?.retentionAmountCents), `${certificate.finance?.retentionPercent ?? certificate.adjustments?.retentionPercent ?? "Not recorded"}% of current-period work value`],
    ["VAT", money(certificate.finance?.vatAmountCents), `${certificate.finance?.vatRatePercent ?? certificate.vatRatePercent ?? "Not recorded"}% of subtotal before VAT`],
    ["Net amount payable", money(certificate.finance?.netAmountPayableCents), "This period; not proof of payment"],
    [], [DISCLAIMER],
    [], ["Signature block 1 designation", certificate.signatures?.[0]?.designation || "Not specified"], ["Signature block 1 date", certificate.signatures?.[0]?.date || "Not recorded"],
    ["Signature block 2 designation", certificate.signatures?.[1]?.designation || "Not specified"], ["Signature block 2 date", certificate.signatures?.[1]?.date || "Not recorded"],
  ];
  const schedule = [[
    "Item", "Description", "Unit", "Contract quantity", "Contract rate", "Previous cumulative quantity",
    "Previous cumulative amount", "Current cumulative quantity", "Current cumulative amount",
    "Current-period quantity", "Current-period amount",
  ]];
  for (const line of certificate.lines) schedule.push([
    line.itemNumber || "", line.description || "", line.unit || "", line.contractQuantity ?? "Not recorded",
    line.contractRate ?? "Not recorded", line.previousCumulativeQuantity ?? "Not recorded",
    money(line.previousCumulativeAmountCents), line.currentCumulativeQuantity ?? "Not recorded",
    money(line.currentCumulativeAmountCents), line.currentPeriodQuantity ?? "Not recorded",
    money(line.currentPeriodAmountCents),
  ]);
  schedule.push(["", "Saved schedule total", "", "", "", "", "", "", "", "", money(certificate.finance?.currentPeriodWorkValueCents)]);
  const summarySheet = XLSX.utils.aoa_to_sheet(summary);
  summarySheet["!cols"] = [{ wch: 34 }, { wch: 38 }, { wch: 45 }, { wch: 24 }, { wch: 18 }, { wch: 18 }];
  const scheduleSheet = XLSX.utils.aoa_to_sheet(schedule);
  scheduleSheet["!cols"] = [{ wch: 12 }, { wch: 42 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 22 }];
  const currencyColumns = ["E", "G", "I", "K"];
  for (let row = 2; row <= certificate.lines.length + 2; row += 1) for (const column of currencyColumns) setCurrency(scheduleSheet[`${column}${row}`], symbol);
  setAutoFilter(scheduleSheet, `A1:K${certificate.lines.length + 1}`);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Certificate Summary");
  XLSX.utils.book_append_sheet(workbook, scheduleSheet, "Valuation Schedule");
  return workbookBytes(workbook, { frozenRows: { "Valuation Schedule": 1 }, logoDataUrl: company.logoDataUrl || "" });
}

export function buildPaymentCertificatePdf(certificate = {}, { company = {} } = {}) {
  if (!certificate?.certificateId || !Array.isArray(certificate.lines)) throw new TypeError("A saved payment certificate is required for export.");
  const doc = new jsPDF("landscape", "mm", "a4");
  const project = certificate.project || {};
  const symbol = project.currency || "R";
  const blue = [24, 50, 79];
  const safeMoney = (cents) => Number.isSafeInteger(cents) ? `${symbol} ${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not recorded";
  let companyX = 14;
  doc.setFillColor(...blue); doc.rect(0, 0, 297, 34, "F");
  if (company.logoDataUrl) {
    try {
      const kind = company.logoDataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(company.logoDataUrl, kind, 14, 10, 28, 19);
      companyX = 48;
    } catch { /* The report remains exportable if a stored logo is corrupt. */ }
  }
  doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text(company.companyName || "Company not recorded", companyX, 17);
  doc.setFontSize(8);
  doc.text([company.physicalAddress, company.telephone, company.email, company.vatNumber].filter(Boolean).join(" · ") || "Company details not recorded", companyX, 24, { maxWidth: 230 });
  doc.setTextColor(0, 0, 0); doc.setFontSize(15); doc.text("PAYMENT CERTIFICATE / VALUATION RECORD", 14, 43);
  doc.setFontSize(9);
  const meta = [
    [`Certificate: ${certificate.number || "Not recorded"}`, `Status: ${String(certificate.status || "draft").toUpperCase()}`, `BOQ reference: ${certificate.boqReference || "Not recorded"}`],
    [`Project: ${project.projectName || "Not recorded"}`, `Reference: ${project.projectReference || "Not recorded"}`, `Client: ${certificate.client?.name || "Not recorded"}`],
    [`Valuation date: ${dateLabel(certificate.valuationDate)}`, `Period: ${dateLabel(certificate.periodStart)} to ${dateLabel(certificate.periodEnd)}`, `Previous certificate: ${certificate.previousCertificateId || "None"}`],
    ...(certificate.supersededByNumber ? [[`SUPERSEDED ORIGINAL: ${certificate.number}`, `Replaced by: ${certificate.supersededByNumber}`, "Original certified snapshot preserved"]] : []),
    ...(certificate.replacesCertificateId ? [[`REPLACEMENT: ${certificate.number}`, `Replaces: ${certificate.replacesCertificateNumber || certificate.replacesCertificateId}`, `Reason: ${certificate.correctionReason || "Not recorded"}`]] : []),
  ];
  let y = 51;
  for (const row of meta) { doc.text(row, 14, y); y += 6; }
  autoTable(doc, {
    startY: y + 1,
    head: [["Item", "Description", "Unit", "Contract qty", "Rate", "Previous qty", "Previous amount", "Cumulative qty", "Cumulative amount", "Period qty", "Period amount"]],
    body: certificate.lines.map((line) => [
      line.itemNumber || "", line.description || "", line.unit || "", line.contractQuantity ?? "—", line.contractRate ?? "—",
      line.previousCumulativeQuantity ?? "—", safeMoney(line.previousCumulativeAmountCents), line.currentCumulativeQuantity ?? "—",
      safeMoney(line.currentCumulativeAmountCents), line.currentPeriodQuantity ?? "—", safeMoney(line.currentPeriodAmountCents),
    ]),
    styles: { fontSize: 6, cellPadding: 1, overflow: "linebreak" },
    headStyles: { fillColor: blue, textColor: [255, 255, 255] },
    columnStyles: { 0: { cellWidth: 15 }, 1: { cellWidth: 43 }, 2: { cellWidth: 12 }, 3: { cellWidth: 18 }, 4: { cellWidth: 17 }, 5: { cellWidth: 18 }, 6: { cellWidth: 22 }, 7: { cellWidth: 18 }, 8: { cellWidth: 23 }, 9: { cellWidth: 18 }, 10: { cellWidth: 23 } },
    margin: { left: 10, right: 10 },
    didDrawPage: () => {
      doc.setFontSize(7); doc.setTextColor(90, 90, 90);
      doc.text("Saved valuation values. Certificate status does not prove client payment.", 14, 203);
    },
  });
  let summaryY = (doc.lastAutoTable?.finalY || y) + 8;
  const summary = [
    ["Current-period work value", certificate.finance?.currentPeriodWorkValueCents],
    ["Variation adjustment", certificate.finance?.variationAdjustmentCents],
    ["Materials on site", certificate.finance?.materialsOnSiteCents],
    ["Contra charges", certificate.finance?.contraChargesCents],
    ["Other adjustments", certificate.finance?.otherAdjustmentsCents],
    ["Subtotal before VAT", certificate.finance?.subtotalBeforeVatCents],
    [`Retention (${certificate.finance?.retentionPercent ?? certificate.adjustments?.retentionPercent ?? "Not recorded"}%; current-period work basis)`, certificate.finance?.retentionAmountCents],
    [`VAT (${certificate.finance?.vatRatePercent ?? certificate.vatRatePercent ?? "Not recorded"}%; subtotal before VAT basis)`, certificate.finance?.vatAmountCents],
    ["NET AMOUNT PAYABLE", certificate.finance?.netAmountPayableCents],
  ];
  autoTable(doc, {
    startY: summaryY,
    head: [["Valuation summary", "Saved amount"]],
    body: summary.map(([label, cents]) => [label, safeMoney(cents)]),
    theme: "grid", styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: blue },
    columnStyles: { 0: { cellWidth: 100 }, 1: { halign: "right", cellWidth: 45 } },
  });
  summaryY = (doc.lastAutoTable?.finalY || summaryY) + 8;
  if (summaryY > 132) { doc.addPage(); summaryY = 18; }
  doc.setFontSize(8); doc.setTextColor(0, 0, 0);
  const disclaimer = doc.splitTextToSize(DISCLAIMER, 265);
  doc.text(disclaimer, 14, summaryY);
  summaryY += disclaimer.length * 4 + 9;
  if (summaryY > 150) { doc.addPage(); summaryY = 18; }
  doc.setFontSize(9); doc.text("SIGNATURE BLOCKS · handwritten signatures", 14, summaryY);
  doc.setDrawColor(90, 90, 90);
  for (let index = 0; index < 2; index += 1) {
    const x = index === 0 ? 14 : 155;
    const signature = certificate.signatures?.[index] || {};
    doc.setFontSize(8); doc.text(`Designation / description: ${signature.designation || "Not specified"}`, x, summaryY + 8, { maxWidth: 125 });
    doc.line(x, summaryY + 30, x + 125, summaryY + 30);
    doc.setFontSize(7); doc.text("Handwritten signature", x, summaryY + 35);
    doc.text(`Date: ${signature.date || "________________"}`, x, summaryY + 43);
  }
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page); doc.setFontSize(7); doc.setTextColor(90, 90, 90);
    doc.text(`Page ${page} of ${pageCount}`, 283, 203, { align: "right" });
  }
  return doc.output("blob");
}
