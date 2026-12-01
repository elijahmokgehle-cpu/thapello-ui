import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "../../api/boq/route.js";
import { validateBoqItem, validateBoqItems } from "./boqItemContract.js";
import {
  buildPricingRequest,
  getPricingRequest,
  getPricingRequestStatus,
  pricingRequestToBoqItem,
  summarizePricingRequests,
} from "./buildPricingRequest.js";
import { updateBoqItem } from "./boqItemContract.js";
import {
  classifyBoqItem,
  calculateBoqItem,
  calculateBoqPricing,
  calculateBoqTotals,
} from "./calculateBoqTotals.js";
import { buildBoqExportData } from "./buildBoqExportData.js";
import { buildSavedProjectSummary } from "./buildSavedProjectSummary.js";
import { buildGenerationContext } from "./buildGenerationContext.js";
import {
  generateBoqItems,
  mergeGeneratedBoqItems,
} from "./generateBoqItems.js";
import { listBoqStructures } from "./boqStructureRegistry.js";
import { selectBoqStructure } from "./selectBoqStructure.js";
import { analyzeProjectProfile } from "../intelligence/rulesEngine.js";
import { buildRateIntelligenceContext } from "../intelligence/buildRateIntelligenceContext.js";
import {
  BENCHMARK_SOURCE_TYPES,
  buildBenchmarkRate,
  buildReferenceRateIntelligenceResult,
  findApplicableBenchmarks,
  rankReferenceRates,
  validateBenchmarkRate,
} from "../intelligence/benchmarkRates.js";
import { summarizeReferenceRateIntelligence } from "../intelligence/summarizeReferenceRateIntelligence.js";
import { assessReferenceRates } from "../intelligence/assessReferenceRates.js";
import { buildReferencePricingDecision } from "../intelligence/buildReferencePricingDecision.js";
import {
  REFERENCE_SOURCE_TYPES,
  normalizeReferenceRate,
  validateReferenceRate,
} from "../intelligence/referenceRateContract.js";
import {
  addReferenceToCollection,
  buildReferenceRateCollection,
  findReferenceById,
  findReferencesByLocation,
  findReferencesBySourceType,
  findReferencesByUnit,
} from "../intelligence/referenceRateCollection.js";

const legacyItem = {
  name: "Concrete",
  qty: 10,
  unit: "m3",
  rate: 100,
  total: 1000,
};

const breakdownItem = {
  name: "Concrete",
  qty: 10,
  unit: "m3",
  pricingBasis: "components",
  componentApplicability: {
    materialRate: "applicable",
    labourRate: "applicable",
    otherCost: "applicable",
  },
  materialRate: 250,
  labourRate: 100,
  otherCost: 20,
};

const allApplicable = {
  materialRate: "applicable",
  labourRate: "applicable",
  otherCost: "applicable",
};

function withComponentBasis(item) {
  return {
    ...item,
    pricingBasis: "components",
    componentApplicability: { ...allApplicable },
  };
}

test("preserves legacy rates when margin is absent", () => {
  const { items, grandTotal } = calculateBoqTotals([legacyItem]);

  assert.equal(items[0].baseRate, 100);
  assert.equal(items[0].marginAmount, 0);
  assert.equal(items[0].rate, 100);
  assert.equal(items[0].total, undefined);
  assert.equal(items[0].provisionalTotal, 1000);
  assert.equal(items[0].pricingStatus, "provisional");
  assert.equal(grandTotal, 1000);
});

test("calculates a zero margin from a Phase 9 breakdown", () => {
  const { items } = calculateBoqTotals([
    { ...breakdownItem, marginPercent: 0 },
  ]);

  assert.equal(items[0].baseRate, 370);
  assert.equal(items[0].marginAmount, 0);
  assert.equal(items[0].rate, 370);
  assert.equal(items[0].total, 3700);
});

test("calculates a ten percent margin and final total", () => {
  const { items, grandTotal } = calculateBoqTotals([
    { ...breakdownItem, marginPercent: 10 },
  ]);

  assert.equal(items[0].baseRate, 370);
  assert.ok(Math.abs(items[0].marginAmount - 41.11111111111111) < 1e-10);
  assert.ok(Math.abs(items[0].rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(items[0].total - 4111.111111111111) < 1e-10);
  assert.ok(Math.abs(grandTotal - 4111.111111111111) < 1e-10);
});

test("accepts numeric strings for breakdown, margin, and quantity", () => {
  const { items } = calculateBoqTotals([
    {
      ...breakdownItem,
      qty: "10",
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
  ]);

  assert.equal(items[0].baseRate, 370);
  assert.ok(Math.abs(items[0].marginAmount - 41.11111111111111) < 1e-10);
  assert.ok(Math.abs(items[0].rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(items[0].total - 4111.111111111111) < 1e-10);
});

test("treats an empty margin as absent", () => {
  const { items } = calculateBoqTotals([
    { ...legacyItem, marginPercent: "" },
  ]);

  assert.equal(items[0].marginAmount, 0);
  assert.equal(items[0].rate, 100);
  assert.equal(items[0].total, undefined);
  assert.equal(items[0].provisionalTotal, 1000);
});

test("recalculates cleared breakdown fields without stale rates", () => {
  const { items } = calculateBoqTotals([
    {
      ...breakdownItem,
      materialRate: "",
      labourRate: "",
      otherCost: "",
      rate: 407,
      baseRate: 370,
      marginPercent: 10,
      marginAmount: 41.11111111111111,
      total: 4111.111111111111,
    },
  ]);

  assert.equal(items[0].baseRate, undefined);
  assert.equal(items[0].marginAmount, undefined);
  assert.equal(items[0].rate, undefined);
  assert.equal(items[0].total, undefined);
  assert.equal(items[0].pricingStatus, "incomplete");
});

test("rejects invalid margin values", () => {
  for (const marginPercent of [-1, 100, 101, "abc", NaN, Infinity]) {
    const result = validateBoqItem({
      ...legacyItem,
      marginPercent,
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes("marginPercent")));
  }
});

test("does not retain derived values after an invalid margin edit", () => {
  const { items } = calculateBoqTotals([
    {
      ...breakdownItem,
      marginPercent: "abc",
      baseRate: 370,
      marginAmount: 41.11111111111111,
      rate: 411.1111111111111,
      total: 4111.111111111111,
    },
  ]);

  assert.equal(items[0].baseRate, 370);
  assert.equal(items[0].marginAmount, undefined);
  assert.equal(items[0].rate, undefined);
  assert.equal(items[0].total, undefined);
  assert.equal(items[0].pricingStatus, "invalid");
});

test("preserves legacy BOQ totals and quantity editing", () => {
  const initial = calculateBoqTotals([
    legacyItem,
    { name: "Bricks", qty: 500, unit: "pcs", rate: 2, total: 1000 },
  ]);
  const updated = calculateBoqTotals([
    { ...legacyItem, qty: "20" },
    { name: "Bricks", qty: 500, unit: "pcs", rate: 2, total: 1000 },
  ]);

  assert.deepEqual(
    [initial.items[0].provisionalTotal, initial.items[1].provisionalTotal, initial.grandTotal],
    [1000, 1000, 2000]
  );
  assert.deepEqual(
    [updated.items[0].provisionalTotal, updated.items[1].provisionalTotal, updated.grandTotal],
    [2000, 1000, 3000]
  );
});

test("requires a registered BOQ structure and returns its generation result", async () => {
  const missingSelection = await POST(
    new Request("http://localhost/api/boq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
  );
  assert.equal(missingSelection.status, 422);

  const unsupportedSelection = await POST(
    new Request("http://localhost/api/boq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structureId: "unregistered" }),
    })
  );
  assert.equal(unsupportedSelection.status, 422);
  assert.match(
    (await unsupportedSelection.json()).error,
    /not supported/i
  );

  const response = await POST(
    new Request("http://localhost/api/boq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        structureId: "flat-manual",
        projectName: "Test project",
        area: "120",
        location: "Cape Town",
        projectType: "Commercial",
        buildingCategory: "Office",
        constructionMethod: "Reinforced concrete frame",
        qualityLevel: "Standard",
      }),
    })
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(data.items));
  assert.deepEqual(data.items, []);
  assert.equal(data.grandTotal, null);
  assert.equal(data.generationStatus, "definitions-unavailable");
  assert.ok(data.boqDocument);
  assert.ok(data.generationContext);
  assert.deepEqual(
    data.boqDocument.sections.map(({ id }) => id),
    [
      "preliminaries",
      "earthworks",
      "concrete",
      "formwork",
      "reinforcement",
      "masonry",
      "roofing",
      "finishes",
    ]
  );
  assert.equal(data.boqDocument.structure.id, "flat-manual");
  assert.equal(data.generationContext.projectContext.projectName, "Test project");
  assert.equal(data.generationContext.projectContext.area, "120");
  assert.equal(data.generationContext.projectContext.location, "Cape Town");
  assert.equal(data.generationContext.intelligence.normalizedProfile.projectType, "Commercial");
  assert.deepEqual(data.generationContext.intelligence.missingProfileFields, []);
  assert.deepEqual(data.generationContext.missingProjectContextFields, []);

  const incompleteContextResponse = await POST(
    new Request("http://localhost/api/boq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structureId: "flat-manual" }),
    })
  );
  const incompleteContextData = await incompleteContextResponse.json();
  assert.equal(incompleteContextResponse.status, 200);
  assert.deepEqual(
    incompleteContextData.generationContext.intelligence.missingProfileFields,
    ["projectType", "buildingCategory", "constructionMethod", "qualityLevel"]
  );
  assert.deepEqual(
    incompleteContextData.generationContext.missingProjectContextFields,
    ["projectName", "area", "location"]
  );
  assert.match(incompleteContextData.message, /Project profile unspecified/);
  assert.match(incompleteContextData.message, /Project context unspecified/);
});

