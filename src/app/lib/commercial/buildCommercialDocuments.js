import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { strToU8, unzipSync, zipSync } from "fflate";
import { commercialLayout } from "./commercialModel.js";

const PROFILE_LABELS = [
  ["registrationNumber", "Registration"], ["physicalAddress", "Address"],
  ["postalAddress", "Postal address"], ["telephone", "Telephone"],
  ["email", "Email"], ["vatNumber", "VAT registration"], ["bankName", "Bank"],
  ["bankAccountName", "Account name"], ["bankAccountNumber", "Account number"],
  ["bankBranchCode", "Branch code"], ["bankReference", "Payment reference"],
];

function getDocumentMeta(snapshot) {
  if (snapshot.documentType === "variation") return [["Variation order", snapshot.number], ["Status", snapshot.status || "Status not recorded"], ["Date", snapshot.createdAt?.slice?.(0, 10)], ["Project", snapshot.project?.projectName], ["Project reference", snapshot.project?.projectReference], ["Source BOQ item", snapshot.sourceItemId || "Not linked"], ["Reason", snapshot.reason || "Not recorded"]];
  if (snapshot.documentType === "report") return [["Report", snapshot.reportNumber], ["Report period", snapshot.reportPeriod || "All available records"], ["Prepared", snapshot.preparedAt], ["Records", String(snapshot.lines?.length || 0)]];
  if (snapshot.documentType === "quotation") return [
    ["Quotation", snapshot.quotationNumber], ["Date", snapshot.details?.date],
    ["Valid until", snapshot.details?.validUntil], ["Project", snapshot.project?.projectName],
    ["Project reference", snapshot.project?.projectReference], ["Client", snapshot.client?.name],
    ["Client contact", snapshot.client?.contact], ["Client email", snapshot.client?.email],
    ["Client telephone", snapshot.client?.telephone], ["Client address", snapshot.client?.address],
  ];
  return [
    ["Invoice", snapshot.invoiceNumber], ["Invoice date", snapshot.invoiceDate],
    ["Due date", snapshot.dueDate], ["Quotation reference", snapshot.quotationNumber],
    ["Project", snapshot.project?.projectName], ["Client", snapshot.client?.name],
    ["Client contact", snapshot.client?.contact], ["Client email", snapshot.client?.email],
    ["Client telephone", snapshot.client?.telephone], ["Client address", snapshot.client?.address],
  ];
}

