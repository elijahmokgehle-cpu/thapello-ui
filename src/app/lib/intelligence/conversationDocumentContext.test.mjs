import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmptyDocumentContext,
  normalizeDocumentContext,
} from "./conversationDocumentContext.js";

test("document context distinguishes empty, available, partial, failed and rejected states", () => {
  assert.equal(createEmptyDocumentContext(4).status, "not-supplied");

  assert.equal(normalizeDocumentContext({
    status: "processing",
    documents: [],
  }).status, "processing");

  const processed = normalizeDocumentContext({
    sessionKey: 3,
    status: "available",
    documents: [{
      documentId: "pdf-1",
      extractionStatus: "processed",
      extractedContent: [{ text: "Scope text" }],
    }],
  });
  assert.equal(processed.status, "available");
  assert.equal(processed.sessionKey, 3);

  assert.equal(normalizeDocumentContext({
    status: "available",
    documents: [{
      documentId: "pdf-2",
      extractionStatus: "processed-with-warnings",
      extractedContent: [{ text: "Partial text" }],
      unsupportedContent: [{ reason: "OCR not supported" }],
    }],
  }).status, "partially-extracted");

  assert.equal(normalizeDocumentContext({
    status: "failed",
    documents: [{
      documentId: "pdf-3",
      extractionStatus: "failed",
      extractedContent: [],
    }],
  }).status, "failed");

  assert.equal(normalizeDocumentContext({
    status: "rejected",
    documents: [{
      documentId: "xlsx-1",
      extractionStatus: "rejected",
      extractedContent: [],
    }],
  }).status, "rejected-or-failed");
});
