import test from "node:test";
import assert from "node:assert/strict";
import { addSouthAfricanCatalogueItem } from "./southAfricanBuildingCatalogue.js";
import { suggestBoqItemsForScope } from "./generateBoqItems.js";

test("interprets a new residential building as conditional catalogue suggestions, not a complete BOQ", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "Construct a three-bedroom residential house.",
    projectContext: { projectType: "Residential", buildingCategory: "House" },
  });

  assert.equal(result.interpreter, "deterministic-catalogue-rules");
  assert.equal(result.scopeClassification, "new-building");
  assert.deepEqual(
    result.suggestions.map(({ item }) => item.id),
    [
      "ZA-GB-EAR-002",
      "ZA-GB-CON-001",
      "ZA-GB-MAS-001",
      "ZA-GB-ROO-001",
      "ZA-GB-ROO-002",
    ]
  );
  assert.ok(result.suggestions.every(({ status }) => status === "provisional"));
  assert.ok(result.suggestions.every(({ quantity }) => quantity === null));
  assert.ok(result.suggestions.every(({ reason, clarifications }) =>
    reason.length > 0 && clarifications.length > 0
  ));
  assert.ok(result.requiresClarification);
  assert.equal(
    result.suggestions.some(({ item }) => item.id === "ZA-GB-PRE-001"),
    false
  );
  assert.equal(
    result.suggestions.some(({ item }) => item.id === "ZA-GB-FIN-003"),
    false
  );
});

test("uses existing project profile fields to interpret an otherwise general build request", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "Construct the project.",
    projectContext: {
      projectType: "Residential",
      buildingCategory: "House",
      constructionMethod: "Reinforced concrete frame",
    },
  });

  test("project type alone can contextualize a general construct request", () => {
    const result = suggestBoqItemsForScope({
      scopeDescription: "Construct the planned project.",
      projectContext: { projectType: "Residential" },
    });
    assert.equal(result.scopeClassification, "new-building");
    assert.ok(result.suggestions.length > 0);
  });

  assert.equal(result.scopeClassification, "new-building");
  assert.equal(result.projectContextUsed.buildingCategory, "House");
  assert.equal(result.projectContextUsed.area, "");
  assert.ok(result.suggestions.some(({ item }) => item.id === "ZA-GB-FOR-001"));
  assert.ok(result.suggestions.some(({ item }) => item.id === "ZA-GB-REI-001"));
});

test("project area is context only and never becomes a BOQ item quantity", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "Construct a residential house.",
    projectContext: { area: "120" },
  });

  assert.ok(result.suggestions.length > 0);
  assert.ok(result.suggestions.every(({ quantity }) => quantity === null));
});

test("suggests explicit renovation work while avoiding unrelated catalogue items", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription:
      "Renovate the existing house: new floor finishes, plastering and painting.",
  });

  assert.deepEqual(
    result.suggestions.map(({ item }) => item.id),
    ["ZA-GB-FIN-001", "ZA-GB-FIN-002", "ZA-GB-FIN-003"]
  );
  const floorFinish = result.suggestions.find(
    ({ item }) => item.id === "ZA-GB-FIN-002"
  );
  assert.match(floorFinish.reason, /specifically for tiling/i);
  assert.match(floorFinish.clarifications.join(" "), /whether the floor finish is tile/i);
});

test("boundary wall suggestions are conditional and ask about footing and wall system", () => {
  const result = suggestBoqItemsForScope({
    scopeDescription: "Build a boundary wall around a residential property.",
  });

  assert.equal(result.scopeClassification, "boundary-wall");
  assert.deepEqual(
    result.suggestions.map(({ item }) => item.id),
    ["ZA-GB-EAR-002", "ZA-GB-CON-001", "ZA-GB-MAS-001"]
  );
  assert.equal(
    result.suggestions.find(({ item }) => item.id === "ZA-GB-MAS-001").matchType,
    "explicit-scope"
  );
  assert.ok(
    result.suggestions
      .filter(({ item }) => item.id !== "ZA-GB-MAS-001")
      .every(({ matchType }) => matchType === "conditional-scope")
  );
  assert.match(result.clarificationQuestions.join(" "), /footing/i);
});

