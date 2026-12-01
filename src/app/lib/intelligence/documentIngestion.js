"use client";

import * as mammoth from "mammoth/mammoth.browser.js";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { unzipSync } from "fflate";

export const DOCUMENT_INGESTION_LIMITS = Object.freeze({
  maxFileBytes: 15 * 1024 * 1024,
  maxExpandedBytes: 50 * 1024 * 1024,
  maxArchiveEntries: 2000,
  maxEntryBytes: 20 * 1024 * 1024,
  maxCompressionRatio: 200,
  maxPdfPages: 300,
  maxExtractedCharacters: 2 * 1024 * 1024,
  maxExtractedBlocks: 100000,
});

const FORMAT_BY_EXTENSION = Object.freeze({
  ".pdf": "pdf",
  ".docx": "docx",
});

const MIME_TYPES = {
  pdf: ["application/pdf"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
};

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: false });
const extractedCharacterCounts = new WeakMap();

function documentId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  throw new Error("Secure random document identifiers are unavailable.");
}

function makeDocument(file, id = documentId()) {
  return {
    documentId: id,
    originalFilename: file?.name || "",
    fileFormat: null,
    mimeType: file?.type || "",
    fileSize: Number(file?.size) || 0,
    uploadedAt: new Date().toISOString(),
    metadata: {},
    extractionStatus: "pending",
    extractedContent: [],
    warnings: [],
    unsupportedContent: [],
    limitations: [
      "Document contents are processed in this browser session and are not persisted by this feature.",
      "Extracted text is not automatically reviewed, interpreted, or verified.",
    ],
  };
}

function rejectDocument(document, code, message) {
  return {
    ...document,
    extractionStatus: "rejected",
    error: { code, message },
  };
}

function safeFilename(filename) {
  return (
    typeof filename === "string" &&
    filename.length > 0 &&
    filename.length <= 255 &&
    !/[\u0000-\u001f\u007f]/.test(filename) &&
    !/[\\/]/.test(filename) &&
    filename !== "." &&
    filename !== ".."
  );
}

function extensionOf(filename) {
  const index = filename.lastIndexOf(".");
  return index < 0 ? "" : filename.slice(index).toLowerCase();
}

function identifyFileFormat(bytes) {
  const pdfHeader = UTF8_DECODER.decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  if (pdfHeader.includes("%PDF-")) return "pdf";
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    [0x03, 0x05, 0x07].includes(bytes[2]) &&
    [0x04, 0x06, 0x08].includes(bytes[3])
  ) {
    return "zip";
  }
  if (
    bytes.length >= 8 &&
    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
      (value, index) => bytes[index] === value
    )
  ) {
    return "legacy-office";
  }
  return "unknown";
}

function pdfHasEncryptionDictionary(bytes) {
  const trailerOffset = Math.max(0, bytes.byteLength - 65557);
  return /\/Encrypt\b/.test(
    UTF8_DECODER.decode(bytes.subarray(trailerOffset))
  );
}