test("BOQ structure registry is stable and selection rejects missing or unsupported ids", () => {
  const structures = listBoqStructures();
  assert.equal(structures.length, 1);
  assert.equal(new Set(structures.map(({ id }) => id)).size, structures.length);
  assert.ok(structures.every(({ id, label, sections, itemDefinitions }) =>
    typeof id === "string" &&
    typeof label === "string" &&
    Array.isArray(sections) &&
    Array.isArray(itemDefinitions)
  ));

  const context = buildGenerationContext({
    projectType: "Residential",
    buildingCategory: "House",
  });
  assert.equal(selectBoqStructure(context).valid, false);
  assert.equal(selectBoqStructure(context, "unknown").valid, false);
  const selected = selectBoqStructure(context, "flat-manual");
  assert.equal(selected.valid, true);
  assert.equal(selected.structure.id, "flat-manual");
  assert.equal(selected.structure.sections.length, 8);
});

test("registered flat manual structure does not invent BOQ rows or pricing", () => {
  const generationContext = buildGenerationContext({
    projectName: "Test project",
    projectType: "Residential",
  });
  const selected = selectBoqStructure(generationContext, "flat-manual");
  const generated = generateBoqItems({
    ...generationContext,
    selectedStructure: selected.structure,
  });

  assert.equal(generated.status, "definitions-unavailable");
  assert.deepEqual(generated.items, []);
  assert.match(generated.message, /no approved preset item definitions/i);
  assert.equal(generated.items.some((item) =>
    "qty" in item || "rate" in item || "manualRate" in item
  ), false);
});

test("merging generated unpriced rows preserves existing manual pricing", () => {
  const existing = {
    name: "Existing manual row",
    qty: 2,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 15,
    marginPercent: 10,
  };
  const generated = {
    name: "Generated placeholder",
    qty: "",
    unit: "",
    pricingBasis: "unresolved",
  };
  const merged = mergeGeneratedBoqItems([existing], [generated]);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].manualRate, 15);
  assert.equal(merged[0].marginPercent, 10);
  assert.equal(merged[0].rate, calculateBoqTotals([existing]).items[0].rate);
  assert.equal(merged[0].total, calculateBoqTotals([existing]).items[0].total);
  assert.equal(merged[1].pricingStatus, "provisional");
  assert.equal(merged[1].rate, undefined);
  assert.equal(merged[1].total, undefined);
});

test("builds a complete pricing request and unpriced BOQ item", () => {
  const request = buildPricingRequest({
    description: "Ceramic floor tiles",
    quantity: "100",
    unit: "m²",
  });
  const item = pricingRequestToBoqItem(request);

  assert.deepEqual(request, {
    description: "Ceramic floor tiles",
    quantity: "100",
    unit: "m²",
  });
  assert.deepEqual(item, {
    quantitySource: "manual",
    name: "Ceramic floor tiles",
    pricingRequest: true,
    pricingBasis: "unresolved",
    qty: "100",
    unit: "m²",
  });
  assert.equal("rate" in item, false);
});

test("identifies and preserves request context through pricing completion", () => {
  const item = pricingRequestToBoqItem(
    buildPricingRequest({
      description: "Ceramic floor tiles",
      quantity: "100",
      unit: "m²",
      projectContext: { projectName: "Office" },
    })
  );

  assert.equal(item.pricingRequest, true);
  assert.deepEqual(getPricingRequest(item, { projectName: "Office" }), {
    description: "Ceramic floor tiles",
    quantity: "100",
    unit: "m²",
    projectContext: { projectName: "Office" },
  });
  assert.equal(calculateBoqTotals([item]).items[0].rate, undefined);
  const edited = updateBoqItem(item, {
    name: "Revised ceramic floor tiles",
    qty: "120",
    unit: "m2",
  });
  assert.deepEqual(getPricingRequest(edited), {
    description: "Revised ceramic floor tiles",
    quantity: "120",
    unit: "m2",
  });

  const completed = calculateBoqTotals([
    {
      ...withComponentBasis(edited),
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
  ]).items[0];

  assert.equal(completed.pricingRequest, true);
  assert.equal(completed.name, "Revised ceramic floor tiles");
  assert.ok(Math.abs(completed.rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(completed.total - 49333.33333333333) < 1e-8);
});

test("derives request status and summary for multiple requests", () => {
  const requests = [
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Supply and install ceramic floor tiles",
        quantity: 100,
        unit: "m²",
      })
    ),
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Supply and install suspended gypsum ceiling",
        quantity: 80,
        unit: "m²",
      })
    ),
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Supply and install internal timber doors",
        quantity: 12,
        unit: "item",
      })
    ),
  ];
  const priced = calculateBoqTotals([
    requests[0],
    {
      ...withComponentBasis(requests[1]),
      materialRate: 250,
      labourRate: 100,
      otherCost: 20,
      marginPercent: 10,
    },
    requests[2],
  ]).items;

  assert.deepEqual(
    priced.map((item) => getPricingRequestStatus(item)),
    ["Clarification Required", "Priced", "Clarification Required"]
  );
  assert.deepEqual(summarizePricingRequests(priced), {
    requested: 3,
    completed: 1,
    inProgress: 0,
    requiringPricing: 2,
  });
  assert.equal(priced[0].rate, undefined);
  assert.equal(priced[2].rate, undefined);
  assert.equal(priced[1].total, 32888.88888888889);
});

test("derives required, in-progress, and priced states from request inputs", () => {
  const required = pricingRequestToBoqItem(
    buildPricingRequest({ description: "Required", quantity: 1, unit: "item" })
  );
  const inProgress = pricingRequestToBoqItem(
    buildPricingRequest({ description: "In progress", quantity: 1, unit: "item" })
  );
  const priced = pricingRequestToBoqItem(
    buildPricingRequest({ description: "Priced", quantity: 1, unit: "item" })
  );
  const calculated = calculateBoqTotals([
    withComponentBasis(required),
    {
      ...withComponentBasis(inProgress),
      materialRate: 100,
    },
    {
      ...withComponentBasis(priced),
      materialRate: 100,
      labourRate: 20,
      otherCost: 5,
    },
  ]).items;

  assert.deepEqual(
    calculated.map((item) => getPricingRequestStatus(item)),
    ["Pricing Required", "Pricing In Progress", "Priced"]
  );
  assert.deepEqual(summarizePricingRequests(calculated), {
    requested: 3,
    completed: 1,
    inProgress: 1,
    requiringPricing: 1,
  });
  assert.equal(calculated[1].provisionalRate, 100);
  assert.equal(calculated[2].rate, 125);
});

test("supports requests with missing quantity or unit", () => {
  assert.deepEqual(
    pricingRequestToBoqItem(
      buildPricingRequest({ description: "Plastering" })
    ),
    {
      quantitySource: "manual",
      name: "Plastering",
      pricingRequest: true,
      pricingBasis: "unresolved",
    }
  );
  assert.deepEqual(
    pricingRequestToBoqItem(
      buildPricingRequest({ description: "1000 bricks", quantity: 1000 })
    ),
    {
      quantitySource: "manual",
      name: "1000 bricks",
      pricingRequest: true,
      pricingBasis: "unresolved",
      qty: 1000,
    }
  );
});

