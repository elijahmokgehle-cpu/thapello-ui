import {
  confirmGuidedPreparationStage,
  presentGuidedPreparationStage,
} from "./guidedPreparation.js";
import {
  buildGuidedConstructionSelections,
  createConstructionCategoryQuestion,
  createConstructionSpecificationQuestions,
} from "./guidedConstruction.js";
import {
  createBoqGenerationQuestion,
  createBoqHandoffConfirmationQuestion,
  createBenchmarkRateDecisionQuestion,
  createGuidedPreparationReviewQuestion,
} from "./guidedBoqPreparation.js";

const PROJECT_DETAILS_FIELDS = ["projectName", "location", "area", "currency"];
const PROJECT_PROFILE_FIELDS = [
  "projectType",
  "buildingCategory",
  "constructionMethod",
  "qualityLevel",
];

export const PROJECT_DETAIL_OPTIONS = Object.freeze({
  currency: Object.freeze([
    { value: "R", label: "South African rand (R)" },
    { value: "$", label: "US dollar ($)" },
    { value: "€", label: "Euro (€)" },
    { value: "£", label: "Pound sterling (£)" },
  ]),
});

export const PROJECT_PROFILE_OPTIONS = Object.freeze({
  projectType: Object.freeze([
    { value: "Residential", label: "Residential" },
    { value: "Commercial", label: "Commercial" },
    { value: "Industrial", label: "Industrial" },
    { value: "Infrastructure", label: "Infrastructure" },
    { value: "Renovation", label: "Renovation" },
  ]),
  buildingCategory: Object.freeze([
    { value: "House", label: "House" },
    { value: "Apartment", label: "Apartment" },
    { value: "Office", label: "Office" },
    { value: "Retail", label: "Retail" },
    { value: "Warehouse", label: "Warehouse" },
    { value: "Other", label: "Other" },
  ]),
  constructionMethod: Object.freeze([
    { value: "Brick and mortar", label: "Brick and mortar" },
    { value: "Reinforced concrete frame", label: "Reinforced concrete frame" },
    { value: "Steel structure", label: "Steel structure" },
    { value: "Modular", label: "Modular" },
  ]),
  qualityLevel: Object.freeze([
    { value: "Economy", label: "Economy" },
    { value: "Standard", label: "Standard" },
    { value: "Premium", label: "Premium" },
    { value: "Luxury", label: "Luxury" },
  ]),
});

function existingValue(project, field) {
  const value = project?.[field];
  return value === "" || value === null || value === undefined
    ? undefined
    : value;
}

function optionalProjectQuestion(project, field, label, type, helpText, extra = {}) {
  return {
    id: field,
    label,
    type,
    required: false,
    helpText,
    existingValue: existingValue(project, field),
    ...extra,
  };
}

export function createProjectDetailsQuestions(project = {}, { hasProjectIdentity = false } = {}) {
  return [
    {
      id: "projectName",
      label: hasProjectIdentity ? "Project name" : "Project name (required for a new project)",
      type: "text",
      required: !hasProjectIdentity,
      helpText: hasProjectIdentity
        ? "Use the current name or enter a clearer name for this project."
        : "This name will identify the draft project. You can update it later.",
      existingValue: existingValue(project, "projectName"),
      maxLength: 160,
    },
    optionalProjectQuestion(
      project,
      "location",
      "Project location",
      "text",
      "A town, suburb or city is enough. A street address is not required."
    ),
    optionalProjectQuestion(
      project,
      "area",
      "Approximate building area (m²)",
      "number",
      "Optional. Enter a positive area in square metres, or leave it unknown.",
      {
        minimum: 0,
        maximum: 1000000,
        step: "any",
        validationMessage: "Enter a positive building area up to 1,000,000 m², or skip this optional field.",
      }
    ),
    optionalProjectQuestion(
      project,
      "currency",
      "Project currency",
      "select",
      "Choose the currency used to display project amounts. This does not change any rates.",
      { options: PROJECT_DETAIL_OPTIONS.currency }
    ),
  ];
}

export function createProjectProfileQuestions(project = {}) {
  return [
    optionalProjectQuestion(
      project,
      "projectType",
      "Project type",
      "select",
      "This broad classification helps frame the project. It does not establish technical suitability.",
      { options: PROJECT_PROFILE_OPTIONS.projectType, allowUnknown: true }
    ),
    optionalProjectQuestion(
      project,
      "buildingCategory",
      "Building category",
      "select",
      "Choose the closest supported category, or leave it unknown.",
      { options: PROJECT_PROFILE_OPTIONS.buildingCategory, allowUnknown: true }
    ),
    optionalProjectQuestion(
      project,
      "constructionMethod",
      "Construction method",
      "select",
      "Select a method only if you know it. This is not an engineering suitability assessment.",
      { options: PROJECT_PROFILE_OPTIONS.constructionMethod, allowUnknown: true }
    ),
    optionalProjectQuestion(
      project,
      "qualityLevel",
      "Quality level",
      "select",
      "This is a project classification only; it does not confirm a specification.",
      { options: PROJECT_PROFILE_OPTIONS.qualityLevel, allowUnknown: true }
    ),
  ];
}

