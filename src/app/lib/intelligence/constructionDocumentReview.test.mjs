import test from "node:test";
import assert from "node:assert/strict";
import { reviewConstructionDocuments } from "./constructionDocumentReview.js";

function document(documentId, originalFilename, texts) {
  return {
    documentId,
    originalFilename,
    fileFormat: "pdf",
    extractionStatus: "processed-with-warnings",
    metadata: {},
    limitations: ["Synthetic test document; not a project record."],
    warnings: [],
    unsupportedContent: [],
    extractedContent: texts.map((text, index) => ({
      id: `${documentId}:block:${index + 1}`,
      kind: "paragraph",
      text,
      sourceReference: `document://${documentId}#page=${index + 1}&paragraph=1`,
    })),
  };
}

test("organises extracted construction statements by category with source traceability", () => {
  const input = document("spec-1", "Hypothetical Project Specification.pdf", [
    "Concrete strength: 25 MPa.",
    "Slab thickness to be confirmed on the current structural drawing.",
    "This clearly identified synthetic example is not a real project specification.",
  ]);
  const review = reviewConstructionDocuments({
    taskId: "boq-preparation",
    documents: [input],
  });

  assert.equal(review.documents[0].apparentPurpose, "project-specification");
  assert.equal(review.documents[0].confidence, "heuristic");
  const specification = review.categories.find(
    ({ id }) => id === "materials-and-specifications"
  );
  assert.ok(specification);
  const strength = specification.statements.find(({ text }) =>
    /Concrete strength: 25 MPa/.test(text)
  );
  assert.ok(strength);
  assert.equal(
    strength.sourceReference,
    input.extractedContent[0].sourceReference
  );
  assert.equal(strength.evidenceStatus, "extracted-unverified");
});

test("flags incomplete or conditional wording without treating it as a confirmed project fact", () => {
  const input = document("scope-1", "Hypothetical Scope.pdf", [
    "Final drainage connection point to be confirmed.",
  ]);
  const review = reviewConstructionDocuments({ documents: [input] });
  const finding = review.findings.find(
    ({ kind }) => kind === "ambiguous-information"
  );

  assert.ok(finding);
  assert.equal(finding.filename, input.originalFilename);
  assert.equal(finding.sourceReference, input.extractedContent[0].sourceReference);
  assert.equal(finding.evidenceStatus, "extracted-unverified");
  assert.match(finding.nextStep, /clarify/i);
});

test("reports possible numeric conflicts with both source locations and no selected authority", () => {
  const specification = document("spec-1", "Hypothetical Specification.pdf", [
    "Synthetic test only: concrete strength 25 MPa.",
  ]);
  const schedule = document("schedule-1", "Hypothetical BOQ Schedule.pdf", [
    "Synthetic test only: concrete strength 30 MPa.",
  ]);
  const review = reviewConstructionDocuments({
    documents: [specification, schedule],
  });
  const conflict = review.findings.find(
    ({ kind }) => kind === "possible-conflict"
  );

  assert.ok(conflict);
  assert.deepEqual(conflict.values, ["25 MPa", "30 MPa"]);
  assert.equal(conflict.sourceReferences.length, 2);
  assert.deepEqual(
    conflict.sourceReferences.map(({ documentId }) => documentId).sort(),
    ["schedule-1", "spec-1"]
  );
  assert.equal(conflict.selectedSource, undefined);
  assert.ok(conflict.sourceReferences.every(
    ({ userConfirmationStatus }) => userConfirmationStatus === "unconfirmed"
  ));
  assert.match(conflict.interpretation, /cannot determine which value is current or authoritative/i);
  assert.equal(review.summary.possibleConflictCount, 1);
});

test("does not invent conflicts for values outside the supported comparison patterns", () => {
  const first = document("finish-1", "Hypothetical Finish Schedule.pdf", [
    "Roof finish: Colorbond.",
  ]);
  const second = document("finish-2", "Hypothetical Specification.pdf", [
    "Roof finish: Zincalume.",
  ]);
  const review = reviewConstructionDocuments({ documents: [first, second] });

  assert.equal(
    review.findings.some(({ kind }) => kind === "possible-conflict"),
    false
  );
  assert.ok(review.limitations.some((limitation) =>
    /not comprehensive cross-document reconciliation/i.test(limitation)
  ));
});

