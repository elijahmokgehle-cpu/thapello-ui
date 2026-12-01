import test from "node:test";
import assert from "node:assert/strict";
import { submitConversationRequest } from "./conversationQsService.js";
import { confirmProjectFact } from "./conversationContinuity.js";
import { getConfirmedBoqScopeHandoff } from "../boq/conversationScopeHandoff.js";

test("adapter submits a supported natural-language BOQ request to the existing task engine", () => {
  const result = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
    projectContext: {
      projectName: "Riverside House",
      projectType: "Residential",
      buildingCategory: "House",
    },
  });

  assert.equal(result.understood.taskId, "boq-preparation");
  assert.equal(result.understood.resolution, "deterministic-request-match");
  assert.equal(result.capability.coverage, "partial");
});

test("conversation BOQ assessment uses only the explicitly selected structure", () => {
  const result = submitConversationRequest({
    text: "Prepare a BOQ. Scope of work: replace the roof covering.",
    projectContext: {
      projectName: "Riverside House",
      area: "280",
      location: "Johannesburg",
      projectType: "Residential",
      buildingCategory: "House",
      selectedBoqStructureId: "flat-manual",
    },
  });

  assert.equal(result.understood.taskId, "boq-preparation");
  assert.notEqual(
    result.results.task.generation.status,
    "structure-selection-required"
  );
  assert.equal(
    getConfirmedBoqScopeHandoff({
      result,
      projectFactLedger: result.conversationContext.projectFactLedger,
    }),
    null
  );
});

test("adapter preserves missing-information and clarification responses", () => {
  const result = submitConversationRequest({
    text: "Prepare a BOQ.",
  });

  assert.equal(result.status, "request-information");
  assert.ok(result.missingInformation.length > 0);
  assert.ok(result.limitations.length > 0);

  const clarification = submitConversationRequest({
    text: "Review tender documents for scope gaps.",
  });
  assert.equal(clarification.status, "clarification-required");
  assert.ok(clarification.understood.candidateTasks.length > 0);
});