function addCompanyLogo(archive, dataUrl) {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!match) return;
  const extension = match[1] === "jpeg" ? "jpg" : "png";
  const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
  archive[`xl/media/company-logo.${extension}`] = bytes;
  let sheet = new TextDecoder().decode(archive["xl/worksheets/sheet1.xml"]);
  if (!sheet.includes("xmlns:r=")) sheet = sheet.replace("<worksheet", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  sheet = sheet.replace("</worksheet>", '<drawing r:id="rId1"/></worksheet>');
  archive["xl/worksheets/sheet1.xml"] = strToU8(sheet);
  archive["xl/worksheets/_rels/sheet1.xml.rels"] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>'
  );
  archive["xl/drawings/drawing1.xml"] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="1371600" cy="914400"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Company logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1371600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>'
  );
  archive["xl/drawings/_rels/drawing1.xml.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/company-logo.${extension}"/></Relationships>`
  );
  let types = new TextDecoder().decode(archive["[Content_Types].xml"]);
  if (!types.includes(`Extension="${extension}"`)) types = types.replace("</Types>", `<Default Extension="${extension}" ContentType="image/${match[1]}"/></Types>`);
  types = types.replace("</Types>", '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  archive["[Content_Types].xml"] = strToU8(types);
}

function styleWorkbookArchive(archive, layout, titleRow, headingRow) {
  let styles = new TextDecoder().decode(archive["xl/styles.xml"]);
  let sheet = new TextDecoder().decode(archive["xl/worksheets/sheet1.xml"]);
  const layouts = [
    [24, 50, 79], [34, 91, 125], [196, 91, 27], [88, 96, 85], [24, 117, 102],
  ];
  const selected = Math.max(0, layouts.findIndex((color) => color.join(",") === layout.accent.join(",")));
  const fontEntries = Array.from({ length: 5 }, (_, index) => `<font><b/><sz val="16"/><color rgb="FF${layouts[index].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}"/><name val="${["Arial", "Aptos", "Calibri", "Georgia", "Arial"][index]}"/></font>`).join("");
  const fillEntries = layouts.map((color) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`).join("");
  const headerFont = `<font><b/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>`;
  const xfs = layouts.map((_, index) => `<xf numFmtId="0" fontId="${index + 1}" fillId="${index + 2}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`)
    .concat(layouts.map((_, index) => `<xf numFmtId="0" fontId="6" fillId="${index + 2}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`)).join("");
  styles = styles.replace(/<fonts count="(\d+)">/, (_, count) => `<fonts count="${Number(count) + 6}">`)
    .replace("</fonts>", `${fontEntries}${headerFont}</fonts>`)
    .replace(/<fills count="(\d+)">/, (_, count) => `<fills count="${Number(count) + 5}">`)
    .replace("</fills>", `${fillEntries}</fills>`)
    .replace(/<cellXfs count="(\d+)">/, (_, count) => `<cellXfs count="${Number(count) + 10}">`)
    .replace("</cellXfs>", `${xfs}</cellXfs>`);
  const titleStyle = 1 + selected;
  const headingStyle = 6 + selected;
  sheet = sheet.replace(/<c r="A1"/, `<c r="A1" s="${titleStyle}"`);
  sheet = sheet.replace(new RegExp(`<row r="${titleRow}"([^>]*)>`), `<row r="${titleRow}"$1 ht="30" customHeight="1">`);
  sheet = sheet.replace(new RegExp(`<row r="${headingRow}"([^>]*)>`), (match) => match.replace(">", ` ht="22" customHeight="1">`));
  sheet = sheet.replace(new RegExp(`<row r="${headingRow}"[^>]*>(.*?)</row>`), (row) => row.replace(/<c r="([A-Z]+\d+)"/g, `<c s="${headingStyle}" r="$1"`));
  archive["xl/styles.xml"] = strToU8(styles);
  archive["xl/worksheets/sheet1.xml"] = strToU8(sheet);
}