test("preserves explicitly supplied pricing inputs without inventing rates", () => {
  const request = buildPricingRequest({
    description: "Ceramic floor tiles",
    quantity: "100",
    unit: "m²",
    pricingInputs: {
      pricingBasis: "components",
      componentApplicability: allApplicable,
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
  });
  const item = pricingRequestToBoqItem(request);
  const calculated = calculateBoqTotals([item]).items[0];

  assert.deepEqual(item, {
    quantitySource: "manual",
    name: "Ceramic floor tiles",
    pricingRequest: true,
    qty: "100",
    unit: "m²",
    pricingBasis: "components",
    componentApplicability: allApplicable,
    materialRate: "250",
    labourRate: "100",
    otherCost: "20",
    marginPercent: "10",
  });
  assert.equal(calculated.baseRate, 370);
  assert.ok(Math.abs(calculated.rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(calculated.total - 41111.11111111111) < 1e-8);
});

test("builds deterministic JSON-serializable requests without mutation", () => {
  const input = {
    description: "  Concrete  ",
    quantity: "10",
    unit: "m³",
    projectContext: { projectName: "Office" },
    pricingInputs: { materialRate: "100" },
  };
  const first = buildPricingRequest(input);
  const second = buildPricingRequest(input);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(input.description, "  Concrete  ");
  assert.deepEqual(input.projectContext, { projectName: "Office" });
  assert.deepEqual(input.pricingInputs, { materialRate: "100" });
});

test("does not fabricate pricing for a request without pricing inputs", () => {
  const item = pricingRequestToBoqItem(
    buildPricingRequest({
      description: "Concrete",
      quantity: 10,
      unit: "m³",
    })
  );
  const calculated = calculateBoqTotals([item]).items[0];

  assert.equal("rate" in item, false);
  assert.equal("materialRate" in item, false);
  assert.equal("labourRate" in item, false);
  assert.equal("otherCost" in item, false);
  assert.equal("marginPercent" in item, false);
  assert.equal(item.pricingRequest, true);
  assert.equal(calculated.rate, undefined);
  assert.equal(calculated.total, undefined);
  assert.equal(calculated.pricingStatus, "provisional");
});

test("preserves editable BOQ state through save/load serialization", () => {
  const savedBoq = calculateBoqTotals([
    {
      name: "Concrete",
      qty: "10",
      unit: "m3",
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
    {
      name: "Bricks",
      qty: 500,
      unit: "pcs",
      rate: 2,
      total: 1000,
    },
    {
      name: "Ceramic floor tiles",
      qty: 100,
      unit: "m2",
      pricingRequest: {
        description: "Ceramic floor tiles",
        quantity: 100,
        unit: "m2",
      },
    },
  ]);
  const persisted = JSON.parse(JSON.stringify({
    boq: savedBoq.items,
    grandTotal: 999999,
  }));
  const resumed = calculateBoqTotals(persisted.boq);

  assert.equal(resumed.items[0].baseRate, 370);
  assert.ok(Math.abs(resumed.items[0].rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(resumed.items[0].total - 4111.111111111111) < 1e-10);
  assert.equal(resumed.items[1].rate, 2);
  assert.equal(resumed.items[1].total, undefined);
  assert.equal(resumed.items[1].provisionalTotal, 1000);
  assert.equal(resumed.items[2].rate, undefined);
  assert.deepEqual(resumed.items[2].pricingRequest, {
    description: "Ceramic floor tiles",
    quantity: 100,
    unit: "m2",
  });
  assert.equal(resumed.items[2].total, undefined);
  assert.ok(Math.abs(resumed.grandTotal - 5111.111111111111) < 1e-10);
});

test("preserves multiple request statuses and context through save/load", () => {
  const items = [
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Ceramic floor tiles",
        quantity: 100,
        unit: "m²",
      })
    ),
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Suspended gypsum ceiling",
        quantity: 80,
        unit: "m²",
      })
    ),
    pricingRequestToBoqItem(
      buildPricingRequest({
        description: "Internal timber doors",
        quantity: 12,
        unit: "item",
      })
    ),
  ];
  const saved = calculateBoqTotals([
    {
      ...withComponentBasis(items[0]),
      materialRate: 250,
      labourRate: 100,
      otherCost: 20,
      marginPercent: 10,
    },
    items[1],
    {
      ...withComponentBasis(items[2]),
      materialRate: 500,
      labourRate: 100,
      otherCost: 0,
      marginPercent: 0,
    },
  ]).items;
  const resumed = calculateBoqTotals(
    JSON.parse(JSON.stringify(saved))
  ).items;

  assert.deepEqual(
    resumed.map((item) => getPricingRequestStatus(item)),
    ["Priced", "Clarification Required", "Priced"]
  );
  assert.deepEqual(
    resumed.map((item) => item.name),
    ["Ceramic floor tiles", "Suspended gypsum ceiling", "Internal timber doors"]
  );
  assert.deepEqual(summarizePricingRequests(resumed), {
    requested: 3,
    completed: 2,
    inProgress: 0,
    requiringPricing: 1,
  });
});

test("recalculates edited and cleared pricing after resume", () => {
  const saved = calculateBoqTotals([
    {
      name: "Concrete",
      qty: 10,
      unit: "m3",
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
      materialRate: 250,
      labourRate: 100,
      otherCost: 20,
      marginPercent: 10,
    },
  ]).items[0];
  const edited = calculateBoqTotals([
    {
      ...saved,
      qty: "20",
      materialRate: "",
      labourRate: "",
      otherCost: "",
      marginPercent: "",
    },
  ]).items[0];

  assert.equal(edited.baseRate, undefined);
  assert.equal(edited.marginAmount, undefined);
  assert.equal(edited.rate, undefined);
  assert.equal(edited.total, undefined);
  assert.equal(edited.pricingStatus, "incomplete");
});

test("builds complete rate intelligence context from existing project intelligence", () => {
  const request = {
    ...buildPricingRequest({
      description: "Office floor tiles",
      quantity: 120,
      unit: "m²",
    }),
    specification: "Commercial ceramic floor tiles",
    currency: "ZAR",
    pricingDate: "2026-06-01",
    projectContext: {
      location: {
        country: "South Africa",
        province: "Gauteng",
        city: "Johannesburg",
      },
    },
  };
  const projectProfile = {
    projectType: "Commercial",
    buildingCategory: "Office",
    constructionMethod: "Reinforced concrete frame",
    qualityLevel: "Standard",
  };
  const intelligenceProfile = analyzeProjectProfile(projectProfile);
  const context = buildRateIntelligenceContext({
    request,
    projectProfile,
    intelligenceProfile,
  });

  assert.equal(context.status, "Context Ready");
  assert.deepEqual(context.request, {
    description: "Office floor tiles",
    quantity: 120,
    unit: "m²",
    specification: "Commercial ceramic floor tiles",
    currency: "ZAR",
    pricingDate: "2026-06-01",
  });
  assert.deepEqual(context.projectProfile, projectProfile);
  assert.equal(context.intelligence.constructionComplexity, "High");
  assert.equal(context.intelligence.labourIntensity, "High");
  assert.equal(context.intelligence.costLevel, "Standard");
  assert.deepEqual(context.intelligence.materialProfile, [
    "Reinforced concrete",
    "Glazing and finishes",
    "Concrete",
    "Reinforcing steel",
  ]);
  assert.ok(context.intelligence.recommendations.length > 0);
  assert.equal("rate" in context, false);
});

test("marks missing context without fabricating intelligence values", () => {
  const request = buildPricingRequest({ description: "Concrete slab" });
  const projectProfile = { projectType: "Commercial" };
  const intelligenceProfile = analyzeProjectProfile(projectProfile);
  const context = buildRateIntelligenceContext({
    request,
    projectProfile,
    intelligenceProfile,
  });

  assert.equal(context.status, "Context Partial");
  assert.equal(context.request.quantity, null);
  assert.equal(context.request.unit, null);
  assert.equal(context.intelligence.constructionComplexity, "High");
  assert.equal(context.intelligence.labourIntensity, "High");
  assert.equal(context.intelligence.costLevel, null);
  assert.deepEqual(context.intelligence.materialProfile, []);
  assert.ok(context.missingFields.includes("Quantity"));
  assert.ok(context.missingFields.includes("Quality Level"));
  assert.ok(context.missingFields.includes("Specification"));
  assert.ok(context.missingFields.includes("Currency"));
  assert.ok(context.missingFields.includes("Pricing Date"));
  assert.ok(context.missingFields.includes("Location"));
});

test("reconstructs deterministic context without mutating inputs", () => {
  const request = {
    description: "Concrete slab",
    quantity: "250",
    unit: "m²",
    specification: "25 MPa concrete",
    currency: "ZAR",
    pricingDate: "2026-06-01",
    projectContext: {
      location: {
        country: "South Africa",
        province: "Gauteng",
        city: "Johannesburg",
      },
    },
  };
  const projectProfile = {
    projectType: "Residential",
    buildingCategory: "House",
    constructionMethod: "Brick and mortar",
    qualityLevel: "Premium",
  };
  const intelligenceProfile = analyzeProjectProfile(projectProfile);
  const inputSnapshot = JSON.parse(JSON.stringify({
    request,
    projectProfile,
    intelligenceProfile,
  }));
  const first = buildRateIntelligenceContext({
    request,
    projectProfile,
    intelligenceProfile,
  });
  const second = buildRateIntelligenceContext({
    request,
    projectProfile,
    intelligenceProfile,
  });

  assert.deepEqual(first, second);
  assert.deepEqual({ request, projectProfile, intelligenceProfile }, inputSnapshot);
  assert.equal(first.status, "Context Ready");
  assert.equal(first.intelligence.costLevel, "Premium");
  assert.equal(first.intelligence.constructionComplexity, "Medium");
});

test("supports legacy requests and save-resume context reconstruction", () => {
  const legacyRequest = { description: "Legacy item" };
  const savedItem = calculateBoqTotals([
    {
      name: "Legacy item",
      qty: 10,
      unit: "item",
      rate: 25,
      total: 250,
    },
  ]).items[0];
  const resumed = calculateBoqTotals(
    JSON.parse(JSON.stringify([savedItem]))
  ).items[0];
  const context = buildRateIntelligenceContext({ request: legacyRequest });

  assert.equal(resumed.rate, 25);
  assert.equal(resumed.total, undefined);
  assert.equal(resumed.provisionalTotal, 250);
  assert.equal(context.status, "Context Incomplete");
  assert.equal(context.intelligence.constructionComplexity, null);
  assert.equal(context.intelligence.costLevel, null);
  assert.equal("rate" in context, false);
});

test("benchmark contract preserves source metadata and ranges", () => {
  const benchmark = buildBenchmarkRate({
    id: "tile-reference-1",
    description: "Ceramic floor tiles",
    unit: "m²",
    rateRange: { low: 400, high: 500 },
    currency: "R",
    region: "Demo region",
    source: "Test reference",
    sourceType: "published_reference",
    effectiveDate: "2026-01-01",
    category: "Office",
    applicability: { projectType: "Commercial" },
    confidence: "reference",
  });

  assert.deepEqual(benchmark.rateRange, { low: 400, high: 500 });
  assert.equal(benchmark.sourceType, "published_reference");
  assert.equal(validateBenchmarkRate(benchmark).valid, true);
  assert.deepEqual(BENCHMARK_SOURCE_TYPES, [
    "published_reference",
    "historical_project",
    "supplier_quote",
    "tender_rate",
    "internal_rate",
    "verified_external_source",
  ]);
});

