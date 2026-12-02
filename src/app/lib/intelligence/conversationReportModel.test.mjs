import assert from "node:assert/strict";
import test from "node:test";

import { buildConversationReport } from "./conversationReportModel.js";

test("project brief keeps project inputs, document extraction, and citations distinct", () => {
  const report = buildConversationReport({
    text: "Prepare a project brief.",
    projectContext: {
      projectName: "Riverside Clinic",
      location: "Gqeberha",
    },
    conversationContext: {
      projectFactLedger: {
        projectName: {
          value: "Riverside Clinic",
          status: "user-provided",
          userConfirmationStatus: "confirmed-by-user",
          verificationStatus: "not-independently-verified",
        },
      },
    },
    documentContext: {
      documents: [{
        documentId: "doc-1",
        originalFilename: "scope.pdf",
        fileFormat: "pdf",
        extractionStatus: "processed",
        uploadedAt: "2025-01-02T00:00:00.000Z",
        extractedContent: [{
          id: "doc-1:block:1",
          text: "Existing services to remain.",
          sourceReference: "document://doc-1#page=2",
        }],
        userConfirmedBlocks: [{
          blockId: "doc-1:block:1",
          fieldId: "scopeDescription",
          sourceReference: "document://doc-1#page=2",
          userConfirmationStatus: "confirmed-by-user",
        }],
      }],
    },
  });

  assert.equal(report.available, true);
  assert.ok(report.sections.some(({ title, items }) =>
    title === "Project information supplied" &&
    items.some(({ label, value, evidenceClass }) =>
      label === "Project name" &&
      value === "Riverside Clinic" &&
      evidenceClass === "user-supplied"
    )
  ));
  const projectName = report.sections.find(
    ({ title }) => title === "Project information supplied"
  ).items.find(({ label }) => label === "Project name");
  assert.equal(projectName.userConfirmationStatus, "confirmed-by-user");
  assert.equal(projectName.verificationStatus, "not-independently-verified");
  assert.ok(report.sections.some(({ title, items }) =>
    title === "Extracted document statements (unverified)" &&
    items.some(({
      value,
      evidenceClass,
      userConfirmationStatus,
      verificationStatus,
      sourceReference,
    }) =>
      value === "Existing services to remain." &&
      evidenceClass === "document-retrieved" &&
      userConfirmationStatus === "confirmed-by-user" &&
      verificationStatus === "not-verified" &&
      sourceReference === "document://doc-1#page=2"
    )
  ));
  assert.ok(report.limitations.some((limitation) => /unverified/i.test(limitation)));
});

test("project conflicts are kept unresolved instead of selecting the latest value", () => {
  const report = buildConversationReport({
    text: "Prepare a project brief.",
    projectContext: { location: "Cape Town" },
    conversationContext: {
      projectInformation: { location: "Cape Town" },
      projectConflicts: [{
        field: "location",
        existingValue: "Stale projection",
        newValue: "Stale projection",
      }],
      projectFactLedger: {
        location: {
          value: "Durban",
          previousValue: "Cape Town",
          status: "conflicting-user-statement",
          conflictingValues: [
            {
              value: "Cape Town",
              source: "user-message",
              sourceReference: "conversation://turn/1",
            },
            {
              value: "Durban",
              source: "user-message",
              sourceReference: "conversation://turn/2",
            },
          ],
        },
      },
    },
  });

  const projectItems = report.sections.find(
    ({ title }) => title === "Project information supplied"
  ).items;
  assert.equal(projectItems.length, 1);
  assert.match(projectItems[0].value, /Cape Town/);
  assert.match(projectItems[0].value, /Durban/);
  assert.equal(
    projectItems[0].evidenceClass,
    "conflicting-user-provided-information"
  );
  assert.doesNotMatch(projectItems[0].value, /Stale projection/);
  assert.equal(
    projectItems[0].sourceReference,
    "conversation://turn/1 · conversation://turn/2"
  );
});

test("project reports distinguish a correction from confirmation and verification", () => {
  const report = buildConversationReport({
    text: "Prepare a project brief.",
    projectContext: { scopeDescription: "Residential building." },
    conversationContext: {
      projectInformation: { scopeDescription: "Residential building." },
      projectFactLedger: {
        scopeDescription: {
          value: "Residential building.",
          status: "user-corrected",
          userConfirmationStatus: "unconfirmed",
          verificationStatus: "not-independently-verified",
        },
      },
    },
  });
  const scopeItem = report.sections.find(
    ({ title }) => title === "Project information supplied"
  ).items.find(({ label }) => label === "Supplied scope description");

  assert.equal(scopeItem.userCorrectionStatus, "user-corrected");
  assert.equal(scopeItem.userConfirmationStatus, "unconfirmed");
  assert.equal(scopeItem.verificationStatus, "not-independently-verified");
});

