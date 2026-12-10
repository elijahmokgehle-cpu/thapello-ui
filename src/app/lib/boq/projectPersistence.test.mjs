import assert from "node:assert/strict";
import test from "node:test";

import { buildBoqExportData } from "./buildBoqExportData.js";
import { buildSavedProjectSummary } from "./buildSavedProjectSummary.js";
import {
  createBoqItem,
  normalizeBoqItem,
  reorderBoqItems,
  updateBoqItem,
  validateBoqItems,
} from "./boqItemContract.js";
import {
  buildProjectRecord,
  projectClassificationLabel,
  restoreProjectRecord,
} from "./projectPersistence.js";
import {
  approveBoqVersion,
  createBoqWorkflow,
  issueBoqVersion,
  markBoqReviewed,
  submitBoqForReview,
} from "./boqLifecycle.js";
import { buildPricingRequest, getPricingRequest } from "./buildPricingRequest.js";
import { calculateBoqTotals } from "./calculateBoqTotals.js";
import {
  calculateMeasuredQuantity,
  getMeasurementRule,
} from "./measureBoqQuantity.js";

const applicableComponents = {
  materialRate: "applicable",
  labourRate: "applicable",
  otherCost: "not_applicable",
};

test("canonical item edits update the pricing request without duplicate scope fields", () => {
  const item = createBoqItem({
    name: "Concrete",
    qty: "10",
    unit: "m³",
    pricingBasis: "manual",
    manualRate: "100",
    pricingRequest: true,
  });
  const edited = updateBoqItem(item, {
    name: "Revised concrete",
    qty: "12",
    unit: "m3",
  });

  assert.deepEqual(getPricingRequest(edited, { projectName: "Clinic" }), {
    description: "Revised concrete",
    quantity: "12",
    unit: "m3",
    projectContext: { projectName: "Clinic" },
  });
  assert.equal(edited.pricingRequest, true);
  assert.equal("description" in edited, false);
  assert.equal("quantity" in edited, false);
});

test("reordering BOQ rows preserves each canonical item and its calculations", () => {
  const first = createBoqItem({
    id: "line-1",
    name: "Concrete",
    qty: 2,
    unit: "m³",
    pricingBasis: "manual",
    manualRate: 10,
  });
  const second = createBoqItem({
    id: "line-2",
    name: "Roofing",
    qty: 3,
    unit: "m²",
    pricingBasis: "manual",
    manualRate: 20,
  });
  const reordered = reorderBoqItems([first, second], 1, 0);

  assert.deepEqual(reordered.map(({ id }) => id), ["line-2", "line-1"]);
  assert.deepEqual(
    calculateBoqTotals(reordered).items.map(({ total }) => total),
    [60, 20]
  );
  assert.throws(() => reorderBoqItems([first], 0, 1), /existing rows/);
});

test("saving a legacy BOQ assigns permanent unique IDs that survive reordering and later saves", () => {
  const saved = buildProjectRecord({ projectName: "Legacy", boq: [
    createBoqItem({ name: "Concrete", qty: 2, unit: "m3", pricingBasis: "manual", manualRate: 10 }),
    createBoqItem({ name: "Roofing", qty: 3, unit: "m2", pricingBasis: "manual", manualRate: 20 }),
  ] });
  const ids = saved.boq.map((item) => item.id);
  assert.equal(new Set(ids).size, 2);
  assert.ok(ids.every((id) => typeof id === "string" && id.length > 0));
  const reordered = buildProjectRecord({ ...saved, boq: [saved.boq[1], saved.boq[0]] });
  assert.deepEqual(reordered.boq.map((item) => item.id), [ids[1], ids[0]]);
  assert.throws(() => buildProjectRecord({ ...saved, boq: [{ ...saved.boq[0] }, { ...saved.boq[1], id: saved.boq[0].id }] }), /duplicate item identifiers/);
});

test("saving an issued BOQ preserves and persists IDs in the active immutable version snapshot", () => {
  let nextId = 0;
  const options = { userId: "user-1", idFactory: () => `persist-${++nextId}`, now: () => new Date("2026-03-20") };
  const item = createBoqItem({ name: "Legacy line", qty: 1, unit: "item", pricingBasis: "manual", manualRate: 10 });
  const draft = createBoqWorkflow(options);
  const ready = submitBoqForReview(draft, options);
  const reviewed = markBoqReviewed(ready, options);
  const approved = approveBoqVersion(reviewed, { ...options, items: [item] });
  const issued = issueBoqVersion(approved, { ...options, items: [item], projectId: "project-issued", projectSnapshot: {} });
  const saved = buildProjectRecord({ projectName: "Issued", boq: issued.issuedVersions[0].items, boqWorkflow: issued });
  assert.equal(saved.boq[0].id, saved.boqWorkflow.issuedVersions[0].items[0].id);
  assert.ok(saved.boq[0].id);
});

