import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { setAutoFilter, setCurrency, workbookBytes } from "../reporting/workbookTools.js";
import { currentCertifiedCertificates } from "./costReportingModel.js";

const unavailable = "Not recorded / unavailable";
const money = (cents) => Number.isSafeInteger(cents) ? cents / 100 : unavailable;
const day = (value) => typeof value === "string" ? value : value?.toDate instanceof Function ? value.toDate().toISOString().slice(0, 10) : "Date unavailable";

export function buildCostReportWorkbook(snapshot = {}) {
  const { report, project = {}, company = {}, records = [], certificates = [], progressEntries = [], expenses = [], retentionEvents = [], registerAdjustments = [], charts = [], perspective = report?.perspective || "contractor", period = report?.period || {} } = snapshot;
  if (!report?.projectId || report.projectId !== project.id) throw new TypeError("A project-scoped Cost Report is required for export.");
  const symbol = project.currency || "R";
  const summary = [
    ["COST REPORT", company.companyName || "Company not recorded"], ["Project", project.projectName || "Unnamed project"],
    ["Project reference", project.projectReference || project.id], ["Company registration", company.registrationNumber || unavailable], ["Company address", company.physicalAddress || unavailable], ["Company contact", [company.telephone, company.email].filter(Boolean).join(" · ") || unavailable], ["Perspective", perspective === "client" ? "Client" : "Contractor"],
    ["Reporting period", `${day(period.startDate)} to ${day(period.endDate)}`], ["Generated", new Date().toISOString().slice(0, 10)], [],
    ["Measure", "Amount", "Availability / basis"],
    ["Original contract baseline", Number.isSafeInteger(report.baselineContractValueCents) ? money(report.baselineContractValueCents) : "Cannot establish", report.baselineStatus === "saved-boq" ? "Saved project BOQ" : report.baselineContractValueReason],
    ["Approved variations", Number.isSafeInteger(report.approvedVariationValueCents) ? money(report.approvedVariationValueCents) : "Cannot establish", report.sourceCounts.approvedVariations ? report.approvedVariationValueReason || "Approved variation records" : "No approved variation records"],
    ["Revised contract value", Number.isSafeInteger(report.revisedContractValueCents) ? money(report.revisedContractValueCents) : "Cannot establish", Number.isSafeInteger(report.revisedContractValueCents) ? report.revisedContractValueBasis : report.revisedContractValueReason],
    ["BOQ reference integrity", report.linkIntegrity?.manualReconciliationRequired ? "Manual reconciliation required" : "Permanent item IDs available", `${report.linkIntegrity?.legacyPositionReferenceCount || 0} legacy position refs; ${report.linkIntegrity?.boqItemsMissingPermanentIdCount || 0} current BOQ rows without IDs`],
    ["Work completed", money(report.workCompletedCents), report.sourceCounts.progressEntries ? "Actual Progress Register at BOQ rates" : unavailable],
    ["Claimed", unavailable, "Not separately recorded"], ["Certified", money(report.workCertifiedCents), report.sourceCounts.certifiedCertificates ? "Certified certificate snapshots" : unavailable],
    ["Invoiced", money(report.amountInvoicedCents), report.sourceCounts.invoices ? "Issued invoice snapshots" : unavailable],
    [perspective === "client" ? "Payments made" : "Payments received", money(report.amountPaidCents), report.sourceCounts.payments ? "Recorded payment entries" : unavailable],
    ["Outstanding invoiced", money(report.outstandingInvoicedCents), report.sourceCounts.invoices ? "Invoiced less recorded payments; not allocated" : unavailable],
    ["Retention withheld", money(report.retentionWithheldCents), report.sourceCounts.certifiedCertificates ? "Certified certificate snapshots" : unavailable],
    ["Retention released", money(report.retentionReleasedCents), report.sourceCounts.retentionReleases ? "Append-only retention release events" : unavailable],
    ["Retention outstanding", money(report.retentionOutstandingCents), report.sourceCounts.certifiedCertificates ? "Certified retention less recorded releases" : unavailable],
    ["Project expenditure", money(report.projectExpenditureCents), report.sourceCounts.expenseEntries ? "Project Expenditure Register" : unavailable],
    ["Forecast final cost", unavailable, "Insufficient source data"], [], ["Source counts", "Count"],
    ...Object.entries(report.sourceCounts || {}).map(([name, count]) => [name, count]),
  ];
  const boq = [["Item", "Description", "Unit", "Contract qty", "Rate", "Original amount", "Actual qty", "Remaining qty", "Work completed", "Certified cumulative", "Invoiced", "Cost variance"]];
  for (const line of report.boqItems || []) boq.push([line.itemNumber, line.description, line.unit, line.contractQuantity ?? unavailable, line.contractRate ?? unavailable, money(line.originalAmountCents), line.progressEntryCount ? line.actualQuantity : unavailable, line.progressEntryCount ? line.remainingQuantity : unavailable, money(line.actualValueCents), money(line.latestCertifiedCumulativeValueCents), money(line.invoicedValueCents), unavailable]);
  const actual = [["Date", "BOQ item", "Description", "Quantity", "Notes"]];
  for (const row of progressEntries.filter((entry) => entry.projectId === report.projectId)) actual.push([day(row.date), row.boqItemId || "Not linked", row.itemDescription || "", Number(row.quantity) || 0, row.notes || ""]);
  const expenditure = [["Date", "Description", "Category", "Supplier", "Entered amount (cents)", "Cash outflow (cents)", "VAT treatment", "Reference", "Notes"]];
  for (const row of expenses.filter((entry) => entry.projectId === report.projectId)) expenditure.push([day(row.date), row.description || "", row.category || "Uncategorised", row.supplier || "", Number.isSafeInteger(row.inputAmountCents) ? row.inputAmountCents / 100 : unavailable, Number.isSafeInteger(row.amountCents) ? row.amountCents / 100 : unavailable, row.vatTreatment || "Not recorded", row.reference || "", row.notes || ""]);
  const cashRows = new Map();
  for (const chart of charts.filter((item) => item.id === "monthly-cash-flow")) for (const row of chart.rows) cashRows.set(row.label, row.values);
  const cash = [["Month", "Expenditure", perspective === "client" ? "Payments made" : "Payments received"]];
  for (const [month, values] of [...cashRows].sort(([a], [b]) => a.localeCompare(b))) cash.push([month, values[0], values[1]]);
  const sources = [["Record type", "Record ID", "Number / description", "Status", "Date", "Amount / value", "Source trace"]];
  for (const record of records.filter((row) => row.projectId === report.projectId)) sources.push([record.kind, record.id, record.number || record.snapshot?.description || "", record.status || "", day(record.snapshot?.date || record.snapshot?.invoiceDate), record.kind === "payment" ? record.snapshot?.amount ?? unavailable : record.snapshot?.finance?.total ?? unavailable, "Commercial record snapshot"]);
  const projectCertificates = certificates.filter((row) => row.projectId === report.projectId);
  const currentCertificateIds = new Set(currentCertifiedCertificates(projectCertificates).map((row) => String(row.id || row.certificateId)));
  for (const record of projectCertificates) sources.push(["payment certificate", record.id, record.number || "", record.status === "certified" && !currentCertificateIds.has(String(record.id || record.certificateId)) ? "certified · superseded" : record.status || "", day(record.valuationDate), money(record.finance?.netAmountPayableCents), record.replacesCertificateId ? `Replacement of ${record.replacesCertificateNumber || record.replacesCertificateId}; ${record.correctionReason || "reason not recorded"}` : "Saved certificate snapshot"]);
  for (const event of retentionEvents.filter((row) => row.projectId === report.projectId)) sources.push(["retention release", event.id, event.reference || "", "recorded", day(event.releaseDate || event.date), money(event.amountCents), `Reason: ${event.reason || "Not recorded"}`]);
  for (const event of registerAdjustments.filter((row) => row.projectId === report.projectId)) sources.push([`register ${event.eventType}`, event.id, event.targetEntryId, event.entryType, day(event.effectiveDate), unavailable, `Reason: ${event.reason || "Not recorded"}`]);
  const makeSheet = (rows, widths) => { const sheet = XLSX.utils.aoa_to_sheet(rows); sheet["!cols"] = widths.map((wch) => ({ wch })); return sheet; };
  const workbook = XLSX.utils.book_new();
  const sheets = [
    ["Executive Summary", makeSheet(summary, [36, 42, 48])], ["BOQ Progress", makeSheet(boq, [12, 36, 12, 16, 16, 20, 16, 16, 20, 22, 18, 20])],
    ["Actual Progress", makeSheet(actual, [16, 22, 36, 16, 40])], ["Expenditure", makeSheet(expenditure, [16, 36, 24, 28, 22, 22, 18, 22, 40])],
    ...(cash.length > 1 ? [["Cash Flow", makeSheet(cash, [16, 24, 26])]] : []), ["Sources", makeSheet(sources, [22, 34, 34, 18, 18, 22, 30])],
  ];
  for (const [name, sheet] of sheets) XLSX.utils.book_append_sheet(workbook, sheet, name);
  const curr = { "BOQ Progress": ["E", "F", "I", "J", "K"], Expenditure: ["E", "F"], "Cash Flow": ["B", "C"] };
  for (const [name, columns] of Object.entries(curr)) {
    const sheet = workbook.Sheets[name]; if (!sheet) continue;
    const ref = XLSX.utils.decode_range(sheet["!ref"]);
    for (let row = 1; row <= ref.e.r; row += 1) for (const column of columns) setCurrency(sheet[`${column}${row + 1}`], symbol);
  }
  for (const [name, sheet] of sheets.slice(1)) setAutoFilter(sheet, sheet["!ref"]);
  const cashSheet = workbook.Sheets["Cash Flow"];
  if (cashSheet) { const end = XLSX.utils.decode_range(cashSheet["!ref"]).e.r + 1; cashSheet[`B${end + 1}`] = { t: "n", f: `SUM(B2:B${end})`, z: `"${symbol}" #,##0.00` }; cashSheet[`C${end + 1}`] = { t: "n", f: `SUM(C2:C${end})`, z: `"${symbol}" #,##0.00` }; }
  return workbookBytes(workbook, { frozenRows: Object.fromEntries(sheets.slice(1).map(([name]) => [name, 1])), logoDataUrl: company.logoDataUrl || "" });
}

