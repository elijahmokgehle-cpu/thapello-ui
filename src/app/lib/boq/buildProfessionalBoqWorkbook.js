import * as XLSX from "xlsx";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { buildBoqExportData } from "./buildBoqExportData.js";
import { summarizeBoqFinancials } from "./summarizeBoqFinancials.js";
import { calculateBoqTotals } from "./calculateBoqTotals.js";

function xmlEscape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function currencyFormat(currency) {
  const safe = String(currency || "R").replaceAll('"', '""');
  return `"${safe}" #,##0.00;[Red]("${safe}" #,##0.00)`;
}

function professionalStyles(currency) {
  const format = xmlEscape(currencyFormat(currency));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="${format}"/><numFmt numFmtId="165" formatCode="#,##0.###;[Red](#,##0.###)"/></numFmts>
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF243247"/><name val="Aptos"/><family val="2"/></font>
    <font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF243247"/><name val="Aptos"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos"/><family val="2"/></font>
  </fonts>
  <fills count="9">
    <fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF18324F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF5"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2F5D86"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCE8F3"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2F0E7"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFEFC2"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFCE4D6"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF4CCCC"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFD3DCE5"/></left><right style="thin"><color rgb="FFD3DCE5"/></right><top style="thin"><color rgb="FFD3DCE5"/></top><bottom style="thin"><color rgb="FFD3DCE5"/></bottom><diagonal/></border>
    <border><left/><right/><top style="medium"><color rgb="FF18324F"/></top><bottom style="thin"><color rgb="FF18324F"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="15">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="0" fontId="2" fillId="6" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="8" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  <dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleMedium4"/>
</styleSheet>`;
}

function styleWorksheetXml(xml, styleByCell, sectionRows, headerRow, summaryRows, presentation) {
  const styled = xml.replace(/<c r="([A-Z]+\d+)"([^>]*)>/g, (tag, cell, attrs) => {
    const row = Number(cell.match(/\d+/)?.[0]);
    const column = cell.match(/[A-Z]+/)?.[0];
    let style = styleByCell[cell];
    if (style === undefined) {
      if (row === 1) style = 1;
      else if (row >= 2 && row <= 4 && column.match(presentation === "external" ? /^(A|C|E)$/ : /^(A|D|G)$/)) style = 2;
      else if (row >= 2 && row <= 4) style = 3;
      else if (row === headerRow) style = 4;
      else if (sectionRows.has(row)) style = 5;
      else if (summaryRows.has(row)) style = column === (presentation === "external" ? "F" : "I") ? 14 : 13;
      else style = 6;
    }
    return `<c r="${cell}"${attrs} s="${style}">`;
  });
  const withView = styled.replace(
    /<sheetView workbookViewId="0"\/>/,
    '<sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView>'
  );
  const withPageProperties = withView.replace(
    /<worksheet([^>]*)>/,
    '<worksheet$1><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
  );
  const pageLayout = '<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  return withPageProperties.includes("<ignoredErrors")
    ? withPageProperties.replace("<ignoredErrors", `${pageLayout}<ignoredErrors`)
    : withPageProperties.replace("</worksheet>", `${pageLayout}</worksheet>`);
}

function addPrintTitles(workbookXml) {
  if (workbookXml.includes("_xlnm.Print_Titles")) return workbookXml;
  const printNames = '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\'BOQ\'!$1:$5</definedName></definedNames>';
  return workbookXml.includes("<calcPr")
    ? workbookXml.replace("<calcPr", `${printNames}<calcPr`)
    : workbookXml.replace("</workbook>", `${printNames}</workbook>`);
}

export function buildProfessionalBoqWorkbook(snapshot = {}, { presentation = "internal" } = {}) {
  if (!["internal", "external"].includes(presentation)) {
    throw new TypeError("Choose an internal or external BOQ workbook presentation.");
  }
  const items = Array.isArray(snapshot.items) ? snapshot.items : [];
  const project = snapshot.projectSnapshot || {};
  const currency = project.currency || "R";
  const exportData = buildBoqExportData(items, currency, snapshot.sections || []);
  const version = snapshot.version || {};
  const financial = summarizeBoqFinancials(items);
  const projectVersion = `${version.exportLabel || (version.status === "issued" ? `Issued version ${version.number}` : `Draft version ${version.number || ""} — not issued`)}${snapshot.exportScopeLabel ? ` · ${snapshot.exportScopeLabel}` : ""}`;
  const metadata = presentation === "external" ? [
    ["Project", project.projectName || "Unnamed project", "Location", project.location || "Not supplied", "Area", project.area ? `${project.area} m²` : "Not supplied"],
    ["Project type", project.projectType || "Not supplied", "Category", project.buildingCategory || "Not supplied", "Currency", currency],
    ["Construction method", project.constructionMethod || "Not supplied", "Quality", project.qualityLevel || "Not supplied", "BOQ version", projectVersion],
  ] : [
    ["Project", project.projectName || "Unnamed project", "", "Location", project.location || "Not supplied", "", "Area", project.area ? `${project.area} m²` : "Not supplied", ""],
    ["Project type", project.projectType || "Not supplied", "", "Category", project.buildingCategory || "Not supplied", "", "Currency", currency, ""],
    ["Construction method", project.constructionMethod || "Not supplied", "", "Quality", project.qualityLevel || "Not supplied", "", "BOQ version", projectVersion, ""],
  ];
  const headers = presentation === "external"
    ? ["No.", "Item description", "Quantity", "Unit", "Final unit rate", "Line amount"]
    : ["No.", "Section", "Item description", "Quantity", "Unit", "Notes / assumptions", "Pricing status", "Rate", "Amount"];
  const rows = [
    ["BILL OF QUANTITIES"],
    ...metadata,
    headers,
  ];
  const projectTitleMerges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
  if (presentation === "internal") {
    for (let row = 1; row <= 3; row += 1) {
      for (const start of [1, 4, 7]) projectTitleMerges.push({ s: { r: row, c: start }, e: { r: row, c: start + (start === 7 ? 1 : 1) } });
    }
  }
  const sectionRows = new Set();
  const statusStyleByRow = new Map();
  let priorSection = null;
  const calculatedItems = calculateBoqTotals(items).items;
  const spreadsheetRows = presentation === "external"
    ? exportData.spreadsheetRows.map((line, index) => {
        const item = calculatedItems[index];
        return [line[0], line[2], line[3], line[4],
          item.pricingStatus === "complete" && Number.isFinite(item.rate) ? item.rate : "Not confirmed",
          item.pricingStatus === "complete" && Number.isFinite(item.total) ? item.total : "Not confirmed"];
      })
    : exportData.spreadsheetRows;
  spreadsheetRows.forEach((line) => {
    const section = presentation === "external" ? null : (line[1] || "Unassigned");
    if (section && section !== priorSection) {
      rows.push(["", section]);
      sectionRows.add(rows.length);
      priorSection = section;
    }
    rows.push(line);
    const rowNumber = rows.length;
    if (presentation === "internal") statusStyleByRow.set(rowNumber, line[6] === "complete" ? 9
      : line[6] === "provisional" ? 10
        : line[6] === "invalid" ? 12
          : 11);
  });
  rows.push([]);
  const summaryRows = new Set();
  rows.push(presentation === "external" ? ["Financial summary"] : ["", "", "Financial summary"]);
  const financialLines = presentation === "internal"
    ? [
        ["Total material cost", financial.materialCost],
        ["Total labour cost", financial.labourCost],
        ["Total other cost", financial.otherCost],
        ["Total margin", financial.margin],
        ["Total manual-rate amount (before margin)", financial.manualRateAmount],
        ["Total excluding VAT", financial.excludingVat],
        [`Total VAT (${financial.vatRatePercent}%)`, financial.vatConfigured ? { amount: financial.vatAmount, status: financial.excludingVat.status } : null],
        ["Total including VAT", financial.includingVat],
      ]
    : [
        ["Total excluding VAT", financial.excludingVat],
        [`Total VAT (${financial.vatRatePercent}%)`, financial.vatConfigured ? { amount: financial.vatAmount, status: financial.excludingVat.status } : null],
        ["Total including VAT", financial.includingVat],
      ];
  financialLines.forEach(([label, result]) => {
    const provisional = result?.status === "partial" ? " (partial / provisional)" : result?.status === "provisional" ? " (provisional)" : "";
    const value = result && Number.isFinite(result.amount)
      ? result.amount
      : label === "Total including VAT" && !financial.vatConfigured
        ? "Not calculated — VAT not configured"
        : "Not available";
    const row = presentation === "external"
      ? [label + provisional, value]
      : ["", "", label + provisional, "", "", "", "", "", value];
    rows.push(row);
    summaryRows.add(rows.length);
  });
  if (presentation === "internal") {
    const legacySummaryValue = exportData.summaryAmount ?? exportData.summaryValue;
    rows.push(["", "", exportData.summaryLabel, "", "", "", "", "", legacySummaryValue]);
    summaryRows.add(rows.length);
  }
  const outstanding = exportData.outstandingItems || [];
  if (presentation === "internal" && outstanding.length) {
    rows.push([]);
    rows.push(["Outstanding items"]);
    rows.push(["Row", "Item", "Status"]);
    outstanding.forEach((entry) => rows.push([entry.index + 1, entry.name, entry.classification]));
  }
  if (presentation === "internal" && Array.isArray(snapshot.projectInformationConflicts) && snapshot.projectInformationConflicts.length > 0) {
    rows.push([]);
    rows.push(["Unresolved project information conflicts"]);
    rows.push(["Field", "Disputed values and source references"]);
    snapshot.projectInformationConflicts.forEach((conflict) => rows.push([
      conflict.field,
      (conflict.values || []).map(({ value, sourceReference }) =>
        `${value}${sourceReference ? ` (${sourceReference})` : ""}`
      ).join(" / "),
    ]));
  }
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet["!cols"] = presentation === "external" ? [
    { wch: 6 }, { wch: 52 }, { wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 20 },
  ] : [
    { wch: 6 }, { wch: 25 }, { wch: 52 }, { wch: 14 }, { wch: 12 },
    { wch: 48 }, { wch: 21 }, { wch: 18 }, { wch: 20 },
  ];
  worksheet["!rows"] = rows.map((_, index) => index === 0
    ? { hpt: 32 }
    : index === 4
      ? { hpt: 34 }
      : { hpt: 30 });
  worksheet["!merges"] = projectTitleMerges;
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "BOQ");
  const raw = XLSX.write(workbook, { bookType: "xlsx", type: "array", cellStyles: true });
  const archive = unzipSync(new Uint8Array(raw));
  archive["xl/styles.xml"] = strToU8(professionalStyles(currency));
  const styleByCell = {};
  for (let row = 6; row <= 5 + spreadsheetRows.length + sectionRows.size; row += 1) {
    styleByCell[`${presentation === "external" ? "C" : "D"}${row}`] = 7;
    styleByCell[`${presentation === "external" ? "E" : "H"}${row}`] = 8;
    styleByCell[`${presentation === "external" ? "F" : "I"}${row}`] = 8;
  }
  statusStyleByRow.forEach((style, row) => { styleByCell[`G${row}`] = style; });
  summaryRows.forEach((row) => {
    styleByCell[`${presentation === "external" ? "A" : "C"}${row}`] = 13;
    styleByCell[`${presentation === "external" ? "B" : "I"}${row}`] = 14;
  });
  archive["xl/worksheets/sheet1.xml"] = strToU8(styleWorksheetXml(
    strFromU8(archive["xl/worksheets/sheet1.xml"]),
    styleByCell,
    sectionRows,
    5,
    summaryRows,
    presentation
  ));
  archive["xl/workbook.xml"] = strToU8(addPrintTitles(strFromU8(archive["xl/workbook.xml"])));
  return zipSync(archive, { level: 6 });
}