test("manual and component pricing recalculate from inputs without compounding margin", () => {
  const manual = createBoqItem({
    name: "Manual item",
    qty: 2,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 100,
    marginPercent: 10,
  });

  test("BOQ exports include line number, section, notes, and calculated pricing status", () => {
    const item = createBoqItem({
      id: "line-1",
      name: "Roof covering",
      qty: 12,
      unit: "m²",
      sectionId: "roof",
      notes: "Replace existing material.",
      pricingBasis: "manual",
      manualRate: 20,
    });
    const exportData = buildBoqExportData(
      [item],
      "R",
      [{ id: "roof", label: "Roofing" }]
    );

    assert.deepEqual(exportData.rows, [[
      1,
      "Roofing",
      "Roof covering",
      12,
      "m²",
      "Replace existing material.",
      "complete",
      "R20.00",
      "R240.00",
    ]]);
    assert.deepEqual(exportData.spreadsheetRows, [[
      1,
      "Roofing",
      "Roof covering",
      12,
      "m²",
      "Replace existing material.",
      "complete",
      20,
      240,
    ]]);
  });
  const components = createBoqItem({
    name: "Component item",
    qty: 2,
    unit: "item",
    pricingBasis: "components",
    componentApplicability: applicableComponents,
    materialRate: "30",
    labourRate: "20",
    otherCost: "retained but excluded",
    marginPercent: "10",
  });
  const first = calculateBoqTotals([manual, components]).items;
  const second = calculateBoqTotals(first).items;

  assert.equal(first[0].baseRate, 100);
  assert.equal(first[0].rate, second[0].rate);
  assert.equal(first[0].total, second[0].total);
  assert.equal(first[1].baseRate, 50);
  assert.equal(first[1].otherCost, "retained but excluded");
  assert.equal(first[1].pricingStatus, "complete");
});

test("missing and unresolved components are not treated as non-applicable or zero", () => {
  const item = createBoqItem({
    name: "Unresolved item",
    qty: 3,
    unit: "item",
    pricingBasis: "components",
    componentApplicability: {
      materialRate: "applicable",
      otherCost: "not_applicable",
    },
    materialRate: 10,
  });
  const calculated = calculateBoqTotals([item]).items[0];
  const validation = validateBoqItems([item]);

  assert.equal(calculated.pricingStatus, "provisional");
  assert.equal(calculated.provisionalTotal, 30);
  assert.equal(calculated.total, undefined);
  assert.ok(validation.issues.some(
    (issue) => issue.field === "componentApplicability.labourRate"
  ));
});

test("save and reopen preserve project and item inputs and recompute derived values", () => {
  const item = createBoqItem({
    id: "line-1",
    name: "Concrete",
    qty: "10",
    unit: "m³",
    pricingBasis: "components",
    componentApplicability: applicableComponents,
    materialRate: "30",
    labourRate: "20",
    otherCost: "900",
    marginPercent: "10",
    pricingRequest: true,
    customNote: "Retain this user note",
  });
  const calculatedItem = calculateBoqTotals([item]).items[0];
  const record = buildProjectRecord({
    projectName: "Clinic",
    area: "1200",
    location: "Durban",
    currency: "R",
    projectType: "Commercial",
    buildingCategory: "Office",
    constructionMethod: "Reinforced concrete frame",
    qualityLevel: "Standard",
    selectedBoqStructureId: "flat-manual",
    intelligenceAnalysis: { engineVersion: "saved snapshot" },
    boq: [calculatedItem],
    userId: "user-1",
  });

  assert.equal(record.confirmedGrandTotal, 555.5555555555555);
  assert.equal(record.grandTotal, record.confirmedGrandTotal);
  assert.equal(record.boq[0].baseRate, undefined);
  assert.equal(record.boq[0].marginAmount, undefined);
  assert.equal(record.boq[0].rate, undefined);
  assert.equal(record.boq[0].total, undefined);
  assert.equal(record.boq[0].pricingStatus, undefined);
  assert.equal(record.boq[0].customNote, "Retain this user note");

  const reopened = restoreProjectRecord(
    JSON.parse(JSON.stringify(record))
  );
  assert.equal(reopened.projectName, "Clinic");
  assert.equal(reopened.selectedBoqStructureId, "flat-manual");
  assert.deepEqual(reopened.intelligenceAnalysis, {
    engineVersion: "saved snapshot",
  });
  assert.equal(reopened.boq[0].materialRate, "30");
  assert.equal(reopened.boq[0].componentApplicability.otherCost, "not_applicable");
  assert.equal(reopened.boq[0].marginPercent, "10");
  assert.equal(reopened.boq[0].customNote, "Retain this user note");
  assert.equal(reopened.boq[0].rate, 55.55555555555556);
  assert.equal(reopened.boq[0].total, 555.5555555555555);
  assert.equal(reopened.confirmedGrandTotal, record.confirmedGrandTotal);
});

