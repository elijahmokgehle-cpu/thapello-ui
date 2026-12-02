function latestCard(session, stageId) {
  return session?.cards?.findLast((card) => card.stageId === stageId) || null;
}

function answerSummary(question) {
  if (!question) return { status: "not supplied", value: null };
  if (question.status === "unknown") return { status: "unknown", value: null };
  if (question.status === "deliberately-skipped") {
    return { status: "skipped", value: question.value || null };
  }
  if (!question.userConfirmed) return { status: "unconfirmed", value: question.value || null };
  return {
    status: question.source === "suggested" ? "suggested and accepted by user" : "confirmed by user",
    value: question.value,
  };
}

export function buildGuidedPreparationSummary(session) {
  const details = latestCard(session, "project-details");
  const profile = latestCard(session, "project-profile");
  const detailsById = Object.fromEntries((details?.questions || []).map((question) => [question.id, question]));
  const profileById = Object.fromEntries((profile?.questions || []).map((question) => [question.id, question]));
  const projectFields = [
    ["Project name", detailsById.projectName],
    ["Location", detailsById.location],
    ["Building area", detailsById.area],
    ["Project type", profileById.projectType],
    ["Building category", profileById.buildingCategory],
    ["Construction method", profileById.constructionMethod],
    ["Quality level", profileById.qualityLevel],
  ].map(([label, question]) => ({ label, ...answerSummary(question) }));
  const categories = session?.context?.constructionSelections?.categories || [];
  const selected = categories.filter(({ status }) => status === "included");
  const excluded = categories.filter(({ status }) => status === "excluded");
  const skipped = categories.filter(({ status }) => status === "deliberately-skipped");
  const unreviewed = categories.filter(({ status }) => status === "not-yet-reviewed");
  const specifications = selected.map((category) => ({
    category: category.label,
    status: category.specificationStatus,
    value: category.specification,
    catalogueSupport: category.catalogueSupport,
    requiresProfessionalConfirmation: category.requiresProfessionalConfirmation,
  }));
  const catalogueGaps = categories
    .filter(({ status, catalogueSupport }) => status === "included" && catalogueSupport === "gap")
    .map(({ label }) => label);
  return {
    projectFields,
    selectedCategories: selected.map(({ label }) => label),
    excludedCategories: excluded.map(({ label }) => label),
    skippedCategories: skipped.map(({ label }) => label),
    unreviewedCategories: unreviewed.map(({ label }) => label),
    specifications,
    catalogueGaps,
    assumptions: [
      "The proposed BOQ will be preliminary and based only on confirmed project information, selected categories, available catalogue definitions, and your reviewed scope.",
      "Catalogue definitions are provisional where indicated. This preparation does not establish complete scope, measured quantities, technical design, market pricing, or professional approval.",
    ],
  };
}

export function createGuidedPreparationReviewQuestion(session) {
  return {
    id: "preparation-review-decision",
    type: "single-choice",
    label: "Would you like to continue to BOQ generation?",
    helpText: "Review the project details and category status below. You can revise an earlier stage before proceeding.",
    required: true,
    options: [
      { value: "proceed", label: "Continue to generation choices" },
      { value: "not-yet", label: "Not yet — I want to revise the preparation" },
    ],
    summary: buildGuidedPreparationSummary(session),
  };
}

export function createBoqGenerationQuestion() {
  return {
    id: "boq-generation-decision",
    type: "single-choice",
    label: "Generate a preliminary BOQ from the reviewed scope?",
    helpText: "The result will be a draft for your review in the existing BOQ workspace. No quantities or rates will be invented.",
    required: true,
    options: [
      { value: "generate", label: "Yes, prepare reviewed catalogue suggestions" },
      { value: "not-yet", label: "Not yet" },
    ],
  };
}

export function createBenchmarkRateDecisionQuestion() {
  return {
    id: "benchmark-rate-decision",
    type: "single-choice",
    label: "How should the BOQ handle rates?",
    helpText: "No verified benchmark-rate dataset is currently connected to guided BOQ generation. Unsupported items will remain unpriced; this choice will not create or verify a market rate.",
    required: true,
    options: [
      { value: "without-rates", label: "Generate without rates" },
      { value: "supported-rates", label: "Use supported indicative rates where available" },
    ],
  };
}

export function createBoqHandoffConfirmationQuestion() {
  return {
    id: "boq-handoff-confirmation",
    type: "single-choice",
    label: "Confirm the BOQ workspace handoff",
    helpText: "Only rule-matched catalogue suggestions will be prepared. Review each suggestion before adding it to the BOQ. Existing rows remain unchanged.",
    required: true,
    options: [{ value: "confirm-handoff", label: "Prepare suggestions and open the BOQ workspace" }],
  };
}

export function buildGuidedScopeDescription(selections = {}) {
  const categories = Array.isArray(selections.categories) ? selections.categories : [];
  const included = categories.filter(({ status }) => status === "included");
  const lines = included.map((category) => {
    const spec = category.specificationStatus === "confirmed-by-user" && category.specification
      ? ` — user-provided preliminary information: ${category.specification}`
      : "";
    return `${category.label}${spec}`;
  });
  return lines.join("\n");
}
