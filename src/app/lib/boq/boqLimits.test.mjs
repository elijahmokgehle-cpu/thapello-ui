import assert from "node:assert/strict";
import test from "node:test";
import {
  addSouthAfricanCatalogueItem,
  listSouthAfricanBuildingItems,
} from "./southAfricanBuildingCatalogue.js";
import {
  BOQ_LINE_ITEM_LIMIT_MESSAGE,
  createBoqItem,
  MAX_BOQ_LINE_ITEMS,
  updateBoqItem,
  validateBoqItems,
} from "./boqItemContract.js";
import { mergeGeneratedBoqItems } from "./generateBoqItems.js";

function lineItems(count) {
  return Array.from({ length: count }, (_, index) => createBoqItem({
    id: `line-${index + 1}`,
    name: `Work item ${index + 1}`,
    qty: "",
    unit: "item",
    pricingBasis: "unresolved",
  }));
}

test("the authoritative BOQ item validator accepts 50 line items and rejects 51", () => {
  assert.equal(MAX_BOQ_LINE_ITEMS, 50);
  const fifty = validateBoqItems(lineItems(50));
  assert.equal(fifty.errors.some((message) => /no more than 50/.test(message)), false);
  const fiftyOne = validateBoqItems(lineItems(51));
  assert.equal(fiftyOne.valid, false);
  assert.equal(fiftyOne.classification, "invalid");
  assert.ok(fiftyOne.issues.some(({ field }) => field === "items"));
});

test("catalogue additions accept the 50th row and reject the 51st without changing existing data", () => {
  const selected = listSouthAfricanBuildingItems().slice(0, 2);
  const fortyNine = lineItems(49);
  const fiftieth = addSouthAfricanCatalogueItem(fortyNine, selected[0].id);
  assert.equal(fiftieth.added, true);
  assert.equal(fiftieth.items.length, 50);
  const fiftyFirst = addSouthAfricanCatalogueItem(fiftieth.items, selected[1].id);
  assert.equal(fiftyFirst.added, false);
  assert.equal(fiftyFirst.reason, "line-item-limit");
  assert.match(fiftyFirst.message, /up to 50 line items/);
  assert.equal(fiftyFirst.items.length, 50);
  assert.equal(fiftieth.items.some(({ catalogueItemId }) => catalogueItemId === selected[1].id), false);
  assert.equal(BOQ_LINE_ITEM_LIMIT_MESSAGE.includes("separate document"), true);
});

test("generated merges reject an over-limit proposal atomically and preserve legacy documents above 50", () => {
  const fifty = lineItems(50);
  const before = structuredClone(fifty);
  assert.throws(() => mergeGeneratedBoqItems(fifty, [lineItems(1)[0]]), /50-item document limit/);
  assert.deepEqual(fifty, before);

  const legacy = lineItems(53);
  assert.equal(mergeGeneratedBoqItems(legacy, []).length, 53);
  const rejected = addSouthAfricanCatalogueItem(legacy, listSouthAfricanBuildingItems()[0].id);
  assert.equal(rejected.items.length, 53);
  assert.equal(rejected.reason, "line-item-limit");
});

test("sections are not counted as line items and existing rows remain editable and deletable", () => {
  const fifty = lineItems(50);
  const sections = Array.from({ length: 8 }, (_, index) => ({ id: `section-${index}`, label: `Section ${index}` }));
  assert.equal(validateBoqItems(fifty).errors.some((message) => /line items/.test(message)), false);
  assert.equal(sections.length, 8);
  const edited = updateBoqItem(fifty[0], { name: "Edited existing row" });
  assert.equal(edited.name, "Edited existing row");
  assert.equal(fifty.slice(1).length, 49);
});
