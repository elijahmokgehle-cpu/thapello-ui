import assert from "node:assert/strict";
import test from "node:test";

import {
  approveBoqVersion,
  compareBoqVersions,
  createBoqExportSnapshot,
  createBoqRevision,
  createBoqWorkflow,
  getCurrentIssuedBoqVersion,
  issueBoqVersion,
  markBoqReviewed,
  normalizeBoqWorkflow,
  returnBoqVersionToDraft,
  submitBoqForReview,
  updateBoqWorkflowSections,
} from "./boqLifecycle.js";

function idFactory() {
  let nextId = 0;
  return () => `test-${nextId++}`;
}

function completeItems() {
  return [{
    id: "line-1",
    name: "Roof covering",
    qty: 12,
    unit: "m²",
    sectionId: "roof",
    notes: "User-supplied scope; not independently verified.",
    pricingBasis: "manual",
    manualRate: 20,
  }];
}

const fixedNow = () => new Date("2026-03-20T12:00:00.000Z");
const sections = [{ id: "roof", label: "Roofing" }];

test("hidden state survives project save and reopen and participates in version comparison", async () => {
  const { buildProjectRecord, restoreProjectRecord } = await import("./projectPersistence.js");
  const sourceItems = [{ ...completeItems()[0], hidden: true }];
  const record = buildProjectRecord({ projectName: "Hidden row test", boq: sourceItems });
  const restored = restoreProjectRecord(record);
  assert.equal(restored.boq[0].hidden, true);
  const changes = compareBoqVersions(sourceItems, [{ ...sourceItems[0], hidden: false }]);
  assert.deepEqual(changes.changed[0].fields, ["hidden"]);
});

test("hidden items remain in issued snapshots and do not bypass lifecycle validation", () => {
  const hidden = [{ ...completeItems()[0], hidden: true }];
  const issued = issueCompleteWorkflow(createWorkflow(), hidden);
  assert.equal(issued.issuedVersions[0].items[0].hidden, true);
  const invalidHidden = [{ ...hidden[0], qty: -1 }];
  assert.throws(() => issueCompleteWorkflow(createWorkflow(), invalidHidden), /Resolve BOQ validation findings/);
});

function createWorkflow() {
  return createBoqWorkflow({
    userId: "user-1",
    sections,
    now: fixedNow,
    idFactory: idFactory(),
  });
}