test("Other project type and construction method descriptions remain optional and survive reopening", () => {
  const record = buildProjectRecord({
    projectName: "Custom project",
    projectType: "Other",
    projectTypeOtherDescription: "Public transport facility",
    constructionMethod: "Other",
    constructionMethodOtherDescription: "",
    boq: [],
  });
  const reopened = restoreProjectRecord(JSON.parse(JSON.stringify(record)));
  assert.equal(reopened.projectType, "Other");
  assert.equal(reopened.projectTypeOtherDescription, "Public transport facility");
  assert.equal(reopened.constructionMethod, "Other");
  assert.equal(reopened.constructionMethodOtherDescription, undefined);
  assert.equal(projectClassificationLabel(reopened.projectType, reopened.projectTypeOtherDescription), "Other: Public transport facility");
  assert.equal(projectClassificationLabel(reopened.constructionMethod, reopened.constructionMethodOtherDescription), "Other");
  assert.equal(projectClassificationLabel("Commercial", "unused description"), "Commercial");
});

test("saved projects retain a transferred conversation scope and its provenance", () => {
  const scopeProvenance = {
    value: "replace the roof covering",
    source: "user-message",
    sourceReference: null,
    message: "Prepare a BOQ. Scope of work: replace the roof covering.",
    userConfirmationStatus: "confirmed-by-user",
    verificationStatus: "not-independently-verified",
  };
  const record = buildProjectRecord({
    projectName: "Clinic",
    scopeDescription: scopeProvenance.value,
    scopeProvenance,
  });
  const reopened = restoreProjectRecord(
    JSON.parse(JSON.stringify(record))
  );

  assert.equal(reopened.scopeDescription, scopeProvenance.value);
  assert.deepEqual(reopened.scopeProvenance, scopeProvenance);
});

test("issued BOQ snapshots and version history survive project save and reopen", () => {
  const item = createBoqItem({
    id: "line-1",
    name: "Roof covering",
    qty: 12,
    unit: "m²",
    sectionId: "roof",
    notes: "Measured from user-provided scope.",
    pricingBasis: "manual",
    manualRate: 20,
  });
  let nextId = 0;
  const idFactory = () => `persist-${nextId++}`;
  const options = { userId: "user-1", now: () => new Date("2026-03-20"), idFactory };
  const draft = createBoqWorkflow({
    ...options,
    sections: [{ id: "roof", label: "Roofing" }],
  });
  const ready = submitBoqForReview(draft, options);
  const reviewed = markBoqReviewed(ready, options);
  const approved = approveBoqVersion(reviewed, { ...options, items: [item] });
  const issued = issueBoqVersion(approved, {
    ...options,
    items: [item],
    projectId: "project-1",
    projectSnapshot: {
      projectName: "Riverside Clinic",
      currency: "R",
    },
  });
  const record = buildProjectRecord({
    projectName: "Riverside Clinic",
    currency: "R",
    userId: "user-1",
    boq: [{ ...item, name: "Untrusted post-issue mutation" }],
    boqWorkflow: issued,
  });

  assert.equal(record.boq[0].name, "Roof covering");
  assert.equal(record.boq[0].total, undefined);
  assert.equal(record.boqWorkflow.issuedVersions[0].items[0].total, undefined);

  const reopened = restoreProjectRecord(JSON.parse(JSON.stringify(record)));
  assert.equal(reopened.boq[0].name, "Roof covering");
  assert.equal(reopened.boq[0].total, 240);
  assert.equal(reopened.boqWorkflow.currentVersion.status, "issued");
  assert.equal(
    reopened.boqWorkflow.issuedVersions[0].projectSnapshot.projectName,
    "Riverside Clinic"
  );
  assert.equal(reopened.boqWorkflow.events.at(-1).action, "issued");
});