test("adapter preserves unsupported tender-task status", () => {
  const result = submitConversationRequest({
    text: "Tender analysis.",
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.understood.taskId, "tender-analysis");
  assert.equal(result.capability.coverage, "unsupported");
});

test("adapter rejects empty input safely", () => {
  const result = submitConversationRequest({ text: "  " });

  assert.equal(result.status, "invalid-input");
  assert.equal(result.understood.taskId, null);
  assert.match(result.limitations[0], /empty/i);
});

test("adapter rejects malformed context shapes", () => {
  assert.throws(
    () => submitConversationRequest({
      text: "Assess scope.",
      projectContext: "not-an-object",
    }),
    /projectContext/
  );
});

function syntheticDocument(overrides = {}) {
  return {
    documentId: "doc-001",
    originalFilename: "Architectural Specification.pdf",
    fileFormat: "pdf",
    extractionStatus: "processed",
    extractedContent: [{
      id: "doc-001:block:1",
      kind: "paragraph",
      text: "Concrete strength: 30 MPa.",
      sourceReference: "document://doc-001#page=3",
      location: { page: 3 },
    }],
    warnings: [],
    unsupportedContent: [],
    limitations: ["Text extraction is not verification."],
    ...overrides,
  };
}

test("shared document context reaches a document-supported QS task with source traceability", () => {
  const document = syntheticDocument();
  const result = submitConversationRequest({
    text: "Review the documents I uploaded.",
    taskId: "construction-document-review",
    documentContext: {
      status: "available",
      documents: [document],
    },
  });

  assert.equal(result.documentContext.status, "partially-extracted");
  assert.ok(
    result.documentReview.categories.some((category) =>
      category.statements.some((statement) =>
        statement.filename === "Architectural Specification.pdf" &&
        statement.sourceReference === "document://doc-001#page=3"
      )
    )
  );
});

test("conflicting document findings retain both source references", () => {
  const first = syntheticDocument();
  const second = syntheticDocument({
    documentId: "doc-002",
    originalFilename: "Structural Schedule.docx",
    fileFormat: "docx",
    extractedContent: [{
      id: "doc-002:block:1",
      kind: "table-row",
      text: "Concrete strength: 25 MPa.",
      sourceReference: "document://doc-002#table=1&row=2&documentOrder=2",
      location: { table: 1, row: 2, documentOrder: 2 },
    }],
  });
  const result = submitConversationRequest({
    text: "Are there conflicting concrete specifications?",
    taskId: "construction-document-review",
    documentContext: {
      status: "available",
      documents: [first, second],
    },
  });

  const conflict = result.documentReview.findings.find(
    ({ kind }) => kind === "possible-conflict"
  );
  assert.ok(conflict);
  assert.equal(conflict.evidenceStatus, "extracted-unverified");
  assert.equal(conflict.sourceReferences.length, 2);
  assert.deepEqual(
    conflict.sourceReferences.map(({ documentId }) => documentId).sort(),
    ["doc-001", "doc-002"]
  );
  assert.ok(conflict.sourceReferences.every(({ sourceReference }) =>
    typeof sourceReference === "string" &&
    sourceReference.startsWith(`document://${sourceReference.includes("doc-002") ? "doc-002" : "doc-001"}#`)
  ));
  assert.equal(conflict.selectedSource, undefined);
  assert.equal(
    conflict.sourceReferences.every(
      ({ userConfirmationStatus }) => userConfirmationStatus === "unconfirmed"
    ),
    true
  );
});

test("document context never supplies evidence when no document exists", () => {
  const result = submitConversationRequest({
    text: "Review the documents I uploaded.",
    documentContext: {
      status: "not-supplied",
      documents: [],
    },
  });

  assert.equal(result.documentContext.status, "not-supplied");
  assert.equal(result.documentReview.findings.length, 0);
  assert.ok(result.limitations.some((limitation) =>
    /No project documents have been supplied/i.test(limitation)
  ));
});

test("processing and failed document states are not presented as reviewed evidence", () => {
  for (const status of ["processing", "failed", "rejected-or-failed"]) {
    const result = submitConversationRequest({
      text: "Review documents for exclusions.",
      taskId: "construction-document-review",
      documentContext: {
        status,
        documents: status === "rejected-or-failed"
          ? [syntheticDocument({ extractionStatus: "rejected" })]
          : [],
      },
    });
    assert.equal(result.documentReview.findings.length, 0);
    assert.ok(result.limitations.some((limitation) =>
      /documents|document/i.test(limitation)
    ));
  }
});

test("unsupported tender requests do not claim document analysis", () => {
  const result = submitConversationRequest({
    text: "Analyse the tender documents.",
    documentContext: {
      status: "available",
      documents: [syntheticDocument()],
    },
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.documentReview.findings.length, 0);
});

test("removed and reset document context cannot retain stale evidence", () => {
  const removed = submitConversationRequest({
    text: "Review uploaded documents.",
    taskId: "construction-document-review",
    documentContext: {
      status: "not-supplied",
      documents: [],
    },
  });
  assert.equal(removed.documentContext.documents.length, 0);
  assert.equal(removed.documentReview.findings.length, 0);

  const reset = submitConversationRequest({
    text: "Review uploaded documents.",
    taskId: "construction-document-review",
    documentContext: {
      sessionKey: 2,
      status: "not-supplied",
      documents: [],
    },
  });
  assert.equal(reset.documentContext.sessionKey, 2);
  assert.equal(reset.documentReview.findings.length, 0);
});

test("continuing service retains the original task objective and established answers", () => {
  const first = submitConversationRequest({
    text: "Help me prepare a BOQ for a residential building.",
  });
  const firstContext = first.conversationContext;

  const second = submitConversationRequest({
    text: "Johannesburg, approximately 280 square metres.",
    conversationContext: {
      ...firstContext,
      outstandingQuestions: [
        { fieldId: "location", question: "Provide project location." },
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
    },
  });

  assert.equal(second.conversationContext.originalRequest,
    "Help me prepare a BOQ for a residential building.");
  assert.equal(second.conversationContext.establishedAnswers.location, "Johannesburg");
  assert.equal(second.conversationContext.establishedAnswers.area, "280");
  assert.equal(second.conversationContext.taskId, "boq-preparation");
});

test("partial clarification preserves unanswered requirements", () => {
  const result = submitConversationRequest({
    text: "Johannesburg",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      taskLabel: "BOQ preparation and generation",
      projectInformation: {},
      history: [],
      outstandingQuestions: [
        { fieldId: "location", question: "Provide project location." },
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: {},
      answerHistory: [],
    },
  });

  assert.equal(result.conversationContext.establishedAnswers.location, "Johannesburg");
  assert.equal(result.conversationContext.establishedAnswers.area, undefined);
});

test("correction replaces area while retaining earlier history", () => {
  const result = submitConversationRequest({
    text: "Correction: the floor area is 310 square metres, not 280.",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      outstandingQuestions: [
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: { area: "280" },
      history: [],
      answerHistory: [],
    },
  });

  assert.equal(result.conversationContext.establishedAnswers.area, "310");
  assert.equal(result.conversationContext.answerHistory.at(-1).previousValue, "280");
});

test("task change clears incompatible task-specific answers", () => {
  const result = submitConversationRequest({
    text: "Actually, I want to analyse a contractor's tender quotation.",
    conversationContext: {
      originalRequest: "Prepare a BOQ.",
      taskId: "boq-preparation",
      taskLabel: "BOQ preparation",
      projectInformation: { area: "280", location: "Johannesburg" },
      outstandingQuestions: [
        { fieldId: "area", question: "Provide approximate floor area." },
      ],
      establishedAnswers: { area: "280", location: "Johannesburg" },
      history: [],
      answerHistory: [],
    },
  });

  assert.equal(result.status, "unsupported");
  assert.equal(result.understood.taskId, "tender-analysis");
  assert.deepEqual(result.conversationContext.establishedAnswers, {});
});

test("professional project briefs retain explicit message facts with user-supplied provenance", () => {
  const result = submitConversationRequest({
    text: "Prepare a project brief. Project name: Riverside Clinic. Scope is replace the roof covering.",
    projectContext: {},
  });

  assert.equal(result.conversationContext.projectInformation.projectName, "Riverside Clinic");
  assert.equal(
    result.conversationContext.projectInformation.scopeDescription,
    "replace the roof covering"
  );
  assert.equal(
    result.conversationContext.projectFactLedger.projectName.status,
    "user-provided"
  );
  assert.equal(
    result.conversationContext.projectFactLedger.projectName.verificationStatus,
    "not-independently-verified"
  );
});

function createScopeConflictConversation() {
  const first = submitConversationRequest({
    text: "Prepare a BOQ. Scope of work: replace the roof covering.",
  });
  const second = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining.",
    conversationContext: first.conversationContext,
  });
  return { first, second };
}

test("a later BOQ task assesses persistent scope conflicts and blocks scope-based generation", () => {
  const { first, second } = createScopeConflictConversation();
  const third = submitConversationRequest({
    text: "Prepare a BOQ.",
    conversationContext: second.conversationContext,
  });
  const scopeRequirement = third.informationAssessment.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const scopeRecords = third.informationAssessment.evidenceRegister.filter(
    ({ fieldId }) => fieldId === "scopeDescription"
  );

  assert.equal(first.conversationContext.projectInformation.scopeDescription,
    "replace the roof covering");
  assert.deepEqual(
    second.conversationContext.projectFactLedger.scopeDescription.conflictingValues
      .map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(second.conversationContext.projectInformation.scopeDescription, undefined);
  assert.equal(second.conversationContext.projectConflicts.length, 1);
  assert.equal(third.conversationContext.projectConflicts.length, 1);
  assert.equal(third.conversationContext.projectInformation.scopeDescription, undefined);
  assert.equal(scopeRequirement.status, "conflicting");
  assert.equal(scopeRequirement.sufficientForRequestedTask, false);
  assert.deepEqual(scopeRecords.map(({ value }) => value), [
    "replace the roof covering",
    "replace the ceiling lining",
  ]);
  assert.equal(third.status, "request-information");
  assert.equal(third.blockedByProjectConflicts, true);
  assert.equal(
    third.results.task.status,
    "blocked-conflicting-project-information"
  );
  assert.equal(third.results.task.generation, undefined);
  assert.match(third.conversationResponse.followUp, /roof covering/);
  assert.match(third.conversationResponse.followUp, /ceiling lining/);
});

test("an unrelated conversational turn does not clear an unresolved conflict", () => {
  const { second } = createScopeConflictConversation();
  const unrelated = submitConversationRequest({
    text: "What does a quantity surveyor do?",
    conversationContext: second.conversationContext,
  });

  assert.equal(
    unrelated.conversationContext.projectFactLedger.scopeDescription.status,
    "conflicting-user-statement"
  );
  assert.equal(unrelated.conversationContext.projectConflicts.length, 1);
  assert.equal(unrelated.conversationContext.projectInformation.scopeDescription, undefined);
});

test("repeating either disputed scope value does not silently resolve the conflict", () => {
  const { second } = createScopeConflictConversation();
  for (const repeatedValue of [
    "replace the roof covering",
    "replace the ceiling lining",
  ]) {
    const repeatedMessage = `Scope of work: ${repeatedValue}.`;
    const repeated = submitConversationRequest({
      text: repeatedMessage,
      conversationContext: second.conversationContext,
    });
    const fact = repeated.conversationContext.projectFactLedger.scopeDescription;

    assert.equal(fact.status, "conflicting-user-statement");
    assert.deepEqual(
      fact.conflictingValues.map(({ value }) => value),
      ["replace the roof covering", "replace the ceiling lining"]
    );
    assert.deepEqual(
      fact.conflictHistory.map(({ message }) => message),
      [
        "Prepare a BOQ. Scope of work: replace the roof covering.",
        "Scope of work: replace the ceiling lining.",
        repeatedMessage,
      ]
    );
    assert.equal(fact.resolutionHistory, undefined);
    assert.equal(repeated.conversationContext.projectInformation.scopeDescription, undefined);
  }
});

test("an ambiguous field-specific resolution attempt retains the conflict and asks a targeted question", () => {
  const { second } = createScopeConflictConversation();
  const ambiguous = submitConversationRequest({
    text: "Correction: Scope of work: either replace the roof covering or replace the ceiling lining.",
    conversationContext: second.conversationContext,
  });
  const fact = ambiguous.conversationContext.projectFactLedger.scopeDescription;

  assert.equal(fact.status, "conflicting-user-statement");
  assert.equal(fact.resolutionHistory, undefined);
  assert.equal(fact.resolutionAttempts.length, 1);
  assert.match(ambiguous.conversationResponse.followUp, /Which value should I use for scopeDescription/);
  assert.equal(ambiguous.conversationContext.projectInformation.scopeDescription, undefined);
});

test("explicit field-specific resolution affects only that conflict and remains unconfirmed and unverified", () => {
  const first = submitConversationRequest({
    text: "Prepare a BOQ. Project name: Riverside Clinic. Scope of work: replace the roof covering. Project location: Gqeberha.",
  });
  const second = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining. Project location: Pretoria.",
    conversationContext: first.conversationContext,
  });
  const resolved = submitConversationRequest({
    text: "Correction: Scope of work: replace the ceiling lining.",
    conversationContext: second.conversationContext,
  });
  const scopeFact = resolved.conversationContext.projectFactLedger.scopeDescription;
  const locationFact = resolved.conversationContext.projectFactLedger.location;

  assert.equal(scopeFact.status, "user-corrected");
  assert.equal(scopeFact.conflictResolutionStatus, "resolved-by-user");
  assert.equal(scopeFact.value, "replace the ceiling lining");
  assert.deepEqual(
    scopeFact.conflictingValues.map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(
    resolved.conversationContext.projectInformation.projectName,
    "Riverside Clinic"
  );
  assert.equal(scopeFact.userConfirmationStatus, "unconfirmed");
  assert.equal(scopeFact.verificationStatus, "not-independently-verified");
  assert.equal(scopeFact.resolutionHistory.at(-1).message,
    "Correction: Scope of work: replace the ceiling lining.");
  assert.equal(
    resolved.conversationContext.answerHistory.at(-1).source,
    "user-conflict-resolution"
  );
  assert.equal(locationFact.status, "conflicting-user-statement");
  assert.equal(resolved.conversationContext.projectConflicts.length, 1);
  assert.equal(
    resolved.conversationContext.projectConflicts[0].field,
    "location"
  );

  const repeatedResolution = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining.",
    conversationContext: resolved.conversationContext,
  });
  assert.deepEqual(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .conflictingValues.map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .resolutionHistory.length,
    1
  );
  assert.equal(
    repeatedResolution.conversationContext.projectFactLedger.scopeDescription
      .conflictResolutionStatus,
    "resolved-by-user"
  );

  const explicitlyConfirmed = confirmProjectFact(
    repeatedResolution.conversationContext,
    "scopeDescription"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.scopeDescription.userConfirmationStatus,
    "confirmed-by-user"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.scopeDescription.verificationStatus,
    "not-independently-verified"
  );
  assert.equal(
    explicitlyConfirmed.projectFactLedger.location.userConfirmationStatus,
    "unconfirmed"
  );
});