export function buildCommercialWorkbook(snapshot = {}) {
  if (!["quotation", "invoice", "report"].includes(snapshot.documentType)) throw new TypeError("Unsupported commercial document.");
  const layout = commercialLayout(snapshot.layoutId);
  const isReport = snapshot.documentType === "report";
  const rows = [
    [snapshot.company?.companyName || "Company"],
    ...PROFILE_LABELS.filter(([key]) => snapshot.company?.[key]).map(([key, label]) => [label, snapshot.company[key]]),
    [],
    [isReport ? "COMMERCIAL REPORT" : snapshot.documentType === "quotation" ? "CONSTRUCTION QUOTATION" : "INVOICE"],
    ...getDocumentMeta(snapshot).filter(([, value]) => value).map(([label, value]) => [label, value]),
    ...(snapshot.details?.introduction ? [["Scope", snapshot.details.introduction]] : []),
    [],
    ["No.", isReport ? "Commercial record" : "Description", "Quantity", "Unit", "Unit rate", "Amount"],
  ];
  const firstLineRow = rows.length + 1;
  const titleRow = rows.findIndex((row) => String(row[0]).includes("CONSTRUCTION QUOTATION") || String(row[0]).includes("COMMERCIAL REPORT") || String(row[0]) === "INVOICE") + 1;
  const headingRow = firstLineRow - 1;
  (snapshot.lines || []).forEach((line, index) => rows.push([
    index + 1,
    `${line.description}${line.variationNumber ? ` (${line.variationNumber})` : ""}`,
    line.quantity,
    line.unit,
    line.unitRate,
    null,
  ]));
  const lastLineRow = rows.length;
  let subtotalRow = 0; let vatRow = 0; let totalRow = 0;
  if (!isReport) {
    subtotalRow = rows.length + 1;
    rows.push(["", "Subtotal", "", "", "", null]);
    vatRow = rows.length + 1;
    rows.push(["", `VAT (${snapshot.finance?.vatRatePercent || 0}%)`, "", "", "", null]);
    totalRow = rows.length + 1;
    rows.push(["", "Total payable", "", "", "", null]);
  }
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  snapshot.lines.forEach((line, index) => {
    const row = firstLineRow + index;
    worksheet[`F${row}`] = { t: "n", f: `IFERROR(VALUE(C${row})*VALUE(E${row}),0)`, v: line.lineAmount };
  });
  const amountRefs = snapshot.lines.map((_, index) => `F${firstLineRow + index}`).join(",") || "0";
  if (!isReport) {
    worksheet[`F${subtotalRow}`] = { t: "n", f: `SUM(${amountRefs})`, v: snapshot.finance?.subtotal || 0 };
    worksheet[`F${vatRow}`] = { t: "n", f: `F${subtotalRow}*${snapshot.finance?.vatRatePercent || 0}/100`, v: snapshot.finance?.vatAmount || 0 };
    worksheet[`F${totalRow}`] = { t: "n", f: `F${subtotalRow}+F${vatRow}`, v: snapshot.finance?.total || 0 };
  }
  worksheet["!cols"] = [{ wch: 7 }, { wch: 55 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 20 }];
  const workbook = XLSX.utils.book_new();
  worksheet["!rows"] = [{ hpt: layout.mode === "blueprint" ? 30 : 24 }];
  XLSX.utils.book_append_sheet(workbook, worksheet, isReport ? "Commercial report" : snapshot.documentType === "quotation" ? "Quotation" : "Invoice");
  const raw = XLSX.write(workbook, { bookType: "xlsx", type: "array", cellStyles: true });
  const archive = unzipSync(new Uint8Array(raw));
  let workbookXml = new TextDecoder().decode(archive["xl/workbook.xml"]);
  if (/<calcPr[^>]*\/>/.test(workbookXml)) workbookXml = workbookXml.replace(/<calcPr([^>]*)\/>/, '<calcPr$1 fullCalcOnLoad="1" forceFullCalc="1" calcMode="auto"/>');
  else if (!workbookXml.includes("<calcPr")) workbookXml = workbookXml.replace("</workbook>", '<calcPr fullCalcOnLoad="1" forceFullCalc="1" calcMode="auto"/></workbook>');
  archive["xl/workbook.xml"] = strToU8(workbookXml);
  styleWorkbookArchive(archive, layout, titleRow, headingRow);
  addCompanyLogo(archive, snapshot.company?.logoDataUrl);
  return zipSync(archive);
}

