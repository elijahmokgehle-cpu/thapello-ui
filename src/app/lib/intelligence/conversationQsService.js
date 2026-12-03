import { processQsTask } from "./qsTaskEngine.js";
import { RATE_BUILD_UP_CATEGORIES } from "./calculateRateBuildUp.js";
import { updateRateAnalysisDraft } from "./rateAnalysisConversation.js";
import { serializeBoqItems } from "../boq/boqItemContract.js";
import { normalizeDocumentContext } from "./conversationDocumentContext.js";
import { searchQsKnowledge } from "../knowledge/qsKnowledgeLibrary.js";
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

function normalizeMatchText(value) {
  return typeof value === "string"
    ? value.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ")
    : "";
}

function combinedInternalResearchQuery(text) {
  const internalCue = /\b(?:explain|what is|what are|how (?:do|does|is|are)|difference between|methodology|how should)\b/i;
  const externalCue = /\b(?:research|search (?:the )?(?:web|internet)|find|current prices?|latest prices?|supplier prices?|published sources?)\b/i;
  for (const match of text.matchAll(/\b(?:and|also|then)\b/gi)) {
    const left = text.slice(0, match.index).trim();
    const right = text.slice(match.index + match[0].length).trim();
    if (internalCue.test(left) && externalCue.test(right)) return left;
    if (externalCue.test(left) && internalCue.test(right)) return right;
  }
  return null;
}

function knowledgeContextEntryIds(text, conversationContext) {
  const hasContextCue = /^\s*(?:what about|and\b|also\b|tell me more|how does that apply|how would that apply)\b/i.test(text);
  const ids = conversationContext?.latestAssistantResponse?.knowledgeEntryIds;
  return hasContextCue && Array.isArray(ids) ? ids : [];
}

function matchRateBoqItem(text, items) {
  const request = normalizeMatchText(text);
  const matches = items
    .map((item, index) => ({ item, index, name: normalizeMatchText(item?.name) }))
    .filter(({ name }) => name && request.includes(name));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    const longest = Math.max(...matches.map(({ name }) => name.length));
    const mostSpecific = matches.filter(({ name }) => name.length === longest);
    return mostSpecific.length === 1 ? mostSpecific[0] : null;
  }
  if (items.length === 1 && /\b(?:this|that|selected|active)\s+(?:boq\s+)?item\b/i.test(text)) {
    return { item: items[0], index: 0, name: normalizeMatchText(items[0]?.name) };
  }
  return null;
}

function rateRequestForBoqItem(item, projectContext) {
  return {
    description: item.name || null,
    unit: item.unit || null,
    specification: item.specification || null,
    currency: item.currency || projectContext.currency || null,
    pricingDate: item.pricingDate || projectContext.pricingDate || null,
    location: item.location || projectContext.location || null,
    projectContext: {
      currency: item.currency || projectContext.currency || null,
      pricingDate: item.pricingDate || projectContext.pricingDate || null,
      location: item.location || projectContext.location || null,
    },
  };
}

function rateBuildUpForBoqItem(item, index, projectContext) {
  if (item?.pricingBasis !== "components") return null;
  const unit = typeof item.unit === "string" ? item.unit.trim() : "";
  const currency = item.currency || projectContext.currency;
  if (!unit || typeof currency !== "string" || !currency.trim()) return null;

  const fieldsByCategory = {
    materials: "materialRate",
    labour: "labourRate",
    "other-direct": "otherCost",
  };
  const componentApplicability = Object.fromEntries(
    RATE_BUILD_UP_CATEGORIES.map((category) => {
      const field = fieldsByCategory[category];
      if (!field) return [category, "unresolved"];
      const state = item.componentApplicability?.[field];
      return [category, ["applicable", "not_applicable", "unresolved"].includes(state)
        ? state
        : "unresolved"];
    })
  );
  const components = Object.entries(fieldsByCategory)
    .filter(([category]) => componentApplicability[category] === "applicable")
    .filter(([, field]) => item[field] !== undefined && item[field] !== "")
    .map(([category, field]) => ({
      category,
      description: `${category} input from BOQ item ${item.id || index + 1}`,
      quantity: 1,
      unit,
      rateUnit: unit,
      rate: item[field],
      currency,
      pricingDate: item.pricingDate || projectContext.pricingDate || undefined,
      location: item.location || projectContext.location || undefined,
      appliesToSpecification: item.specification || undefined,
      sourceName: "User-supplied BOQ component input",
      sourceReference: `boq.items[${index}].${field}`,
      sourceType: "user-provided",
    }));

  return {
    outputQuantity: 1,
    outputUnit: unit,
    currency,
    pricingDate: item.pricingDate || projectContext.pricingDate || undefined,
    location: item.location || projectContext.location || undefined,
    specification: item.specification || undefined,
    componentApplicability,
    components,
    ...(item.marginPercent !== undefined ? { marginPercent: item.marginPercent } : {}),
  };
}

