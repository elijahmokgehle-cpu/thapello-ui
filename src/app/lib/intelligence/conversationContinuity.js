function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneProjectInformation(value) {
  return isObject(value) ? { ...value } : {};
}

export function createConversationContext() {
  return {
    originalRequest: null,
    taskId: null,
    taskLabel: null,
    projectInformation: {},
    history: [],
    outstandingQuestions: [],
    establishedAnswers: {},
    answerHistory: [],
    latestStatus: null,
    latestResult: null,
  };
}

export function questionItems(result) {
  const questions = Array.isArray(result?.informationAssessment?.questions)
    ? result.informationAssessment.questions
    : [];
  if (questions.length > 0) return questions;
  return (result?.missingInformation || []).map((item) =>
    typeof item === "object"
      ? {
          fieldId: item.field,
          field: item.field,
          question: item.label || item.reason || item.field,
        }
      : { fieldId: null, question: String(item) }
  );
}

function extractArea(text) {
  const match = text.match(
    /(?:floor\s*area|area)?\s*(\d+(?:[.,]\d+)?)\s*(?:square\s*(?:metres?|meters?)|m²|m2|sqm)\b/i
  ) ||
    text.match(/(?:floor\s*area|area)\s*(?:is|of|:|=)?\s*(\d+(?:[.,]\d+)?)/i);
  return match ? match[1].replace(",", ".") : null;
}

function extractLocation(text) {
  const correction = text.match(/(?:location|in)\s+(?:is\s+)?([^,.;]+)|^([^,.;]+)(?:,|$)/i);
  const first = correction?.[1]?.trim() || correction?.[2]?.trim();
  return first || null;
}

function extractProjectType(text) {
  const types = ["Residential", "Commercial", "Industrial", "Infrastructure", "Renovation"];
  return types.find((type) => new RegExp(`\\b${type}\\b`, "i").test(text)) || null;
}

function extractConstructionMethod(text) {
  const methods = [
    "Brick and mortar",
    "Reinforced concrete frame",
    "Steel structure",
    "Modular",
  ];
  return methods.find((method) =>
    new RegExp(method.replace(/\s+/g, "\\s+"), "i").test(text)
  ) || null;
}

function fieldAliases(fieldId) {
  const value = String(fieldId || "").toLowerCase();
  if (value.includes("location") || value.includes("site")) return "location";
  if (value.includes("area") || value.includes("floor")) return "area";
  if (value.includes("projecttype")) return "projectType";
  if (value.includes("constructionmethod")) return "constructionMethod";
  if (value.includes("buildingcategory")) return "buildingCategory";
  if (value.includes("scope")) return "scopeDescription";
  if (value.includes("currency")) return "currency";
  return null;
}

export function associateClarificationAnswer(text, outstandingQuestions) {
  const answers = {};
  const ambiguous = [];
  const questions = Array.isArray(outstandingQuestions)
    ? outstandingQuestions
    : [];

  for (const question of questions) {
    const fieldId = question.fieldId || question.field || null;
    const field = fieldAliases(fieldId);
    let value = null;
    if (field === "area") value = extractArea(text);
    if (field === "location") value = extractLocation(text);
    if (field === "projectType") value = extractProjectType(text);
    if (field === "constructionMethod") value = extractConstructionMethod(text);

    if (value !== null) {
      answers[field] = value;
    } else if (field === "scopeDescription" && text.trim().length > 0) {
      ambiguous.push({
        fieldId,
        question: question.question,
        reason: "Scope text may need confirmation and was not assumed.",
      });
    }
  }

  return { answers, ambiguous };
}

export function currentTaskChange(text, context) {
  if (!context?.taskId) return null;
  const patterns = [
    ["tender-analysis", /\b(analyse|analyze|assess|review)\b.*\b(tender|quotation)\b|\btender analysis\b/i],
    ["construction-document-review", /\b(review|analyse|analyze)\b.*\b(documents?|drawings?|specification)\b/i],
    ["scope-assessment", /\b(assess|review)\b.*\bscope\b/i],
    ["boq-preparation", /\b(prepare|create|build)\b.*\bboq\b|\bbill of quantities\b/i],
    ["cost-estimating", /\b(cost estimate|estimate (?:the )?cost|prepare an estimate)\b/i],
    ["rate-analysis", /\b(rate analysis|market rate|benchmark)\b/i],
  ];
  const matched = patterns
    .filter(([, pattern]) => pattern.test(text))
    .map(([taskId]) => taskId);
  if (matched.length === 1 && matched[0] !== context.taskId) {
    return matched[0];
  }
  return null;
}

export function continueConversationRequest({
  text,
  projectContext = {},
  existingItems = [],
  documentContext,
  conversationContext,
} = {}) {
  const context = isObject(conversationContext)
    ? {
        ...createConversationContext(),
        ...conversationContext,
        projectInformation: cloneProjectInformation(conversationContext.projectInformation),
        history: Array.isArray(conversationContext.history)
          ? [...conversationContext.history]
          : [],
        outstandingQuestions: Array.isArray(conversationContext.outstandingQuestions)
          ? [...conversationContext.outstandingQuestions]
          : [],
        establishedAnswers: isObject(conversationContext.establishedAnswers)
          ? { ...conversationContext.establishedAnswers }
          : {},
        answerHistory: Array.isArray(conversationContext.answerHistory)
          ? [...conversationContext.answerHistory]
          : [],
      }
    : createConversationContext();

  const taskChange = currentTaskChange(text, context);
  if (taskChange) {
    context.originalRequest = text.trim();
    context.taskId = null;
    context.taskLabel = null;
    context.projectInformation = cloneProjectInformation(projectContext);
    context.outstandingQuestions = [];
    context.establishedAnswers = {};
  }

  const accumulatedProject = {
    ...cloneProjectInformation(projectContext),
    ...context.projectInformation,
  };

  const association = context.taskId
    ? associateClarificationAnswer(text, context.outstandingQuestions)
    : { answers: {}, ambiguous: [] };

  const correction = /\b(?:correction|correct(?:ed)?|not)\b/i.test(text);
  for (const [field, value] of Object.entries(association.answers)) {
    const previous = context.establishedAnswers[field];
    if (correction && previous !== undefined) {
      context.answerHistory.push({
        field,
        value,
        previousValue: previous,
        source: "user-correction",
        message: text,
      });
    } else {
      context.answerHistory.push({
        field,
        value,
        previousValue: previous,
        source: "user-answer",
        message: text,
      });
    }
    context.establishedAnswers[field] = value;
    accumulatedProject[field] = value;
  }

  const taskId = context.taskId;
  const requestText = taskChange
    ? text.trim()
    : context.originalRequest || text.trim();

  return {
    context,
    taskId,
    requestText,
    accumulatedProject,
    association,
    taskChange,
  };
}
