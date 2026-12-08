import assert from "node:assert/strict";
import test from "node:test";
import { summarizeBoqFinancials } from "./summarizeBoqFinancials.js";

test("manual rates contribute once to the excluding-VAT total and are not treated as components", () => {
  const summary = summarizeBoqFinancials([
    {
      name: "Measured work",
      qty: 4,
      unit: "m2",
      pricingBasis: "manual",
      manualRate: 25,
      marginPercent: 10,
    },
  ]);

  assert.equal(summary.manualRateAmount.amount, 100);
  assert.ok(Math.abs(summary.excludingVat.amount - (1000 / 9)) < 1e-10);
  assert.equal(summary.materialCost, null);
  assert.equal(summary.labourCost, null);
  assert.equal(summary.otherCost, null);
  assert.ok(Math.abs(summary.margin.amount - (100 / 9)) < 1e-10);
  assert.equal(summary.vatConfigured, true);
  assert.equal(summary.vatRatePercent, 15);
  assert.ok(Math.abs(summary.vatAmount - (1000 / 9) * 0.15) < 1e-10);
  assert.ok(Math.abs(summary.includingVat.amount - (1000 / 9) * 1.15) < 1e-10);
});

test("component totals use applicable component costs and calculate margin without double counting", () => {
  const summary = summarizeBoqFinancials([
    {
      name: "Concrete work",
      qty: 2,
      unit: "m3",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "applicable",
        labourRate: "applicable",
        otherCost: "not_applicable",
      },
      materialRate: 10,
      labourRate: 5,
      marginPercent: 10,
    },
  ]);

  assert.equal(summary.materialCost.amount, 20);
  assert.equal(summary.labourCost.amount, 10);
  assert.equal(summary.otherCost.amount, 0);
  assert.ok(Math.abs(summary.margin.amount - (10 / 3)) < 1e-10);
  assert.ok(Math.abs(summary.excludingVat.amount - (100 / 3)) < 1e-10);
});

test("category totals sum quantity-extended component amounts, not unit rates", () => {
  const summary = summarizeBoqFinancials([
    {
      name: "Item 1",
      qty: 1,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { materialRate: "applicable", labourRate: "not_applicable", otherCost: "not_applicable" },
      materialRate: 5,
    },
    {
      name: "Item 2",
      qty: 2,
      unit: "item",
      pricingBasis: "components",
      componentApplicability: { materialRate: "applicable", labourRate: "not_applicable", otherCost: "not_applicable" },
      materialRate: 10,
    },
  ]);

  assert.equal(summary.materialCost.amount, 25);
  assert.notEqual(summary.materialCost.amount, 15);
});

test("component totals are withheld when applicability or quantities are unresolved", () => {
  const summary = summarizeBoqFinancials([
    {
      name: "Walling",
      qty: "",
      unit: "m2",
      pricingBasis: "components",
      componentApplicability: { materialRate: "unresolved" },
      materialRate: 20,
    },
  ]);

  assert.equal(summary.materialCost, null);
  assert.equal(summary.excludingVat.status, "unavailable");
});

test("South African VAT defaults to 15 percent and accepts explicit valid rates", () => {
  const items = [{ name: "Work", qty: 1, unit: "item", pricingBasis: "manual", manualRate: 100 }];
  const defaultRate = summarizeBoqFinancials(items);
  const configured = summarizeBoqFinancials(items, { vatRatePercent: 15 });
  const invalid = summarizeBoqFinancials(items, { vatRatePercent: 101 });

  assert.equal(defaultRate.vatRatePercent, 15);
  assert.equal(defaultRate.vatAmount, 15);
  assert.equal(defaultRate.includingVat.amount, 115);
  assert.equal(configured.vatAmount, 15);
  assert.equal(configured.includingVat.amount, 115);
  assert.equal(invalid.vatConfigured, false);
  assert.equal(invalid.includingVat.amount, null);
});

test("mixed rows preserve calculable component and provisional totals without treating missing inputs as zero", () => {
  const summary = summarizeBoqFinancials([
    { name: "Complete component", qty: 2, unit: "m", pricingBasis: "components", componentApplicability: { materialRate: "applicable", labourRate: "not_applicable", otherCost: "not_applicable" }, materialRate: 5 },
    { name: "Provisional component", qty: 3, unit: "m", pricingBasis: "components", componentApplicability: { materialRate: "applicable", labourRate: "unresolved", otherCost: "not_applicable" }, materialRate: 4, marginPercent: 10 },
    { name: "Incomplete manual", qty: 1, unit: "m", pricingBasis: "manual", manualRate: "" },
    { name: "Invalid manual", qty: -1, unit: "m", pricingBasis: "manual", manualRate: 20 },
  ]);

  assert.equal(summary.materialCost.amount, 22);
  assert.equal(summary.materialCost.status, "partial");
  assert.equal(summary.labourCost.amount, 0);
  assert.equal(summary.otherCost.amount, 0);
  assert.equal(summary.manualRateAmount, null);
  assert.ok(summary.excludingVat.amount > 0);
  assert.equal(summary.excludingVat.status, "partial");
  assert.equal(summary.includingVat.status, "partial");
  assert.deepEqual(summary.counts, { complete: 1, provisional: 1, incomplete: 1, invalid: 1 });
});

test("an unresolved category is partial when another row has a calculable value", () => {
  const summary = summarizeBoqFinancials([
    { name: "Known", qty: 2, unit: "m", pricingBasis: "components", componentApplicability: { materialRate: "applicable", labourRate: "unresolved", otherCost: "not_applicable" }, materialRate: 8 },
    { name: "Unknown", qty: 1, unit: "m", pricingBasis: "components", componentApplicability: { materialRate: "unresolved", labourRate: "unresolved", otherCost: "not_applicable" } },
  ]);
  assert.equal(summary.materialCost.amount, 16);
  assert.equal(summary.materialCost.status, "partial");
});