export function confirmAndAdvanceProjectPreparation(session, action) {
  const stageId = session?.currentStageId;
  const completed = confirmGuidedPreparationStage(session, action);
  if (completed.stages?.[stageId]?.status !== "complete") return completed;

  if (stageId === "welcome") {
    return presentGuidedPreparationStage(completed, {
      stageId: "project-details",
      title: "Project details",
      introduction: "A few basics will help keep the BOQ connected to the right project. Town or city is enough, and the building area is optional.",
      questions: createProjectDetailsQuestions(
        completed.context.projectValues,
        { hasProjectIdentity: Boolean(completed.context.projectIdentity) }
      ),
    });
  }
  if (stageId === "project-details") {
    return presentGuidedPreparationStage(completed, {
      stageId: "project-profile",
      title: "Project profile",
      introduction: "Thanks. Now let’s understand the broad type of building. Choose only what you know; these classifications do not confirm a technical specification.",
      questions: createProjectProfileQuestions(completed.context.projectValues),
    });
  }
  if (stageId === "project-profile") {
    return presentGuidedPreparationStage(completed, {
      stageId: "construction-categories",
      title: "Parts of the construction work",
      introduction: "Great. We now have a clearer project picture. Let’s review the parts of the work that may apply. Your choices are preliminary; anything unknown can stay open, and untouched categories are not treated as excluded.",
      questions: [createConstructionCategoryQuestion()],
    });
  }
  if (stageId === "construction-categories") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const categoryQuestion = card?.questions.find(({ id }) => id === "construction-categories");
    const categoryReview = categoryQuestion?.status === "deliberately-skipped"
      ? { __allSkipped: true }
      : categoryQuestion?.value || {};
    const selections = buildGuidedConstructionSelections(
      categoryReview,
      [],
      categoryQuestion?.status || "confirmed-by-user"
    );
    const questions = createConstructionSpecificationQuestions(categoryReview);
    if (questions.length === 0) {
      const withSelections = {
        ...completed,
        context: { ...completed.context, constructionSelections: selections },
        status: "in-progress",
        stages: {
          ...completed.stages,
          "construction-specifications": {
            ...completed.stages["construction-specifications"],
            status: "complete",
          },
        },
      };
      return presentGuidedPreparationStage(withSelections, {
        stageId: "boq-summary",
        title: "Review your preparation",
        introduction: "Here is what we have recorded so far. Please review the confirmed details, open questions, and catalogue limits before deciding whether to proceed.",
        questions: [createGuidedPreparationReviewQuestion(withSelections)],
      });
    }
    return {
      ...presentGuidedPreparationStage(completed, {
        stageId: "construction-specifications",
        title: "Preliminary specifications",
        introduction: "For the categories you included, record only what is known for this project. The catalogue gives measurement prompts, not technical design advice. You can leave any specification undecided.",
        questions,
      }),
      context: { ...completed.context, constructionSelections: selections },
    };
  }
  if (stageId === "construction-specifications") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const categoryCard = completed.cards.findLast(({ stageId: cardStageId, status }) => cardStageId === "construction-categories" && status === "complete");
    const categoryQuestion = categoryCard?.questions.find(({ id }) => id === "construction-categories");
    const categoryReview = categoryQuestion?.status === "deliberately-skipped"
      ? { __allSkipped: true }
      : categoryQuestion?.value || {};
    const selections = buildGuidedConstructionSelections(
      categoryReview,
      card?.questions || [],
      categoryQuestion?.status || "confirmed-by-user"
    );
    const withSelections = {
      ...completed,
      context: { ...completed.context, constructionSelections: selections },
      status: "in-progress",
    };
    return presentGuidedPreparationStage(withSelections, {
      stageId: "boq-summary",
      title: "Review your preparation",
      introduction: "Here is what we have recorded so far. Please review the confirmed details, open questions, and catalogue limits before deciding whether to proceed.",
      questions: [createGuidedPreparationReviewQuestion(withSelections)],
    });
  }
  if (stageId === "boq-summary") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const decision = card?.questions.find(({ id }) => id === "preparation-review-decision")?.value;
    if (decision !== "proceed") {
      return {
        ...completed,
        status: "complete",
        feedback: "No BOQ was generated. Revise a completed preparation stage when you are ready to continue.",
      };
    }
    return presentGuidedPreparationStage(completed, {
      stageId: "generation-confirmation",
      title: "Confirm preliminary generation",
      introduction: "The BOQ will be based on existing rule-matched catalogue suggestions. You will review each suggestion before adding it to the editable workspace.",
      questions: [createBoqGenerationQuestion()],
    });
  }
  if (stageId === "generation-confirmation") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const decision = card?.questions.find(({ id }) => id === "boq-generation-decision")?.value;
    if (decision !== "generate") {
      return {
        ...completed,
        status: "complete",
        feedback: "No BOQ was generated. You can revise the preparation or start a new BOQ request later.",
      };
    }
    return presentGuidedPreparationStage(completed, {
      stageId: "benchmark-confirmation",
      title: "Choose how to handle rates",
      introduction: "This decision controls the rate basis for the preliminary BOQ. Existing verified benchmark data is not available for this guided catalogue flow.",
      questions: [createBenchmarkRateDecisionQuestion()],
    });
  }
  if (stageId === "benchmark-confirmation") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const rateChoice = card?.questions.find(({ id }) => id === "benchmark-rate-decision")?.value;
    const handoff = presentGuidedPreparationStage(completed, {
      stageId: "boq-handoff",
      title: "Open the editable BOQ workspace",
      introduction: "One last confirmation will prepare the rule-matched catalogue suggestions and open the existing workspace for review. No BOQ rows are added until you select them there.",
      questions: [createBoqHandoffConfirmationQuestion()],
    });
    return { ...handoff, context: { ...completed.context, rateChoice } };
  }
  if (stageId === "boq-handoff") {
    const card = completed.cards.find(({ cardId }) => cardId === action.cardId);
    const confirmed = card?.questions.find(({ id }) => id === "boq-handoff-confirmation")?.value === "confirm-handoff";
    return {
      ...completed,
      status: confirmed ? "complete" : "in-progress",
      context: { ...completed.context, handoffConfirmed: confirmed },
    };
  }
  return completed;
}