function inspectZipArchive(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimumOffset = Math.max(0, bytes.byteLength - 65557);
  let endOffset = -1;
  for (let offset = bytes.byteLength - 22; offset >= minimumOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error("OOXML package directory is missing.");

  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const directorySize = view.getUint32(endOffset + 12, true);
  const directoryOffset = view.getUint32(endOffset + 16, true);
  if (
    diskNumber !== 0 ||
    centralDirectoryDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    throw new Error("Multi-disk or ZIP64 OOXML packages are not supported.");
  }
  if (entryCount > DOCUMENT_INGESTION_LIMITS.maxArchiveEntries) {
    throw new Error("OOXML package contains too many entries.");
  }
  if (directoryOffset + directorySize > endOffset) {
    throw new Error("OOXML package directory is invalid.");
  }

  const entries = [];
  let offset = directoryOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("OOXML package contains an invalid directory entry.");
    }
    const flags = view.getUint16(offset + 8, true);
    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedBytes = view.getUint32(offset + 20, true);
    const uncompressedBytes = view.getUint32(offset + 24, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const filenameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const headerLength = 46 + filenameLength + extraLength + commentLength;
    if (offset + headerLength > bytes.length) {
      throw new Error("OOXML package directory entry is truncated.");
    }
    if (flags & 0x0001) {
      throw new Error("Encrypted OOXML package entries are not supported.");
    }
    if (![0, 8].includes(compressionMethod)) {
      throw new Error("OOXML package uses an unsupported compression method.");
    }
    if (
      uncompressedBytes === 0xffffffff ||
      compressedBytes === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      uncompressedBytes > DOCUMENT_INGESTION_LIMITS.maxEntryBytes
    ) {
      throw new Error("OOXML package contains an oversized or ZIP64 entry.");
    }
    expandedBytes += uncompressedBytes;
    if (expandedBytes > DOCUMENT_INGESTION_LIMITS.maxExpandedBytes) {
      throw new Error("OOXML package exceeds the expanded-size limit.");
    }
    if (
      uncompressedBytes > 1024 * 1024 &&
      uncompressedBytes / Math.max(compressedBytes, 1) >
        DOCUMENT_INGESTION_LIMITS.maxCompressionRatio
    ) {
      throw new Error("OOXML package contains an excessive compression ratio.");
    }
    const filename = UTF8_DECODER.decode(
      bytes.subarray(offset + 46, offset + 46 + filenameLength)
    );
    if (
      filename.startsWith("/") ||
      filename.includes("\\") ||
      filename.includes("\u0000") ||
      /^[a-z]:/i.test(filename) ||
      filename.split("/").some((part) => part === ".." || part === ".")
    ) {
      throw new Error("OOXML package contains an unsafe entry path.");
    }
    if (
      localHeaderOffset + 30 > directoryOffset ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error("OOXML package contains an invalid local file header.");
    }
    const localFilenameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    if (
      localHeaderOffset + 30 + localFilenameLength + localExtraLength +
        compressedBytes >
      directoryOffset
    ) {
      throw new Error("OOXML package entry data is outside the data section.");
    }
    entries.push({
      filename,
      compressedBytes,
      uncompressedBytes,
      compressionMethod,
    });
    offset += headerLength;
  }
  if (offset !== directoryOffset + directorySize) {
    throw new Error("OOXML package directory length is inconsistent.");
  }
  return entries;
}

function extractZipEntries(bytes, entries) {
  const expanded = unzipSync(bytes);
  for (const entry of entries) {
    const content = expanded[entry.filename];
    if (!content || content.byteLength !== entry.uncompressedBytes) {
      throw new Error(`OOXML entry "${entry.filename}" could not be read.`);
    }
  }
  return expanded;
}

function parseXmlProperties(xml, fields) {
  const values = {};
  fields.forEach((field) => {
    const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = xml.match(
      new RegExp(`<(?:(?:\\w+):)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:(?:\\w+):)?${escaped}\\s*>`, "i")
    );
    if (match) values[field] = decodeXmlText(match[1]);
  });
  return values;
}

function decodeXmlText(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(Number.parseInt(code, 16))
    )
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number.parseInt(code, 10))
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function decodeHtmlText(value) {
  return decodeXmlText(
    value
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|h[1-6]|td|th|li)>/gi, " ")
      .replace(/<[^>]*>/g, "")
  ).replace(/\s+/g, " ").trim();
}

function contentBlock(document, kind, text, location, extra = {}) {
  return {
    id: `${document.documentId}:block:${document.extractedContent.length + 1}`,
    kind,
    text,
    sourceReference: `document://${encodeURIComponent(document.documentId)}#${new URLSearchParams(location)}`,
    location,
    ...extra,
  };
}

function appendContent(document, block) {
  if (!block.text) return;
  const total = extractedCharacterCounts.get(document) || 0;
  const nextTotal = total + (block.text?.length || 0);
  if (nextTotal > DOCUMENT_INGESTION_LIMITS.maxExtractedCharacters) {
    throw new Error("Extracted text exceeds the configured character limit.");
  }
  if (
    document.extractedContent.length >=
    DOCUMENT_INGESTION_LIMITS.maxExtractedBlocks
  ) {
    throw new Error("Document exceeds the configured extracted-block limit.");
  }
  extractedCharacterCounts.set(document, nextTotal);
  document.extractedContent.push(block);
}