test("benchmark matching is exact, explainable, deterministic, and non-mutating", () => {
  const context = buildRateIntelligenceContext({
    request: { description: "Ceramic floor tiles", quantity: 120, unit: "m²" },
    projectProfile: {
      projectType: "Commercial",
      buildingCategory: "Office",
      constructionMethod: "Reinforced concrete frame",
      qualityLevel: "Standard",
    },
    intelligenceProfile: analyzeProjectProfile({
      projectType: "Commercial",
      buildingCategory: "Office",
      constructionMethod: "Reinforced concrete frame",
      qualityLevel: "Standard",
    }),
  });
  const benchmarks = [
    {
      id: "strong",
      description: "Ceramic floor tiles",
      unit: "m²",
      rate: 450,
      currency: "R",
      source: "Reference source",
      sourceType: "published_reference",
      category: "Office",
      applicability: {
        projectType: "Commercial",
        constructionMethod: "Reinforced concrete frame",
      },
    },
    {
      id: "wrong-unit",
      description: "Ceramic floor tiles",
      unit: "m³",
      rate: 450,
      sourceType: "published_reference",
    },
  ];
  const snapshot = JSON.parse(JSON.stringify(benchmarks));
  const first = findApplicableBenchmarks({ context, benchmarks });
  const second = findApplicableBenchmarks({ context, benchmarks });

  assert.equal(first.length, 1);
  assert.equal(first[0].benchmark.id, "strong");
  assert.equal(first[0].matchScore, 80);
  assert.deepEqual(first[0].matchedFields, [
    "unit",
    "projectType",
    "buildingCategory",
    "constructionMethod",
    "description",
  ]);
  assert.deepEqual(first, second);
  assert.deepEqual(benchmarks, snapshot);
  assert.equal("rate" in context, false);
});

test("empty or incomplete benchmark matching never fabricates a candidate", () => {
  const context = buildRateIntelligenceContext({
    request: { description: "Concrete slab" },
  });
  assert.deepEqual(findApplicableBenchmarks({ context, benchmarks: [] }), []);
  assert.deepEqual(
    findApplicableBenchmarks({
      context,
      benchmarks: [
        buildBenchmarkRate({
          id: "missing-unit",
          description: "Concrete slab",
          rate: 100,
          sourceType: "published_reference",
        }),
      ],
    }),
    []
  );
});

test("returns explainable single-rate and rate-range reference results", () => {
  const context = buildRateIntelligenceContext({
    request: { description: "Concrete slab", unit: "m²" },
    projectProfile: { projectType: "Commercial" },
  });
  const single = buildReferenceRateIntelligenceResult({
    context,
    benchmark: {
      id: "single",
      description: "Concrete slab",
      unit: "m²",
      rate: 100,
      sourceType: "historical_project",
      source: "Approved history",
    },
  });
  const range = buildReferenceRateIntelligenceResult({
    context,
    benchmark: {
      id: "range",
      description: "Concrete slab",
      unit: "m²",
      rateRange: { low: 90, high: 120 },
      sourceType: "published_reference",
      source: "Approved reference",
    },
  });

  assert.equal(single.rate, 100);
  assert.deepEqual(range.rateRange, { low: 90, high: 120 });
  assert.equal(single.sourceLabel, "Approved history");
  assert.ok(["Weak match", "Useful match", "Strong match"].includes(single.status));
  assert.match(single.explanation, /Matched/);
});

test("rejects invalid and wrong-unit references with an explicit no-reference result", () => {
  const context = buildRateIntelligenceContext({
    request: { description: "Concrete slab", unit: "m²" },
  });
  const invalid = buildReferenceRateIntelligenceResult({
    context,
    benchmark: { id: "invalid", description: "Concrete slab", unit: "m²", rate: -1 },
  });
  const wrongUnit = buildReferenceRateIntelligenceResult({
    context,
    benchmark: { id: "wrong", description: "Concrete slab", unit: "m³", rate: 100 },
  });

  assert.equal(invalid.status, "No reference available");
  assert.equal(wrongUnit.status, "No reference available");
});

test("matches complete and partial context but rejects unit-only context", () => {
  const completeContext = buildRateIntelligenceContext({
    request: { description: "Concrete slab", unit: "m²" },
    projectProfile: {
      projectType: "Commercial",
      buildingCategory: "Office",
      constructionMethod: "Reinforced concrete frame",
      qualityLevel: "Standard",
    },
    intelligenceProfile: analyzeProjectProfile({
      projectType: "Commercial",
      buildingCategory: "Office",
      constructionMethod: "Reinforced concrete frame",
      qualityLevel: "Standard",
    }),
  });
  const benchmark = {
    id: "complete",
    description: "Concrete slab",
    unit: "m²",
    rate: 100,
    category: "Office",
    sourceType: "published_reference",
    applicability: {
      projectType: "Commercial",
      buildingCategory: "Office",
      constructionMethod: "Reinforced concrete frame",
      qualityLevel: "Standard",
      constructionComplexity: "High",
      labourIntensity: "High",
      costLevel: "Standard",
    },
  };
  const complete = buildReferenceRateIntelligenceResult({ context: completeContext, benchmark });
  const partial = buildReferenceRateIntelligenceResult({
    context: buildRateIntelligenceContext({ request: { description: "Concrete slab", unit: "m²" } }),
    benchmark,
  });
  const insufficient = rankReferenceRates({
    context: buildRateIntelligenceContext({ request: { unit: "m²" } }),
    benchmarks: [benchmark],
  });

  assert.equal(complete.status, "Strong match");
  assert.ok(partial.status === "Weak match" || partial.status === "Useful match");
  assert.deepEqual(insufficient, []);
});

test("ranks multiple candidates deterministically with stable equal-score ordering", () => {
  const context = buildRateIntelligenceContext({
    request: { description: "Concrete slab", unit: "m²" },
    projectProfile: { projectType: "Commercial" },
  });
  const benchmarks = [
    { id: "zeta", description: "Concrete slab", unit: "m²", rate: 120, sourceType: "published_reference" },
    { id: "alpha", description: "Concrete slab", unit: "m²", rate: 100, sourceType: "published_reference" },
    { id: "other-unit", description: "Concrete slab", unit: "m³", rate: 100, sourceType: "published_reference" },
  ];
  const snapshot = JSON.parse(JSON.stringify(benchmarks));
  const first = rankReferenceRates({ context, benchmarks });
  const second = rankReferenceRates({ context, benchmarks: [...benchmarks].reverse() });

  assert.deepEqual(first.map((result) => result.benchmark.id), ["alpha", "zeta"]);
  assert.deepEqual(first, second);
  assert.deepEqual(benchmarks, snapshot);
  assert.equal(first[0].matchScore, first[1].matchScore);
  assert.ok(first[0].matchedFields.includes("description"));
  assert.ok(first[0].explanation.includes("Description"));
});

test("reference summaries derive coverage without mutating BOQ pricing", () => {
  const boq = [
    {
      name: "Concrete slab",
      qty: 10,
      unit: "m²",
      pricingRequest: { description: "Concrete slab", quantity: 10, unit: "m²" },
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
      materialRate: 50,
      labourRate: 20,
      otherCost: 0,
      rate: 70,
      total: 700,
    },
    {
      name: "No reference item",
      qty: 5,
      unit: "item",
      pricingRequest: { description: "No reference item", quantity: 5, unit: "item" },
    },
  ];
  const snapshot = JSON.parse(JSON.stringify(boq));
  const summary = summarizeReferenceRateIntelligence({
    boq,
    benchmarks: [{ id: "concrete", description: "Concrete slab", unit: "m²", rate: 100, sourceType: "published_reference" }],
  });

  assert.deepEqual(summary, {
    requests: 2,
    pricingRequired: 1,
    pricingInProgress: 0,
    priced: 1,
    referenceAvailable: 1,
    multipleReferences: 0,
    noEvidence: 1,
    evidenceInsufficient: 1,
    referenceSupported: 0,
    manualReviewRequired: 0,
    referenceConflict: 0,
    staleEvidence: 0,
    noReference: 1,
  });
  assert.deepEqual(boq, snapshot);
  assert.equal(boq[0].rate, 70);
});

test("reference contract validates required fields, rates, ranges, dates, and optional provenance", () => {
  const valid = normalizeReferenceRate({
    id: "  ref-1 ",
    description: "  Concrete   slab ",
    unit: " m² ",
    sourceType: "published_reference",
    sourceName: "Published schedule",
    rate: "100.50",
    effectiveDate: "2026-01-15",
    capturedDate: "2026-02-01",
    verified: true,
    verificationDate: "2026-02-02",
    materialProfile: [" Concrete ", "Steel"],
  });
  const invalid = validateReferenceRate({
    id: "bad",
    description: "Concrete",
    unit: "m²",
    sourceType: "published_reference",
    rateRange: { low: 120, high: 100 },
    effectiveDate: "2026-02-31",
  });

  assert.equal(valid.description, "Concrete slab");
  assert.equal(valid.rate, 100.5);
  assert.deepEqual(valid.materialProfile, ["Concrete", "Steel"]);
  assert.equal(validateReferenceRate(valid).valid, true);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.includes("rateRange.high must be greater than or equal to rateRange.low"));
  assert.ok(invalid.errors.includes("effectiveDate must be a valid ISO date"));
  assert.deepEqual(REFERENCE_SOURCE_TYPES, [
    "published_reference",
    "historical_project",
    "supplier_quote",
    "tender_rate",
    "internal_rate",
    "verified_external_source",
  ]);
});

