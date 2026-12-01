import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, zipSync } from "fflate";
import {
  DOCUMENT_INGESTION_LIMITS,
  extractProjectDocument,
} from "./documentIngestion.js";
import {
  assessProjectInformation,
  documentExtractionToInformationRecords,
} from "./informationIntelligence.js";

function createFile(name, bytes, type = "") {
  const contents =
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return new File([contents], name, { type });
}

function createPdfPages(contents) {
  const pageReferences = contents.map((_, index) => `${4 + index * 2} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageReferences.join(" ")}] /Count ${contents.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  contents.forEach((content, index) => {
    const pageReference = 4 + index * 2;
    const contentReference = pageReference + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentReference} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`
    );
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

function createPdfWithContent(content) {
  return createPdfPages([content]);
}

function createEncryptedPdf() {
  const pdf = new TextDecoder().decode(createPdf("Synthetic encrypted test document"));
  return new TextEncoder().encode(
    pdf.replace(
      /trailer\n<< \/Size (\d+) \/Root 1 0 R >>/,
      "6 0 obj\n<< /Filter /Standard /V 1 /R 2 /O (owner) /U (user) /P -4 >>\nendobj\ntrailer\n<< /Size 7 /Root 1 0 R /Encrypt 6 0 R >>"
    )
  );
}

function createPdf(text) {
  const escapedText = text.replace(/[()\\]/g, "\\$&");
  return createPdfWithContent(
    `BT /F1 14 Tf 50 750 Td (${escapedText}) Tj ET`
  );
}

function createDocx(body = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Hypothetical Design Notes</w:t></w:r></w:p><w:p><w:r><w:t>No project dimensions are provided.</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Status</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>External works</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Unconfirmed</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:sectPr/>') {
  return zipSync(
    {
      "[Content_Types].xml": new TextEncoder().encode(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      ),
      "word/document.xml": new TextEncoder().encode(
        `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
      ),
      "docProps/core.xml": new TextEncoder().encode(
        '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Hypothetical residential example</dc:title><dc:creator>Test fixture</dc:creator></cp:coreProperties>'
      ),
    },
    { level: 6 }
  );
}

test("extracts real PDF text and retains page and paragraph references", async () => {
  const result = await extractProjectDocument(
    createFile("hypothetical-plan.pdf", createPdf("Hypothetical design note"), "application/pdf")
  );

  assert.equal(result.extractionStatus, "processed-with-warnings");
  assert.equal(result.fileFormat, "pdf");
  assert.equal(result.metadata.pageCount, 1);
  assert.ok(result.extractedContent.some(({ text }) => /Hypothetical design note/.test(text)));
  assert.deepEqual(result.extractedContent[0].location.page, 1);
  assert.match(result.extractedContent[0].sourceReference, /page=1/);
  assert.ok(result.warnings.some(({ code }) => code === "pdf-layout-limited"));
});

test("records blank or image-only PDF pages as unreadable without fabricating text", async () => {
  const result = await extractProjectDocument(
    createFile("blank.pdf", createPdf(""))
  );

  assert.equal(result.extractionStatus, "processed-with-warnings");
  assert.deepEqual(result.extractedContent, []);
  assert.equal(result.unsupportedContent[0].location.page, 1);
  assert.match(result.unsupportedContent[0].reason, /OCR is not supported/i);
});

test("extracts multi-page PDF text with distinct page-specific references", async () => {
  const result = await extractProjectDocument(
    createFile(
      "hypothetical-multi-page-scope.pdf",
      createPdfPages([
        "BT /F1 14 Tf 50 750 Td (Synthetic page one scope) Tj ET",
        "BT /F1 14 Tf 50 750 Td (Synthetic page two BOQ quantities) Tj ET",
      ])
    )
  );
  const pageOne = result.extractedContent.find(({ text }) => /page one/.test(text));
  const pageTwo = result.extractedContent.find(({ text }) => /page two/.test(text));

  assert.equal(result.metadata.pageCount, 2);
  assert.equal(pageOne.location.page, 1);
  assert.equal(pageTwo.location.page, 2);
  assert.match(pageOne.sourceReference, /page=1/);
  assert.match(pageTwo.sourceReference, /page=2/);
});

test("reports irregular PDF columns as text instead of asserting an unsupported table layout", async () => {
  const result = await extractProjectDocument(
    createFile(
      "hypothetical-irregular-table.pdf",
      createPdfWithContent(
        "BT /F1 12 Tf 50 700 Td (Item) Tj 150 0 Td (Status) Tj ET BT /F1 12 Tf 50 680 Td (External works) Tj 230 0 Td (Unconfirmed) Tj ET"
      )
    )
  );

  assert.equal(
    result.extractedContent.some(({ kind }) => kind === "table-row"),
    false
  );
  assert.ok(result.extractedContent.some(({ text }) => /Unconfirmed/.test(text)));
  assert.ok(result.warnings.some(({ code }) => code === "pdf-layout-limited"));
});

test("returns a clear extraction failure for an encrypted PDF that cannot be opened", async () => {
  const result = await extractProjectDocument(
    createFile("hypothetical-encrypted.pdf", createEncryptedPdf())
  );

  assert.equal(result.extractionStatus, "rejected");
  assert.equal(result.error.code, "encrypted-pdf-unsupported");
  assert.match(result.error.message, /unencrypted copy/i);
});

test("groups repeated aligned PDF text columns as a traceable basic table", async () => {
  const result = await extractProjectDocument(
    createFile(
      "hypothetical-table.pdf",
      createPdfWithContent(
        "BT /F1 12 Tf 50 700 Td (Item) Tj 150 0 Td (Status) Tj ET BT /F1 12 Tf 50 680 Td (External works) Tj 150 0 Td (Unconfirmed) Tj ET"
      )
    )
  );
  const rows = result.extractedContent.filter(
    ({ kind }) => kind === "table-row"
  );

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].cells, ["Item", "Status"]);
  assert.deepEqual(rows[1].cells, ["External works", "Unconfirmed"]);
  assert.equal(rows[1].location.table, rows[0].location.table);
  assert.equal(rows[1].location.row, 2);
  assert.equal(rows[1].layoutDetection, "spatial-heuristic");
});

test("extracts DOCX headings, paragraphs, tables, metadata, and paragraph/table locations", async () => {
  const result = await extractProjectDocument(
    createFile("hypothetical-notes.docx", createDocx())
  );

  assert.equal(result.fileFormat, "docx");
  assert.ok(["processed", "processed-with-warnings"].includes(result.extractionStatus));
  assert.equal(result.metadata.title, "Hypothetical residential example");
  assert.equal(result.metadata.creator, "Test fixture");
  assert.ok(
    result.extractedContent.some(
      ({ kind, text }) => kind === "heading" && /Hypothetical Design Notes/.test(text)
    )
  );
  assert.ok(
    result.extractedContent.some(
      ({ kind, location }) => kind === "paragraph" && location.paragraph === 2
    )
  );
  const tableRow = result.extractedContent.find(
    ({ kind, text }) => kind === "table-row" && /External works/.test(text)
  );
  assert.ok(tableRow);
  assert.equal(tableRow.location.table, 1);
  assert.equal(tableRow.location.row, 2);
  assert.ok(Number.isInteger(tableRow.location.documentOrder));
  assert.deepEqual(tableRow.cells, ["External works", "Unconfirmed"]);
});

test("records an empty DOCX as having no readable body instead of inventing content", async () => {
  const result = await extractProjectDocument(
    createFile("hypothetical-empty.docx", createDocx("<w:sectPr/>"))
  );

  assert.equal(result.extractedContent.length, 0);
  assert.equal(result.extractionStatus, "processed-with-warnings");
  assert.ok(result.warnings.some(({ code }) => code === "docx-no-text"));
});

test("reports malformed DOCX XML as a failed extraction with the parser error retained", async () => {
  const malformed = createDocx(
    "<w:p><w:r><w:t>Unclosed synthetic test content</w:p>"
  );
  const result = await extractProjectDocument(
    createFile("hypothetical-malformed.docx", malformed)
  );

  assert.equal(result.extractionStatus, "failed");
  assert.equal(result.error.code, "extraction-failed");
  assert.ok(result.error.message.length > 0);
});

test("reports DOCX headers and footers as unsupported instead of implying complete text extraction", async () => {
  const packageFiles = unzipSync(createDocx());
  packageFiles["word/header1.xml"] = new TextEncoder().encode(
    "<w:hdr xmlns:w=\"urn:test\"><w:p/></w:hdr>"
  );
  packageFiles["word/footer1.xml"] = new TextEncoder().encode(
    "<w:ftr xmlns:w=\"urn:test\"><w:p/></w:ftr>"
  );
  const result = await extractProjectDocument(
    createFile("hypothetical-header-footer.docx", zipSync(packageFiles))
  );

  assert.ok(result.unsupportedContent.some(
    ({ kind }) => kind === "word-headers-footers-or-notes"
  ));
});

test("rejects XLSX document intake before reading workbook contents", async () => {
  let readAttempted = false;
  const result = await extractProjectDocument(
    {
      name: "hypothetical-schedule.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: 1024,
      arrayBuffer() {
        readAttempted = true;
        throw new Error("Workbook bytes must not be read.");
      },
    }
  );

  assert.equal(result.extractionStatus, "rejected");
  assert.equal(result.error.code, "xlsx-intake-disabled");
  assert.equal(readAttempted, false);
});

test("rejects empty, unsupported, unsafe, oversized, mismatched, and corrupt documents explicitly", async () => {
  const empty = await extractProjectDocument(createFile("empty.pdf", new Uint8Array()));
  const unsupported = await extractProjectDocument(createFile("drawing.dwg", new Uint8Array([1])));
  const unsafe = await extractProjectDocument(createFile("../unsafe.pdf", createPdf("x")));
  const mismatch = await extractProjectDocument(createFile("not-a-pdf.pdf", new Uint8Array([1, 2, 3])));
  const corruptPdf = await extractProjectDocument(
    createFile("corrupt.pdf", new TextEncoder().encode("%PDF-1.4 not a valid document"))
  );
  const oversized = await extractProjectDocument(
    createFile(
      "large.pdf",
      new Uint8Array(DOCUMENT_INGESTION_LIMITS.maxFileBytes + 1)
    )
  );

  assert.equal(empty.error.code, "empty-file");
  assert.equal(unsupported.error.code, "unsupported-format");
  assert.equal(unsafe.error.code, "unsafe-filename");
  assert.equal(mismatch.error.code, "file-type-mismatch");
  assert.equal(corruptPdf.extractionStatus, "failed");
  assert.ok(corruptPdf.error.message.length > 0);
  assert.equal(oversized.error.code, "file-too-large");
});

test("uses detected file contents over browser MIME metadata and records a mismatch warning", async () => {
  const result = await extractProjectDocument(
    createFile("hypothetical.pdf", createPdf("Local-only test"), "text/plain")
  );

  assert.equal(result.fileFormat, "pdf");
  assert.ok(result.warnings.some(({ code }) => code === "mime-type-mismatch"));
  assert.ok(result.extractedContent.some(({ text }) => /Local-only test/.test(text)));
});

test("rejects corrupt, wrong-format, and macro-enabled DOCX packages", async () => {
  const corrupt = await extractProjectDocument(
    createFile("broken.docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]))
  );
  const wrongFormat = await extractProjectDocument(
    createFile("wrong.docx", createPdf("Synthetic content"))
  );
  const macroFiles = unzipSync(createDocx());
  macroFiles["word/vbaProject.bin"] = new Uint8Array([1, 2, 3]);
  const macro = await extractProjectDocument(
    createFile("macro.docx", zipSync(macroFiles))
  );

  assert.equal(corrupt.extractionStatus, "failed");
  assert.equal(wrongFormat.error.code, "file-type-mismatch");
  assert.equal(macro.error.code, "macro-content-unsupported");
});

test("rejects highly compressed OOXML packages before document parsing", async () => {
  const compressed = zipSync({
    "[Content_Types].xml": new TextEncoder().encode("<Types/>"),
    "word/document.xml": new TextEncoder().encode(
      `<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>${"x".repeat(
        2 * 1024 * 1024
      )}</w:t></w:r></w:p></w:body></w:document>`
    ),
  });
  const result = await extractProjectDocument(
    createFile("complex.docx", compressed)
  );

  assert.equal(result.extractionStatus, "failed");
  assert.match(result.error.message, /compression ratio/i);
});

test("passes explicitly mapped extracted information into Information Intelligence with original references", async () => {
  const document = await extractProjectDocument(
    createFile("hypothetical-design-notes.docx", createDocx())
  );
  const mappedBlock = document.extractedContent.find(
    ({ text }) => /No project dimensions/.test(text)
  );
  const records = documentExtractionToInformationRecords(document, {
    projectId: "hypothetical-residential",
    relatedTasks: ["boq-preparation"],
    fieldMappings: { [mappedBlock.id]: "architecturalDrawings" },
  });
  const assessment = assessProjectInformation({
    taskId: "boq-preparation",
    projectId: "hypothetical-residential",
    projectInformation: { scopeDescription: "Hypothetical three-bedroom residence." },
    informationRecords: records,
    documents: [document],
    relevanceSignals: ["building-project"],
  });
  const extractedEvidence = assessment.evidenceRegister.find(
    ({ documentId }) => documentId === document.documentId
  );
  const documentAssessment = assessment.documents[0];
  const architecturalRequirement = assessment.requirements.find(
    ({ field }) => field === "architecturalDrawings"
  );

  assert.equal(records.length, 1);
  assert.equal(extractedEvidence.verificationStatus, "not-verified");
  assert.equal(extractedEvidence.evidenceClass, "document-retrieved");
  assert.equal(extractedEvidence.sourceReference, mappedBlock.sourceReference);
  assert.equal(extractedEvidence.pageOrSection, JSON.stringify(mappedBlock.location));
  assert.equal(architecturalRequirement.status, "supplied");
  assert.equal(architecturalRequirement.verificationStatus, "not-verified");
  assert.equal(documentAssessment.extractionStatus, document.extractionStatus);
  assert.equal(documentAssessment.reviewStatus, "not-reviewed");
  assert.equal(documentAssessment.verificationStatus, "not-verified");
  assert.equal(documentAssessment.mappedInformationCount, 1);
  assert.equal(documentAssessment.relevantToTask, true);
});

test("user-confirming an extracted block does not verify its originating document", async () => {
  const document = await extractProjectDocument(
    createFile("hypothetical-design-notes.docx", createDocx())
  );
  const block = document.extractedContent.find(
    ({ text }) => /No project dimensions/.test(text)
  );
  const informationRecords = documentExtractionToInformationRecords(document, {
    projectId: "hypothetical-residential",
    relatedTasks: ["boq-preparation"],
    fieldMappings: { [block.id]: "architecturalDrawings" },
    confirmedBlockIds: [block.id],
  });
  const assessment = assessProjectInformation({
    taskId: "boq-preparation",
    projectId: "hypothetical-residential",
    projectInformation: { scopeDescription: "Hypothetical residence." },
    informationRecords,
    documents: [document],
    relevanceSignals: ["building-project"],
  });
  const evidence = assessment.evidenceRegister.find(
    ({ id }) => id === informationRecords[0].id
  );

  assert.equal(evidence.userConfirmationStatus, "confirmed-by-user");
  assert.equal(evidence.recordVerificationStatus, "not-verified");
  assert.equal(evidence.sourceReference, block.sourceReference);
  assert.ok(assessment.userConfirmedInformation.some(
    ({ id }) => id === evidence.id
  ));
  assert.equal(assessment.confirmedInformation.some(
    ({ id }) => id === evidence.id
  ), false);
});

test("keeps document data session-only and reports content-free upload boundaries", async () => {
  const secretText = "CONFIDENTIAL hypothetical document content";
  const result = await extractProjectDocument(
    createFile("confidential.pdf", createPdf(secretText))
  );

  assert.ok(result.extractedContent.some(({ text }) => text.includes(secretText)));
  assert.equal(Object.hasOwn(result, "rawBytes"), false);
  assert.equal(Object.hasOwn(result, "fileBuffer"), false);
  assert.ok(result.limitations.some((limitation) => /not persisted/i.test(limitation)));
  assert.ok(result.limitations.some((limitation) => /not automatically reviewed/i.test(limitation)));
});
