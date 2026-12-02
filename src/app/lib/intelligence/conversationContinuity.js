function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneProjectInformation(value) {
  return isObject(value) ? { ...value } : {};
}

const CORRECTION_MARKER =
  /\b(?:correction|correct(?:ed)?|actually|instead|use|choose|select|resolve|prefer)\b|,\s*not\b|\bnot\b.{0,30}\b(?:but|rather)\b/i;

const FACT_FIELD_CUES = {
  area: /\b(?:floor\s*area|area)\b/i,
  location: /\b(?:project\s+location|location|site|address)\b/i,
  projectType: /\b(?:project\s+type|type\s+of\s+(?:project|building))\b/i,
  constructionMethod: /\b(?:construction\s+method|method\s+of\s+construction)\b/i,
  projectName: /\bproject\s+(?:name|title|identifier)\b/i,
  scopeDescription: /\b(?:project\s+)?scope(?:\s+of\s+work)?\b/i,
};

function sameFactValue(left, right) {
  return String(left).trim().toLowerCase() === String(right).trim().toLowerCase();
}

function uniqueConflictValues(values) {
  const seen = new Set();
  return values.filter((entry) => {
    if (!isObject(entry) || entry.value === undefined || entry.value === null) {
      return false;
    }
    const key = String(entry.value).trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getProjectFactConflictValues(fact) {
  if (!isObject(fact)) return [];
  const values = Array.isArray(fact.conflictingValues)
    ? fact.conflictingValues.map((entry) =>
        isObject(entry) ? { ...entry } : { value: entry }
      )
    : [];
  if (fact.previousValue !== undefined && fact.previousValue !== null) {
    values.push({
      value: fact.previousValue,
      source: fact.previousSource || "prior-project-information",
      sourceReference: fact.previousSourceReference || null,
      message: fact.previousMessage || null,
    });
  }
  if (fact.value !== undefined && fact.value !== null) {
    values.push({
      value: fact.value,
      source: fact.source || "user-message",
      sourceReference: fact.sourceReference || null,
      message: fact.message || null,
    });
  }
  return uniqueConflictValues(values);
}

export function getUnresolvedProjectFactConflicts(projectFactLedger = {}) {
  if (!isObject(projectFactLedger)) return [];
  return Object.entries(projectFactLedger)
    .filter(([, fact]) => fact?.status === "conflicting-user-statement")
    .map(([field, fact]) => {
      const values = getProjectFactConflictValues(fact);
      return {
        field,
        values,
        existingValue: values[0]?.value ?? fact.previousValue ?? null,
        newValue: values.at(-1)?.value ?? fact.value ?? null,
      };
    });
}

function hasExplicitFieldCue(text, field) {
  return Boolean(FACT_FIELD_CUES[field]?.test(text));
}

function isAmbiguousClarification(value) {
  return /\b(?:either|or|both|maybe|possibly|not sure|unsure|undecided|uncertain)\b/i
    .test(String(value));
}

function resolvedConflictFact(fact, value, source, message = null) {
  const conflictValues = getProjectFactConflictValues(fact);
  const resolution = {
    value,
    source,
    message,
  };
  return {
    ...fact,
    value,
    source,
    status: "user-corrected",
    conflictResolutionStatus: "resolved-by-user",
    userConfirmationStatus: "unconfirmed",
    verificationStatus: "not-independently-verified",
    conflictingValues: conflictValues,
    conflictHistory: Array.isArray(fact.conflictHistory)
      ? [...fact.conflictHistory]
      : conflictValues.map((entry) => ({ ...entry })),
    resolutionHistory: [
      ...(Array.isArray(fact.resolutionHistory) ? fact.resolutionHistory : []),
      resolution,
    ],
    message,
  };
}

function resolvedConflictHistory(fact) {
  if (fact?.conflictResolutionStatus !== "resolved-by-user") return {};
  return {
    conflictResolutionStatus: fact.conflictResolutionStatus,
    conflictingValues: fact.conflictingValues,
    conflictHistory: fact.conflictHistory,
    resolutionHistory: fact.resolutionHistory,
  };
}

function correctionTargetField(text, updates) {
  const marker = CORRECTION_MARKER.exec(text);
  if (!marker) return null;

  const updatesByField = new Map(updates.map((update) => [update.field, update]));
  const cues = Object.entries(FACT_FIELD_CUES)
    .map(([field, pattern]) => {
      const match = pattern.exec(text);
      return match && updatesByField.has(field)
        ? { field, index: match.index }
        : null;
    })
    .filter(Boolean);

  const nextCue = cues
    .filter(({ index }) => index >= marker.index)
    .sort((left, right) => left.index - right.index)[0];
  if (nextCue) {
    const update = updatesByField.get(nextCue.field);
    return update.unresolvedConflict ||
      (update.hasPrevious && update.changed)
      ? nextCue.field
      : null;
  }

  const previousBoundary = Math.max(
    text.lastIndexOf(".", marker.index),
    text.lastIndexOf(";", marker.index)
  );
  const previousCue = cues
    .filter(({ index }) => index < marker.index && index > previousBoundary)
    .sort((left, right) => right.index - left.index)[0];
  if (previousCue) {
    const update = updatesByField.get(previousCue.field);
    return update.unresolvedConflict ||
      (update.hasPrevious && update.changed)
      ? previousCue.field
      : null;
  }

  const changedUpdates = updates.filter(
    ({ hasPrevious, changed }) => hasPrevious && changed
  );
  return changedUpdates.length === 1 ? changedUpdates[0].field : null;
}

export function createConversationContext() {
  return {
    originalRequest: null,
    taskId: null,
    taskLabel: null,
    projectInformation: {},
    projectContextSnapshot: {},
    projectFactLedger: {},
    guidedConstruction: null,
    projectConflicts: [],
    history: [],
    outstandingQuestions: [],
    establishedAnswers: {},
    answerHistory: [],
    askedQuestionKeys: [],
    workingAssumptions: [],
    derivedValues: [],
    latestIntent: null,
    latestStatus: null,
    latestResult: null,
  };
}

export function confirmProjectFact(conversationContext, field) {
  if (!isObject(conversationContext)) {
    throw new TypeError("conversationContext must be an object.");
  }
  if (typeof field !== "string" || !field.trim()) {
    throw new TypeError("field must be a non-empty string.");
  }

  const fact = conversationContext.projectFactLedger?.[field];
  if (
    !isObject(fact) ||
    fact.value === undefined ||
    fact.value === null ||
    String(fact.value).trim() === ""
  ) {
    throw new Error(`No project fact is available to confirm for "${field}".`);
  }
  if (fact.status === "conflicting-user-statement") {
    throw new Error(`Conflicting project information must be resolved before confirming "${field}".`);
  }

  return {
    ...conversationContext,
    projectFactLedger: {
      ...conversationContext.projectFactLedger,
      [field]: {
        ...fact,
        userConfirmationStatus: "confirmed-by-user",
      },
    },
  };
}

export function adoptConfirmedProjectFacts(conversationContext, {
  projectSnapshot = {},
  confirmedValues = {},
  sourceReference = "guided-project-preparation",
} = {}) {
  if (!isObject(conversationContext)) {
    throw new TypeError("conversationContext must be an object.");
  }
  if (!isObject(projectSnapshot) || !isObject(confirmedValues)) {
    throw new TypeError("Confirmed project information must be objects.");
  }
  const next = {
    ...createConversationContext(),
    ...conversationContext,
    projectInformation: cloneProjectInformation(conversationContext.projectInformation),
    projectContextSnapshot: cloneProjectInformation(conversationContext.projectContextSnapshot),
    projectFactLedger: isObject(conversationContext.projectFactLedger)
      ? { ...conversationContext.projectFactLedger }
      : {},
    establishedAnswers: isObject(conversationContext.establishedAnswers)
      ? { ...conversationContext.establishedAnswers }
      : {},
    answerHistory: Array.isArray(conversationContext.answerHistory)
      ? [...conversationContext.answerHistory]
      : [],
  };

  for (const [field, value] of Object.entries(confirmedValues)) {
    const existing = next.projectFactLedger[field];
    if (existing?.status === "conflicting-user-statement") {
      throw new Error(`Resolve the conflicting ${field} information before confirming it in the project profile.`);
    }
    const prior = existing?.value ?? next.projectContextSnapshot[field];
    if (prior !== undefined && String(prior) !== String(value)) {
      next.answerHistory.push({
        field,
        value,
        previousValue: prior,
        source: "guided-project-confirmation",
        message: null,
      });
    }
    next.projectInformation[field] = value;
    next.projectContextSnapshot[field] = projectSnapshot[field] ?? value;
    if (value === "" || value === null || value === undefined) {
      delete next.projectFactLedger[field];
      delete next.establishedAnswers[field];
      continue;
    }
    next.projectFactLedger[field] = {
      ...(existing?.conflictResolutionStatus === "resolved-by-user"
        ? {
            conflictResolutionStatus: existing.conflictResolutionStatus,
            conflictingValues: existing.conflictingValues,
            conflictHistory: existing.conflictHistory,
            resolutionHistory: existing.resolutionHistory,
          }
        : {}),
      value,
      source: "guided-project-confirmation",
      sourceReference,
      message: null,
      status: "user-provided",
      userConfirmationStatus: "confirmed-by-user",
      verificationStatus: "not-independently-verified",
    };
    next.establishedAnswers[field] = value;
  }
  next.projectContextSnapshot = {
    ...next.projectContextSnapshot,
    ...projectSnapshot,
  };
  return next;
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
  const match =
    text.match(/\b(?:project\s+)?location\s*(?:is|:|=)?\s*([^,.;]+)/i) ||
    text.match(/\b(?:located|based)\s+in\s+([^,.;]+)/i) ||
    text.match(/\bsite\s+(?:is\s+)?in\s+([^,.;]+)/i) ||
    text.match(/\bproject\s+(?:is\s+)?in\s+([^,.;]+)/i) ||
    text.match(
      /\bin\s+([A-Z][A-Za-z'’-]*(?:\s+[A-Z][A-Za-z'’-]*){0,2})(?=\s*(?:[,.;]|$)|\s+(?:about|around|approx|approximately|with|covering|\d))/
    );
  const location = match?.[1]
    ?.replace(/\b(?:about|around|approx\.?|approximately|with|covering)\b.*$/i, "")
    .replace(/\s+\d.*$/, "")
    .trim();
  return location || null;
}

function extractProjectType(text) {
  const types = ["Residential", "Commercial", "Industrial", "Infrastructure", "Renovation"];
  const matches = types.filter((type) =>
    new RegExp(`\\b${type}\\b`, "i").test(text)
  );
  return matches.length === 1 ? matches[0] : null;
}

function extractConstructionMethod(text) {
  const methods = [
    "Brick and mortar",
    "Reinforced concrete frame",
    "Steel structure",
    "Modular",
  ];
  const matches = methods.filter((method) =>
    new RegExp(method.replace(/\s+/g, "\\s+"), "i").test(text)
  );
  return matches.length === 1 ? matches[0] : null;
}

function extractProjectName(text) {
  const match = text.match(
    /\bproject\s+(?:name|title|identifier)\s*(?:is|:|=)?\s*([^,.;]+)/i
  );
  return match?.[1]?.trim() || null;
}

function extractScopeDescription(text) {
  const match = text.match(
    /\b(?:project\s+)?scope(?:\s+of\s+work)?\s*(?:is|:|=)\s*(.+?)(?=[.;]|$)/i
  );
  return match?.[1]?.trim() || null;
}

function extractStandaloneLocation(text) {
  const candidate = text.split(/[;,]/, 1)[0].trim().replace(/[.?!]+$/, "");
  if (
    candidate.length > 1 &&
    candidate.length <= 60 &&
    !/\d/.test(candidate) &&
    !/\b(?:i|we|project|location|site|area|house|building|residential|commercial|industrial|infrastructure|renovation)\b/i.test(candidate)
  ) {
    return candidate;
  }
  return null;
}

export function extractProjectFacts(text) {
  if (typeof text !== "string" || text.trim() === "") return {};
  const facts = {
    area: extractArea(text),
    location: extractLocation(text),
    projectType: extractProjectType(text),
    constructionMethod: extractConstructionMethod(text),
    projectName: extractProjectName(text),
    scopeDescription: extractScopeDescription(text),
  };
  return Object.fromEntries(
    Object.entries(facts).filter(([, value]) => value !== null)
  );
}

function fieldAliases(fieldId) {
  const value = String(fieldId || "").toLowerCase();
  if (value.includes("location") || value.includes("site")) return "location";
  if (value.includes("area") || value.includes("floor")) return "area";
  if (value.includes("projecttype")) return "projectType";
  if (value.includes("constructionmethod")) return "constructionMethod";
  if (value.includes("projectname") || value === "name") return "projectName";
  if (value.includes("buildingcategory")) return "buildingCategory";
  if (value.includes("scope")) return "scopeDescription";
  if (value.includes("currency")) return "currency";
  return null;
}

export function associateClarificationAnswer(text, outstandingQuestions) {
  const answers = {};
  const ambiguous = [];
  const message = typeof text === "string" ? text.trim() : "";
  if (
    message.length === 0 ||
    message.length > 120 ||
    /[?]/.test(message) ||
    /^\s*(?:what|why|how|who|when|where|which|is|are|am|do|does|did|will|should|would|can|could|define|explain|tell me)\b/i.test(message)
  ) {
    return { answers, ambiguous };
  }
  const questions = Array.isArray(outstandingQuestions)
    ? outstandingQuestions
    : [];

  for (const question of questions) {
    const fieldId = question.fieldId || question.field || null;
    const field = fieldAliases(fieldId);
    let value = null;
    if (field === "area") value = extractArea(text);
    if (field === "location") {
      value = extractLocation(text) || extractStandaloneLocation(text);
    }
    if (field === "projectType") value = extractProjectType(text);
    if (field === "constructionMethod") value = extractConstructionMethod(text);
    if (field === "projectName") {
      value = extractProjectName(text) || text.trim();
    }
    if (field === "scopeDescription") value = extractScopeDescription(text);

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
    ["tender-analysis", /\b(analyse|analyze|assess|review|compare|evaluate)\b.*\b(tender|quotation|quote|bid)\b|\btender analysis\b/i],
    ["construction-document-review", /\b(review|analyse|analyze)\b.*\b(documents?|drawings?|specification)\b/i],
    ["scope-assessment", /\b(assess|review)\b.*\bscope\b/i],
    ["boq-preparation", /\b(prepare|create|build|continue|edit|amend)\b.*\bboq\b|\bbill of quantities\b/i],
    ["cost-estimating", /\b(cost estimate|estimate (?:the )?cost|prepare an estimate)\b/i],
    ["cost-planning-control", /\b(cost plan|cost planning|cost control|cost report)\b/i],
    ["quantity-measurement", /\b(quantity take[- ]?off|measure quantities|quantity measurement)\b/i],
    ["commercial-cost-risk-review", /\b(commercial risk|risk assessment|risk review)\b/i],
    ["rate-analysis", /\b(rate analysis|rate build[- ]?up|market rate|benchmark|reasonable rate|price this)\b/i],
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
  requestedTaskId,
  allowFactExtraction = true,
  allowTaskChange = true,
  allowClarificationAnswer = true,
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
        projectContextSnapshot: cloneProjectInformation(
          conversationContext.projectContextSnapshot
        ),
        projectFactLedger: isObject(conversationContext.projectFactLedger)
          ? { ...conversationContext.projectFactLedger }
          : {},
        projectConflicts: [],
        askedQuestionKeys: Array.isArray(conversationContext.askedQuestionKeys)
          ? [...conversationContext.askedQuestionKeys]
          : [],
      }
    : createConversationContext();

  const requestedTaskChange =
    typeof requestedTaskId === "string" &&
    context.taskId &&
    requestedTaskId !== context.taskId
      ? requestedTaskId
      : null;
  const taskChange = requestedTaskChange ||
    (allowTaskChange ? currentTaskChange(text, context) : null);
  if (taskChange) {
    context.originalRequest = text.trim();
    context.taskId = null;
    context.taskLabel = null;
    const retainedProjectInformation = {};
    for (const field of [
      "area",
      "location",
      "projectType",
      "buildingCategory",
      "constructionMethod",
      "currency",
      "projectName",
    ]) {
      if (context.projectInformation[field] !== undefined) {
        retainedProjectInformation[field] = context.projectInformation[field];
      }
    }
    context.projectInformation = {
      ...cloneProjectInformation(projectContext),
      ...retainedProjectInformation,
    };
    context.outstandingQuestions = [];
    context.establishedAnswers = {};
    context.askedQuestionKeys = [];
  }

  if (typeof requestedTaskId === "string") {
    context.taskId = requestedTaskId;
  }

  const currentProjectContext = cloneProjectInformation(projectContext);
  const previousProjectContext = context.projectContextSnapshot;
  const accumulatedProject = {
    ...currentProjectContext,
    ...context.projectInformation,
  };
  for (const [field, value] of Object.entries(currentProjectContext)) {
    const previouslyPresent = Object.prototype.hasOwnProperty.call(
      previousProjectContext,
      field
    );
    const projectValueChanged = previouslyPresent
      ? previousProjectContext[field] !== value
      : value !== "" && value !== null && value !== undefined;
    const existingFact = context.projectFactLedger[field];
    if (projectValueChanged) {
      if (existingFact?.status === "conflicting-user-statement") {
        if (value === "" || value === null || value === undefined) {
          delete accumulatedProject[field];
          continue;
        }
        const conflictValues = getProjectFactConflictValues(existingFact);
        const previousValue = conflictValues
          .map(({ value: conflictValue }) => String(conflictValue))
          .join(" / ");
        context.answerHistory.push({
          field,
          value,
          previousValue,
          source: "user-conflict-resolution",
          message: null,
          conflictValues,
        });
        context.projectFactLedger[field] = resolvedConflictFact(
          existingFact,
          value,
          "project-context-edit"
        );
        context.establishedAnswers[field] = value;
        accumulatedProject[field] = value;
      } else if (value === "" || value === null || value === undefined) {
        delete accumulatedProject[field];
        delete context.projectFactLedger[field];
      } else {
        context.projectFactLedger[field] = {
          ...resolvedConflictHistory(existingFact),
          value,
          source: "project-context",
          sourceReference: `projectContext.${field}`,
          message: null,
          status: "user-provided",
          userConfirmationStatus: "unconfirmed",
          verificationStatus: "not-independently-verified",
        };
        accumulatedProject[field] = value;
      }
    } else if (
      value !== "" &&
      value !== null &&
      value !== undefined &&
      context.projectFactLedger[field] === undefined
    ) {
      context.projectFactLedger[field] = {
        ...resolvedConflictHistory(existingFact),
        value,
        source: "project-context",
        sourceReference: `projectContext.${field}`,
        message: null,
        status: "user-provided",
        userConfirmationStatus: "unconfirmed",
        verificationStatus: "not-independently-verified",
      };
    }
  }
  context.projectContextSnapshot = currentProjectContext;

  const association = context.taskId && allowClarificationAnswer
    ? associateClarificationAnswer(text, context.outstandingQuestions)
    : { answers: {}, ambiguous: [] };

  const extractedFacts = allowFactExtraction ? extractProjectFacts(text) : {};
  const facts = { ...extractedFacts, ...association.answers };
  const updates = Object.entries(facts).map(([field, value]) => {
    const accumulatedValue = accumulatedProject[field];
    const previous =
      accumulatedValue !== "" &&
      accumulatedValue !== null &&
      accumulatedValue !== undefined
        ? accumulatedValue
        : context.establishedAnswers[field];
    const hasPrevious =
      previous !== "" && previous !== null && previous !== undefined;
    return {
      field,
      value,
      previous,
      hasPrevious,
      changed: hasPrevious && !sameFactValue(previous, value),
      unresolvedConflict:
        context.projectFactLedger[field]?.status === "conflicting-user-statement",
    };
  });
  const correctionTarget = correctionTargetField(text, updates);
  const newlyConflictedFields = new Set();
  const conflictResolutionAttempts = [];
  for (const {
    field,
    value,
    previous,
    hasPrevious,
    changed,
    unresolvedConflict,
  } of updates) {
    const existingFact = context.projectFactLedger[field];
    const isFieldSpecificConflictResolution =
      unresolvedConflict &&
      field === correctionTarget &&
      hasExplicitFieldCue(text, field);
    if (isFieldSpecificConflictResolution) {
      if (isAmbiguousClarification(value)) {
        const attempt = { value, source: "user-message", message: text };
        context.projectFactLedger[field] = {
          ...existingFact,
          status: "conflicting-user-statement",
          userConfirmationStatus: "unconfirmed",
          resolutionAttempts: [
            ...(Array.isArray(existingFact.resolutionAttempts)
              ? existingFact.resolutionAttempts
              : []),
            attempt,
          ],
        };
        delete accumulatedProject[field];
        delete context.establishedAnswers[field];
        conflictResolutionAttempts.push({
          field,
          values: getProjectFactConflictValues(existingFact),
          attemptedValue: value,
        });
        continue;
      }

      const conflictValues = getProjectFactConflictValues(existingFact);
      const previousValue = conflictValues
        .map(({ value: conflictValue }) => String(conflictValue))
        .join(" / ");
      context.answerHistory.push({
        field,
        value,
        previousValue,
        source: "user-conflict-resolution",
        message: text,
        conflictValues,
      });
      context.projectFactLedger[field] = resolvedConflictFact(
        existingFact,
        value,
        "user-message",
        text
      );
      context.establishedAnswers[field] = value;
      accumulatedProject[field] = value;
      continue;
    }

    if (unresolvedConflict) {
      const incomingConflictValue = {
        value,
        source: "user-message",
        sourceReference: null,
        message: text,
      };
      const conflictValues = uniqueConflictValues([
        ...getProjectFactConflictValues(existingFact),
        incomingConflictValue,
      ]);
      const conflictHistory = [
        ...(Array.isArray(existingFact.conflictHistory)
          ? existingFact.conflictHistory
          : getProjectFactConflictValues(existingFact)),
        incomingConflictValue,
      ];
      context.projectFactLedger[field] = {
        ...existingFact,
        value,
        previousValue:
          existingFact.previousValue ?? conflictValues[0]?.value ?? previous,
        conflictingValues: conflictValues,
        conflictHistory,
        source: "user-message",
        message: text,
        status: "conflicting-user-statement",
        userConfirmationStatus: "unconfirmed",
        verificationStatus: "not-independently-verified",
      };
      delete accumulatedProject[field];
      delete context.establishedAnswers[field];
      continue;
    }

    const isCorrection =
      field === correctionTarget && hasPrevious && changed;
    if (changed && !isCorrection) {
      newlyConflictedFields.add(field);
      const priorFact = existingFact || {
        value: previous,
        source: "prior-project-information",
      };
      const priorValue = {
        value: previous,
        source: priorFact.source || "prior-project-information",
        sourceReference: priorFact.sourceReference || null,
        message: priorFact.message || null,
      };
      const incomingConflictValue = {
        value,
        source: "user-message",
        sourceReference: null,
        message: text,
      };
      context.projectFactLedger[field] = {
        ...priorFact,
        value,
        previousValue: previous,
        previousSource: priorValue.source,
        previousSourceReference: priorValue.sourceReference,
        previousMessage: priorValue.message,
        conflictingValues: uniqueConflictValues([
          priorValue,
          incomingConflictValue,
        ]),
        conflictHistory: [priorValue, incomingConflictValue],
        source: "user-message",
        message: text,
        status: "conflicting-user-statement",
        userConfirmationStatus: "unconfirmed",
        verificationStatus: "not-independently-verified",
      };
      delete accumulatedProject[field];
      delete context.establishedAnswers[field];
      continue;
    }
    if (isCorrection) {
      context.answerHistory.push({
        field,
        value,
        previousValue: previous,
        source: "user-correction",
        message: text,
      });
    } else if (association.answers[field] !== undefined) {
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
    context.projectFactLedger[field] = {
      ...resolvedConflictHistory(existingFact),
      value,
      source: "user-message",
      sourceReference: null,
      message: text,
      status: isCorrection
        ? "user-corrected"
        : hasPrevious && !changed
          ? existingFact?.status || "user-provided"
          : "user-provided",
      userConfirmationStatus: isCorrection
        ? "unconfirmed"
        : hasPrevious && !changed
          ? existingFact?.userConfirmationStatus || "unconfirmed"
          : "unconfirmed",
      verificationStatus: "not-independently-verified",
    };
  }

  const attemptedConflictFields = new Set(
    conflictResolutionAttempts.map(({ field }) => field)
  );
  for (const ambiguousAnswer of association.ambiguous) {
    const field = fieldAliases(ambiguousAnswer.fieldId);
    if (
      field &&
      context.projectFactLedger[field]?.status === "conflicting-user-statement" &&
      !attemptedConflictFields.has(field)
    ) {
      conflictResolutionAttempts.push({
        field,
        values: getProjectFactConflictValues(context.projectFactLedger[field]),
        attemptedValue: null,
      });
      attemptedConflictFields.add(field);
    }
  }
  for (const [field, fact] of Object.entries(context.projectFactLedger)) {
    if (
      fact?.status === "conflicting-user-statement" &&
      !attemptedConflictFields.has(field) &&
      CORRECTION_MARKER.test(text) &&
      hasExplicitFieldCue(text, field)
    ) {
      const attempt = {
        value: null,
        source: "user-message",
        message: text,
      };
      context.projectFactLedger[field] = {
        ...fact,
        resolutionAttempts: [
          ...(Array.isArray(fact.resolutionAttempts)
            ? fact.resolutionAttempts
            : []),
          attempt,
        ],
      };
      conflictResolutionAttempts.push({
        field,
        values: getProjectFactConflictValues(fact),
        attemptedValue: null,
      });
      attemptedConflictFields.add(field);
    }
  }

  const conflicts = getUnresolvedProjectFactConflicts(context.projectFactLedger);
  const newConflicts = conflicts.filter(({ field }) =>
    newlyConflictedFields.has(field)
  );
  for (const { field } of conflicts) {
    delete accumulatedProject[field];
  }
  context.projectConflicts = conflicts;

  const taskId = context.taskId;
  if (taskId && (!context.originalRequest || taskChange)) {
    context.originalRequest = text.trim();
  }
  const requestText = context.originalRequest || text.trim();

  return {
    context,
    taskId,
    requestText,
    latestRequestText: text.trim(),
    accumulatedProject,
    association,
    conflicts,
    newConflicts,
    conflictResolutionAttempts,
    taskChange,
  };
}