export function buildCostReportPdf(snapshot = {}) {
  const { report, project = {}, company = {}, records = [], certificates = [], progressEntries = [], expenses = [], retentionEvents = [], registerAdjustments = [], charts = [], perspective = report?.perspective || "contractor", period = report?.period || {} } = snapshot;
  if (!report?.projectId || report.projectId !== project.id) throw new TypeError("A project-scoped Cost Report is required for export.");
  const doc = new jsPDF("landscape", "mm", "a4");
  const symbol = project.currency || "R";
  const format = (cents) => Number.isSafeInteger(cents) ? `${symbol} ${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : unavailable;
  const blue = [24, 50, 79];
  doc.setFillColor(...blue); doc.rect(0, 0, 297, 31, "F");
  let x = 14;
  if (company.logoDataUrl) { try { doc.addImage(company.logoDataUrl, company.logoDataUrl.startsWith("data:image/png") ? "PNG" : "JPEG", 14, 7, 25, 18); x = 44; } catch { /* Keep the report usable when an old logo is invalid. */ } }
  doc.setTextColor(255, 255, 255); doc.setFontSize(16); doc.text(company.companyName || "Company not recorded", x, 15); doc.setFontSize(8); doc.text([company.physicalAddress, company.telephone, company.email, company.vatNumber].filter(Boolean).join(" · ") || "Company details not recorded", x, 22); doc.setFontSize(9); doc.text("COST REPORT", 14, 29);
  doc.setTextColor(0, 0, 0); doc.setFontSize(10); doc.text(`Project: ${project.projectName || "Unnamed project"}  |  Reference: ${project.projectReference || project.id}`, 14, 39);
  doc.text(`Perspective: ${perspective === "client" ? "Client" : "Contractor"}  |  Period: ${day(period.startDate)} to ${day(period.endDate)}  |  Generated: ${new Date().toISOString().slice(0, 10)}`, 14, 45);
  const revisedContractValueAvailable = Number.isSafeInteger(report.revisedContractValueCents);
  const summaryRows = [
    ["Original contract baseline", Number.isSafeInteger(report.baselineContractValueCents) ? format(report.baselineContractValueCents) : "Cannot establish", report.baselineStatus === "saved-boq" ? "Saved project BOQ" : report.baselineContractValueReason],
    ["Approved variations", Number.isSafeInteger(report.approvedVariationValueCents) ? format(report.approvedVariationValueCents) : "Cannot establish", report.sourceCounts.approvedVariations ? report.approvedVariationValueReason || "Approved variation records" : "No approved variation records"],
    ["Revised contract value", revisedContractValueAvailable ? format(report.revisedContractValueCents) : "Cannot establish", revisedContractValueAvailable ? report.revisedContractValueBasis : report.revisedContractValueReason],
    ["BOQ reference integrity", report.linkIntegrity?.manualReconciliationRequired ? "Manual reconciliation required" : "Permanent item IDs available", ""],
    ["Work completed", format(report.workCompletedCents), ""], ["Claimed", "Not separately recorded", ""], ["Certified", format(report.workCertifiedCents), ""],
    ["Invoiced", format(report.amountInvoicedCents), ""], [perspective === "client" ? "Payments made" : "Payments received", format(report.amountPaidCents), ""],
    ["Outstanding invoiced", format(report.outstandingInvoicedCents), ""], ["Retention withheld", format(report.retentionWithheldCents), ""],
    ["Retention released", report.sourceCounts.retentionReleases ? format(report.retentionReleasedCents) : unavailable, ""], ["Retention outstanding", report.sourceCounts.certifiedCertificates ? format(report.retentionOutstandingCents) : unavailable, ""], ["Project expenditure", format(report.projectExpenditureCents), ""], ["Forecast final cost", unavailable, ""],
  ];
  autoTable(doc, { startY: 52, head: [["Executive summary", "Recorded value / availability", "Basis / limitation"]], body: summaryRows, theme: "grid", tableWidth: 269, styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" }, headStyles: { fillColor: blue }, columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 55 }, 2: { cellWidth: 144 } } });
  doc.addPage("landscape");
  doc.setFontSize(13); doc.setTextColor(...blue); doc.text("BOQ progress schedule", 14, 16);
  autoTable(doc, { startY: 21, head: [["Item", "Description", "Unit", "Contract qty", "Rate", "Original", "Actual qty", "Remaining", "Completed", "Certified", "Invoiced"]], body: (report.boqItems || []).map((line) => [line.itemNumber, line.description, line.unit, line.contractQuantity ?? unavailable, line.contractRate ?? unavailable, format(line.originalAmountCents), line.progressEntryCount ? line.actualQuantity : unavailable, line.progressEntryCount ? line.remainingQuantity : unavailable, format(line.actualValueCents), format(line.latestCertifiedCumulativeValueCents), format(line.invoicedValueCents)]), styles: { fontSize: 6, cellPadding: 1, overflow: "linebreak" }, headStyles: { fillColor: blue }, columnStyles: { 1: { cellWidth: 44 } }, margin: { left: 10, right: 10 } });
  doc.addPage("landscape"); doc.setFontSize(13); doc.setTextColor(...blue); doc.text("Actual Progress Register", 14, 16);
  const progress = progressEntries.filter((row) => row.projectId === report.projectId && (!period.startDate || day(row.date) >= period.startDate) && (!period.endDate || day(row.date) <= period.endDate));
  autoTable(doc, { startY: 21, head: [["Date", "BOQ item", "Description", "Quantity", "Notes"]], body: progress.map((row) => [day(row.date), row.boqItemId || "Not linked", row.itemDescription || "", row.quantity ?? unavailable, row.notes || ""]), styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" }, headStyles: { fillColor: blue }, columnStyles: { 2: { cellWidth: 70 }, 4: { cellWidth: 75 } }, margin: { left: 12, right: 12 } });
  doc.addPage("landscape"); doc.setFontSize(13); doc.setTextColor(...blue); doc.text("Project Expenditure Register", 14, 16);
  const expenseRows = expenses.filter((row) => row.projectId === report.projectId).map((row) => [day(row.date), row.description || "", row.category || "Uncategorised", row.supplier || "", Number.isSafeInteger(row.amountCents) ? format(row.amountCents) : unavailable, row.vatTreatment || "Not recorded", row.reference || ""]);
  autoTable(doc, { startY: 21, head: [["Date", "Description", "Category", "Supplier", "Recorded outflow", "VAT treatment", "Reference"]], body: expenseRows, styles: { fontSize: 7, cellPadding: 1.5, overflow: "linebreak" }, headStyles: { fillColor: blue }, columnStyles: { 1: { cellWidth: 52 }, 3: { cellWidth: 35 } }, margin: { left: 10, right: 10 } });
  const projectCertificates = certificates.filter((row) => row.projectId === report.projectId);
  const currentCertificateIds = new Set(currentCertifiedCertificates(projectCertificates).map((row) => String(row.id || row.certificateId)));
  const sourceRows = [...records.filter((row) => row.projectId === report.projectId).map((row) => { const amountCents = row.kind === "payment" ? Math.round(Number(row.snapshot?.amount) * 100) : Math.round(Number(row.snapshot?.finance?.total) * 100); return [row.kind, row.number || row.id, row.status || "", day(row.snapshot?.date || row.snapshot?.invoiceDate), format(Number.isSafeInteger(amountCents) ? amountCents : null)]; }), ...projectCertificates.map((row) => ["payment certificate", row.number || row.id, row.status === "certified" && !currentCertificateIds.has(String(row.id || row.certificateId)) ? "certified · superseded" : row.status || "", day(row.valuationDate), format(row.finance?.netAmountPayableCents)]), ...retentionEvents.filter((row) => row.projectId === report.projectId).map((row) => ["retention release", row.reference || row.id, "recorded", day(row.releaseDate || row.date), format(row.amountCents)]), ...registerAdjustments.filter((row) => row.projectId === report.projectId).map((row) => [`register ${row.eventType}`, row.id, row.targetEntryId, day(row.effectiveDate), unavailable])];
  doc.addPage("landscape"); doc.setFontSize(13); doc.setTextColor(...blue); doc.text("Supporting source records", 14, 16);
  autoTable(doc, { startY: 21, head: [["Type", "Reference", "Status", "Date", "Saved amount"]], body: sourceRows, styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" }, headStyles: { fillColor: blue }, margin: { left: 12, right: 12 } });
  if (charts.length) doc.addPage("landscape");
  let y = 20;
  for (const chart of charts) {
    if (y > 175) { doc.addPage("landscape"); y = 18; }
    doc.setFontSize(11); doc.setTextColor(...blue); doc.text(`${chart.title} (${chart.periodLabel})`, 14, y); y += 7;
    const max = Math.max(1, ...chart.rows.flatMap((row) => row.values).filter(Number.isFinite));
    for (const row of chart.rows.slice(0, 6)) {
      doc.setFontSize(7); doc.setTextColor(0, 0, 0); doc.text(String(row.label).slice(0, 42), 14, y + 3);
      row.values.forEach((value, index) => { if (!Number.isFinite(value)) return; const barY = y + index * 5; const width = Math.max(1, Math.min(100, (value / max) * 100)); const color = chart.series[index]?.color; doc.setFillColor(...(color === "#c66a35" ? [198, 106, 53] : color === "#315f8c" ? [49, 95, 140] : [35, 107, 92])); doc.rect(78, barY, width, 3.2, "F"); doc.setFontSize(6); const label = `${chart.series[index]?.label || "Value"}: ${chart.unit === "quantity" ? value.toLocaleString("en-ZA", { maximumFractionDigits: 3 }) : `${symbol} ${Number(value).toLocaleString("en-ZA", { maximumFractionDigits: 2 })}`}`; doc.text(label, 183, barY + 2.7); });
      y += Math.max(6, row.values.length * 5) + 2;
    }
    y += 5;
  }
  for (let page = 1; page <= doc.getNumberOfPages(); page += 1) { doc.setPage(page); doc.setFontSize(7); doc.setTextColor(90, 90, 90); doc.text("Unavailable values are labeled; the report does not infer unsupported financial data.", 14, 203); doc.text(`Page ${page} of ${doc.getNumberOfPages()}`, 283, 203, { align: "right" }); }
  return doc.output("blob");
}