test("reference collection filters invalid records, detects duplicates, and preserves multiple sources", () => {
  const collection = buildReferenceRateCollection([
    { id: "z", description: "Concrete", unit: "m³", rate: 120, sourceType: "tender_rate" },
    { id: "a", description: "Concrete", unit: "m³", rate: 100, sourceType: "supplier_quote", city: "Cape Town" },
    { id: "a", description: "Concrete", unit: "m³", rate: 105, sourceType: "internal_rate" },
    { id: "invalid", description: "Concrete", unit: "m³", sourceType: "internal_rate" },
  ]);
  const added = addReferenceToCollection(collection, {
    id: "b",
    description: "Concrete",
    unit: "m²",
    rateRange: { low: 80, high: 90 },
    sourceType: "published_reference",
  });

  assert.deepEqual(collection.references.map((reference) => reference.id), ["a", "z"]);
  assert.deepEqual(collection.duplicates, ["a"]);
  assert.equal(collection.invalid.length, 1);
  assert.equal(added.accepted, true);
  assert.equal(added.collection.references.length, 3);
  assert.equal(findReferenceById(added.collection, "a").sourceType, "supplier_quote");
  assert.equal(findReferencesByUnit(added.collection, "m³").length, 2);
  assert.equal(findReferencesBySourceType(added.collection, "tender_rate").length, 1);
  assert.equal(findReferencesByLocation(added.collection, { city: "Cape Town" }).length, 1);
});

test("location and date relevance require explicit context and never infer geography or freshness", () => {
  const reference = {
    id: "located",
    description: "Concrete slab",
    unit: "m²",
    rate: 100,
    sourceType: "published_reference",
    country: "South Africa",
    province: "Gauteng",
    city: "Johannesburg",
    effectiveDate: "2026-01-01",
  };
  const locatedContext = buildRateIntelligenceContext({
    request: {
      description: "Concrete slab",
      unit: "m²",
      projectContext: { location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" } },
    },
  });
  const unlocatedContext = buildRateIntelligenceContext({
    request: { description: "Concrete slab", unit: "m²" },
  });
  const located = rankReferenceRates({ context: locatedContext, benchmarks: [reference], asOfDate: "2026-06-01" })[0];
  const undated = rankReferenceRates({ context: unlocatedContext, benchmarks: [reference] })[0];

  assert.ok(located.matchedFields.includes("location"));
  assert.equal(located.dateStatus, "Recent reference");
  assert.equal(undated.dateStatus, "Dated reference");
  assert.equal(undated.matchedFields.includes("location"), false);
});

test("assesses no, weak, usable, and strong reference evidence deterministically", () => {
  const noReference = assessReferenceRates({
    context: buildRateIntelligenceContext({ request: { description: "Concrete", unit: "m²" } }),
    benchmarks: [],
  });
  const weak = assessReferenceRates({
    context: buildRateIntelligenceContext({ request: { description: "Concrete", unit: "m²" } }),
    benchmarks: [{ id: "weak", description: "Concrete", unit: "m²", rate: 100, sourceType: "published_reference", sourceName: "Source A" }],
  });
  const usableContext = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
    projectProfile: { projectType: "Commercial" },
  });
  const usable = assessReferenceRates({
    context: usableContext,
    benchmarks: [{ id: "usable", description: "Concrete", unit: "m²", rate: 100, sourceType: "published_reference", sourceName: "Source A", applicability: { projectType: "Commercial" } }],
  });
  const strongContext = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
    projectProfile: { projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" },
    intelligenceProfile: analyzeProjectProfile({ projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" }),
  });
  const strong = assessReferenceRates({
    context: strongContext,
    benchmarks: [{
      id: "strong",
      description: "Concrete",
      unit: "m²",
      rate: 100,
      sourceType: "published_reference",
      sourceName: "Source A",
      applicability: { projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" },
    }],
  });

  assert.equal(noReference.status, "No Reference");
  assert.equal(weak.status, "Weak Reference");
  assert.equal(usable.status, "Usable Reference");
  assert.equal(strong.status, "Strong Reference");
  assert.equal(weak.candidateCount, 1);
  assert.ok(weak.nextRecommendedQsAction.includes("QS judgement"));
  assert.deepEqual(strong, assessReferenceRates({
    context: strongContext,
    benchmarks: [{
      id: "strong",
      description: "Concrete",
      unit: "m²",
      rate: 100,
      sourceType: "published_reference",
      sourceName: "Source A",
      applicability: { projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" },
    }],
  }));
});

test("assesses independent support, stale references, and conflicting ranges without averaging", () => {
  const context = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
    },
    projectProfile: { projectType: "Commercial" },
  });
  const references = [
    { id: "a", description: "Concrete", unit: "m²", specification: "25 MPa concrete", currency: "ZAR", country: "South Africa", province: "Gauteng", city: "Johannesburg", rateRange: { low: 100, high: 130 }, sourceType: "published_reference", sourceName: "Source A", effectiveDate: "2024-01-01" },
    { id: "b", description: "Concrete", unit: "m²", specification: "25 MPa concrete", currency: "ZAR", country: "South Africa", province: "Gauteng", city: "Johannesburg", rateRange: { low: 110, high: 140 }, sourceType: "tender_rate", sourceName: "Source B", effectiveDate: "2024-01-01" },
  ];
  const supported = assessReferenceRates({ context, benchmarks: references, asOfDate: "2026-08-27" });
  const conflicting = assessReferenceRates({
    context,
    benchmarks: [
      ...references,
      { id: "c", description: "Concrete", unit: "m²", specification: "25 MPa concrete", currency: "ZAR", country: "South Africa", province: "Gauteng", city: "Johannesburg", rateRange: { low: 300, high: 350 }, sourceType: "internal_rate", sourceName: "Source C", effectiveDate: "2024-01-01" },
    ],
  });
  const snapshot = JSON.parse(JSON.stringify(references));

  assert.equal(supported.independentSourceCount, 2);
  assert.equal(supported.rateRepresentation.type, "derived_range");
  assert.equal(supported.rateRepresentation.low, 110);
  assert.equal(supported.rateRepresentation.high, 130);
  assert.equal(supported.freshness, "Stale");
  assert.equal(conflicting.rateRepresentation.type, "conflicting_references");
  assert.ok(conflicting.limitations.some((limitation) => limitation.includes("disagree")));
  assert.deepEqual(references, snapshot);
});

test("does not combine references with unresolved currency or specification context", () => {
  const context = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m³",
      specification: "30 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
  });
  const baseReference = {
    description: "Concrete",
    unit: "m³",
    specification: "30 MPa concrete",
    currency: "ZAR",
    rate: 100,
    sourceType: "published_reference",
    sourceName: "Reference source",
    effectiveDate: "2026-01-01",
    country: "South Africa",
    province: "Gauteng",
    city: "Johannesburg",
  };
  const currencyMismatch = assessReferenceRates({
    context,
    benchmarks: [
      { ...baseReference, id: "zar" },
      { ...baseReference, id: "usd", currency: "USD", verified: true },
    ],
    asOfDate: "2026-06-01",
  });
  const specificationMismatch = assessReferenceRates({
    context,
    benchmarks: [
      { ...baseReference, id: "specified" },
      { ...baseReference, id: "other-spec", specification: "25 MPa concrete" },
    ],
    asOfDate: "2026-06-01",
  });
  const dateMismatch = assessReferenceRates({
    context,
    benchmarks: [
      { ...baseReference, id: "dated-a" },
      { ...baseReference, id: "dated-b", effectiveDate: "2026-02-01" },
    ],
    asOfDate: "2026-06-01",
  });
  const locationMismatch = assessReferenceRates({
    context,
    benchmarks: [
      { ...baseReference, id: "located-a" },
      { ...baseReference, id: "located-b", city: "Cape Town" },
    ],
    asOfDate: "2026-06-01",
  });
  const incompleteContext = buildRateIntelligenceContext({
    request: { description: "Concrete", unit: "m³" },
  });
  const unqualified = assessReferenceRates({
    context: incompleteContext,
    benchmarks: [
      { ...baseReference, id: "missing-context-a", currency: undefined, specification: undefined },
      { ...baseReference, id: "missing-context-b", currency: undefined, specification: undefined },
    ],
  });
  const decision = buildReferencePricingDecision({
    context: incompleteContext,
    assessment: unqualified,
  });

  assert.equal(
    currencyMismatch.rateRepresentation.type,
    "incompatible_reference_currencies"
  );
  assert.equal(
    currencyMismatch.candidates.find(({ benchmark }) => benchmark.id === "usd")
      .currencyRelevance,
    "Mismatch"
  );
  assert.equal(
    currencyMismatch.candidates.find(({ benchmark }) => benchmark.id === "usd")
      .sourceVerificationStatus,
    "Claimed verified; not independently checked"
  );
  assert.equal(
    specificationMismatch.rateRepresentation.type,
    "incompatible_reference_specifications"
  );
  assert.equal(
    dateMismatch.rateRepresentation.type,
    "incompatible_reference_dates"
  );
  assert.equal(
    locationMismatch.rateRepresentation.type,
    "incompatible_reference_locations"
  );
  assert.equal(unqualified.rateRepresentation.type, "unqualified_references");
  assert.equal(decision.status, "Evidence Insufficient");
  assert.ok(decision.missingFields.includes("Currency"));
  assert.ok(decision.missingFields.includes("Specification"));
});

