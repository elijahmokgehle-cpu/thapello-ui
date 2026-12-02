const STAGE_DEFINITIONS = [
  { id: "welcome", label: "Introduction" },
  { id: "project-details", label: "Project details" },
  { id: "project-profile", label: "Project profile" },
  { id: "construction-categories", label: "Construction categories" },
  { id: "construction-specifications", label: "Preliminary specifications" },
  { id: "boq-summary", label: "BOQ preparation summary" },
  { id: "generation-confirmation", label: "BOQ generation confirmation" },
  { id: "benchmark-confirmation", label: "Benchmark-rate confirmation" },
  { id: "boq-handoff", label: "BOQ workspace handoff" },
];

const QUESTION_TYPES = new Set([
  "text",
  "number",
  "select",
  "single-choice",
  "multiple-choice",
  "category-review",
]);

let fallbackSessionSequence = 0;
let fallbackCardSequence = 0;

function createId(prefix, sequence) {
  const randomId = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${randomId || `${Date.now()}-${sequence}`}`;
}

function normalizeContext(context = {}) {
  return {
    projectIdentity: context.projectIdentity ?? null,
    projectSessionId: context.projectSessionId ?? null,
    boqVersionId: context.boqVersionId ?? null,
    projectContextKey: context.projectContextKey ?? null,
    projectValues: context.projectValues ? { ...context.projectValues } : {},
  };
}

function nextCardId() {
  return createId("guided-card", fallbackCardSequence++);
}

function copyQuestion(question) {
  const hasExistingValue = question.existingValue !== undefined &&
    question.existingValue !== null && question.existingValue !== "";
  const hasSuggestedValue = question.suggestedValue !== undefined;
  return {
    ...question,
    options: Array.isArray(question.options)
      ? question.options.map((option) =>
          typeof option === "object" && option !== null
            ? { ...option }
            : option
        )
      : [],
    value: hasExistingValue
      ? question.existingValue
      : hasSuggestedValue ? question.suggestedValue : "",
    status: hasExistingValue
      ? "existing-project-unconfirmed"
      : hasSuggestedValue ? "suggested-unconfirmed" : "not-yet-answered",
    source: hasExistingValue ? "existing-project" : hasSuggestedValue ? "suggested" : null,
    userConfirmed: false,
    answerHistory: [],
  };
}

function updateCard(session, cardId, update) {
  return {
    ...session,
    feedback: "",
    cards: session.cards.map((card) =>
      card.cardId === cardId ? update(card) : card
    ),
  };
}

function currentCard(session, expectedSessionId, cardId) {
  if (
    !session ||
    session.sessionId !== expectedSessionId ||
    session.status !== "in-progress" ||
    session.activeCardId !== cardId
  ) return null;
  return session.cards.find((card) => card.cardId === cardId) || null;
}

function optionValues(question) {
  return question.options.map((option) =>
    typeof option === "object" && option !== null ? option.value : option
  );
}

function validCategoryReview(question, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const categoryIds = new Set((question.categories || []).map(({ id }) => id));
  return Object.entries(value).every(([id, status]) =>
    categoryIds.has(id) && ["included", "excluded", "deliberately-skipped"].includes(status)
  );
}

function validateQuestion(question) {
  if (question.status === "existing-project-unconfirmed") {
    return `Confirm or change the existing value for “${question.label}” before continuing.`;
  }
  if (question.required && question.status === "not-yet-answered") {
    return `“${question.label}” is required before you can continue.`;
  }
  if (question.status !== "answered-by-user" && question.status !== "requires-confirmation") {
    return "Enter an answer before confirming this question.";
  }
  const value = question.value;
  if (typeof value === "string" && value.trim() === "") {
    return "Enter an answer before confirming this question.";
  }
  if (question.type === "multiple-choice" && (!Array.isArray(value) || value.length === 0)) {
    return "Choose at least one option before confirming this question.";
  }
  if (question.type === "number") {
    const numericValue = typeof value === "number" ? value : Number(String(value).trim());
    const minimum = Number.isFinite(question.minimum) ? question.minimum : 0;
    const maximum = Number.isFinite(question.maximum) ? question.maximum : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(numericValue) || numericValue <= minimum || numericValue > maximum) {
      return question.validationMessage || `Enter a number greater than ${minimum} and no greater than ${maximum}.`;
    }
  }
  if (["select", "single-choice"].includes(question.type) && !optionValues(question).includes(value)) {
    return "Choose one of the available options.";
  }
  if (question.type === "multiple-choice" && value.some((entry) => !optionValues(question).includes(entry))) {
    return "Choose only from the available options.";
  }
  if (question.type === "category-review" && !validCategoryReview(question, value)) {
    return "Review the construction categories or skip this optional step.";
  }
  return null;
}

function setFeedback(session, feedback) {
  return { ...session, feedback };
}

export function listGuidedPreparationStages() {
  return STAGE_DEFINITIONS.map((stage, index) => ({
    ...stage,
    order: index + 1,
    implementationStatus: ["welcome", "project-details", "project-profile", "construction-categories", "construction-specifications", "boq-summary", "generation-confirmation", "benchmark-confirmation", "boq-handoff"].includes(stage.id)
      ? "available"
      : "planned",
  }));
}

export function createGuidedPreparationSession(context = {}, options = {}) {
  fallbackSessionSequence += 1;
  const sessionId = options.sessionId || createId("guided-preparation", fallbackSessionSequence);
  const stages = Object.fromEntries(
    STAGE_DEFINITIONS.map((stage) => [stage.id, {
      ...stage,
      implementationStatus: ["welcome", "project-details", "project-profile", "construction-categories", "construction-specifications", "boq-summary", "generation-confirmation", "benchmark-confirmation", "boq-handoff"].includes(stage.id)
        ? "available"
        : "planned",
      status: "not-started",
      reviewRequired: false,
    }])
  );
  return {
    sessionId,
    context: normalizeContext(context),
    status: "not-started",
    currentStageId: null,
    activeCardId: null,
    stages,
    cards: [],
    feedback: "",
    revision: 0,
  };
}

export function presentGuidedPreparationStage(session, {
  stageId,
  title,
  introduction,
  questions = [],
} = {}) {
  if (!session || !session.stages[stageId]) return session;
  if (session.status === "context-changed") return session;
  if (session.activeCardId) {
    return setFeedback(session, "Complete the current stage before opening another one.");
  }
  const stageIds = STAGE_DEFINITIONS.map(({ id }) => id);
  const nextStageId = stageIds.find((id) =>
    !["complete", "skipped"].includes(session.stages[id].status)
  );
  if (nextStageId !== stageId) {
    return setFeedback(session, "Complete or revisit the current stage before continuing.");
  }
  if (!Array.isArray(questions) || questions.length === 0 || questions.some((question) =>
    !question || typeof question.id !== "string" || !question.id ||
    typeof question.label !== "string" || !QUESTION_TYPES.has(question.type)
  )) {
    return setFeedback(session, "This preparation stage is not ready yet. No answers were changed.");
  }
  const previousCard = session.stages[stageId].status === "requires-review"
    ? session.cards.findLast((card) => card.stageId === stageId)
    : null;
  const card = {
    cardId: nextCardId(),
    stageId,
    title: title || session.stages[stageId].label,
    introduction: introduction || "",
    status: "active",
    questions: questions.map((question) => {
      const priorAnswer = previousCard?.questions.find(({ id }) => id === question.id);
      if (!priorAnswer) return copyQuestion(question);
      return {
        ...copyQuestion(question),
        value: priorAnswer.value,
        status: ["deliberately-skipped", "not-applicable"].includes(priorAnswer.status)
          ? priorAnswer.status
          : priorAnswer.status === "unknown"
            ? "unknown"
          : "requires-confirmation",
        source: priorAnswer.source,
        userConfirmed: false,
        answerHistory: priorAnswer.answerHistory || [],
      };
    }),
    revision: 0,
  };
  return {
    ...session,
    status: "in-progress",
    currentStageId: stageId,
    activeCardId: card.cardId,
    stages: {
      ...session.stages,
      [stageId]: { ...session.stages[stageId], status: "in-progress", reviewRequired: false },
    },
    cards: [
      ...session.cards.map((entry) => previousCard?.cardId === entry.cardId
        ? { ...entry, status: "requires-review" }
        : entry
      ),
      card,
    ],
    feedback: "",
  };
}

export function createGuidedPreparationForIntent(intent, context = {}, options = {}) {
  if (intent?.intentId !== "boq-preparation") return null;
  const session = createGuidedPreparationSession(context, options);
  return presentGuidedPreparationStage(session, {
    stageId: "welcome",
    title: "A good place to begin",
    introduction: "Absolutely, I’d be happy to help you prepare a Bill of Quantities. We’ll take it one step at a time, and you can leave unknown details open for now.",
    questions: [{
      id: "starting-note",
      type: "text",
      label: "What would you like Thapello to know to get started?",
      helpText: "Share anything useful, or skip this optional introduction. This note will not change your project or BOQ information.",
      required: false,
      rows: 3,
      maxLength: 2000,
    }],
  });
}

export function adoptGuidedPreparationContext(session, context) {
  if (!session || !["in-progress", "complete"].includes(session.status)) return session;
  const nextContext = normalizeContext(context);
  if (
    nextContext.projectIdentity !== session.context.projectIdentity ||
    nextContext.projectSessionId !== session.context.projectSessionId ||
    nextContext.boqVersionId !== session.context.boqVersionId
  ) return session;
  return { ...session, context: nextContext };
}

export function setGuidedPreparationFeedback(session, feedback) {
  return setFeedback(session, feedback);
}

export function updateGuidedPreparationAnswer(session, {
  sessionId,
  cardId,
  questionId,
  value,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  if (!card) return session;
  const question = card.questions.find((entry) => entry.id === questionId);
  if (!question) return session;
  if (question.type === "multiple-choice" && !Array.isArray(value)) {
    return setFeedback(session, "Choose one or more available options.");
  }
  if (["select", "single-choice"].includes(question.type) && !optionValues(question).includes(value)) {
    return setFeedback(session, "Choose one of the available options.");
  }
  if (question.type === "multiple-choice" && value.some((entry) => !optionValues(question).includes(entry))) {
    return setFeedback(session, "Choose only from the available options.");
  }
  if (question.type === "category-review" && !validCategoryReview(question, value)) {
    return setFeedback(session, "Review the construction categories or skip this optional step.");
  }
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? {
          ...entry,
          value,
          status: "answered-by-user",
          source: "user",
          userConfirmed: false,
          answerHistory: entry.userConfirmed
            ? [...(entry.answerHistory || []), {
                value: entry.value,
                status: entry.status,
                source: entry.source,
              }]
            : entry.answerHistory,
        }
      : entry
    ),
  }));
}

export function skipGuidedPreparationQuestion(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!card || !question) return session;
  if (question.required) return setFeedback(session, "This question is required before you can continue.");
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? {
          ...entry,
          value: entry.existingValue ?? "",
          status: "deliberately-skipped",
          source: entry.existingValue === undefined ? null : "existing-project",
          userConfirmed: false,
        }
      : entry
    ),
  }));
}

export function confirmGuidedPreparationAnswer(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!question || !["answered-by-user", "requires-confirmation"].includes(question.status)) return session;
  const validation = validateQuestion(question);
  if (validation) return setFeedback(session, validation);
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? { ...entry, status: "confirmed-by-user", source: "user", userConfirmed: true }
      : entry
    ),
  }));
}

export function confirmGuidedPreparationExistingValue(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!question || question.status !== "existing-project-unconfirmed") return session;
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? { ...entry, status: "confirmed-by-user", source: "existing-project", userConfirmed: true }
      : entry
    ),
  }));
}

export function markGuidedPreparationUnknown(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!question || question.required || !question.allowUnknown) return session;
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? { ...entry, value: null, status: "unknown", source: "user", userConfirmed: true }
      : entry
    ),
  }));
}

export function markGuidedPreparationNotApplicable(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!card || !question || question.required) return session;
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? { ...entry, value: null, status: "not-applicable", source: "user", userConfirmed: true }
      : entry
    ),
  }));
}

export function confirmGuidedPreparationSuggestion(session, {
  sessionId,
  cardId,
  questionId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  const question = card?.questions.find((entry) => entry.id === questionId);
  if (!question || question.status !== "suggested-unconfirmed") return session;
  return updateCard(session, cardId, (current) => ({
    ...current,
    questions: current.questions.map((entry) => entry.id === questionId
      ? { ...entry, status: "confirmed-by-user", source: "suggested", userConfirmed: true }
      : entry
    ),
  }));
}

export function confirmGuidedPreparationStage(session, {
  sessionId,
  cardId,
} = {}) {
  const card = currentCard(session, sessionId, cardId);
  if (!card) return session;
  for (const question of card.questions) {
    if (["confirmed-by-user", "deliberately-skipped", "not-applicable", "unknown"].includes(question.status)) continue;
    if (question.status === "suggested-unconfirmed") {
      return setFeedback(session, `Confirm or change the suggested value for “${question.label}” before continuing.`);
    }
    if (question.required || question.status === "answered-by-user" || question.status === "requires-confirmation") {
      const validation = validateQuestion(question);
      return setFeedback(session, validation || `Confirm “${question.label}” before continuing.`);
    }
    return setFeedback(session, `Answer, skip, or mark “${question.label}” as not applicable before continuing.`);
  }
  const completedCard = { ...card, status: "complete" };
  return {
    ...session,
    activeCardId: null,
    cards: session.cards.map((entry) => entry.cardId === cardId ? completedCard : entry),
    stages: {
      ...session.stages,
      [card.stageId]: { ...session.stages[card.stageId], status: "complete", reviewRequired: false },
    },
    status: card.stageId === "boq-handoff" ? "complete" : "in-progress",
    feedback: "",
    revision: session.revision + 1,
  };
}

export function reviseGuidedPreparationStage(session, stageId) {
  const stage = session?.stages?.[stageId];
  const oldCard = session?.cards?.findLast((card) => card.stageId === stageId && card.status === "complete");
  if (!session || !["in-progress", "complete"].includes(session.status) || !stage || !oldCard) return session;
  const stageOrder = STAGE_DEFINITIONS.findIndex((entry) => entry.id === stageId);
  const activeCard = session.activeCardId
    ? session.cards.find(({ cardId }) => cardId === session.activeCardId)
    : null;
  const activeOrder = activeCard
    ? STAGE_DEFINITIONS.findIndex((entry) => entry.id === activeCard.stageId)
    : -1;
  if (activeCard && stageOrder >= activeOrder) return session;
  const newCard = {
    ...oldCard,
    cardId: nextCardId(),
    status: "active",
    revision: oldCard.revision + 1,
    questions: oldCard.questions.map((question) => ({
      ...question,
      status: question.status === "deliberately-skipped" || question.status === "not-applicable" || question.status === "unknown"
        ? question.status
        : "requires-confirmation",
      userConfirmed: false,
    })),
  };
  const nextStages = { ...session.stages };
  if (activeCard) {
    nextStages[activeCard.stageId] = {
      ...nextStages[activeCard.stageId],
      status: "requires-review",
      reviewRequired: true,
    };
  }
  for (let index = stageOrder; index < STAGE_DEFINITIONS.length; index += 1) {
    const downstreamId = STAGE_DEFINITIONS[index].id;
    if (index === stageOrder) {
      nextStages[downstreamId] = { ...nextStages[downstreamId], status: "in-progress", reviewRequired: false };
    } else if (nextStages[downstreamId].status === "complete") {
      nextStages[downstreamId] = { ...nextStages[downstreamId], status: "requires-review", reviewRequired: true };
    }
  }
  return {
    ...session,
    currentStageId: stageId,
    activeCardId: newCard.cardId,
    status: "in-progress",
    stages: nextStages,
    cards: [
      ...session.cards.map((card) => card.cardId === activeCard?.cardId
        ? { ...card, status: "superseded" }
        : card
      ),
      newCard,
    ],
    feedback: "Later completed stages may need review after this revision.",
    revision: session.revision + 1,
  };
}

export function reconcileGuidedPreparationContext(session, context) {
  if (!session || session.status === "context-changed") return session;
  const nextContext = normalizeContext(context);
  if (Object.keys(nextContext).every((key) => {
    if (key !== "projectValues") return nextContext[key] === session.context[key];
    const oldValues = session.context.projectValues || {};
    const newValues = nextContext.projectValues || {};
    const keys = new Set([...Object.keys(oldValues), ...Object.keys(newValues)]);
    return [...keys].every((field) => oldValues[field] === newValues[field]);
  })) return session;
  return {
    ...session,
    status: "context-changed",
    activeCardId: null,
    context: nextContext,
    feedback: "The project or BOQ version changed. This preparation is now read-only; start a fresh preparation for the current context.",
    cards: session.cards.map((card) => ({ ...card, status: "context-changed" })),
    stages: Object.fromEntries(Object.entries(session.stages).map(([id, stage]) => [
      id,
      stage.status === "not-started"
        ? stage
        : { ...stage, status: "context-changed", reviewRequired: true },
    ])),
  };
}

export function supersedeGuidedPreparationSession(session) {
  if (!session || !["in-progress", "complete"].includes(session.status)) return session;
  return {
    ...session,
    status: "superseded",
    activeCardId: null,
    feedback: "A newer guided preparation was started. This earlier conversation is retained as read-only history.",
    cards: session.cards.map((card) => ({ ...card, status: "superseded" })),
  };
}