test("information-gap reports do not claim completeness when no task assessment exists", () => {
  const report = buildConversationReport({
    text: "Prepare a missing-information report.",
    projectContext: { projectName: "Riverside Clinic" },
  });

  assert.equal(report.available, false);
  assert.match(report.followUp, /task/i);
  assert.ok(report.sections.some(({ title }) =>
    title === "Information needed before export"
  ));
});

test("task reports preserve assumptions, calculations, risks, and unresolved gaps", () => {
  const report = buildConversationReport({
    text: "Export this QS assessment to PDF.",
    exportFormats: ["pdf"],
    result: {
      taskResult: {
        status: "qualified",
        understood: { taskId: "scope-assessment", label: "Scope assessment" },
        workPerformed: [{ capability: "scope", description: "Reviewed supplied scope." }],
        results: { task: { status: "qualified", message: "Review required." } },
        evidence: {
          calculations: [{ id: "calculation:1", description: "Derived area", value: 120 }],
        },
        assumptions: [{ description: "Area is treated as approximate.", evidenceClass: "assumption" }],
        missingInformation: [{ field: "drawings", label: "Current drawings", reason: "Not supplied." }],
        risks: [{ kind: "possible-scope-gap", explanation: "Scope may be incomplete." }],
        limitations: ["No quantities were measured."],
      },
    },
  });

  assert.equal(report.available, true);
  const titles = report.sections.map(({ title }) => title);
  assert.ok(titles.includes("Derived calculations"));
  assert.ok(titles.includes("Assumptions and unresolved estimates"));
  assert.ok(titles.includes("Missing information and follow-ups"));
  assert.ok(titles.includes("Risks and review cues"));
  assert.ok(report.limitations.some((limitation) => /not an approved/i.test(limitation)));
});

test("specialist rate and BOQ reports retain their task output and qualified status", () => {
  const taskResult = {
    status: "qualified",
    understood: { taskId: "boq-review", label: "BOQ quality and pricing review" },
    workPerformed: [{ capability: "boq-review", description: "Checked supplied BOQ items." }],
    results: {
      task: { status: "qualified", findings: [{ type: "possible-duplicate-item" }] },
      boqReview: { findings: [{ type: "possible-duplicate-item", message: "Possible duplicate row." }] },
    },
    evidence: {},
    limitations: ["Automated findings require QS review."],
  };
  const report = buildConversationReport({
    text: "Prepare a BOQ quality review report in PDF.",
    exportFormats: ["pdf"],
    result: { taskResult },
    existingItems: [{ name: "Wall", unit: "m2", qty: 2 }],
  });

  assert.equal(report.available, true);
  assert.equal(report.title, "BOQ quality review report");
  assert.ok(report.sections.some(({ title }) => title === "BOQ review findings"));
  assert.ok(report.limitations.some((limitation) => /not an approved, certified/i.test(limitation)));

  const rateReport = buildConversationReport({
    text: "Prepare a rate analysis report in PDF.",
    exportFormats: ["pdf"],
    result: {
      taskResult: {
        ...taskResult,
        understood: { taskId: "rate-analysis", label: "Rate analysis and benchmarking" },
        results: {
          task: {},
          rateAnalysis: {
            rateBuildUp: {
              status: "calculated",
              calculation: { currency: "ZAR", outputUnit: "m2", rate: 240 },
              verificationStatus: "component inputs are not independently verified",
            },
          },
        },
      },
    },
  });
  assert.equal(rateReport.available, true);
  assert.equal(rateReport.title, "Rate analysis report");
});

test("BOQ report uses the existing export classification for provisional rows", () => {
  const report = buildConversationReport({
    text: "Prepare a BOQ summary.",
    projectContext: { currency: "R" },
    existingItems: [{
      name: "Concrete work",
      qty: 10,
      unit: "m3",
      rate: 250,
    }],
  });

  assert.equal(report.available, true);
  const boqItems = report.sections.find(
    ({ title }) => title === "Current BOQ and pricing status"
  ).items;
  assert.ok(boqItems.some(({ label }) => /Provisional subtotal/i.test(label)));
  assert.ok(boqItems.some(({ value }) => /provisional/i.test(value)));
  assert.ok(report.limitations.some((limitation) =>
    /existing BOQ export calculation/i.test(limitation)
  ));
});

test("document review report cannot be exported without extracted document evidence", () => {
  const report = buildConversationReport({
    text: "Prepare a document review report.",
    documentContext: { status: "not-supplied", documents: [] },
  });

  assert.equal(report.available, false);
  assert.match(report.followUp, /Upload and extract/i);
});
