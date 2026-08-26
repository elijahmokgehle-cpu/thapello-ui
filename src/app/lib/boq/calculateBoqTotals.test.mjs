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
    requiringPricing: 2,
  });
  assert.equal(priced[0].rate, undefined);
  assert.equal(priced[2].rate, undefined);
  assert.equal(priced[1].total, 32888.88888888889);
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
