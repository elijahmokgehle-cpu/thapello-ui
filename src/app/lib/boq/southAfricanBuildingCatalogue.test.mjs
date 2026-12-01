import test from "node:test";
import assert from "node:assert/strict";
import {
  addSouthAfricanCatalogueItem,
  createSouthAfricanCatalogueBoqItem,
  getSouthAfricanBuildingItem,
  listSouthAfricanBuildingItems,
  listSouthAfricanBuildingSections,
  searchSouthAfricanBuildingItems,
} from "./southAfricanBuildingCatalogue.js";
import { getMeasurementRule } from "./measureBoqQuantity.js";
import {
  buildProjectRecord,
  restoreProjectRecord,
} from "./projectPersistence.js";

test("starter catalogue contains 24 uniquely identified provisional definitions in eight sections", () => {
  const sections = listSouthAfricanBuildingSections();
  const items = listSouthAfricanBuildingItems();

  assert.deepEqual(sections.map(({ id }) => id), [
    "preliminaries",
    "earthworks",
    "concrete",
    "formwork",
    "reinforcement",
    "masonry",
    "roofing",
    "finishes",
  ]);
  assert.equal(items.length, 24);
  assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
  assert.ok(items.every((item) =>
    item.catalogueId === "za-general-building" &&
    item.catalogueVersion === "0.1.0" &&
    item.status === "provisional" &&
    item.description.trim() !== "" &&
    item.unit &&
    item.measurement.methodId &&
    Array.isArray(item.measurement.requiredInputs) &&
    item.source.title &&
    item.source.edition &&
    item.source.pdfUrl
  ));
});

test("catalogue search matches descriptions, ids, subsections, and sections", () => {
  assert.deepEqual(
    searchSouthAfricanBuildingItems("bar reinforcement").map(({ id }) => id),
    ["ZA-GB-REI-001"]
  );
  assert.deepEqual(
    searchSouthAfricanBuildingItems("ZA-GB-ROO-003").map(({ subsection }) => subsection),
    ["Rainwater goods"]
  );
  assert.equal(searchSouthAfricanBuildingItems("", "finishes").length, 4);
  assert.equal(searchSouthAfricanBuildingItems("not-a-real-item").length, 0);
});

test("catalogue selections create editable, unpriced BOQ inputs with traceable provenance", () => {
  const definition = getSouthAfricanBuildingItem("ZA-GB-CON-001");
  const item = createSouthAfricanCatalogueBoqItem(definition);

  assert.equal(item.name, definition.description);
  assert.equal(item.qty, "");
  assert.equal(item.unit, "m³");
  assert.equal(item.pricingBasis, "unresolved");
  assert.equal(item.catalogueStatus, "provisional");
  assert.equal(item.catalogueItemId, definition.id);
  assert.equal(item.catalogueVersion, "0.1.0");
  assert.equal(item.catalogueDefinitionSnapshot.source.locator, "Concrete, pp. 24–31");
  assert.equal(item.rate, undefined);
  assert.equal(item.manualRate, undefined);
  assert.equal(item.quantitySource, "manual");
  assert.equal(item.catalogueMeasurementEngineSupport, "not-implemented");
  assert.equal(item.catalogueMeasurementLabel, "Element-specific net volume; direct quantity only");
  assert.equal(getMeasurementRule(item.unit).id, "volume");
  assert.notEqual(item.catalogueMeasurementMethod, "volume");
});

test("adding catalogue items preserves manual BOQ rows and prevents identical immediate duplicates", () => {
  const existing = [{
    name: "Existing manually entered work",
    qty: 3,
    unit: "m",
    pricingBasis: "manual",
    manualRate: 42,
  }];
  const first = addSouthAfricanCatalogueItem(existing, "ZA-GB-EAR-002");

  assert.equal(first.added, true);
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].name, existing[0].name);
  assert.equal(first.items[0].manualRate, 42);
  assert.equal(first.items[0].rate, 42);
  assert.equal(first.items[1].catalogueItemId, "ZA-GB-EAR-002");
  assert.equal(first.items[1].qty, "");
  assert.equal(first.items[1].pricingStatus, "provisional");

  const duplicate = addSouthAfricanCatalogueItem(
    first.items,
    "ZA-GB-EAR-002"
  );
  assert.equal(duplicate.added, false);
  assert.equal(duplicate.items.length, 2);
  assert.equal(duplicate.items[0].manualRate, 42);

  const describedInstance = first.items.map((item, index) =>
    index === 1 ? { ...item, name: "Excavate west footing" } : item
  );
  assert.equal(
    addSouthAfricanCatalogueItem(describedInstance, "ZA-GB-EAR-002").added,
    true
  );
});

test("specialized methods remain direct-entry only and count definitions do not claim calculation support", () => {
  const barReinforcement = createSouthAfricanCatalogueBoqItem("ZA-GB-REI-001");
  const precastElement = createSouthAfricanCatalogueBoqItem("ZA-GB-CON-003");
  const walling = createSouthAfricanCatalogueBoqItem("ZA-GB-MAS-001");

  assert.equal(barReinforcement.catalogueMeasurementMethod, "schedule-derived-mass");
  assert.equal(barReinforcement.catalogueMeasurementEngineSupport, "not-implemented");
  assert.equal(barReinforcement.quantitySource, "manual");
  assert.equal(precastElement.catalogueMeasurementMethod, "count");
  assert.equal(precastElement.catalogueMeasurementEngineSupport, "direct-entry");
  assert.equal(walling.catalogueMeasurementMethod, "specialized");
  assert.equal(walling.catalogueMeasurementEngineSupport, "not-implemented");
});

test("catalogue source and definition snapshots survive project save and reopen normalization", () => {
  const added = addSouthAfricanCatalogueItem([], "ZA-GB-FIN-003");
  const project = buildProjectRecord({ boq: added.items });
  const reopened = restoreProjectRecord(JSON.parse(JSON.stringify(project)));
  const item = reopened.boq[0];

  assert.equal(item.catalogueItemId, "ZA-GB-FIN-003");
  assert.equal(item.catalogueVersion, "0.1.0");
  assert.equal(item.catalogueStatus, "provisional");
  assert.equal(item.catalogueDefinitionSnapshot.source.locator, "Paintwork, pp. 102–103");
  assert.equal(item.catalogueDefinitionSnapshot.measurement.methodId, "specialized");
  assert.equal(item.qty, "");
  assert.equal(item.rate, undefined);
});