test("builds explicit QS decisions and deterministic actions without changing pricing evidence", () => {
  const reference = {
    id: "decision-reference",
    description: "Concrete",
    unit: "m²",
    specification: "25 MPa concrete",
    currency: "ZAR",
    rate: 100,
    sourceType: "published_reference",
    sourceName: "Source A",
    country: "South Africa",
    province: "Gauteng",
    city: "Johannesburg",
    effectiveDate: "2026-01-01",
  };
  const weakContext = buildRateIntelligenceContext({
    request: { description: "Concrete", unit: "m²" },
  });
  const usableContext = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
    projectProfile: { projectType: "Commercial" },
  });
  const strongContext = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: {
        location: {
          country: "South Africa",
          province: "Gauteng",
          city: "Johannesburg",
        },
      },
    },
    projectProfile: { projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" },
    intelligenceProfile: analyzeProjectProfile({ projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" }),
  });
  const usableReference = { ...reference, applicability: { projectType: "Commercial" } };
  const strongReference = { ...reference, applicability: { projectType: "Commercial", buildingCategory: "Office", constructionMethod: "Reinforced concrete frame" } };
  const noEvidence = buildReferencePricingDecision({ context: buildRateIntelligenceContext({ request: { description: "Concrete" } }), assessment: assessReferenceRates({ context: buildRateIntelligenceContext({ request: { description: "Concrete" } }), benchmarks: [reference] }) });
  const weak = buildReferencePricingDecision({ context: weakContext, assessment: assessReferenceRates({ context: weakContext, benchmarks: [reference] }) });
  const usable = buildReferencePricingDecision({ context: usableContext, assessment: assessReferenceRates({ context: usableContext, benchmarks: [usableReference] }) });
  const strong = buildReferencePricingDecision({ context: strongContext, assessment: assessReferenceRates({ context: strongContext, benchmarks: [strongReference] }) });
  const conflict = buildReferencePricingDecision({
    context: usableContext,
    assessment: assessReferenceRates({
      context: usableContext,
      benchmarks: [
        { ...usableReference, id: "low", rateRange: { low: 80, high: 90 }, rate: undefined, sourceName: "Source A" },
        { ...usableReference, id: "high", rateRange: { low: 180, high: 190 }, rate: undefined, sourceName: "Source B" },
      ],
    }),
  });

  assert.equal(noEvidence.status, "No Evidence");
  assert.equal(weak.status, "Evidence Insufficient");
  assert.equal(usable.status, "Reference Available");
  assert.equal(strong.status, "Reference Supported");
  assert.equal(conflict.status, "Reference Conflict");
  assert.equal(conflict.referenceIndication.type, "conflicting_references");
  assert.equal(conflict.nextAction.code, "INVESTIGATE_CONFLICT");
  assert.equal(strong.nextAction.code, "CHECK_FRESHNESS");
  assert.deepEqual(strong, buildReferencePricingDecision({
    context: strongContext,
    assessment: assessReferenceRates({ context: strongContext, benchmarks: [strongReference] }),
  }));
});

test("classifies current and aging evidence, location mismatch, and single-rate range overlap", () => {
  const context = buildRateIntelligenceContext({
    request: {
      description: "Concrete",
      unit: "m²",
      specification: "25 MPa concrete",
      currency: "ZAR",
      pricingDate: "2026-06-01",
      projectContext: { location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" } },
    },
  });
  const baseReference = {
    id: "dated",
    description: "Concrete",
    unit: "m²",
    specification: "25 MPa concrete",
    currency: "ZAR",
    effectiveDate: "2026-01-01",
    country: "South Africa",
    province: "Gauteng",
    city: "Johannesburg",
    rate: 100,
    sourceType: "published_reference",
    sourceName: "Source A",
  };
  const current = assessReferenceRates({
    context,
    benchmarks: [{ ...baseReference, effectiveDate: "2026-08-01", country: "South Africa", province: "Gauteng", city: "Johannesburg" }],
    asOfDate: "2026-08-27",
  });
  const aging = assessReferenceRates({
    context,
    benchmarks: [{ ...baseReference, effectiveDate: "2026-01-01" }],
    asOfDate: "2026-08-27",
  });
  const mismatch = buildReferencePricingDecision({
    context,
    assessment: assessReferenceRates({
      context,
      benchmarks: [{ ...baseReference, city: "Cape Town" }],
    }),
  });
  const mixed = assessReferenceRates({
    context: buildRateIntelligenceContext({
      request: {
        description: "Concrete",
        unit: "m²",
        specification: "25 MPa concrete",
        currency: "ZAR",
      },
    }),
    benchmarks: [
      baseReference,
      { ...baseReference, id: "range", rate: undefined, rateRange: { low: 90, high: 120 }, sourceName: "Source B" },
    ],
  });

  assert.equal(current.freshness, "Current");
  assert.equal(aging.freshness, "Aging");
  assert.equal(mismatch.locationRelevance, "Mismatch");
  assert.equal(mismatch.status, "Manual Review Required");
  assert.equal(mismatch.nextAction.code, "CHECK_LOCATION");
  assert.equal(mixed.rateRepresentation.type, "derived_range");
  assert.equal(mixed.rateRepresentation.low, 100);
  assert.equal(mixed.rateRepresentation.high, 100);
});

test("completes explicit manual pricing without a component breakdown", () => {
  const item = {
    name: "Manual item",
    qty: 5,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 100,
    marginPercent: 10,
  };
  const first = calculateBoqTotals([item]).items[0];
  const second = calculateBoqTotals([first]).items[0];

  assert.equal(first.pricingStatus, "complete");
  assert.equal(first.baseRate, 100);
  assert.ok(Math.abs(first.rate - 111.11111111111111) < 1e-10);
  assert.ok(Math.abs(first.total - 555.5555555555555) < 1e-10);
  assert.equal(second.manualRate, 100);
  assert.equal(second.rate, first.rate);
  assert.equal(validateBoqItem(item).valid, true);
});

test("manual basis ignores but retains inactive component values", () => {
  const item = {
    name: "Manual item",
    qty: 2,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 45,
    materialRate: "not a number",
    labourRate: -5,
    otherCost: 100,
    marginPercent: 0,
  };
  const calculated = calculateBoqTotals([item]).items[0];

  assert.equal(calculated.pricingStatus, "complete");
  assert.equal(calculated.rate, 45);
  assert.equal(calculated.materialRate, item.materialRate);
  assert.equal(calculated.labourRate, item.labourRate);
  assert.equal(calculated.otherCost, item.otherCost);
  assert.equal(validateBoqItem(item).valid, true);
});

test("component basis requires explicit applicable values and excludes not-applicable fields", () => {
  const item = {
    name: "Component item",
    qty: 2,
    unit: "item",
    pricingBasis: "components",
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "applicable",
      otherCost: "not_applicable",
    },
    materialRate: 20,
    labourRate: 5,
    otherCost: "retained but excluded",
  };
  const calculated = calculateBoqTotals([item]).items[0];

  assert.equal(calculated.pricingStatus, "complete");
  assert.equal(calculated.baseRate, 25);
  assert.equal(calculated.total, 50);
  assert.equal(validateBoqItem(item).valid, true);

  const incomplete = calculateBoqTotals([
    { ...item, labourRate: "" },
  ]).items[0];
  assert.equal(incomplete.pricingStatus, "incomplete");
  assert.equal(incomplete.rate, undefined);
  assert.equal(incomplete.provisionalRate, 20);
  assert.equal(incomplete.provisionalTotal, 40);
  assert.equal(incomplete.total, undefined);
});

test("unresolved applicability remains provisional and is not treated as excluded", () => {
  const item = {
    name: "Unresolved component",
    qty: 3,
    unit: "item",
    pricingBasis: "components",
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "unresolved",
      otherCost: "not_applicable",
    },
    materialRate: 12,
    otherCost: 900,
  };
  const calculated = calculateBoqTotals([item]).items[0];

  assert.equal(calculated.pricingStatus, "provisional");
  assert.equal(calculated.rate, undefined);
  assert.equal(calculated.provisionalRate, 12);
  assert.equal(calculated.provisionalTotal, 36);
  assert.equal(validateBoqItem(item).classification, "provisional");

  const missingApplicability = calculateBoqTotals([
    {
      ...item,
      componentApplicability: {
        materialRate: "applicable",
        otherCost: "not_applicable",
      },
    },
  ]).items[0];
  assert.equal(missingApplicability.pricingStatus, "provisional");
});

