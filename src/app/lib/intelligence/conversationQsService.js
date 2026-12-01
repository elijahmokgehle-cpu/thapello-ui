import { processQsTask } from "./qsTaskEngine.js";
import { normalizeDocumentContext } from "./conversationDocumentContext.js";
import {
  continueConversationRequest,
  createConversationContext,
  questionItems,
} from "./conversationContinuity.js";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function buildUpdatedConversationContext({
  result,
  continuity,
  text,
  documentContext,
  selectedTaskId,
}) {
  const context = continuity.context;
  context.history = [
    ...context.history,
    { role: "user", text, evidenceSource: "user-message" },
    {
      role: "assistant",
      status: result.status,
      taskId: result.understood?.taskId || selectedTaskId || context.taskId,
      summary: result.understood?.label || null,
      evidenceSource: "engine-result",
    },
  ];
  context.projectInformation = { ...continuity.accumulatedProject };

  if (result.status !== "invalid-input") {
    context.taskId =
      result.understood?.taskId ||
      selectedTaskId ||
      context.taskId ||
      null;
    context.taskLabel =
      result.understood?.label ||
      context.taskLabel ||
      null;
    context.originalRequest =
      context.originalRequest || continuity.requestText || text;
    context.outstandingQuestions = questionItems(result).map((question) =>
      isObject(question)
        ? {
            fieldId: question.fieldId || question.field || null,
            field: question.field || null,
            question: question.question || question.label || question.reason || null,
            why: question.why || null,
          }
        : { fieldId: null, question: String(question) }
    );
  }

  context.latestStatus = result.status;
  context.latestResult = result;
  context.documentContext = documentContext;
  return context;
}

export function submitConversationRequest({
  text,
  taskId,
  conversationContext,
  projectContext = {},
  existingItems = [],
  documents = [],
  informationRecords = [],
  documentContext,
} = {}) {
  if (typeof text !== "string" || text.trim().length === 0) {
    return {
      status: "invalid-input",
      requested: { text: "" },
      understood: {
        taskId: null,
        label: null,
        resolution: "unresolved",
      },
      capability: {
        coverage: "unavailable",
        operations: [],
        limitations: ["A conversation request is required."],
      },
      workPerformed: [],
      results: {},
      evidence: {
        userProvided: [],
        extractedDocuments: [],
        scopeActivities: [],
        calculations: [],
        referenceRates: [],
      },
      assumptions: [],
      limitations: ["The request was not processed because it was empty."],
      missingInformation: [],
      risks: [],
      nextActions: ["Describe the quantity surveying task you want to perform."],
      availableTasks: [],
    };
  }

  if (!isObject(projectContext)) {
    throw new TypeError("projectContext must be an object.");
  }
  if (!Array.isArray(existingItems)) {
    throw new TypeError("existingItems must be an array.");
  }
  if (!Array.isArray(documents)) {
    throw new TypeError("documents must be an array.");
  }
  if (!Array.isArray(informationRecords)) {
    throw new TypeError("informationRecords must be an array.");
  }

  const normalizedDocumentContext = normalizeDocumentContext(
    documentContext || { documents, status: documents.length > 0 ? "available" : "not-supplied" }
  );
  const usableDocuments =
    ["available", "partially-extracted"].includes(normalizedDocumentContext.status)
      ? normalizedDocumentContext.documents.filter((document) =>
          document?.extractionStatus?.startsWith("processed") &&
          Array.isArray(document.extractedContent) &&
          document.extractedContent.length > 0
        )
      : [];
  const documentAnalysisRequest =
    /\b(documents?|files?|specification|drawing|drawings|scope gaps?|exclusions?|conflicting dimensions?|standards?)\b/i.test(text);
  const unsupportedDocumentRequest =
    /\b(tender|bid comparison|tenders)\b/i.test(text.trim());

  const continuity = continueConversationRequest({
    text: text.trim(),
    projectContext,
    existingItems,
    documentContext: normalizedDocumentContext,
    conversationContext,
  });
  let selectedTaskId =
    typeof taskId === "string"
      ? taskId
      : continuity.taskChange
        ? continuity.taskChange
        : continuity.taskId;
  if (!selectedTaskId && typeof taskId !== "string") {
    selectedTaskId = continuity.taskId;
  }

  const result = processQsTask({
    ...(selectedTaskId ? { taskId: selectedTaskId } : {}),
    request: continuity.requestText,
    projectInformation: continuity.accumulatedProject,
    existingItems,
    documents: unsupportedDocumentRequest ? [] : usableDocuments,
    informationRecords,
  });
  if (
    documentAnalysisRequest &&
    ["not-supplied", "processing", "failed", "rejected-or-failed", "no-usable-evidence"].includes(normalizedDocumentContext.status)
  ) {
    const statusLabel = {
      "not-supplied": "No project documents have been supplied.",
      processing: "Project documents are still processing.",
      failed: "Project document processing failed.",
      "rejected-or-failed": "Project documents were rejected or failed extraction.",
      "no-usable-evidence": "No usable extracted document evidence is available.",
    }[normalizedDocumentContext.status];
    result.limitations = [
      ...(result.limitations || []),
      `${statusLabel} The response does not claim that documents were reviewed.`,
    ];
    result.nextActions = [
      ...(result.nextActions || []),
      "Upload and successfully extract PDF or DOCX documents before requesting document review.",
    ];
  }
  return {
    ...result,
    documentContext: normalizedDocumentContext,
    conversationContext: buildUpdatedConversationContext({
      result,
      continuity,
      text: text.trim(),
      documentContext: normalizedDocumentContext,
      selectedTaskId,
    }),
  };
}