test("extracts dimensions, qualifications, and named standards without calculating or verifying them", () => {
  const drawing = document("drawing-1", "Hypothetical Residential Structural.pdf", [
    "Slab thickness: 250 mm. Concrete strength: 25 MPa. SANS 10400-1 is referenced.",
  ]);
  const specification = document("spec-1", "Hypothetical Residential Specification.pdf", [
    "Slab thickness: 0.25 m. Concrete strength: 30 MPa.",
  ]);
  const tender = document("tender-1", "Hypothetical Tender Qualifications.pdf", [
    "External drainage excluded; utility connection by others; provisional sum for diversion work.",
  ]);
  const review = reviewConstructionDocuments({
    taskId: "quantity-measurement",
    documents: [drawing, specification, tender],
  });

  const dimension = review.measurementCandidates.find(
    ({ value }) => value === "250 mm"
  );
  assert.ok(dimension);
  assert.equal(dimension.quantity, null);
  assert.equal(dimension.status, "extracted-unverified");
  assert.equal(
    dimension.sourceReference,
    drawing.extractedContent[0].sourceReference
  );
  assert.ok(
    review.measurementCandidates.some(({ comparisonValue }) =>
      comparisonValue === "250 mm"
    )
  );
  assert.equal(
    review.findings.some(({ kind, title }) =>
      kind === "possible-conflict" && /slab thickness/i.test(title)
    ),
    false
  );

  const strengthConflict = review.findings.find(
    ({ kind, title }) =>
      kind === "possible-conflict" && /concrete strength/i.test(title)
  );
  assert.ok(strengthConflict);
  assert.deepEqual(strengthConflict.values, ["25 MPa", "30 MPa"]);
  assert.equal(strengthConflict.sourceReferences.length, 2);

  const qualification = review.findings.find(
    ({ kind }) => kind === "scope-qualification"
  );
  assert.ok(qualification);
  assert.equal(qualification.sourceReference, tender.extractedContent[0].sourceReference);
  assert.equal(
    review.findings.some(
      ({ kind, sourceReference }) =>
        kind === "ambiguous-information" &&
        sourceReference === tender.extractedContent[0].sourceReference
    ),
    false
  );

  const technicalReference = review.technicalReferences.find(
    ({ reference }) => reference === "SANS 10400-1"
  );
  assert.ok(technicalReference);
  assert.equal(technicalReference.status, "identified-only");
  assert.equal(technicalReference.retrieved, false);
  assert.equal(technicalReference.verified, false);
  assert.equal(
    technicalReference.sourceReference,
    drawing.extractedContent[0].sourceReference
  );
  assert.ok(review.nextSteps.some((step) => /edition, access, and applicability/i.test(step)));
});

test("ignores legacy spreadsheet content while XLSX intake remains security-restricted", () => {
  const workbook = {
    ...document("workbook-1", "Hypothetical Schedule.xlsx", [
      "Slab thickness: 250 mm. SANS 10400-1. External drainage excluded.",
    ]),
    fileFormat: "xlsx",
  };
  const review = reviewConstructionDocuments({ documents: [workbook] });

  assert.deepEqual(review.categories, []);
  assert.deepEqual(review.measurementCandidates, []);
  assert.deepEqual(review.technicalReferences, []);
  assert.deepEqual(review.findings, []);
  assert.equal(review.documents[0].extractionStatus, "ignored-security-restricted");
  assert.ok(review.limitations.some((limitation) => /XLSX content is not interpreted/i.test(limitation)));
});

test("keeps missing task information separate from document-derived findings", () => {
  const review = reviewConstructionDocuments({
    taskId: "boq-preparation",
    documents: [],
    assessment: {
      status: "request-information",
      questions: [
        {
          requirementId: "scope-description",
          question: "Please provide a defined scope.",
          consequence: "Candidate items cannot be selected reliably.",
          priority: "essential",
          evidenceRecordIds: [],
        },
      ],
    },
  });

  assert.deepEqual(review.findings, []);
  assert.equal(review.taskInformationGaps.length, 1);
  assert.equal(review.taskInformationGaps[0].requirementId, "scope-description");
  assert.equal(review.summary.assessmentStatus, "request-information");
  assert.equal(review.summary.documentCount, 0);
  assert.ok(review.limitations.some((limitation) => /not proof/i.test(limitation)));
});
