import * as XLSX from "xlsx";
import { strToU8, unzipSync, zipSync } from "fflate";

export function workbookBytes(workbook, { frozenRows = {}, logoDataUrl = "" } = {}) {
  const raw = XLSX.write(workbook, { bookType: "xlsx", type: "array", cellStyles: true });
  const archive = unzipSync(new Uint8Array(raw));
  const relationshipXml = new TextDecoder().decode(archive["xl/_rels/workbook.xml.rels"]);
  const relationshipIds = [...relationshipXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="worksheets\/(sheet\d+\.xml)"/g)].map((match) => match[2]);
  for (const [index, sheetName] of workbook.SheetNames.entries()) {
    const filename = `xl/worksheets/${relationshipIds[index] || `sheet${index + 1}.xml`}`;
    let xml = new TextDecoder().decode(archive[filename]);
    const frozen = frozenRows[sheetName] || 0;
    if (frozen && /<sheetView workbookViewId="0"\/>/.test(xml)) {
      xml = xml.replace('<sheetView workbookViewId="0"/>', `<sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`);
    }
    if (!xml.includes("<pageSetup")) {
      xml = xml.replace("</worksheet>", '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><pageMargins left="0.3" right="0.3" top="0.55" bottom="0.55" header="0.2" footer="0.25"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>');
    }
    archive[filename] = strToU8(xml);
  }
  if (logoDataUrl && workbook.SheetNames.length) addFirstSheetLogo(archive, relationshipXml, logoDataUrl);
  let configuredWorkbook = new TextDecoder().decode(archive["xl/workbook.xml"]);
  if (/<calcPr[^>]*\/>/.test(configuredWorkbook)) configuredWorkbook = configuredWorkbook.replace(/<calcPr([^>]*)\/>/, '<calcPr$1 fullCalcOnLoad="1" forceFullCalc="1" calcMode="auto"/>');
  else if (!configuredWorkbook.includes("<calcPr")) configuredWorkbook = configuredWorkbook.replace("</workbook>", '<calcPr fullCalcOnLoad="1" forceFullCalc="1" calcMode="auto"/></workbook>');
  archive["xl/workbook.xml"] = strToU8(configuredWorkbook);
  return zipSync(archive, { level: 6 });
}

function addFirstSheetLogo(archive, relationshipXml, dataUrl) {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return;
  const sheetRel = [...relationshipXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="worksheets\/(sheet\d+\.xml)"/g)][0];
  if (!sheetRel) return;
  const sheetNumber = sheetRel[2].match(/sheet(\d+)\.xml/)?.[1] || "1";
  const sheetPath = `xl/worksheets/sheet${sheetNumber}.xml`;
  const relPath = `xl/worksheets/_rels/sheet${sheetNumber}.xml.rels`;
  let sheet = new TextDecoder().decode(archive[sheetPath]);
  if (!sheet.includes("xmlns:r=")) sheet = sheet.replace("<worksheet", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  sheet = sheet.replace("</worksheet>", '<drawing r:id="rIdThapelloLogo"/></worksheet>');
  archive[sheetPath] = strToU8(sheet);
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdThapelloLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/cost-report-logo.xml"/></Relationships>';
  archive[relPath] = strToU8(rels);
  const extension = match[1] === "jpeg" ? "jpg" : "png";
  const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
  archive[`xl/media/thapello-logo.${extension}`] = bytes;
  archive["xl/drawings/cost-report-logo.xml"] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="1371600" cy="914400"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Company logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1371600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>');
  archive["xl/drawings/_rels/cost-report-logo.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/thapello-logo.${extension}"/></Relationships>`);
  let types = new TextDecoder().decode(archive["[Content_Types].xml"]);
  if (!types.includes(`Extension="${extension}"`)) types = types.replace("</Types>", `<Default Extension="${extension}" ContentType="image/${match[1]}"/></Types>`);
  types = types.replace("</Types>", '<Override PartName="/xl/drawings/cost-report-logo.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  archive["[Content_Types].xml"] = strToU8(types);
}

export function setAutoFilter(sheet, range) {
  sheet["!autofilter"] = { ref: range };
}

export function setCurrency(cell, currency = "R") {
  if (cell && typeof cell.v === "number") cell.z = `"${String(currency).replaceAll('"', '""')}" #,##0.00;[Red]("${String(currency).replaceAll('"', '""')}" #,##0.00)`;
}
