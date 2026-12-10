import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProjectBriefModel,
  generateProjectBriefPdf,
} from "./projectBrief.js";
import { createBoqItem } from "./boqItemContract.js";

function issuedSnapshot(overrides = {}) {
  return {
    type: "project-brief-snapshot",
    projectId: "project-1",
    version: {
      id: "version-issued-3",
      number: 3,
      status: "issued",
      projectId: "project-1",
      issuedAt: "2026-12-01T10:00:00.000Z",
    },
    projectSnapshot: {
      projectName: "Cedar House",
      location: "Durban",
      area: "150",
      currency: "R",
      projectType: "Residential",
      buildingCategory: "House",
      constructionMethod: "Brick and mortar",
      qualityLevel: "Standard",
      scopeDescription: "New residential work recorded at issue.",
    },
    sections: [
      { id: "masonry", label: "Masonry" },
      { id: "finishes", label: "Finishes" },
    ],
    items: [
      createBoqItem({
        id: "row-1",
        name: "Edited final walling description",
        qty: 10,
        unit: "m²",
        sectionId: "masonry",
        pricingBasis: "manual",
        manualRate: 100,
        catalogueStatus: "provisional",
      }),
      createBoqItem({
        id: "row-2",
        name: "Unpriced plastering",
        qty: "",
        unit: "m²",
        sectionId: "finishes",
        pricingBasis: "unresolved",
      }),
    ],
    projectInformationConflicts: [],
    ...overrides,
  };
}

test("Project Brief uses the correct issued project and actual BOQ rows and authoritative provisional cost", () => {
  const model = buildProjectBriefModel(issuedSnapshot());
  assert.equal(model.projectId, "project-1");
  assert.equal(model.version.id, "version-issued-3");
  assert.equal(model.project.name, "Cedar House");
  assert.deepEqual(model.sections.map(({ label }) => label), ["Masonry", "Finishes"]);
  assert.equal(model.sections[0].items[0].description, "Edited final walling description");
  assert.equal(model.sections[1].items[0].description, "Unpriced plastering");
  assert.equal(model.costSummary.status, "provisional-subtotal");
  assert.equal(model.costSummary.amount, 1000);
  assert.match(model.costSummary.detail, /not the final project cost/);
  assert.ok(model.qualifications.some((value) => /provisional catalogue/.test(value)));
  assert.ok(model.qualifications.some((value) => /no quantity recorded/.test(value)));
});

test("Project Brief shows optional descriptions for Other project classifications", () => {
  const projectSnapshot = {
    ...issuedSnapshot().projectSnapshot,
    projectType: "Other",
    projectTypeOtherDescription: "Public transport facility",
    constructionMethod: "Other",
    constructionMethodOtherDescription: "Precast modular panels",
  };
  const model = buildProjectBriefModel(issuedSnapshot({ projectSnapshot }));
  assert.equal(model.project.projectType, "Other: Public transport facility");
  assert.equal(model.project.constructionMethod, "Other: Precast modular panels");
});

test("Project Brief refuses draft or mismatched-project data and never invents VAT", () => {
  assert.throws(
    () => buildProjectBriefModel(issuedSnapshot({ version: { id: "draft", number: 4, status: "draft", projectId: "project-1" } })),
    /saved issued BOQ version/
  );
  assert.throws(
    () => buildProjectBriefModel(issuedSnapshot({ projectId: "project-2" })),
    /saved issued BOQ version/
  );
  const model = buildProjectBriefModel(issuedSnapshot());
  assert.equal(JSON.stringify(model).toLowerCase().includes("vat"), false);
});

test("missing and invalid issued prices produce a not-established cost statement", () => {
  const snapshot = issuedSnapshot({
    items: [createBoqItem({ id: "only-unpriced", name: "Unpriced work", qty: "", unit: "item", pricingBasis: "unresolved" })],
  });
  const model = buildProjectBriefModel(snapshot);
  assert.equal(model.costSummary.status, "not-established");
  assert.equal(model.costSummary.amount, null);
});

test("Project Brief PDF is a non-empty downloadable PDF artifact", async () => {
  const artifact = generateProjectBriefPdf(issuedSnapshot());
  assert.equal(artifact.contentType, "application/pdf");
  assert.match(artifact.filename, /Cedar_House_v3\.pdf$/);
  assert.ok(artifact.blob.size > 100);
  const prefix = new TextDecoder().decode(await artifact.blob.slice(0, 8).arrayBuffer());
  assert.ok(prefix.startsWith("%PDF-"));
});