function pdfLinesFromTextItems(items) {
  const groupedLines = new Map();
  items.forEach((item, index) => {
    if (typeof item.str !== "string" || !item.str.trim()) return;
    const x = Number(item.transform?.[4]) || 0;
    const y = Number(item.transform?.[5]) || 0;
    const key = y.toFixed(1);
    if (!groupedLines.has(key)) groupedLines.set(key, []);
    groupedLines.get(key).push({
      text: item.str.trim(),
      x,
      y,
      width: Number(item.width) || 0,
      index,
      fontHeight: Math.abs(Number(item.transform?.[3]) || 0),
    });
  });

  return [...groupedLines.values()]
    .map((lineItems) => {
      lineItems.sort((left, right) => left.x - right.x);
      const cells = [];
      lineItems.forEach((item) => {
        const previous = cells[cells.length - 1];
        const gap = previous
          ? item.x - (previous.x + previous.width)
          : 0;
        const minimumColumnGap = Math.max(18, item.fontHeight * 1.5);
        if (!previous || gap > minimumColumnGap) {
          cells.push({
            text: item.text,
            x: item.x,
            width: item.width,
            firstItem: item.index,
            lastItem: item.index,
          });
        } else {
          previous.text = `${previous.text} ${item.text}`;
          previous.width = item.x + item.width - previous.x;
          previous.lastItem = item.index;
        }
      });
      return {
        cells,
        text: cells.map(({ text }) => text).join(" "),
        y: lineItems[0].y,
        start: Math.min(...lineItems.map(({ index }) => index)),
        end: Math.max(...lineItems.map(({ index }) => index)),
      };
    })
    .sort((left, right) => right.y - left.y);
}

function isAlignedPdfTableRow(candidate, previous) {
  if (!previous || candidate.cells.length < 2) return false;
  if (candidate.cells.length !== previous.cells.length) return false;
  return candidate.cells.every(
    (cell, index) => Math.abs(cell.x - previous.cells[index].x) <= 24
  );
}

async function extractPdf(document, bytes) {
  if (
    typeof window !== "undefined" &&
    !pdfjs.GlobalWorkerOptions.workerSrc
  ) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.mjs",
      import.meta.url
    ).toString();
  }
  const task = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: true,
    disableAutoFetch: true,
  });
  let pdf;
  try {
    pdf = await task.promise;
    if (pdf.numPages > DOCUMENT_INGESTION_LIMITS.maxPdfPages) {
      throw new Error("PDF exceeds the configured page limit.");
    }
    document.metadata = {
      pageCount: pdf.numPages,
      ...(await pdf.getMetadata()).info,
    };
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const lines = pdfLinesFromTextItems(textContent.items);
      if (lines.length === 0) {
        document.unsupportedContent.push({
          kind: "page-without-extractable-text",
          location: { page: pageNumber },
          reason: "Scanned or image-only page; OCR is not supported.",
        });
      }
      const tableRows = new Set();
      let tableNumber = 0;
      let tableRowNumber = 0;
      lines.forEach((line, index) => {
        if (index === 0 || !isAlignedPdfTableRow(line, lines[index - 1])) {
          tableNumber += 1;
          tableRowNumber = 0;
        }
        if (isAlignedPdfTableRow(line, lines[index - 1])) {
          tableRows.add(index - 1);
          tableRows.add(index);
          tableRowNumber += 1;
          line.tableNumber = tableNumber;
          line.tableRowNumber = tableRowNumber + 1;
          lines[index - 1].tableNumber = tableNumber;
          lines[index - 1].tableRowNumber = tableRowNumber;
        }
      });
      lines.forEach((line, lineIndex) => {
        const isTableRow = tableRows.has(lineIndex);
        appendContent(
          document,
          contentBlock(
            document,
            isTableRow ? "table-row" : "paragraph",
            line.text,
            {
              page: pageNumber,
              ...(isTableRow
                ? { table: line.tableNumber, row: line.tableRowNumber }
                : { paragraph: lineIndex + 1 }),
              textItemStart: line.start,
              textItemEnd: line.end,
            },
            isTableRow
              ? { cells: line.cells.map(({ text }) => text), layoutDetection: "spatial-heuristic" }
              : {}
          )
        );
      });
      page.cleanup();
    }
    if (pdf.numPages > 0) {
      document.warnings.push({
        code: "pdf-layout-limited",
        message:
          "PDF text is extracted by page. Repeated aligned text columns may be grouped as tables using a spatial heuristic; other tables and spatial layout may not be reconstructed.",
      });
    }
    if (document.unsupportedContent.length > 0) {
      document.warnings.push({
        code: "pdf-pages-without-text",
        message: "One or more pages contain no extractable text; OCR is not supported.",
      });
    }
  } finally {
    if (pdf) await pdf.destroy();
    else await task.destroy();
  }
}