test("ambiguous or irrelevant scope returns focused clarification without fabricating catalogue items", () => {
  for (const scopeDescription of [
    "",
    "I am reviewing a project budget and programme.",
    "Renovate an existing property.",
  ]) {
    const result = suggestBoqItemsForScope({ scopeDescription });
    assert.deepEqual(result.suggestions, []);
    assert.ok(result.requiresClarification);
    assert.ok(result.clarificationQuestions.length > 0);
  }
});

test("explicit unambiguous quantities are preserved but dimension products are never inferred", () => {
  const superscriptUnit = suggestBoqItemsForScope({
    scopeDescription: "Install 80 m² floor tiling.",
  });
  assert.equal(superscriptUnit.suggestions[0].quantity, 80);

  const explicit = suggestBoqItemsForScope({
    scopeDescription: "Install 80 m2 floor tiling, plaster 120 m².",
  });
  const tile = explicit.suggestions.find(
    ({ item }) => item.id === "ZA-GB-FIN-002"
  );
  const plaster = explicit.suggestions.find(
    ({ item }) => item.id === "ZA-GB-FIN-001"
  );
  assert.equal(tile.quantity, 80);
  assert.equal(tile.quantitySource, "explicit-user-input");
  assert.equal(plaster.quantity, 120);
  assert.equal(plaster.quantitySource, "explicit-user-input");

  const ambiguous = suggestBoqItemsForScope({
    scopeDescription: "Apply 120 m² plastering and repainting.",
  });
  assert.ok(
    ambiguous.suggestions.every(
      ({ quantity }) => quantity === null
    )
  );
  assert.ok(
    ambiguous.suggestions.every(({ clarifications }) =>
      clarifications.some((question) => /cannot be assigned unambiguously/i.test(question))
    )
  );

  const dimensions = suggestBoqItemsForScope({
    scopeDescription:
      "Build a boundary wall 10 m long and 2 m high with brick walling.",
  });
  const wall = dimensions.suggestions.find(
    ({ item }) => item.id === "ZA-GB-MAS-001"
  );
  assert.equal(wall.quantity, null);
  assert.equal(wall.quantitySource, null);
  assert.match(wall.clarifications.join(" "), /no quantity was calculated/i);
  assert.match(wall.item.measurement.methodId, /specialized/);
});

test("scope suggestions skip unchanged catalogue rows but do not suppress differently described items", () => {
  const existing = addSouthAfricanCatalogueItem(
    [],
    "ZA-GB-FIN-003"
  ).items;
  const result = suggestBoqItemsForScope({
    scopeDescription: "Repaint the interior walls.",
    existingItems: existing,
  });
  assert.deepEqual(result.suggestions, []);
  assert.deepEqual(result.skippedExisting, ["ZA-GB-FIN-003"]);

  const edited = existing.map((item) => ({
    ...item,
    name: "Previously completed painting scope",
  }));
  const editedResult = suggestBoqItemsForScope({
    scopeDescription: "Repaint the interior walls.",
    existingItems: edited,
  });
  assert.equal(editedResult.suggestions.length, 1);
});

test("confirmed suggestions add without replacing BOQ rows and retain explicit quantity and provenance", () => {
  const scope = suggestBoqItemsForScope({
    scopeDescription: "Install 80 m² floor tiling.",
  });
  const suggestion = scope.suggestions[0];
  const existing = [{
    name: "Manual item",
    qty: 2,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 125,
  }];
  const result = addSouthAfricanCatalogueItem(existing, suggestion.item.id, {
    description: "Porcelain floor tile to kitchen",
    quantity: suggestion.quantity,
    quantitySource: suggestion.quantitySource,
    scopeSuggestion: suggestion,
  });

  assert.equal(result.added, true);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].name, "Manual item");
  assert.equal(result.items[0].manualRate, 125);
  assert.equal(result.items[1].name, "Porcelain floor tile to kitchen");
  assert.equal(result.items[1].qty, 80);
  assert.equal(result.items[1].catalogueQuantitySource, "explicit-user-input");
  assert.equal(result.items[1].catalogueStatus, "provisional");
  assert.equal(result.items[1].catalogueItemId, "ZA-GB-FIN-002");
  assert.equal(result.items[1].catalogueVersion, "0.1.0");
  assert.ok(result.items[1].catalogueDefinitionSnapshot.source.pdfUrl);
  assert.equal(result.items[1].rate, undefined);
  assert.ok(result.items[1].scopeSuggestion.reason);
});