export function validateGuidedProjectContext({
  sessionContext,
  projectIdentity,
  projectSessionId,
  boqVersionId,
  historicalVersionSelected = false,
  workflowStatus = null,
} = {}) {
  if (
    !sessionContext ||
    sessionContext.projectIdentity !== (projectIdentity ?? null) ||
    sessionContext.projectSessionId !== projectSessionId
  ) {
    return {
      ok: false,
      message: "The active project changed. This preparation was not applied; start again for the current project.",
    };
  }
  if (historicalVersionSelected || sessionContext.boqVersionId !== boqVersionId) {
    return {
      ok: false,
      message: "The selected BOQ version changed or is historical. Select the current draft before applying project details.",
    };
  }
  if (workflowStatus !== null && workflowStatus !== "draft") {
    return {
      ok: false,
      message: "This BOQ version is not a draft. Create a revision before changing project information through this preparation.",
    };
  }
  return { ok: true };
}

function normalizedComparison(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function questionValueIsValid(question) {
  if (question.status === "unknown") return !question.required && question.allowUnknown;
  if (question.status !== "confirmed-by-user" || !question.userConfirmed) return false;
  if (question.type === "number") {
    const value = Number(question.value);
    return Number.isFinite(value) && value > 0 && value <= 1000000;
  }
  if (question.type === "select") {
    const values = (question.options || []).map((option) => option.value);
    return values.includes(question.value) || question.source === "existing-project";
  }
  return typeof question.value === "string" && question.value.trim().length > 0;
}

/**
 * Apply only explicitly confirmed values to the existing flat project model.
 * Unanswered and skipped optional fields remain exactly as they were.
 */
export function applyGuidedProjectStageToModel({
  project = {},
  expectedProjectValues = {},
  stageId,
  questions = [],
  hasProjectIdentity = false,
} = {}) {
  const allowedFields = stageId === "project-details"
    ? PROJECT_DETAILS_FIELDS
    : stageId === "project-profile"
      ? PROJECT_PROFILE_FIELDS
      : null;
  if (!allowedFields || !Array.isArray(questions)) {
    return { ok: false, message: "This project information step is unavailable." };
  }

  const updates = {};
  for (const question of questions) {
    if (!allowedFields.includes(question.id)) {
      return { ok: false, message: "A project field could not be matched safely." };
    }
    if (["deliberately-skipped", "not-applicable", "not-yet-answered"].includes(question.status)) {
      if (question.required) {
        return { ok: false, message: `Complete “${question.label}” before continuing.` };
      }
      continue;
    }
    if (!questionValueIsValid(question)) {
      return { ok: false, message: `Review and confirm “${question.label}” before continuing.` };
    }
    updates[question.id] = question.status === "unknown"
      ? ""
      : question.type === "number"
        ? String(question.value).trim()
        : String(question.value).trim();
  }

  if (
    stageId === "project-details" &&
    !hasProjectIdentity &&
    !String(updates.projectName ?? project.projectName ?? "").trim()
  ) {
    return { ok: false, message: "Add a project name before continuing." };
  }

  for (const field of allowedFields) {
    if (
      Object.prototype.hasOwnProperty.call(updates, field) &&
      normalizedComparison(project[field]) !== normalizedComparison(expectedProjectValues[field])
    ) {
      return {
        ok: false,
        message: `The saved ${field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)} changed while this card was open. Review the current project information and try again.`,
      };
    }
  }

  return {
    ok: true,
    project: { ...project, ...updates },
    updates,
    updatedFields: Object.keys(updates),
  };
}