test("legacy request fields migrate to item inputs and remain available as history", () => {
  const legacy = {
    pricingRequest: {
      description: "Legacy description",
      quantity: "4",
      unit: "m",
      projectContext: { projectName: "Old project name" },
      pricingInputs: {
        pricingBasis: "manual",
        manualRate: "25",
      },
    },
    customField: "preserved",
  };
  const normalized = normalizeBoqItem(legacy);
  const reopened = restoreProjectRecord({
    projectName: "Legacy project",
    structureId: "flat-manual",
    grandTotal: 100,
    boq: [legacy],
  });

  assert.equal(normalized.name, "Legacy description");
  assert.equal(normalized.qty, "4");
  assert.equal(normalized.unit, "m");
  assert.equal(normalized.manualRate, "25");
  assert.equal(normalized.pricingRequest, true);
  assert.deepEqual(normalized.pricingRequestSnapshot, legacy.pricingRequest);
  assert.equal(normalized.customField, "preserved");
  assert.equal(validateBoqItems([legacy]).valid, true);
  assert.equal(reopened.selectedBoqStructureId, "flat-manual");
  assert.equal(reopened.boq[0].pricingStatus, "complete");
  assert.equal(reopened.boq[0].total, 100);
  assert.equal(reopened.grandTotal, 100);
});

test("incomplete projects save without presenting a provisional amount as confirmed", () => {
  const incomplete = createBoqItem({
    name: "Unpriced item",
    qty: 2,
    unit: "item",
    pricingBasis: "manual",
    manualRate: "",
  });
  const record = buildProjectRecord({
    projectName: "Incomplete",
    boq: [incomplete],
  });
  const reopened = restoreProjectRecord(record);

  assert.equal(record.grandTotal, null);
  assert.equal(record.confirmedGrandTotal, null);
  assert.equal(reopened.boq[0].pricingStatus, "incomplete");
  assert.equal(buildSavedProjectSummary(reopened).amount, null);
  assert.equal(
    buildBoqExportData(reopened.boq, "R").summaryLabel,
    "No priced amounts available"
  );
});

test("saved summaries and exports agree on a confirmed total", () => {
  const record = buildProjectRecord({
    projectName: "Complete",
    boq: [
      createBoqItem({
        name: "Manual item",
        qty: 2,
        unit: "item",
        pricingBasis: "manual",
        manualRate: 50,
        marginPercent: 0,
      }),
    ],
  });
  const reopened = restoreProjectRecord(record);

  assert.deepEqual(buildSavedProjectSummary(reopened), {
    label: "Confirmed grand total",
    amount: 100,
  });
  assert.equal(
    buildBoqExportData(reopened.boq, "R").summaryAmount,
    reopened.confirmedGrandTotal
  );
});

test("validation issues identify the affected row and field", () => {
  const validation = validateBoqItems([
    createBoqItem({
      name: "Missing manual rate",
      qty: 2,
      unit: "item",
      pricingBasis: "manual",
      manualRate: "",
    }),
  ]);

  assert.equal(validation.valid, false);
  assert.ok(validation.issues.some(
    (issue) => issue.index === 0 && issue.field === "manualRate"
  ));
});

test("supports only explicit metre-based length, area, and volume rules", () => {
  assert.equal(getMeasurementRule("m").id, "length");
  assert.equal(getMeasurementRule("m²").id, "area");
  assert.equal(getMeasurementRule("m³").id, "volume");
  assert.equal(getMeasurementRule("kg"), null);
  assert.deepEqual(
    calculateMeasuredQuantity({
      unit: "m",
      dimensions: { length: "4.5" },
    }),
    {
      status: "complete",
      quantity: 4.5,
      missingFields: [],
      errors: [],
    }
  );
  assert.equal(
    calculateMeasuredQuantity({
      unit: "m²",
      dimensions: { length: 4, width: 3 },
    }).quantity,
    12
  );
  assert.equal(
    calculateMeasuredQuantity({
      unit: "m³",
      dimensions: { length: 4, width: 3, depth: 2 },
    }).quantity,
    24
  );
});

