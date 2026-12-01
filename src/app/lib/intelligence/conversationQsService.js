import { processQsTask } from "./qsTaskEngine.js";
import { normalizeDocumentContext } from "./conversationDocumentContext.js";
import {
  continueConversationRequest,
  createConversationContext,
  questionItems,
} from "./conversationContinuity.js";
import {
  composeConversationalResponse,
  retrieveConversationalKnowledge,
  understandConversationIntent,
} from "./conversationAssistant.js";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function buildUpdatedConversationContext({
  result,
  continuity,
  text,
  documentContext,
  selectedTaskId,
  intent,
  conversationResponse,
}) {
  const context = continuity.context;
  const history = [
    ...context.history,
    { role: "user", text, evidenceSource: "user-message" },
    {
      role: "assistant",
      text: conversationResponse.message,
      followUp: conversationResponse.followUp || null,
      intentId: conversationResponse.intentId,
      taskId: result?.understood?.taskId || selectedTaskId || context.taskId,
      evidenceSource: conversationResponse.evidenceClass || "conversation",
    },
  ];
  context.history = history.slice(-32);
  context.projectInformation = { ...continuity.accumulatedProject };
  context.latestIntent = intent.intentId || intent.route;
  context.latestAssistantResponse = conversationResponse;
  context.projectConflicts = continuity.conflicts;

  if (conversationResponse.followUpKey) {
    context.askedQuestionKeys = [
      ...new Set([
        ...(context.askedQuestionKeys || []),
        conversationResponse.followUpKey,
      ]),
    ];
  }

  if (result && result.status !== "invalid-input") {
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
    context.workingAssumptions = Array.isArray(result.assumptions)
      ? [...result.assumptions]
      : [];
    context.derivedValues = Array.isArray(result.evidence?.calculations)
      ? [...result.evidence.calculations]
      : [];
    context.latestResult = result;
  }

  context.latestStatus =
    result?.status ||
    (continuity.conflicts.length > 0
      ? "clarification-required"
      : context.latestStatus || "conversational-response");
  context.documentContext = documentContext;
  return context;
}

