import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "../../api/boq/route.js";
import { validateBoqItem } from "./boqItemContract.js";
import {
  buildPricingRequest,
  getPricingRequestStatus,
  pricingRequestToBoqItem,
  summarizePricingRequests,
} from "./buildPricingRequest.js";
import { calculateBoqTotals } from "./calculateBoqTotals.js";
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
  materialRate: 250,
  labourRate: 100,
  otherCost: 20,
};

test("preserves legacy rates when margin is absent", () => {
  const { items, grandTotal } = calculateBoqTotals([legacyItem]);

  assert.equal(items[0].baseRate, 100);
  assert.equal(items[0].marginAmount, 0);
  assert.equal(items[0].rate, 100);
  assert.equal(items[0].total, 1000);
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
  assert.equal(items[0].total, 1000);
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

  assert.equal(items[0].baseRate, 0);
  assert.equal(items[0].marginAmount, 0);
  assert.equal(items[0].rate, 0);
  assert.equal(items[0].total, 0);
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
  assert.equal(items[0].total, 0);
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
    [initial.items[0].total, initial.items[1].total, initial.grandTotal],
    [1000, 1000, 2000]
  );
  assert.deepEqual(
    [updated.items[0].total, updated.items[1].total, updated.grandTotal],
    [2000, 1000, 3000]
  );
});