function canonicalizeContextValue(value) {
  if (value === null) return ["null"];
  if (value === undefined) return ["undefined"];
  if (typeof value === "number") return ["number", String(value)];
  if (typeof value === "string") return ["string", value];
  if (typeof value === "boolean") return ["boolean", value];
  if (Array.isArray(value)) {
    return ["array", Array.from({ length: value.length }, (_, index) =>
      Object.prototype.hasOwnProperty.call(value, index)
        ? canonicalizeContextValue(value[index])
        : ["array-hole"]
    )];
  }
  if (isObject(value)) {
    return ["object", Object.keys(value).sort().map((key) =>
      [key, canonicalizeContextValue(value[key])]
    )];
  }
  return [typeof value, String(value)];
}

function workflowContextKey(
  projectContext,
  items,
  workflowContextId = null,
  sections = [],
  projectInformation = {},
  conflicts = []
) {
  return JSON.stringify(canonicalizeContextValue({
    workflowContextId,
    project: projectContext,
    projectInformation,
    conflicts,
    boq: serializeBoqItems(items),
    sections,
  }));
}

function buildUpdatedConversationContext({
  result,
  continuity,
  text,
  documentContext,
  selectedTaskId,
  intent,
  conversationResponse,
  workflowKey,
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
  if (!result && ["education", "guidance"].includes(intent.route)) {
    context.latestResult = null;
    context.latestResultWorkflowKey = null;
  } else if (!context.latestResult) {
    context.latestResultWorkflowKey = null;
  } else if (
    context.latestResult &&
    context.latestResultWorkflowKey !== workflowKey
  ) {
    context.latestResult = null;
    context.latestResultWorkflowKey = null;
  }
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
    if (intent.followUpKind !== "result-explanation") context.outstandingQuestions = questionItems(result).map((question) =>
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
    context.latestResultWorkflowKey = workflowKey;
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
    "boq-review": "boq-review",
    "boq-pricing": "boq-pricing",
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
  existingSections = [],
  rateRequest,
  rateBuildUp,
  workflowContextId = null,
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
  if (!Array.isArray(existingSections)) {
    throw new TypeError("existingSections must be an array.");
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
  const isResultExplanation = initialIntent.followUpKind === "result-explanation" || Boolean(
    conversationContext?.latestResult &&
    /^\s*(?:can you explain|explain|break down|show me)\b/i.test(text) &&
    /\b(?:this|that|the previous|my (?:boq|rate|calculation|item)|the (?:calculation|rate|item|result))\b/i.test(text)
  );
  const continuity = continueConversationRequest({
    text: text.trim(),
    projectContext,
    existingItems,
    documentContext: normalizedDocumentContext,
    conversationContext,
    requestedTaskId,
    allowFactExtraction:
      !isResultExplanation && (
        ["qs-task", "follow-up"].includes(initialIntent.route) ||
        initialIntent.intentId === "professional-deliverable"
      ),
    allowTaskChange:
      explicitTaskId !== null ||
      !["education", "guidance", "clarification", "follow-up"].includes(
        initialIntent.route
      ),
    allowClarificationAnswer:
      initialIntent.followUpKind === "clarification-answer",
  });
  const currentWorkflowKey = workflowContextKey(
    projectContext,
    existingItems,
    workflowContextId,
    existingSections,
    continuity.accumulatedProject,
    continuity.conflicts
  );
  const reusableResult = isResultExplanation &&
    conversationContext?.latestResult &&
    conversationContext.latestResultWorkflowKey === currentWorkflowKey &&
    conversationContext.latestResult.understood?.taskId === conversationContext.taskId
      ? conversationContext.latestResult
      : null;
  const selectedTaskId =
    explicitTaskId ||
    (initialIntent.route === "qs-task" ? initialIntent.taskId : null) ||
    (initialIntent.route === "follow-up" ? continuity.taskId : null) ||
    continuity.taskChange ||
    null;
  const shouldRunTaskEngine =
    !isResultExplanation &&
    continuity.newConflicts.length === 0 &&
    (
      Boolean(explicitTaskId) ||
      ["qs-task", "follow-up", "engine-fallback", "clarification"].includes(
        initialIntent.route
      )
    );
  let result = reusableResult;
  let rateAnalysisTarget = null;
  let rateDraftForContext = null;
  if (shouldRunTaskEngine && !reusableResult) {
    const rateRequestText = selectedTaskId === "rate-analysis" &&
      initialIntent.followUpKind === "clarification-answer"
        ? continuity.requestText
        : text;
    const rateProjectContext = {
      ...projectContext,
      ...continuity.accumulatedProject,
    };
    const conversationalRateDraft = selectedTaskId === "rate-analysis" &&
      !rateRequest && !rateBuildUp
        ? updateRateAnalysisDraft({
            text,
            previousDraft: initialIntent.route === "follow-up" &&
              conversationContext?.taskId === "rate-analysis"
                ? conversationContext.rateAnalysisDraft
                : null,
            projectContext: rateProjectContext,
          })
        : null;
    rateDraftForContext = conversationalRateDraft;
    const rateItemMatch = selectedTaskId === "rate-analysis"
      ? matchRateBoqItem(rateRequestText, existingItems)
      : null;
    if (rateItemMatch && typeof rateItemMatch.item.id === "string") {
      rateAnalysisTarget = {
        itemId: rateItemMatch.item.id,
        position: rateItemMatch.index + 1,
        snapshot: {
          id: rateItemMatch.item.id,
          name: rateItemMatch.item.name,
          qty: rateItemMatch.item.qty,
          unit: rateItemMatch.item.unit,
          manualRate: rateItemMatch.item.manualRate,
          pricingBasis: rateItemMatch.item.pricingBasis,
        },
      };
    }
    const selectedItems = selectedTaskId === "boq-review" ||
      selectedTaskId === "boq-pricing" ||
      selectedTaskId === "cost-estimating" ||
      selectedTaskId === "cost-planning-control"
        ? existingItems
        : selectedTaskId === "rate-analysis"
          ? (rateItemMatch ? [rateItemMatch.item] : [])
          : existingItems;
    const selectedRateRequest = rateRequest || (rateItemMatch
      ? rateRequestForBoqItem(rateItemMatch.item, rateProjectContext)
      : conversationalRateDraft?.request || null);
    const selectedRateBuildUp = rateBuildUp || (rateItemMatch
      ? rateBuildUpForBoqItem(rateItemMatch.item, rateItemMatch.index, rateProjectContext)
      : conversationalRateDraft?.buildUp || null);
    const taskInput = {
      request: continuity.latestRequestText,
      projectInformation: continuity.accumulatedProject,
      projectFactLedger: continuity.context.projectFactLedger,
      ...(typeof projectContext.selectedBoqStructureId === "string" &&
        projectContext.selectedBoqStructureId.trim()
        ? { structureId: projectContext.selectedBoqStructureId.trim() }
        : {}),
      existingItems,
      existingSections,
      items: selectedItems,
      sections: existingSections,
      ...(selectedTaskId === "rate-analysis" && selectedRateRequest
        ? { rateRequest: selectedRateRequest }
        : {}),
      ...(selectedTaskId === "rate-analysis" && selectedRateBuildUp
        ? { rateBuildUp: selectedRateBuildUp }
        : {}),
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
  const internalResearchQuery = intent.resolution === "external-research-request"
    ? combinedInternalResearchQuery(text.trim())
    : null;
  const knowledgeQuery = internalResearchQuery ||
    (intent.route === "education" ? text.trim() : null);
  const knowledgeRetrieval = knowledgeQuery
    ? searchQsKnowledge(knowledgeQuery, {
        contextEntryIds: knowledgeContextEntryIds(text.trim(), conversationContext),
      })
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
  const responseWithKnowledgeContext = internalResearchQuery && knowledgeRetrieval?.entries.length
    ? {
        ...baseConversationResponse,
        knowledgeEntryIds: knowledgeRetrieval.entries.map(({ id }) => id),
        knowledgeSource: "curated-local-library",
      }
    : baseConversationResponse;
  const resolvedConversationResponse = isResultExplanation && !reusableResult
    ? {
        message: "I can’t safely reuse that earlier assessment because the selected project or BOQ context has changed, or no matching result is available.",
        followUp: "Please rerun the relevant QS assessment against the currently selected project and BOQ context.",
        evidenceClass: "missing-information",
        intentId: "follow-up",
      }
    : responseWithKnowledgeContext;
  const conversationResponse = shouldAskAboutConflict
    ? {
        ...resolvedConversationResponse,
        message: taskBlockedByConflict
          ? "I assessed the request, but the QS operation remains blocked until the conflicting project information is clarified. Neither disputed value was used as an established fact."
          : result
            ? `${resolvedConversationResponse.message} An unresolved project conflict remains; this task used only undisputed information.`
            : "The project information contains unresolved conflicting values. Neither value has been selected.",
        followUp: conflictFollowUp || baseConversationResponse.followUp,
        evidenceClass: "conflicting-user-provided-information",
      }
    : resolvedConversationResponse;

  const updatedConversationContext = buildUpdatedConversationContext({
    result,
    continuity,
    text: text.trim(),
    documentContext: normalizedDocumentContext,
    selectedTaskId,
    intent,
    conversationResponse,
    workflowKey: currentWorkflowKey,
  });
  if (rateDraftForContext) {
    updatedConversationContext.rateAnalysisDraft = rateDraftForContext;
  }

  return {
    ...(result || {}),
    ...(rateAnalysisTarget ? { rateAnalysisTarget } : {}),
    status: result?.status || "conversational-response",
    taskResult: result,
    documentContext: normalizedDocumentContext,
    intent,
    conversationResponse,
    conversationContext: updatedConversationContext,
    ...(knowledgeRetrieval ? { knowledgeRetrieval } : {}),
    ...(internalResearchQuery && knowledgeRetrieval?.entries.length
      ? { internalKnowledge: knowledgeRetrieval }
      : {}),
  };
}
