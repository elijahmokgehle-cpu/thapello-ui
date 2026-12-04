import test from "node:test";
import assert from "node:assert/strict";
import {
  assessProjectInformation,
  getInformationAccessFramework,
  listInformationTaskRequirements,
  validateInformationRecord,
} from "./informationIntelligence.js";
import { suggestBoqItemsForScope } from "../boq/generateBoqItems.js";

test("publishes task-specific requirements and distinguishes essential, conditional, and optional inputs", () => {
  const tasks = listInformationTaskRequirements();

  assert.deepEqual(
    tasks.map(({ id }) => id),
    [
      "boq-preparation",
      "scope-assessment",
      "construction-document-review",
      "quantity-measurement",
      "rate-analysis",
      "cost-estimating",
      "cost-planning-control",
      "tender-analysis",
      "preliminaries-assessment",
      "commercial-cost-risk-review",
    ]
  );
  assert.ok(
    tasks.every(({ requirements }) =>
      requirements.every(({ importance }) =>
        ["essential", "conditional", "optional"].includes(importance)
      )
    )
  );
  assert.ok(
    tasks
      .find(({ id }) => id === "boq-preparation")
      .requirements.some(
        ({ field, importance }) =>
          field === "projectName" && importance === "optional"
      )
  );
  assert.ok(
    tasks
      .find(({ id }) => id === "boq-preparation")
      .requirements.some(
        ({ field, importance }) =>
          field === "structuralDrawings" && importance === "conditional"
      )
  );
});

test("access framework separates source category, availability, connection, retrieval, and verification", () => {
  const framework = getInformationAccessFramework();
  const sourceById = Object.fromEntries(
    framework.categories.flatMap(({ sources }) =>
      sources.map((source) => [source.id, source])
    )
  );

  assert.equal(sourceById["application-project-inputs"].connected, true);
  assert.equal(sourceById["project-document-ingestion"].categoryAvailable, true);
  assert.equal(sourceById["project-document-ingestion"].sourceAvailable, true);
  assert.equal(sourceById["project-document-ingestion"].connected, true);
  assert.equal(
    sourceById["project-document-ingestion"].retrievalStatus,
    "client-side-upload-available; contents-session-only"
  );
  assert.equal(sourceById["project-document-ingestion"].limitations.length, 2);
  assert.equal(sourceById["external-research"].connected, false);
  assert.match(
    sourceById["starter-catalogue"].retrievalStatus,
    /cited-original-not-retrieved/
  );
  assert.equal(sourceById["starter-catalogue"].connected, true);
  assert.equal(framework.externalResearchVerified, false);
});

test("missing essential information requests more information and does not invent a value", () => {
  const result = assessProjectInformation({ taskId: "boq-preparation" });
  const scope = result.requirements.find(
    ({ field }) => field === "scopeDescription"
  );

  assert.equal(result.status, "request-information");
  assert.equal(scope.status, "missing");
  assert.equal(scope.applicability, "applicable");
  assert.equal(scope.sufficientForRequestedTask, false);
  assert.ok(result.questions.some(({ fieldId }) => fieldId === "scopeDescription"));
  assert.deepEqual(result.confirmedInformation, []);
  assert.ok(
    result.optionalInformationNotProvided.some(
      ({ field }) => field === "projectName"
    )
  );
  assert.equal(
    result.questions.some(({ fieldId }) => fieldId === "projectName"),
    false
  );
});

test("conditional requirements stay unforced unless a relevance signal or supplied information applies them", () => {
  const withoutSignal = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: { scopeDescription: "Describe the proposed work." },
  });
  const drawingsWithoutSignal = withoutSignal.requirements.find(
    ({ field }) => field === "architecturalDrawings"
  );
  assert.equal(drawingsWithoutSignal.status, "conditional-not-assessed");
  assert.equal(drawingsWithoutSignal.applicability, "not-determined");

  const withSignal = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: { scopeDescription: "Describe the proposed work." },
    relevanceSignals: ["building-project"],
  });
  const missingDrawings = withSignal.requirements.find(
    ({ field }) => field === "architecturalDrawings"
  );
  assert.equal(missingDrawings.status, "conditional-not-assessed");
  assert.equal(missingDrawings.importance, "conditional");
  assert.equal(
    withSignal.questions.some(
      ({ fieldId }) => fieldId === "architecturalDrawings"
    ),
    false
  );
});