function issueCompleteWorkflow(workflow, items = completeItems()) {
  const ids = idFactory();
  const ready = submitBoqForReview(workflow, {
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  const reviewed = markBoqReviewed(ready, {
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  const approved = approveBoqVersion(reviewed, {
    items,
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  return issueBoqVersion(approved, {
    items,
    projectId: "project-1",
    projectSnapshot: { projectName: "Riverside Clinic", currency: "R" },
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
}

test("BOQ lifecycle requires explicit review, approval, then issue", () => {
  const draft = createWorkflow();
  assert.equal(draft.currentVersion.status, "draft");
  assert.throws(
    () => markBoqReviewed(draft),
    /ready for review/
  );
  assert.throws(
    () => approveBoqVersion(draft, { items: completeItems() }),
    /reviewed/
  );
  assert.throws(
    () => issueBoqVersion(draft, { items: completeItems(), projectId: "p1" }),
    /approved/
  );

  const ids = idFactory();
  const submitted = submitBoqForReview(draft, {
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  const reviewed = markBoqReviewed(submitted, {
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  const approved = approveBoqVersion(reviewed, {
    items: completeItems(),
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });
  const issued = issueBoqVersion(approved, {
    items: completeItems(),
    projectId: "project-1",
    projectSnapshot: { projectName: "Riverside Clinic" },
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });

  assert.deepEqual(
    [
      submitted.currentVersion.status,
      reviewed.currentVersion.status,
      approved.currentVersion.status,
      issued.currentVersion.status,
    ],
    ["ready-for-review", "reviewed", "approved", "issued"]
  );
  assert.equal(issued.currentVersion.createdBy, "user-1");
  assert.equal(issued.currentVersion.reviewedBy, "user-1");
  assert.equal(issued.currentVersion.approvedBy, "user-1");
  assert.equal(issued.currentVersion.issuedBy, "user-1");
  assert.equal(issued.events.at(-1).action, "issued");
  assert.equal(getCurrentIssuedBoqVersion(issued).projectId, "project-1");
});

test("approval and issue refuse invalid items and unresolved essential conflicts", () => {
  const workflow = createWorkflow();
  const ids = idFactory();
  const reviewed = markBoqReviewed(
    submitBoqForReview(workflow, { userId: "user-1", now: fixedNow, idFactory: ids }),
    { userId: "user-1", now: fixedNow, idFactory: ids }
  );

  assert.throws(
    () => approveBoqVersion(reviewed, { items: [{ name: "" }] }),
    /validation findings/
  );
  assert.throws(
    () => approveBoqVersion(reviewed, {
      items: completeItems(),
      unresolvedProjectConflicts: [{
        field: "scopeDescription",
        values: [{ value: "roof" }, { value: "ceiling" }],
      }],
    }),
    /Clarify the unresolved project scope/
  );
  assert.throws(
    () => issueBoqVersion(workflow, { items: completeItems() }),
    /approved/
  );
});

test("issued snapshots retain inputs and project provenance when drafts change", () => {
  const sourceItems = completeItems();
  const issued = issueCompleteWorkflow(createWorkflow(), sourceItems);
  const snapshot = getCurrentIssuedBoqVersion(issued);

  sourceItems[0].name = "Changed after issue";
  sourceItems[0].componentApplicability = { materialRate: "applicable" };
  assert.equal(snapshot.items[0].name, "Roof covering");
  assert.equal(snapshot.items[0].componentApplicability, undefined);
  assert.deepEqual(snapshot.projectSnapshot, {
    projectName: "Riverside Clinic",
    currency: "R",
  });
  assert.equal(snapshot.status, "issued");
});

test("new revisions branch from the latest issued snapshot and preserve lineage", () => {
  const issued = issueCompleteWorkflow(createWorkflow());
  const currentIssue = getCurrentIssuedBoqVersion(issued);
  const revision = createBoqRevision(issued, {
    userId: "user-2",
    now: fixedNow,
    idFactory: idFactory(),
  });

  assert.equal(revision.workflow.currentVersion.number, 2);
  assert.equal(revision.workflow.currentVersion.status, "draft");
  assert.equal(revision.workflow.currentVersion.previousVersionId, currentIssue.id);
  assert.deepEqual(revision.items, currentIssue.items);
  assert.equal(revision.workflow.issuedVersions.length, 1);
  assert.equal(revision.workflow.events.at(-1).action, "revision-created");
  assert.equal(issued.currentVersion.status, "issued");
});

test("review withdrawal keeps history while reopening the same draft for edits", () => {
  const workflow = createWorkflow();
  const ids = idFactory();
  const reviewed = markBoqReviewed(
    submitBoqForReview(workflow, { userId: "user-1", now: fixedNow, idFactory: ids }),
    { userId: "user-1", now: fixedNow, idFactory: ids }
  );
  const returned = returnBoqVersionToDraft(reviewed, {
    userId: "user-1",
    now: fixedNow,
    idFactory: ids,
  });

  assert.equal(returned.currentVersion.id, workflow.currentVersion.id);
  assert.equal(returned.currentVersion.status, "draft");
  assert.equal(returned.currentVersion.reviewedAt, null);
  assert.deepEqual(
    returned.events.map(({ action }) => action),
    ["draft-created", "submitted-for-review", "marked-reviewed", "returned-to-draft"]
  );
});

test("sections and version comparisons preserve item ordering and input differences", () => {
  const workflow = createWorkflow();
  const updated = updateBoqWorkflowSections(
    workflow,
    [...sections, { id: "ceilings", label: "Ceilings" }],
    { userId: "user-1", now: fixedNow, idFactory: idFactory() }
  );
  const comparison = compareBoqVersions(
    completeItems(),
    [{
      ...completeItems()[0],
      name: "Revised roof covering",
      qty: 15,
      sectionId: "ceilings",
    }]
  );

  assert.equal(updated.sections.length, 2);
  assert.deepEqual(comparison.changed[0].fields, ["name", "qty", "sectionId"]);
  assert.equal(comparison.added.length, 0);
  assert.equal(comparison.removed.length, 0);
  assert.equal(normalizeBoqWorkflow(updated).sections[1].id, "ceilings");
});

test("export requests capture the selected version and project context before acknowledgement", () => {
  const items = completeItems();
  items[0].componentApplicability = {
    materialRate: "not_applicable",
    labourRate: "unresolved",
    otherCost: "not_applicable",
  };
  const snapshot = createBoqExportSnapshot({
    items,
    sections,
    projectSnapshot: { projectName: "Issued project", currency: "R" },
    version: { id: "version-1", number: 1, status: "issued" },
    projectInformationConflicts: [{
      field: "location",
      values: [{ value: "Durban", sourceReference: "turn-2" }],
    }],
  });

  items[0].name = "Edited after export was requested";
  items[0].componentApplicability.labourRate = "applicable";
  assert.equal(snapshot.items[0].name, "Roof covering");
  assert.equal(snapshot.items[0].componentApplicability.labourRate, "unresolved");
  assert.equal(snapshot.projectSnapshot.projectName, "Issued project");
  assert.equal(snapshot.version.status, "issued");
  assert.equal(snapshot.projectInformationConflicts[0].values[0].sourceReference, "turn-2");
});