function parseWordHtml(document, html) {
  const blockPattern =
    /<table\b[^>]*>[\s\S]*?<\/table>|<(h[1-6]|p)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let paragraph = 0;
  let table = 0;
  let documentOrder = 0;
  for (const match of html.matchAll(blockPattern)) {
    documentOrder += 1;
    const blockHtml = match[0];
    if (/^<table\b/i.test(blockHtml)) {
      table += 1;
      let rowNumber = 0;
      const rows = blockHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
      rows.forEach((rowHtml) => {
        rowNumber += 1;
        const cells =
          rowHtml.match(/<(?:td|th)\b[^>]*>[\s\S]*?<\/(?:td|th)>/gi) || [];
        const values = cells.map(decodeHtmlText);
        const text = values.filter(Boolean).join(" | ");
        if (!text) return;
        appendContent(
          document,
          contentBlock(
            document,
            "table-row",
            text,
            { table, row: rowNumber, documentOrder },
            { cells: values }
          )
        );
      });
      continue;
    }
    paragraph += 1;
    const heading = blockHtml.match(/^<(h[1-6])\b/i)?.[1]?.toLowerCase() || null;
    const text = decodeHtmlText(blockHtml);
    if (!text) continue;
    appendContent(
      document,
      contentBlock(
        document,
        heading ? "heading" : "paragraph",
        text,
        { paragraph, documentOrder },
        { headingLevel: heading ? Number(heading.slice(1)) : null }
      )
    );
  }
}

