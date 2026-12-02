import assert from "node:assert/strict";
import test from "node:test";
import { analyzeProjectProfile } from "./rulesEngine.js";
import { createConversationContext, adoptConfirmedProjectFacts } from "./conversationContinuity.js";
import { submitConversationRequest } from "./conversationQsService.js";
import {
  confirmGuidedPreparationAnswer,
  confirmGuidedPreparationExistingValue,
  createGuidedPreparationForIntent,
  skipGuidedPreparationQuestion,
  updateGuidedPreparationAnswer,
} from "./guidedPreparation.js";
import {
  applyGuidedProjectStageToModel,
  confirmAndAdvanceProjectPreparation,
  createProjectDetailsQuestions,
  createProjectProfileQuestions,
  PROJECT_PROFILE_OPTIONS,
  validateGuidedProjectContext,
} from "./guidedProjectStages.js";

const emptyProject = {
  projectName: "",
  location: "",
  area: "",
  currency: "R",
  projectType: "",
  buildingCategory: "",
  constructionMethod: "",
  qualityLevel: "",
};

function confirmed(id, value, type = "text", options = []) {
  return {
    id,
    label: id,
    type,
    value,
    options,
    status: "confirmed-by-user",
    source: "user",
    userConfirmed: true,
  };
}

test("Project Details requires a name only for an unidentified new project", () => {
  const newProjectQuestions = createProjectDetailsQuestions(emptyProject);
  const existingProjectQuestions = createProjectDetailsQuestions(
    { ...emptyProject, projectName: "Existing House" },
    { hasProjectIdentity: true }
  );
  assert.equal(newProjectQuestions.find(({ id }) => id === "projectName").required, true);
  assert.equal(existingProjectQuestions.find(({ id }) => id === "projectName").required, false);
  assert.equal(existingProjectQuestions.find(({ id }) => id === "projectName").existingValue, "Existing House");
  assert.equal(newProjectQuestions.find(({ id }) => id === "area").required, false);
});

test("a BOQ request progresses from introduction to Project Details, then Project Profile only after confirmation", () => {
  let initial = createGuidedPreparationForIntent({ intentId: "boq-preparation" }, {
    projectIdentity: null,
    projectSessionId: "draft-session",
    boqVersionId: "version-1",
    projectValues: emptyProject,
  }, { sessionId: "progression-test" });
  assert.equal(initial.currentStageId, "welcome");
  assert.equal(initial.stages["project-details"].status, "not-started");
  assert.equal(initial.stages["project-profile"].status, "not-started");
  initial = skipGuidedPreparationQuestion(initial, {
    sessionId: initial.sessionId,
    cardId: initial.activeCardId,
    questionId: "starting-note",
  });
  const afterWelcome = confirmAndAdvanceProjectPreparation(initial, {
    sessionId: initial.sessionId,
    cardId: initial.activeCardId,
  });
  assert.equal(afterWelcome.currentStageId, "project-details");
  assert.equal(afterWelcome.stages["project-details"].status, "in-progress");
  assert.equal(afterWelcome.stages["project-profile"].status, "not-started");
  assert.deepEqual(afterWelcome.cards[0].questions[0].status, "deliberately-skipped");

  let details = afterWelcome;
  const cardId = details.activeCardId;
  details = updateGuidedPreparationAnswer(details, {
    sessionId: details.sessionId,
    cardId,
    questionId: "projectName",
    value: "Riverside House",
  });
  details = confirmGuidedPreparationAnswer(details, {
    sessionId: details.sessionId,
    cardId,
    questionId: "projectName",
  });
  for (const questionId of ["location", "area"]) {
    details = skipGuidedPreparationQuestion(details, {
      sessionId: details.sessionId,
      cardId,
      questionId,
    });
  }
  details = confirmGuidedPreparationExistingValue(details, {
    sessionId: details.sessionId,
    cardId,
    questionId: "currency",
  });
  const afterDetails = confirmAndAdvanceProjectPreparation(details, {
    sessionId: details.sessionId,
    cardId,
  });
  assert.equal(afterDetails.stages["project-details"].status, "complete");
  assert.equal(afterDetails.currentStageId, "project-profile");
  assert.equal(afterDetails.stages["project-profile"].status, "in-progress");
});

