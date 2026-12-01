export function createEmptyDocumentContext(sessionKey = 0) {
  return {
    sessionKey,
    status: "not-supplied",
    documents: [],
  };
}

export function normalizeDocumentContext(context = {}) {
  if (!context || typeof context !== "object") {
    return createEmptyDocumentContext();
  }

  const documents = Array.isArray(context.documents)
    ? context.documents
    : [];
  if (context.status === "processing") {
    return { sessionKey: context.sessionKey ?? 0, status: "processing", documents };
  }
  if (context.status === "failed") {
    return { sessionKey: context.sessionKey ?? 0, status: "failed", documents };
  }
  if (documents.length === 0) {
    return { sessionKey: context.sessionKey ?? 0, status: "not-supplied", documents: [] };
  }

  const usable = documents.filter((document) =>
    document?.extractionStatus?.startsWith("processed") &&
    Array.isArray(document.extractedContent) &&
    document.extractedContent.length > 0
  );
  const rejected = documents.filter((document) =>
    ["rejected", "failed"].includes(document?.extractionStatus)
  );

  if (usable.length === 0) {
    return {
      sessionKey: context.sessionKey ?? 0,
      status: rejected.length > 0 ? "rejected-or-failed" : "no-usable-evidence",
      documents,
    };
  }

  const partiallyExtracted = documents.some((document) =>
    ["processed-with-warnings", "rejected", "failed"].includes(document?.extractionStatus) ||
    (Array.isArray(document?.unsupportedContent) && document.unsupportedContent.length > 0) ||
    (Array.isArray(document?.limitations) && document.limitations.length > 0)
  );

  return {
    sessionKey: context.sessionKey ?? 0,
    status: partiallyExtracted ? "partially-extracted" : "available",
    documents,
  };
}