async function extractDocx(document, bytes, entries) {
  const entryNames = new Set(entries.map(({ filename }) => filename));
  if (!entryNames.has("[Content_Types].xml") || !entryNames.has("word/document.xml")) {
    throw new Error("File is not a readable DOCX package.");
  }
  if (entries.some(({ filename }) => /(?:^|\/)vbaProject\.bin$/i.test(filename))) {
    throw new Error("Macro-enabled Word content is not supported.");
  }
  const archive = extractZipEntries(bytes, entries);
  if (archive["word/document.xml"].byteLength === 0) {
    throw new Error("Word document body is empty.");
  }
  const coreXml = archive["docProps/core.xml"]
    ? UTF8_DECODER.decode(archive["docProps/core.xml"])
    : "";
  const appXml = archive["docProps/app.xml"]
    ? UTF8_DECODER.decode(archive["docProps/app.xml"])
    : "";
  document.metadata = {
    ...parseXmlProperties(coreXml, [
      "title",
      "subject",
      "creator",
      "description",
      "keywords",
      "lastModifiedBy",
      "created",
      "modified",
    ]),
    ...parseXmlProperties(appXml, ["Application", "Company"]),
  };
  const result = await mammoth.convertToHtml(
    { arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
    {
      includeDefaultStyleMap: true,
      convertImage: mammoth.images.imgElement(() => Promise.resolve({})),
    }
  );
  parseWordHtml(document, result.value);
  result.messages.forEach((message) => {
    document.warnings.push({
      code: `docx-${message.type}`,
      message: message.message,
    });
  });
  if (entries.some(({ filename }) => /word\/(media|embeddings)\//i.test(filename))) {
    document.unsupportedContent.push({
      kind: "embedded-media-or-object",
      reason:
        "Embedded images, drawings, and objects are not interpreted as project information.",
    });
  }
  if (
    entries.some(({ filename }) =>
      /^word\/(?:header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i.test(filename)
    )
  ) {
    document.unsupportedContent.push({
      kind: "word-headers-footers-or-notes",
      reason:
        "Headers, footers, footnotes, endnotes, and comments are not included in extracted document text.",
    });
  }
  if (document.extractedContent.length === 0) {
    document.warnings.push({
      code: "docx-no-text",
      message: "No readable paragraphs or table cells were extracted.",
    });
  }
}

function setFinalExtractionStatus(document) {
  document.extractionStatus =
    document.warnings.length > 0 || document.unsupportedContent.length > 0
      ? "processed-with-warnings"
      : "processed";
  return document;
}

export async function extractProjectDocument(file) {
  let document = makeDocument(file);
  try {
    if (!file || typeof file.arrayBuffer !== "function") {
      return rejectDocument(document, "invalid-file", "A readable browser file is required.");
    }
    if (!safeFilename(file.name)) {
      return rejectDocument(document, "unsafe-filename", "Filename is empty, unsafe, or too long.");
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      return rejectDocument(document, "empty-file", "Empty files cannot be processed.");
    }
    if (file.size > DOCUMENT_INGESTION_LIMITS.maxFileBytes) {
      return rejectDocument(document, "file-too-large", "File exceeds the configured 15 MB limit.");
    }
    const extension = extensionOf(file.name);
    if (extension === ".xlsx") {
      return rejectDocument(
        document,
        "xlsx-intake-disabled",
        "XLSX document intake is temporarily disabled because the current parser has unresolved security advisories. This file was not read."
      );
    }
    const expectedFormat = FORMAT_BY_EXTENSION[extension];
    if (!expectedFormat) {
      return rejectDocument(
        document,
        "unsupported-format",
        "Supported document formats are PDF and DOCX. Macro-enabled or legacy Office files are not supported."
      );
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength !== file.size || bytes.byteLength === 0) {
      return rejectDocument(document, "unreadable-file", "File contents are empty or unreadable.");
    }
    const detectedFormat = identifyFileFormat(bytes);
    if (detectedFormat === "legacy-office") {
      return rejectDocument(
        document,
        "unsupported-legacy-office",
        "Encrypted or legacy Office files are not supported."
      );
    }
    if (
      (expectedFormat === "pdf" && detectedFormat !== "pdf") ||
      (expectedFormat !== "pdf" && detectedFormat !== "zip")
    ) {
      return rejectDocument(
        document,
        "file-type-mismatch",
        "File contents do not match the supported format indicated by the extension."
      );
    }

    if (expectedFormat === "pdf" && pdfHasEncryptionDictionary(bytes)) {
      return rejectDocument(
        document,
        "encrypted-pdf-unsupported",
        "Encrypted PDFs are not supported. Provide an accessible, unencrypted copy."
      );
    }

    document.fileFormat = expectedFormat;
    if (
      file.type &&
      !MIME_TYPES[expectedFormat].includes(file.type.toLowerCase())
    ) {
      document.warnings.push({
        code: "mime-type-mismatch",
        message:
          "Browser-provided MIME type did not match the extension; format was checked from file contents.",
      });
    }

    if (expectedFormat === "pdf") {
      await extractPdf(document, bytes);
    } else {
      const entries = inspectZipArchive(bytes);
      const entryNames = new Set(entries.map(({ filename }) => filename));
      if (
        entries.some(({ filename }) => /(?:^|\/)vbaProject\.bin$/i.test(filename))
      ) {
        return rejectDocument(
          document,
          "macro-content-unsupported",
          "Documents containing VBA macro content are not supported."
        );
      }
      if (expectedFormat === "docx") {
        if (!entryNames.has("word/document.xml")) {
          return rejectDocument(document, "file-type-mismatch", "The ZIP package is not a DOCX document.");
        }
        await extractDocx(document, bytes, entries);
      }
    }

    if (document.extractedContent.length === 0 && document.warnings.length === 0) {
      document.warnings.push({
        code: "no-extractable-content",
        message: "The document produced no extractable text or cell content.",
      });
    }
    return setFinalExtractionStatus(document);
  } catch (error) {
    return {
      ...document,
      extractionStatus: "failed",
      error: {
        code: "extraction-failed",
        message:
          error instanceof Error
            ? error.message
            : "Document extraction failed for an unknown reason.",
      },
    };
  }
}