export function buildCommercialPdf(snapshot = {}) {
  if (!["quotation", "variation", "invoice", "report"].includes(snapshot.documentType)) throw new TypeError("Unsupported commercial document.");
  const doc = new jsPDF("portrait");
  const layout = commercialLayout(snapshot.layoutId);
  const isReport = snapshot.documentType === "report";
  const company = snapshot.company || {};
  const [red, green, blue] = layout.accent;
  if (layout.mode === "blueprint") {
    doc.setFillColor(24, 50, 79); doc.rect(0, 0, 210, 37, "F");
    doc.setTextColor(255, 255, 255);
  } else if (layout.mode === "industrial") {
    doc.setFillColor(red, green, blue); doc.rect(0, 0, 210, 9, "F");
  } else if (layout.mode === "ledger") {
    doc.setDrawColor(red, green, blue); doc.setLineWidth(0.7); doc.rect(9, 9, 192, 279);
  } else if (layout.mode === "minimal") {
    doc.setDrawColor(red, green, blue); doc.setLineWidth(1.3); doc.line(14, 35, 196, 35);
  } else {
    doc.setFillColor(red, green, blue); doc.rect(14, 35, 182, 1.2, "F");
  }
  let textX = 14;
  if (company.logoDataUrl) {
    try {
      const format = company.logoDataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(company.logoDataUrl, format, 14, 12, 30, 22);
      textX = 50;
    } catch { /* A bad stored image must not prevent a client document export. */ }
  }
  doc.setFontSize(17);
  doc.text(company.companyName || "Company", textX, layout.mode === "blueprint" ? 18 : 20);
  if (layout.mode === "blueprint") doc.setTextColor(0, 0, 0);
  doc.setFontSize(9);
  let companyY = 27;
  for (const [key, label] of PROFILE_LABELS) {
    if (!company[key]) continue;
    const value = doc.splitTextToSize(`${label}: ${company[key]}`, 90);
    doc.text(value, textX, companyY);
    companyY += value.length * 4 + 1;
  }
  const title = isReport ? "COMMERCIAL REPORT" : snapshot.documentType === "quotation" ? "CONSTRUCTION QUOTATION" : snapshot.documentType === "variation" ? "VARIATION ORDER" : "INVOICE";
  doc.setFontSize(15);
  doc.text(title, 14, Math.max(44, companyY + 7));
  let y = Math.max(51, companyY + 13);
  doc.setFontSize(9);
  for (const [label, value] of getDocumentMeta(snapshot)) {
    if (!value) continue;
    const lines = doc.splitTextToSize(`${label}: ${value}`, 180);
    doc.text(lines, 14, y);
    y += lines.length * 4 + 1;
  }
  if (snapshot.details?.introduction) {
    const lines = doc.splitTextToSize(snapshot.details.introduction, 180);
    doc.text(lines, 14, y + 2);
    y += lines.length * 4 + 4;
  }
  autoTable(doc, {
    startY: y + 2,
    head: [["No.", "Description", "Qty", "Unit", "Rate", "Amount"]],
    body: snapshot.lines.map((line, index) => [
      index + 1,
      `${line.description}${line.variationNumber ? ` (${line.variationNumber})` : ""}`,
      line.quantity,
      line.unit,
      `${snapshot.project?.currency || "R"}${Number(line.unitRate).toFixed(2)}`,
      `${snapshot.project?.currency || "R"}${Number(line.lineAmount).toFixed(2)}`,
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: layout.mode === "ledger" ? [244, 242, 235] : layout.accent, textColor: layout.mode === "ledger" ? [45, 50, 45] : [255, 255, 255] },
    columnStyles: { 1: { cellWidth: 75 } },
  });
  let totalsY = (doc.lastAutoTable?.finalY || y) + 9;
  for (const [label, value] of (isReport || snapshot.documentType === "variation") ? [] : [
    ["Subtotal", snapshot.finance?.subtotal || 0],
    [`VAT (${snapshot.finance?.vatRatePercent || 0}%)`, snapshot.finance?.vatAmount || 0],
    [isReport ? "Total recorded" : "Total payable", snapshot.finance?.total || 0],
  ]) {
    if (totalsY > 275) { doc.addPage(); totalsY = 20; }
    doc.text(label, 125, totalsY);
    doc.text(`${snapshot.project?.currency || "R"}${Number(value).toFixed(2)}`, 195, totalsY, { align: "right" });
    totalsY += 6;
  }
  if (snapshot.documentType === "variation") {
    if (totalsY > 260) { doc.addPage(); totalsY = 20; }
    doc.setFontSize(10); doc.text("Variation value (excl. VAT; no VAT assessment is recorded on this variation)", 14, totalsY);
    doc.text(`${snapshot.project?.currency || "R"}${Number(snapshot.finance?.subtotal || 0).toFixed(2)}`, 195, totalsY, { align: "right" });
    totalsY += 10; doc.setDrawColor(90, 90, 90); doc.line(14, totalsY + 12, 80, totalsY + 12); doc.line(108, totalsY + 12, 176, totalsY + 12); doc.line(202, totalsY + 12, 270, totalsY + 12); doc.setFontSize(8); doc.text("Prepared by / date", 14, totalsY + 17); doc.text("Reviewed by / date", 108, totalsY + 17); doc.text("Approved by / date", 202, totalsY + 17);
  }
  const notes = snapshot.details || {};
  for (const [label, value] of [["Exclusions", notes.exclusions], ["Assumptions", notes.assumptions], ["Terms", snapshot.paymentTerms || notes.terms], ["Notes", notes.notes]]) {
    if (!value) continue;
    if (totalsY > 260) { doc.addPage(); totalsY = 20; }
    doc.setFont(undefined, "bold");
    doc.text(label, 14, totalsY);
    doc.setFont(undefined, "normal");
    const lines = doc.splitTextToSize(String(value), 180);
    doc.text(lines, 14, totalsY + 5);
    totalsY += lines.length * 4 + 10;
  }
  return doc.output("blob");
}