function intentForTaskResult(result, originalIntent) {
  if (originalIntent.route !== "engine-fallback" || !result?.understood?.taskId) {
    return originalIntent;
  }
  const intentIds = {
    "boq-preparation": "boq-preparation",
    "scope-assessment": "scope-assessment",
    "rate-analysis": "rate-analysis",
    "cost-estimating": "cost-planning-estimating",
    "cost-planning-control": "cost-planning-estimating",
    "tender-analysis": "tender-quotation-evaluation",
    "construction-document-review": "document-project-information-analysis",
    "quantity-measurement": "quantity-measurement",
    "commercial-cost-risk-review": "risk-identification",
  };
  const intentId = intentIds[result.understood.taskId];
  return intentId
    ? {
        ...originalIntent,
        intentId,
        route: "qs-task",
        resolution: "existing-task-engine",
        taskId: result.understood.taskId,
      }
    : originalIntent;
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

  const initialIntent = understandConversationIntent({
    text: text.trim(),
    conversationContext,
  });
  const explicitTaskId = typeof taskId === "string" ? taskId : null;
  const requestedTaskId = explicitTaskId ||
    (initialIntent.route === "qs-task" ? initialIntent.taskId : null) ||
    (initialIntent.route === "follow-up" ? initialIntent.taskId : null);
  const continuity = continueConversationRequest({
    text: text.trim(),
    projectContext,
    existingItems,
    documentContext: normalizedDocumentContext,
    conversationContext,
    requestedTaskId,
    allowFactExtraction:
      ["qs-task", "follow-up"].includes(initialIntent.route) ||
      initialIntent.intentId === "professional-deliverable",
    allowTaskChange:
      explicitTaskId !== null ||
      !["education", "guidance", "clarification", "follow-up"].includes(
        initialIntent.route
      ),
  });
  const selectedTaskId =
    explicitTaskId ||
    (initialIntent.route === "qs-task" ? initialIntent.taskId : null) ||
    (initialIntent.route === "follow-up" ? continuity.taskId : null) ||
    continuity.taskChange ||
    null;
  const shouldRunTaskEngine =
    continuity.newConflicts.length === 0 &&
    (
      Boolean(explicitTaskId) ||
      ["qs-task", "follow-up", "engine-fallback", "clarification"].includes(
        initialIntent.route
      )
    );
  let result = null;
  if (shouldRunTaskEngine) {
    const taskInput = {
      request: continuity.latestRequestText,
      projectInformation: continuity.accumulatedProject,
      projectFactLedger: continuity.context.projectFactLedger,
      ...(typeof projectContext.selectedBoqStructureId === "string" &&
        projectContext.selectedBoqStructureId.trim()
        ? { structureId: projectContext.selectedBoqStructureId.trim() }
        : {}),
      existingItems,
      documents: unsupportedDocumentRequest ? [] : usableDocuments,
      informationRecords,
    };
    result = processQsTask({
      ...(selectedTaskId ? { taskId: selectedTaskId } : {}),
      ...taskInput,
    });
    if (
      !explicitTaskId &&
      initialIntent.route === "qs-task" &&
      result.understood?.resolution === "explicit-task-selection"
    ) {
      const inferredResult = processQsTask(taskInput);
      if (inferredResult.understood?.taskId === selectedTaskId) {
        result = inferredResult;
      }
    }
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
  }

  const intent = intentForTaskResult(result, initialIntent);
  const retrieval = intent.intentId === "research-source-questions"
    ? retrieveConversationalKnowledge(text.trim())
    : null;
  const shouldAskAboutConflict =
    continuity.newConflicts.length > 0 ||
    continuity.conflictResolutionAttempts.length > 0 ||
    (shouldRunTaskEngine && continuity.conflicts.length > 0);
  const conflictToClarify =
    continuity.conflictResolutionAttempts[0] ||
    continuity.newConflicts[0] ||
    continuity.conflicts[0];
  const conflictValues = conflictToClarify?.values || [];
  const conflictChoices = conflictValues
    .map(({ value }) => `“${String(value)}”`)
    .join(" or ");
  const conflictFollowUp = conflictToClarify
    ? conflictChoices
      ? `Which value should I use for ${conflictToClarify.field}: ${conflictChoices}? Please identify the field and one value clearly.`
      : `Please provide one clear value for ${conflictToClarify.field}.`
    : null;
  const taskBlockedByConflict = Boolean(result?.blockedByProjectConflicts);
  const createBaseConversationResponse = () => composeConversationalResponse({
        text: text.trim(),
        intent,
        result,
        conversationContext: {
          ...continuity.context,
          projectInformation: continuity.accumulatedProject,
        },
        retrieval,
      });
  const baseConversationResponse = createBaseConversationResponse();
  const conversationResponse = shouldAskAboutConflict
    ? {
        ...baseConversationResponse,
        message: taskBlockedByConflict
          ? "I assessed the request, but the QS operation remains blocked until the conflicting project information is clarified. Neither disputed value was used as an established fact."
          : result
            ? `${baseConversationResponse.message} An unresolved project conflict remains; this task used only undisputed information.`
            : "The project information contains unresolved conflicting values. Neither value has been selected.",
        followUp: conflictFollowUp || baseConversationResponse.followUp,
        evidenceClass: "conflicting-user-provided-information",
      }
    : baseConversationResponse;

  return {
    ...(result || {}),
    status: result?.status || "conversational-response",
    taskResult: result,
    documentContext: normalizedDocumentContext,
    intent,
    conversationResponse,
    conversationContext: buildUpdatedConversationContext({
      result,
      continuity,
      text: text.trim(),
      documentContext: normalizedDocumentContext,
      selectedTaskId,
      intent,
      conversationResponse,
    }),
  };
}