test("keeps the BOQ API response compatible", async () => {
  const response = await POST(
    new Request("http://localhost/api/boq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(data.items));
  assert.equal(typeof data.grandTotal, "number");
  assert.ok(data.boqDocument);
  assert.ok(data.generationContext);
  assert.deepEqual(data.boqDocument.sections, []);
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
    name: "Ceramic floor tiles",
    pricingRequest: {
      description: "Ceramic floor tiles",
      quantity: "100",
      unit: "m²",
    },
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

  assert.deepEqual(item.pricingRequest, {
    description: "Ceramic floor tiles",
    quantity: "100",
    unit: "m²",
    projectContext: { projectName: "Office" },
  });
  assert.equal(calculateBoqTotals([item]).items[0].rate, undefined);

  const completed = calculateBoqTotals([
    {
      ...item,
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
  ]).items[0];

  assert.deepEqual(completed.pricingRequest, item.pricingRequest);
  assert.ok(Math.abs(completed.rate - 411.1111111111111) < 1e-10);
  assert.ok(Math.abs(completed.total - 41111.11111111111) < 1e-8);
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
      ...requests[1],
      materialRate: 250,
      labourRate: 100,
      otherCost: 20,
      marginPercent: 10,
    },
    requests[2],
  ]).items;

  assert.deepEqual(
    priced.map((item) => getPricingRequestStatus(item)),
    ["Pricing Required", "Priced", "Pricing Required"]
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
    required,
    { ...inProgress, materialRate: 100 },
    { ...priced, materialRate: 100, labourRate: 20, otherCost: 5 },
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
  assert.equal(calculated[1].rate, 100);
  assert.equal(calculated[2].rate, 125);
});

test("supports requests with missing quantity or unit", () => {
  assert.deepEqual(
    pricingRequestToBoqItem(
      buildPricingRequest({ description: "Plastering" })
    ),
    {
      name: "Plastering",
      pricingRequest: { description: "Plastering" },
    }
  );
  assert.deepEqual(
    pricingRequestToBoqItem(
      buildPricingRequest({ description: "1000 bricks", quantity: 1000 })
    ),
    {
      name: "1000 bricks",
      pricingRequest: { description: "1000 bricks", quantity: 1000 },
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
      materialRate: "250",
      labourRate: "100",
      otherCost: "20",
      marginPercent: "10",
    },
  });
  const item = pricingRequestToBoqItem(request);
  const calculated = calculateBoqTotals([item]).items[0];

  assert.deepEqual(item, {
    name: "Ceramic floor tiles",
    pricingRequest: {
      description: "Ceramic floor tiles",
      quantity: "100",
      unit: "m²",
      pricingInputs: {
        materialRate: "250",
        labourRate: "100",
        otherCost: "20",
        marginPercent: "10",
      },
    },
    qty: "100",
    unit: "m²",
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
  assert.deepEqual(item.pricingRequest, {
    description: "Concrete",
    quantity: 10,
    unit: "m³",
  });
  assert.equal(calculated.rate, undefined);
  assert.equal(calculated.total, 0);
});

test("preserves editable BOQ state through save/load serialization", () => {
  const savedBoq = calculateBoqTotals([
    {
      name: "Concrete",
      qty: "10",
      unit: "m3",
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
  assert.equal(resumed.items[1].total, 1000);
  assert.equal(resumed.items[2].rate, undefined);
  assert.deepEqual(resumed.items[2].pricingRequest, {
    description: "Ceramic floor tiles",
    quantity: 100,
    unit: "m2",
  });
  assert.equal(resumed.items[2].total, 0);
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
      ...items[0],
      materialRate: 250,
      labourRate: 100,
      otherCost: 20,
      marginPercent: 10,
    },
    items[1],
    {
      ...items[2],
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
    ["Priced", "Pricing Required", "Priced"]
  );
  assert.deepEqual(
    resumed.map((item) => item.pricingRequest.description),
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

  assert.equal(edited.baseRate, 0);
  assert.equal(edited.marginAmount, 0);
  assert.equal(edited.rate, 0);
  assert.equal(edited.total, 0);
});

test("builds complete rate intelligence context from existing project intelligence", () => {
  const request = buildPricingRequest({
    description: "Office floor tiles",
    quantity: 120,
    unit: "m²",
  });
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
});

test("reconstructs deterministic context without mutating inputs", () => {
  const request = {
    description: "Concrete slab",
    quantity: "250",
    unit: "m²",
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
  assert.equal(resumed.total, 250);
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
    request: { description: "Concrete", unit: "m²" },
    projectProfile: { projectType: "Commercial" },
  });
  const usable = assessReferenceRates({
    context: usableContext,
    benchmarks: [{ id: "usable", description: "Concrete", unit: "m²", rate: 100, sourceType: "published_reference", sourceName: "Source A", applicability: { projectType: "Commercial" } }],
  });
  const strongContext = buildRateIntelligenceContext({
    request: { description: "Concrete", unit: "m²" },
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
    request: { description: "Concrete", unit: "m²" },
    projectProfile: { projectType: "Commercial" },
  });
  const references = [
    { id: "a", description: "Concrete", unit: "m²", rateRange: { low: 100, high: 130 }, sourceType: "published_reference", sourceName: "Source A", effectiveDate: "2024-01-01" },
    { id: "b", description: "Concrete", unit: "m²", rateRange: { low: 110, high: 140 }, sourceType: "tender_rate", sourceName: "Source B", effectiveDate: "2025-01-01" },
  ];
  const supported = assessReferenceRates({ context, benchmarks: references, asOfDate: "2026-08-27" });
  const conflicting = assessReferenceRates({
    context,
    benchmarks: [
      ...references,
      { id: "c", description: "Concrete", unit: "m²", rateRange: { low: 300, high: 350 }, sourceType: "internal_rate", sourceName: "Source C" },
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

test("builds explicit QS decisions and deterministic actions without changing pricing evidence", () => {
  const reference = {
    id: "decision-reference",
    description: "Concrete",
    unit: "m²",
    rate: 100,
    sourceType: "published_reference",
    sourceName: "Source A",
  };
  const weakContext = buildRateIntelligenceContext({ request: { description: "Concrete", unit: "m²" } });
  const usableContext = buildRateIntelligenceContext({
    request: { description: "Concrete", unit: "m²" },
    projectProfile: { projectType: "Commercial" },
  });
  const strongContext = buildRateIntelligenceContext({
    request: { description: "Concrete", unit: "m²" },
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
      projectContext: { location: { country: "South Africa", province: "Gauteng", city: "Johannesburg" } },
    },
  });
  const baseReference = {
    id: "dated",
    description: "Concrete",
    unit: "m²",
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
    context: buildRateIntelligenceContext({ request: { description: "Concrete", unit: "m²" } }),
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
