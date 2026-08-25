import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "../../api/boq/route.js";
import { validateBoqItem } from "./boqItemContract.js";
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
