import test from "node:test";
import assert from "node:assert/strict";
import { createAnalysedRateProposal, createConversationalBoqAction } from "./conversationalBoqAction.js";
import { listSouthAfricanBuildingItems } from "./southAfricanBuildingCatalogue.js";

const items = [
  { id: "line-1", name: "Concrete foundation", qty: 12, unit: "m3", pricingBasis: "unresolved" },
  { id: "line-2", name: "Blockwork", qty: 20, unit: "m2", pricingBasis: "manual", manualRate: 150 },
];
const context = { projectSessionId: "session-a", projectId: "project-a", workflowContextId: "draft-a" };

test("creates a reviewable exact-row quantity proposal and preserves stated unit", () => {
  const proposal = createConversationalBoqAction("Update the quantity of item 1 to 45 square metres", items, context);
  assert.equal(proposal.changes.unit, "square metres");
  assert.deepEqual(proposal, {
    kind: "update", field: "qty", value: 45, changes: { qty: 45, unit: "square metres" }, itemId: "line-1", position: 1,
    snapshot: { id: "line-1", name: "Concrete foundation", qty: 12, unit: "m3", manualRate: undefined, pricingBasis: "unresolved" },
    ...context,
  });
});

test("rejects invalid, ambiguous, or missing row commands", () => {
  assert.equal(createConversationalBoqAction("Update the quantity of item 1 to -4", items, context), null);
  assert.equal(createConversationalBoqAction("Remove the duplicate item", items, context), null);
  assert.equal(createConversationalBoqAction("Change the description of item 9 to Concrete", items, context), null);
});

test("offers additions only for an exact existing catalogue description", () => {
  const catalogueItem = listSouthAfricanBuildingItems()[0];
  assert.ok(catalogueItem);
  const userDescription = catalogueItem.description.replace(/\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim();
  const proposal = createConversationalBoqAction(`Add ${userDescription} to the BOQ`, items, context);
  assert.equal(proposal.kind, "add-catalogue-item");
  assert.equal(proposal.catalogueItemId, catalogueItem.id);
  assert.equal(createConversationalBoqAction("Add extra excavation to the BOQ", items, context), null);
});

test("creates rate proposal only from a completed deterministic calculation tied to an item", () => {
  const result = {
    rateAnalysisTarget: { itemId: "line-2", position: 2, snapshot: { id: "line-2", name: "Blockwork", qty: 20, unit: "m2", manualRate: 150, pricingBasis: "manual" } },
    results: { rateAnalysis: { rateBuildUp: { status: "calculated", calculation: { rate: 225, outputUnit: "m2", currency: "R" } } } },
  };
  assert.equal(createAnalysedRateProposal(result, context).rate, 225);
  assert.equal(createAnalysedRateProposal({ ...result, results: { rateAnalysis: { rateBuildUp: { status: "provisional", calculation: { rate: null, provisionalRate: 225 } } } } }, context), null);
  assert.equal(createAnalysedRateProposal({ ...result, rateAnalysisTarget: null }, context), null);
});