test("explicitly supplied and verified information retains source traceability", () => {
  const record = {
    id: "doc-arch-001",
    fieldId: "architecturalDrawings",
    description: "Architectural drawing set",
    value: "Drawing set A-001, revision C",
    sourceCategory: "project-document",
    sourceReference: "project://documents/A-001",
    projectId: "project-1",
    documentVersion: "Revision C",
    documentLocation: "A-001",
    pageOrSection: "Sheet 1",
    retrievedAt: "2026-11-18T10:00:00+02:00",
    verificationStatus: "verified",
    evidenceClass: "document-retrieved",
    relatedTasks: ["boq-preparation"],
    relatedActivityIds: ["activity:ZA-GB-MAS-001"],
  };
  const result = assessProjectInformation({
    taskId: "boq-preparation",
    projectId: "project-1",
    projectInformation: { scopeDescription: "Residential building." },
    informationRecords: [record],
    relevanceSignals: ["building-project"],
  });
  const drawingRequirement = result.requirements.find(
    ({ field }) => field === "architecturalDrawings"
  );
  const evidence = result.evidenceRegister.find(({ id }) => id === record.id);

  assert.equal(drawingRequirement.status, "supplied");
  assert.equal(drawingRequirement.verificationStatus, "verified");
  assert.deepEqual(drawingRequirement.evidenceRecordIds, [record.id]);
  assert.equal(evidence.retrievalStatus, "retrieved");
  assert.equal(evidence.traceability.documentVersion, "Revision C");
  assert.equal(evidence.traceability.pageOrSection, "Sheet 1");
  assert.equal(result.confirmedInformation.some(({ id }) => id === record.id), true);
});

test("user confirmation remains separate from independent source verification", () => {
  const result = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: {
      scopeDescription: "Residential building.",
      location: "Gqeberha",
    },
    projectFactLedger: {
      scopeDescription: {
        userConfirmationStatus: "confirmed-by-user",
      },
      location: {
        userConfirmationStatus: "confirmed-by-user",
      },
    },
  });
  const scopeRequirement = result.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const locationRecord = result.evidenceRegister.find(
    ({ fieldId }) => fieldId === "location"
  );

  assert.equal(scopeRequirement.userConfirmationStatus, "confirmed-by-user");
  assert.equal(scopeRequirement.verificationStatus, "not-verified");
  assert.equal(scopeRequirement.sufficientForRequestedTask, false);
  assert.equal(locationRecord.userConfirmationStatus, "confirmed-by-user");
  assert.equal(locationRecord.recordVerificationStatus, "not-verified");
  assert.ok(result.userConfirmedInformation.some(
    ({ fieldId }) => fieldId === "location"
  ));
  assert.equal(result.confirmedInformation.some(
    ({ fieldId }) => fieldId === "location"
  ), false);
});

test("user-corrected project information stays distinct from confirmation and verification", () => {
  const result = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: {
      scopeDescription: "Residential building.",
      area: "310 square metres",
    },
    projectFactLedger: {
      scopeDescription: {
        status: "user-corrected",
        userConfirmationStatus: "unconfirmed",
        verificationStatus: "not-independently-verified",
      },
    },
  });
  const scopeRequirement = result.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const scopeRecord = result.evidenceRegister.find(
    ({ fieldId }) => fieldId === "scopeDescription"
  );

  assert.equal(scopeRequirement.userCorrectionStatus, "user-corrected");
  assert.equal(scopeRequirement.userConfirmationStatus, "unconfirmed");
  assert.equal(scopeRequirement.verificationStatus, "not-verified");
  assert.equal(scopeRecord.userCorrectionStatus, "user-corrected");
  assert.equal(scopeRecord.userConfirmationStatus, "unconfirmed");
  assert.equal(scopeRecord.recordVerificationStatus, "not-verified");
  assert.equal(
    result.userConfirmedInformation.some(({ fieldId }) => fieldId === "scopeDescription"),
    false
  );
});