test("supports mixed pricing bases and applicability within one BOQ", () => {
  const items = [
    {
      name: "Materials and labour",
      qty: 2,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "applicable",
        labourRate: "applicable",
        otherCost: "not_applicable",
      },
      materialRate: 20,
      labourRate: 10,
      otherCost: 900,
    },
    {
      name: "Materials only",
      qty: 3,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "applicable",
        labourRate: "not_applicable",
        otherCost: "not_applicable",
      },
      materialRate: 8,
      labourRate: 500,
      otherCost: 40,
    },
    {
      name: "Labour only",
      qty: 2,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "not_applicable",
        labourRate: "applicable",
        otherCost: "not_applicable",
      },
      materialRate: 700,
      labourRate: 12,
      otherCost: 30,
    },
    {
      name: "Materials and other cost",
      qty: 1,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "applicable",
        labourRate: "not_applicable",
        otherCost: "applicable",
      },
      materialRate: 10,
      labourRate: 500,
      otherCost: 3,
    },
    {
      name: "Manual rate",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 40,
    },
    {
      id: "legacy-row",
      name: "Unresolved legacy rate",
      qty: 2,
      unit: "item",
      rate: 9,
    },
  ];
  const result = calculateBoqTotals(items);

  assert.deepEqual(
    result.items.map((item) => item.pricingStatus),
    ["complete", "complete", "complete", "complete", "complete", "provisional"]
  );
  assert.deepEqual(
    result.items.slice(0, 5).map((item) => item.baseRate),
    [30, 8, 12, 13, 40]
  );
  assert.equal(result.confirmedGrandTotal, null);
  assert.equal(result.provisionalSubtotal, 179);
  assert.deepEqual(result.outstandingItems, [
    {
      index: 5,
      id: "legacy-row",
      name: "Unresolved legacy rate",
      classification: "provisional",
    },
  ]);
});

test("preserves a legacy rate when its basis is explicitly clarified", () => {
  const legacy = calculateBoqTotals([
    {
      name: "Legacy item",
      qty: 2,
      unit: "item",
      rate: 100,
      materialRate: 20,
      labourRate: 5,
      otherCost: 0,
    },
  ]).items[0];
  const clarifiedComponents = calculateBoqTotals([
    {
      ...legacy,
      manualRate: legacy.rate,
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
    },
  ]).items[0];
  const clarifiedManual = calculateBoqTotals([
    { ...clarifiedComponents, pricingBasis: "manual" },
  ]).items[0];

  assert.equal(legacy.pricingStatus, "provisional");
  assert.equal(clarifiedComponents.pricingStatus, "complete");
  assert.equal(clarifiedComponents.manualRate, 100);
  assert.equal(clarifiedComponents.baseRate, 25);
  assert.equal(clarifiedManual.manualRate, 100);
  assert.equal(clarifiedManual.baseRate, 100);
});

test("classifies absent required values as incomplete and supplied invalid values as invalid", () => {
  const base = {
    name: "Validation item",
    qty: 1,
    unit: "item",
    pricingBasis: "components",
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "not_applicable",
      otherCost: "not_applicable",
    },
  };

  assert.equal(calculateBoqItem(base).pricingStatus, "incomplete");
  for (const value of [null, -1, "abc", NaN, Infinity]) {
    assert.equal(
      calculateBoqItem({ ...base, materialRate: value }).pricingStatus,
      "invalid"
    );
    assert.equal(
      validateBoqItem({ ...base, materialRate: value }).classification,
      "invalid"
    );
  }
  assert.equal(
    calculateBoqItem({ ...base, materialRate: "" }).pricingStatus,
    "incomplete"
  );
});

test("keeps legacy candidates and ambiguous rows provisional without choosing a basis", () => {
  const legacy = {
    name: "Legacy rate",
    qty: 2,
    unit: "item",
    rate: 100,
    marginPercent: 10,
  };
  const candidate = calculateBoqTotals([legacy]).items[0];
  const resumed = calculateBoqTotals([candidate]).items[0];

  assert.equal(candidate.pricingStatus, "provisional");
  assert.equal(candidate.pricingBasisCandidate, "manual");
  assert.equal(candidate.pricingBasis, undefined);
  assert.equal(candidate.rate, 100);
  assert.ok(Math.abs(candidate.provisionalRate - 111.11111111111111) < 1e-10);
  assert.equal(resumed.rate, 100);
  assert.equal(resumed.provisionalRate, candidate.provisionalRate);

  const ambiguous = {
    name: "Mixed legacy row",
    qty: 2,
    unit: "item",
    rate: 100,
    materialRate: 40,
    otherCost: 20,
  };
  const ambiguousSnapshot = { ...ambiguous };
  const unresolved = calculateBoqTotals([ambiguous]).items[0];
  assert.deepEqual(ambiguous, ambiguousSnapshot);
  assert.equal(unresolved.pricingStatus, "provisional");
  assert.equal(unresolved.pricingBasis, undefined);
  assert.equal(unresolved.rate, 100);
  assert.equal(unresolved.materialRate, 40);
  assert.equal(unresolved.otherCost, 20);
  assert.equal(unresolved.provisionalTotal, undefined);
});

test("returns the margin-adjusted legacy rate as an explicitly provisional candidate", () => {
  const legacy = {
    name: "Legacy rate",
    qty: 2,
    unit: "item",
    rate: 100,
    marginPercent: 10,
  };
  const pricing = calculateBoqPricing(legacy);

  assert.equal(legacy.rate, 100);
  assert.deepEqual(pricing, {
    baseRate: 100,
    marginAmount: 11.11111111111111,
    rate: 111.11111111111111,
    classification: "provisional",
  });
  assert.equal(calculateBoqItem(legacy).rate, 100);
  assert.equal(calculateBoqItem(legacy).provisionalRate, pricing.rate);
});

test("switching basis preserves stored values and does not compound margin", () => {
  const manual = {
    name: "Switchable",
    qty: 4,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 50,
    materialRate: 10,
    labourRate: 5,
    otherCost: 0,
    componentApplicability: { ...allApplicable },
    marginPercent: 20,
  };
  const manualResult = calculateBoqTotals([manual]).items[0];
  const componentResult = calculateBoqTotals([
    { ...manualResult, pricingBasis: "components" },
  ]).items[0];
  const restoredManual = calculateBoqTotals([
    { ...componentResult, pricingBasis: "manual" },
  ]).items[0];

  assert.equal(manualResult.rate, 62.5);
  assert.equal(componentResult.manualRate, 50);
  assert.equal(componentResult.baseRate, 15);
  assert.equal(componentResult.rate, 18.75);
  assert.equal(restoredManual.manualRate, 50);
  assert.equal(restoredManual.rate, 62.5);
  assert.equal(restoredManual.materialRate, 10);

  const componentOnly = calculateBoqTotals([
    {
      name: "Component-only",
      qty: 1,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
      materialRate: 10,
      labourRate: 5,
      otherCost: 0,
    },
  ]).items[0];
  const switchedWithoutManualInput = calculateBoqTotals([
    { ...componentOnly, pricingBasis: "manual" },
  ]).items[0];
  assert.equal(switchedWithoutManualInput.pricingStatus, "incomplete");
  assert.equal(switchedWithoutManualInput.rate, undefined);
  assert.equal(switchedWithoutManualInput.manualRate, undefined);
});

test("validates margin boundaries and guards margin overflow", () => {
  const item = {
    name: "Margin item",
    qty: 1,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 100,
  };

  assert.equal(
    calculateBoqTotals([{ ...item, marginPercent: 0 }]).items[0].rate,
    100
  );
  assert.equal(
    calculateBoqTotals([{ ...item, marginPercent: 99 }]).items[0].rate,
    10000
  );
  for (const marginPercent of [-1, 100, null, "abc", Infinity]) {
    assert.equal(
      calculateBoqTotals([{ ...item, marginPercent }]).items[0].pricingStatus,
      "invalid"
    );
  }
  assert.equal(
    calculateBoqTotals([
      { ...item, manualRate: 1e308, marginPercent: 99 },
    ]).items[0].pricingStatus,
    "invalid"
  );
});

test("distinguishes missing, invalid, and zero quantities", () => {
  const item = {
    name: "Quantity item",
    unit: "item",
    pricingBasis: "manual",
    manualRate: 25,
  };

  assert.equal(calculateBoqItem(item).pricingStatus, "incomplete");
  assert.equal(calculateBoqItem({ ...item, qty: -1 }).pricingStatus, "invalid");
  assert.equal(calculateBoqItem({ ...item, qty: null }).pricingStatus, "invalid");
  const zero = calculateBoqTotals([{ ...item, qty: 0 }]);
  assert.equal(zero.items[0].pricingStatus, "complete");
  assert.equal(zero.items[0].total, 0);
  assert.equal(zero.confirmedGrandTotal, 0);
});

test("distinguishes missing, invalid, and zero manual rates", () => {
  const item = {
    name: "Manual rate item",
    qty: 1,
    unit: "item",
    pricingBasis: "manual",
  };

  assert.equal(calculateBoqItem(item).pricingStatus, "incomplete");
  assert.equal(
    calculateBoqItem({ ...item, manualRate: "" }).pricingStatus,
    "incomplete"
  );
  assert.equal(
    calculateBoqItem({ ...item, manualRate: 0 }).pricingStatus,
    "complete"
  );
  for (const manualRate of [null, -1, "abc", NaN, Infinity]) {
    assert.equal(
      calculateBoqItem({ ...item, manualRate }).pricingStatus,
      "invalid"
    );
  }
});