test("Project Details validates positive numeric areas and leaves optional blanks alone", () => {
  const questions = createProjectDetailsQuestions(emptyProject);
  const result = applyGuidedProjectStageToModel({
    project: emptyProject,
    expectedProjectValues: emptyProject,
    stageId: "project-details",
    questions: [
      confirmed("projectName", "  Riverside House  "),
      { id: "location", status: "deliberately-skipped", value: "" },
      { id: "area", status: "deliberately-skipped", value: "" },
      confirmed("currency", "R", "select", questions.find(({ id }) => id === "currency").options),
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.projectName, "Riverside House");
  assert.equal(result.project.location, "");
  assert.equal(result.project.area, "");
  assert.equal(result.project.currency, "R");

  const badArea = applyGuidedProjectStageToModel({
    project: emptyProject,
    expectedProjectValues: emptyProject,
    stageId: "project-details",
    questions: [
      confirmed("projectName", "Riverside House"),
      confirmed("area", "0", "number"),
    ],
  });
  assert.equal(badArea.ok, false);
  assert.match(badArea.message, /area/i);
});

test("existing project values require explicit confirmation and skipped fields are not overwritten", () => {
  const project = { ...emptyProject, projectName: "Saved House", location: "Durban" };
  const questions = createProjectDetailsQuestions(project, { hasProjectIdentity: true });
  const notConfirmed = applyGuidedProjectStageToModel({
    project,
    expectedProjectValues: project,
    stageId: "project-details",
    questions: [
      { ...questions[0], status: "existing-project-unconfirmed", value: "Saved House", userConfirmed: false },
      { ...questions[1], status: "deliberately-skipped", value: "Durban" },
    ],
    hasProjectIdentity: true,
  });
  assert.equal(notConfirmed.ok, false);

  const confirmedExisting = applyGuidedProjectStageToModel({
    project,
    expectedProjectValues: project,
    stageId: "project-details",
    questions: [
      { ...questions[0], status: "confirmed-by-user", value: "Saved House", source: "existing-project", userConfirmed: true },
      { ...questions[1], status: "deliberately-skipped", value: "Durban", source: "existing-project" },
    ],
    hasProjectIdentity: true,
  });
  assert.equal(confirmedExisting.ok, true);
  assert.equal(confirmedExisting.project.projectName, "Saved House");
  assert.equal(confirmedExisting.project.location, "Durban");
});

test("unsupported project profile values are not offered and supported values map unchanged", () => {
  const questions = createProjectProfileQuestions(emptyProject);
  const choices = Object.fromEntries(questions.map(({ id, options }) => [
    id,
    options[0].value,
  ]));
  const assessed = analyzeProjectProfile(choices).constructionIntelligence.normalizedProfile;
  assert.deepEqual(assessed, choices);
  assert.equal(PROJECT_PROFILE_OPTIONS.buildingCategory.some(({ value }) => value === "Townhouse"), false);
  assert.equal(PROJECT_PROFILE_OPTIONS.projectType.some(({ value }) => value === "Other"), false);

  const result = applyGuidedProjectStageToModel({
    project: emptyProject,
    expectedProjectValues: emptyProject,
    stageId: "project-profile",
    questions: Object.entries(choices).map(([id, value]) => {
      const question = questions.find((entry) => entry.id === id);
      return confirmed(id, value, "select", question.options);
    }),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.fromEntries(Object.keys(choices).map((field) => [field, result.project[field]])), choices);
});

test("unknown profile choices clear values explicitly without claiming confirmation of a specification", () => {
  const project = { ...emptyProject, constructionMethod: "Brick and mortar" };
  const question = createProjectProfileQuestions(project).find(({ id }) => id === "constructionMethod");
  const result = applyGuidedProjectStageToModel({
    project,
    expectedProjectValues: project,
    stageId: "project-profile",
    questions: [{
      ...question,
      value: null,
      status: "unknown",
      source: "user",
      userConfirmed: true,
    }],
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.constructionMethod, "");
  assert.equal(question.allowUnknown, true);
});

test("confirmed guided values become the next conversation's project context without a conflict", () => {
  const projectSnapshot = {
    ...emptyProject,
    projectName: "Riverside House",
    location: "Durban",
    area: "148.5",
    projectType: "Residential",
  };
  const context = adoptConfirmedProjectFacts(createConversationContext(), {
    projectSnapshot,
    confirmedValues: {
      projectName: "Riverside House",
      location: "Durban",
      area: "148.5",
      projectType: "Residential",
    },
  });
  assert.equal(context.projectFactLedger.projectName.userConfirmationStatus, "confirmed-by-user");
  const result = submitConversationRequest({
    text: "Assess the scope of work for this project.",
    projectContext: projectSnapshot,
    existingItems: [],
    existingSections: [],
    conversationContext: context,
  });
  assert.equal(result.conversationContext.projectContextSnapshot.projectName, "Riverside House");
  assert.equal(result.conversationContext.projectContextSnapshot.location, "Durban");
  assert.equal(result.conversationContext.projectInformation.area, "148.5");
  assert.equal(result.conversationContext.projectFactLedger.projectType.value, "Residential");
  assert.equal(result.conversationContext.projectConflicts.length, 0);
});

test("concurrent project edits and fields outside the selected stage are rejected", () => {
  const changedProject = { ...emptyProject, location: "Cape Town" };
  const stale = applyGuidedProjectStageToModel({
    project: changedProject,
    expectedProjectValues: emptyProject,
    stageId: "project-details",
    questions: [confirmed("location", "Durban")],
    hasProjectIdentity: true,
  });
  assert.equal(stale.ok, false);
  assert.match(stale.message, /changed while this card was open/);

  const wrongStage = applyGuidedProjectStageToModel({
    project: emptyProject,
    expectedProjectValues: emptyProject,
    stageId: "project-details",
    questions: [confirmed("constructionMethod", "Steel structure")],
  });
  assert.equal(wrongStage.ok, false);
});

test("project session, identity, BOQ version and draft safeguards reject stale application", () => {
  const sessionContext = {
    projectIdentity: "project-a",
    projectSessionId: "session-a",
    boqVersionId: "version-a",
  };
  const current = {
    sessionContext,
    projectIdentity: "project-a",
    projectSessionId: "session-a",
    boqVersionId: "version-a",
    workflowStatus: "draft",
  };
  assert.equal(validateGuidedProjectContext(current).ok, true);
  assert.equal(validateGuidedProjectContext({ ...current, projectIdentity: "project-b" }).ok, false);
  assert.equal(validateGuidedProjectContext({ ...current, projectSessionId: "session-b" }).ok, false);
  assert.equal(validateGuidedProjectContext({ ...current, boqVersionId: "version-b" }).ok, false);
  assert.equal(validateGuidedProjectContext({ ...current, historicalVersionSelected: true }).ok, false);
  assert.equal(validateGuidedProjectContext({ ...current, workflowStatus: "issued" }).ok, false);
});
