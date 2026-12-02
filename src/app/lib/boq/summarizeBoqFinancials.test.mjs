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
  assert.equal(summary.vatConfigured, false);
  assert.equal(summary.vatAmount, null);
  assert.equal(summary.includingVat.amount, null);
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

test("VAT is calculated only from an explicit valid rate", () => {
  const items = [{ name: "Work", qty: 1, unit: "item", pricingBasis: "manual", manualRate: 100 }];
  const configured = summarizeBoqFinancials(items, { vatRatePercent: 15 });
  const invalid = summarizeBoqFinancials(items, { vatRatePercent: 101 });

  assert.equal(configured.vatAmount, 15);
  assert.equal(configured.includingVat.amount, 115);
  assert.equal(invalid.vatConfigured, false);
  assert.equal(invalid.includingVat.amount, null);
});
