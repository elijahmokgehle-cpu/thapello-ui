import assert from "node:assert/strict";
import test from "node:test";
import { applyGlobalBoqMargin } from "./applyGlobalBoqMargin.js";

const rows = [
  { id: "a", name: "A", qty: 1, unit: "m", pricingBasis: "manual", manualRate: 100, marginPercent: 5 },
  { id: "b", name: "B", qty: 2, unit: "m", pricingBasis: "manual", manualRate: 50, marginPercent: 12 },
  { id: "hidden", name: "Hidden", qty: 1, unit: "m", pricingBasis: "manual", manualRate: 10, hidden: true },
  { id: "bad", name: "Bad", qty: 1, unit: "m", pricingBasis: "unresolved" },
  { id: "invalid", name: "Invalid", qty: 1, unit: "m", pricingBasis: "manual", manualRate: -4 },
];

test("global margin applies via existing calculation to eligible rows, including hidden items", () => {
  const result = applyGlobalBoqMargin(rows, "7");
  assert.equal(result.valid, true);
  assert.equal(result.applied, 3);
  assert.equal(result.skipped, 2);
  assert.equal(result.items[0].marginPercent, 7);
  assert.equal(result.items[0].marginAmount, 100 * 7 / 93);
  assert.equal(result.items[2].marginPercent, 7);
  assert.equal(result.items[3].pricingBasis, rows[3].pricingBasis);
  assert.equal(result.items[3].marginPercent, undefined);
  assert.equal(result.items[4].manualRate, -4);
  assert.equal(result.items[4].marginPercent, undefined);
  assert.equal(rows[0].marginPercent, 5);
});

test("individual margin overrides remain until deliberate reapplication", () => {
  const applied = applyGlobalBoqMargin(rows, 7).items;
  const individuallyEdited = applied.map((item) => item.id === "a" ? { ...item, marginPercent: 4 } : item);
  assert.equal(individuallyEdited[0].marginPercent, 4);
  const reapplied = applyGlobalBoqMargin(individuallyEdited, 7);
  assert.equal(reapplied.items[0].marginPercent, 7);
  assert.equal(reapplied.items[1].marginPercent, 7);
});

test("invalid global percentages are rejected without modifying rows", () => {
  for (const value of ["", -1, 100, "bad"]) {
    const result = applyGlobalBoqMargin(rows, value);
    assert.equal(result.valid, false);
    assert.equal(result.items, rows);
  }
});