test("unresolved project-fact conflicts produce conflicting evidence records instead of a selected value", () => {
  const result = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: {
      scopeDescription: "replace the roof covering",
      projectName: "Riverside Clinic",
    },
    projectFactLedger: {
      scopeDescription: {
        value: "replace the ceiling lining",
        previousValue: "replace the roof covering",
        status: "conflicting-user-statement",
        userConfirmationStatus: "unconfirmed",
        verificationStatus: "not-independently-verified",
        conflictingValues: [
          {
            value: "replace the roof covering",
            source: "user-message",
            message: "Scope of work: replace the roof covering.",
          },
          {
            value: "replace the ceiling lining",
            source: "user-message",
            message: "Scope of work: replace the ceiling lining.",
          },
        ],
      },
    },
  });
  const scope = result.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const scopeRecords = result.evidenceRegister.filter(
    ({ fieldId }) => fieldId === "scopeDescription"
  );

  assert.equal(scope.status, "conflicting");
  assert.equal(scope.sufficientForRequestedTask, false);
  assert.equal(
    result.evidenceRegister.some(({ id }) => id === "project-input:scopeDescription"),
    false
  );
  assert.deepEqual(
    scopeRecords.map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.deepEqual(
    scopeRecords.map(({ sourceMessage }) => sourceMessage),
    [
      "Scope of work: replace the roof covering.",
      "Scope of work: replace the ceiling lining.",
    ]
  );
  assert.ok(scopeRecords.every(({ sourceOrigin }) => sourceOrigin === "user-message"));
  assert.ok(scopeRecords.every(({ recordVerificationStatus }) =>
    recordVerificationStatus === "conflicted"
  ));
  assert.deepEqual(
    result.unresolvedProjectConflicts[0].values.map(({ message }) => message),
    [
      "Scope of work: replace the roof covering.",
      "Scope of work: replace the ceiling lining.",
    ]
  );
  assert.ok(result.questions.some(({ fieldId, question }) =>
    fieldId === "scopeDescription" && /resolve the conflicting information/i.test(question)
  ));
  assert.equal(
    result.requirements.find(({ field }) => field === "projectName").status,
    "supplied"
  );
});

test("detects conflicting evidence and ambiguous supplied information", () => {
  const result = assessProjectInformation({
    taskId: "boq-preparation",
    informationRecords: [
      {
        id: "scope-a",
        fieldId: "scopeDescription",
        value: "Construct a new residential building.",
        sourceCategory: "user-provided",
        evidenceClass: "user-supplied",
      },
      {
        id: "scope-b",
        fieldId: "scopeDescription",
        value: "Renovate the existing building.",
        sourceCategory: "project-document",
        sourceReference: "project://instruction-1",
        evidenceClass: "document-retrieved",
      },
      {
        id: "project-type",
        fieldId: "projectType",
        value: "Building type to be decided",
        sourceCategory: "user-provided",
        evidenceClass: "user-supplied",
        ambiguity: ["Project type has not been selected."],
      },
    ],
  });

  const scope = result.requirements.find(
    ({ field }) => field === "scopeDescription"
  );
  const projectType = result.requirements.find(
    ({ field }) => field === "projectType"
  );
  assert.equal(scope.status, "conflicting");
  assert.equal(projectType.status, "ambiguous");
  assert.ok(result.questions.some(({ fieldId }) => fieldId === "scopeDescription"));
  assert.ok(result.questions.some(({ fieldId }) => fieldId === "projectType"));
  assert.equal(result.status, "request-information");
});

