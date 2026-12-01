import test from "node:test";
import assert from "node:assert/strict";
import { submitConversationRequest } from "./conversationQsService.js";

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
      sourceReference: "document://doc-002#section=Concrete%20Schedule",
      location: { section: "Concrete Schedule" },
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
  assert.ok(conflict.sourceReferences.every(({ sourceReference }) =>
    typeof sourceReference === "string"
  ));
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