test("incomplete, invalid, unsupported, and overflowing dimensions are explicit", () => {
  assert.deepEqual(
    calculateMeasuredQuantity({
      unit: "m²",
      dimensions: { length: 4 },
    }),
    {
      status: "incomplete",
      missingFields: ["width"],
      errors: [],
    }
  );
  assert.equal(
    calculateMeasuredQuantity({
      unit: "m³",
      dimensions: { length: 1, width: -2, depth: 3 },
    }).status,
    "invalid"
  );
  assert.equal(
    calculateMeasuredQuantity({
      unit: "kg",
      dimensions: { length: 1 },
    }).status,
    "invalid"
  );
  assert.equal(
    calculateMeasuredQuantity({
      unit: "m³",
      dimensions: {
        length: Number.MAX_VALUE,
        width: Number.MAX_VALUE,
        depth: Number.MAX_VALUE,
      },
    }).status,
    "invalid"
  );
});

test("dimension edits recalculate item quantities and switch back to retained manual quantity", () => {
  const manual = createBoqItem({
    name: "Concrete slab",
    qty: "7",
    unit: "m³",
    pricingBasis: "manual",
    manualRate: 10,
  });
  const measured = updateBoqItem(manual, {
    quantitySource: "dimensions",
    measurement: { dimensions: { length: "4", width: "3", depth: "0.2" } },
  });
  const firstCalculation = calculateBoqTotals([measured]).items[0];
  const edited = updateBoqItem(firstCalculation, {
    measurement: {
      dimensions: { length: "5", width: "3", depth: "0.2" },
    },
  });
  const editedCalculation = calculateBoqTotals([edited]).items[0];
  const switchedBack = calculateBoqTotals([
    updateBoqItem(editedCalculation, { quantitySource: "manual" }),
  ]).items[0];

  assert.ok(Math.abs(firstCalculation.qty - 2.4) < 1e-12);
  assert.equal(firstCalculation.quantitySource, "dimensions");
  assert.equal(editedCalculation.qty, 3);
  assert.equal(editedCalculation.total, 30);
  assert.equal(switchedBack.qty, "7");
  assert.equal(switchedBack.quantitySource, "manual");
  assert.equal(switchedBack.total, 70);
});

test("dimension-mode rows classify missing and invalid measurements without zero quantities", () => {
  const incomplete = createBoqItem({
    name: "Floor finish",
    unit: "m²",
    quantitySource: "dimensions",
    measurement: { dimensions: { length: "4" } },
    pricingBasis: "manual",
    manualRate: 20,
  });
  const invalid = updateBoqItem(incomplete, {
    measurement: { dimensions: { length: "-1", width: "2" } },
  });
  const incompleteResult = calculateBoqTotals([incomplete]).items[0];
  const invalidResult = calculateBoqTotals([invalid]).items[0];
  const validation = validateBoqItems([incomplete]);

  assert.equal(incompleteResult.qty, undefined);
  assert.equal(incompleteResult.total, undefined);
  assert.equal(incompleteResult.pricingStatus, "incomplete");
  assert.equal(incompleteResult.measurementStatus, "incomplete");
  assert.equal(invalidResult.qty, undefined);
  assert.equal(invalidResult.pricingStatus, "invalid");
  assert.ok(validation.issues.some(
    (issue) => issue.field === "measurement.dimensions.width"
  ));
});

test("direct quantities and dimension inputs retain distinct sources across save and reopen", () => {
  const record = buildProjectRecord({
    projectName: "Measurements",
    boq: [
      createBoqItem({
        name: "Known quantity",
        qty: "3.5",
        unit: "kg",
        pricingBasis: "manual",
        manualRate: 2,
      }),
      createBoqItem({
        name: "Measured area",
        unit: "m²",
        quantitySource: "dimensions",
        measurement: { dimensions: { length: "4", width: "2.5" } },
        pricingBasis: "manual",
        manualRate: 10,
      }),
    ],
  });
  const reopened = restoreProjectRecord(
    JSON.parse(JSON.stringify(record))
  );

  assert.equal(record.boq[0].quantitySource, "manual");
  assert.equal(record.boq[0].qty, "3.5");
  assert.equal(record.boq[1].quantitySource, "dimensions");
  assert.equal("qty" in record.boq[1], false);
  assert.equal(reopened.boq[0].qty, "3.5");
  assert.equal(reopened.boq[1].qty, 10);
  assert.equal(reopened.boq[1].measurementStatus, "complete");
});