test("keeps unknowns unknown and identifies unverified assumptions separately", () => {
  const result = assessProjectInformation({
    taskId: "quantity-measurement",
    projectInformation: {
      measurementItem: "Foundation excavation",
      measurementMethod: "Unconfirmed method",
    },
    informationRecords: [
      {
        id: "assumed-size",
        fieldId: "measurementSource",
        description: "Unverified dimensions",
        value: "Assumed dimensions not supplied by project",
        sourceCategory: "user-provided",
        evidenceClass: "assumption",
        limitations: ["Illustrative assumption only; not a project dimension."],
      },
    ],
  });
  const sourceRequirement = result.requirements.find(
    ({ field }) => field === "measurementSource"
  );

  assert.equal(sourceRequirement.status, "supplied");
  assert.equal(sourceRequirement.verificationStatus, "not-verified");
  assert.equal(result.status, "request-information");
  assert.equal(result.externalResearchStatus, "not-connected-not-retrieved");
  assert.ok(
    result.unresolvedAssumptions.some(
      ({ informationId }) => informationId === "assumed-size"
    )
  );
  assert.equal(
    result.requirements.find(({ field }) => field === "measurementUnits").status,
    "missing"
  );
});

test("requires source references for verified document records and validates evidence classes", () => {
  const record = {
    id: "bad-doc",
    fieldId: "projectSpecifications",
    value: "Specification",
    sourceCategory: "project-document",
    verificationStatus: "verified",
    evidenceClass: "unsupported",
  };
  assert.equal(validateInformationRecord(record).valid, false);
  const assessment = assessProjectInformation({
    taskId: "boq-preparation",
    projectInformation: { scopeDescription: "A described scope." },
    informationRecords: [record],
  });
  assert.equal(assessment.recordIssues[0].informationId, "bad-doc");
  assert.equal(assessment.status, "qualified-assessment");
});

test("flags external research as required only when the assessment requests it", () => {
  const result = assessProjectInformation({
    taskId: "quantity-measurement",
    projectInformation: {
      measurementItem: "A measured building element",
      measurementMethod: "Project measurement instructions",
      measurementSource: "Project drawings",
      measurementUnits: "m",
    },
    relevanceSignals: ["external-source-verification"],
  });

  assert.equal(result.externalResearchRequired, true);
  assert.equal(result.externalResearchStatus, "not-connected-not-retrieved");
  assert.deepEqual(result.externalResearchRequirements, [
    {
      requirementId: "measurement-reference-verification",
      field: "measurementReference",
      status: "missing",
    },
  ]);
});

test("three-bedroom residential example identifies conditional design and scope questions without inventing design data", () => {
  const scenario = {
    scopeDescription: "Hypothetical three-bedroom residential building.",
    projectType: "Residential building",
  };
  const scopeInterpretation = suggestBoqItemsForScope({
    scopeDescription: scenario.scopeDescription,
    projectContext: { projectType: scenario.projectType },
  });
  const assessment = assessProjectInformation({
    taskId: "boq-preparation",
    projectId: "hypothetical-residential-example",
    projectInformation: scenario,
    relevanceSignals: ["building-project", "structural-scope", "drawing-based-preparation-requested"],
  });

  assert.equal(assessment.status, "qualified-assessment");
  assert.equal(scopeInterpretation.scopeClassification, "new-building");
  assert.ok(scopeInterpretation.suggestions.every(({ quantity }) => quantity === null));
  assert.ok(
    assessment.questions.some(
      ({ fieldId }) => fieldId === "architecturalDrawings"
    )
  );
  assert.ok(
    assessment.questions.some(
      ({ fieldId }) => fieldId === "structuralDrawings"
    )
  );
  assert.ok(
    assessment.questions.some(
      ({ fieldId }) => fieldId === "externalWorksScope"
    )
  );
  assert.equal(assessment.externalResearchRequired, false);
  assert.equal(assessment.externalResearchStatus, "not-connected-not-retrieved");
  assert.equal(
    assessment.requirements.find(
      ({ field }) => field === "architecturalDrawings"
    ).status,
    "missing"
  );
  assert.ok(
    assessment.limitations.some((limitation) =>
      limitation.includes("no document, external source, or database is fetched")
    )
  );
});

test("assessment rejects unsupported task identifiers without fabricating a result", () => {
  const result = assessProjectInformation({ taskId: "unregistered-task" });

  assert.equal(result.status, "invalid-task");
  assert.deepEqual(result.requirements, []);
  assert.deepEqual(result.questions, []);
});