test("preserves authoritative pricing fields through JSON save and recalculation", () => {
  const initial = {
    id: "item-1",
    name: "Manual and component values",
    qty: "2",
    unit: "item",
    pricingBasis: "manual",
    manualRate: "25",
    materialRate: "10",
    labourRate: "4",
    otherCost: "1",
    componentApplicability: {
      materialRate: "applicable",
      labourRate: "not_applicable",
      otherCost: "unresolved",
    },
    marginPercent: "10",
    customMetadata: { source: "user" },
  };
  const calculated = calculateBoqTotals([initial]).items[0];
  const resumed = calculateBoqTotals(
    JSON.parse(JSON.stringify([calculated]))
  ).items[0];

  assert.equal(resumed.pricingBasis, "manual");
  assert.equal(resumed.manualRate, "25");
  assert.deepEqual(resumed.componentApplicability, initial.componentApplicability);
  assert.deepEqual(resumed.customMetadata, initial.customMetadata);
  assert.equal(resumed.rate, calculated.rate);
  assert.equal(resumed.total, calculated.total);
});

test("reports confirmed totals only for complete BOQs and provisional known subtotals otherwise", () => {
  const complete = calculateBoqTotals([
    {
      name: "Complete row",
      qty: 2,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 10,
    },
  ]);
  assert.equal(complete.confirmedGrandTotal, 20);
  assert.equal(complete.provisionalSubtotal, null);

  const partial = calculateBoqTotals([
    ...complete.items,
    {
      name: "",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: "",
    },
  ]);
  assert.equal(partial.confirmedGrandTotal, null);
  assert.equal(partial.provisionalSubtotal, 20);
  assert.deepEqual(partial.outstandingItems, [
    { index: 1, name: "", classification: "incomplete" },
  ]);

  const invalid = calculateBoqTotals([
    ...complete.items,
    {
      id: "invalid-row",
      name: "Invalid row",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: -1,
    },
  ]);
  assert.equal(invalid.confirmedGrandTotal, null);
  assert.equal(invalid.classification, "invalid");
  assert.equal(invalid.outstandingItems[0].id, "invalid-row");
});

test("does not confirm totals for priced rows missing required descriptions", () => {
  const result = calculateBoqTotals([
    {
      name: "",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 25,
    },
  ]);

  assert.equal(result.classification, "incomplete");
  assert.equal(result.confirmedGrandTotal, null);
  assert.equal(result.provisionalSubtotal, 25);
  assert.equal(result.items[0].pricingStatus, "incomplete");
});

test("guards component, line-total, and grand-total overflow", () => {
  const componentOverflow = calculateBoqTotals([
    {
      name: "Overflow components",
      qty: 1,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { ...allApplicable },
      materialRate: 1e308,
      labourRate: 1e308,
      otherCost: 0,
    },
  ]);
  assert.equal(componentOverflow.items[0].pricingStatus, "invalid");
  assert.equal(componentOverflow.confirmedGrandTotal, null);
  assert.equal(componentOverflow.items[0].total, undefined);

  const lineOverflow = calculateBoqTotals([
    {
      name: "Overflow line",
      qty: 1e308,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
  ]);
  assert.equal(lineOverflow.items[0].pricingStatus, "invalid");
  assert.equal(lineOverflow.items[0].total, undefined);

  const grandOverflow = calculateBoqTotals([
    {
      name: "Large row 1",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
    {
      name: "Large row 2",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
  ]);
  assert.equal(grandOverflow.arithmeticValid, false);
  assert.equal(grandOverflow.arithmeticError, "grand-total-overflow");
  assert.equal(grandOverflow.grandTotal, null);
  assert.equal(grandOverflow.confirmedGrandTotal, null);
});

test("collection validation rejects overflow across individually complete rows", () => {
  const items = [
    {
      name: "Large row 1",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
    {
      name: "Large row 2",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
  ];
  const totals = calculateBoqTotals(items);
  const validation = validateBoqItems(items);

  assert.deepEqual(
    totals.items.map((item) => item.pricingStatus),
    ["complete", "complete"]
  );
  assert.equal(totals.arithmeticValid, false);
  assert.equal(totals.grandTotal, null);
  assert.equal(totals.confirmedGrandTotal, null);
  assert.equal(validation.valid, false);
  assert.equal(validation.classification, "invalid");
  assert.ok(validation.errors.includes("items produce an arithmetic overflow"));
});

test("aligns pricing-request status and item collection validation with classification", () => {
  const request = pricingRequestToBoqItem(
    buildPricingRequest({ description: "Request", quantity: 2, unit: "item" })
  );
  const incomplete = {
    ...withComponentBasis(request),
    materialRate: 10,
  };
  const complete = {
    ...withComponentBasis(request),
    materialRate: 10,
    labourRate: 2,
    otherCost: 0,
  };
  const invalid = { ...complete, qty: -2 };

  assert.equal(getPricingRequestStatus(request), "Clarification Required");
  assert.equal(getPricingRequestStatus(incomplete), "Pricing In Progress");
  assert.equal(getPricingRequestStatus(complete), "Priced");
  assert.equal(getPricingRequestStatus(invalid), "Invalid Pricing");
  assert.equal(validateBoqItem(incomplete).classification, "incomplete");
  assert.equal(validateBoqItems([complete]).valid, true);
  assert.equal(validateBoqItems([complete, incomplete]).classification, "incomplete");
  assert.equal(validateBoqItems([]).classification, "incomplete");
});

test("classifies malformed items consistently across pricing entry points", () => {
  for (const item of [null, [], "not an item", 42, undefined]) {
    assert.equal(calculateBoqItem(item).pricingStatus, "invalid");
    assert.equal(classifyBoqItem(item), "invalid");
    assert.equal(validateBoqItem(item).classification, "invalid");
    assert.equal(validateBoqItems([item]).classification, "invalid");
    assert.equal(getPricingRequestStatus(item), "Invalid Pricing");
  }

  const sparseItems = new Array(1);
  assert.equal(calculateBoqTotals(sparseItems).classification, "invalid");
  assert.equal(validateBoqItems(sparseItems).classification, "invalid");

  const validNonRequest = {
    name: "Manual item",
    qty: 1,
    unit: "item",
    pricingBasis: "manual",
    manualRate: 5,
  };
  assert.equal(classifyBoqItem(validNonRequest), "complete");
  assert.equal(validateBoqItem(validNonRequest).classification, "complete");
  assert.equal(getPricingRequestStatus(validNonRequest), null);
});

test("builds export rows safely for incomplete pricing and labels provisional totals", () => {
  const exportData = buildBoqExportData([
    {
      name: "Priced row",
      qty: 2,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 10,
    },
    {
      name: "Incomplete row",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: "",
    },
  ], "R");

  assert.equal(exportData.summaryLabel, "Provisional subtotal");
  assert.equal(exportData.summaryValue, "R20.00");
  assert.equal(exportData.rows[1][7], "Not available");
  assert.equal(exportData.rows[1][8], "Not available");
  assert.equal(exportData.spreadsheetRows[1][7], "Not available");
  assert.deepEqual(
    exportData.outstandingItems.map(({ name, classification }) => ({
      name,
      classification,
    })),
    [{ name: "Incomplete row", classification: "incomplete" }]
  );
});

test("export output never presents invalid pricing as confirmed or zero", () => {
  const exportData = buildBoqExportData([
    {
      name: "Invalid row",
      qty: 2,
      unit: "item",
      pricingBasis: "manual",
      manualRate: -1,
    },
  ], "R");

  assert.equal(exportData.summaryLabel, "Total unavailable — invalid pricing");
  assert.equal(exportData.summaryValue, "Not available");
  assert.equal(exportData.rows[0][4], "item");
  assert.equal(exportData.rows[0][7], "Not available");
  assert.equal(exportData.rows[0][8], "Not available");
  assert.equal(exportData.spreadsheetRows[0][4], "item");
  assert.equal(exportData.spreadsheetRows[0][7], "Not available");
  assert.equal(exportData.spreadsheetRows[0][8], "Not available");
});

test("export output withholds totals on arithmetic overflow", () => {
  const exportData = buildBoqExportData([
    {
      name: "Large row 1",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
    {
      name: "Large row 2",
      qty: 1,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 1e308,
    },
  ], "R");

  assert.equal(exportData.summaryLabel, "Total unavailable — arithmetic overflow");
  assert.equal(exportData.summaryValue, "Not available");
  assert.equal(exportData.outstandingItems.length, 2);
  assert.ok(
    exportData.outstandingItems.every(
      ({ classification }) => classification === "arithmetic overflow"
    )
  );
});

test("saved-project summaries distinguish confirmed, provisional, and legacy totals", () => {
  const complete = buildSavedProjectSummary({
    grandTotal: 999,
    boq: [{
      name: "Complete row",
      qty: 2,
      unit: "item",
      pricingBasis: "manual",
      manualRate: 10,
    }],
  });
  const provisional = buildSavedProjectSummary({
    grandTotal: 999,
    boq: [
      {
        name: "Complete row",
        qty: 2,
        unit: "item",
        pricingBasis: "manual",
        manualRate: 10,
      },
      {
        name: "Legacy row",
        qty: 1,
        unit: "item",
        rate: 4,
      },
    ],
  });
  const legacy = buildSavedProjectSummary({ grandTotal: 0 });
  const missing = buildSavedProjectSummary({});

  assert.deepEqual(complete, {
    label: "Confirmed grand total",
    amount: 20,
  });
  assert.deepEqual(provisional, {
    label: "Provisional subtotal",
    amount: 24,
  });
  assert.deepEqual(legacy, {
    label: "Saved total (status unknown)",
    amount: 0,
  });
  assert.deepEqual(missing, {
    label: "Saved total unavailable",
    amount: null,
  });
});
