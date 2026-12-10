import assert from "node:assert/strict";
import test from "node:test";
import { buildBoqPdfPresentation } from "./buildBoqPdfPresentation.js";

const componentItem = {
  name: "Supply and install concrete",
  sectionId: "concrete",
  qty: 2,
  unit: "m3",
  pricingBasis: "components",
  componentApplicability: {
    materialRate: "applicable",
    labourRate: "applicable",
    otherCost: "not_applicable",
  },
  materialRate: 100,
  labourRate: 25,
  marginPercent: 10,
};

test("internal PDF presentation includes available cost build-up and calculations", () => {
  const document = buildBoqPdfPresentation({
    items: [componentItem],
    sections: [{ id: "concrete", label: "Concrete" }],
    currency: "R",
  });

  assert.match(document.filename, /Internal_Release/);
  assert.ok(document.headers.includes("Material rate"));
  assert.ok(document.headers.includes("Base rate"));
  assert.ok(document.headers.includes("Margin"));
  assert.ok(document.headers.includes("Margin %"));
  assert.equal(document.headers.indexOf("Margin %"), document.headers.indexOf("Margin") + 1);
  assert.equal(document.rows[0][11], "10.00%");
  assert.ok(document.headers.includes("Final rate"));
  assert.equal(document.rows[0][1], "Concrete");
  assert.equal(document.rows[0][6], "R100.00");
  assert.equal(document.rows[0][7], "R25.00");
});

test("external PDF presentation exposes only client BOQ fields", () => {
  const document = buildBoqPdfPresentation({
    items: [componentItem],
    currency: "R",
    presentation: "external",
  });

  assert.match(document.filename, /External_Submission/);
  assert.deepEqual(document.headers, [
    "No.",
    "Item description",
    "Quantity",
    "Unit",
    "Final unit rate",
    "Line amount",
  ]);
  assert.deepEqual(document.rows[0], [
    1,
    "Supply and install concrete",
    2,
    "m3",
    "R138.89",
    "R277.78",
  ]);
  assert.equal(document.rows[0].some((value) => /material|labour|margin|base rate/i.test(String(value))), false);
  assert.equal(document.headers.some((header) => /margin/i.test(header)), false);
});

test("external PDF does not label provisional rates or amounts as final", () => {
  const document = buildBoqPdfPresentation({
    presentation: "external",
    items: [{
      name: "Unpriced walling",
      qty: 10,
      unit: "m2",
      pricingBasis: "components",
      componentApplicability: {
        materialRate: "unresolved",
      },
      materialRate: 20,
    }],
  });

  assert.equal(document.rows[0][4], "Not confirmed");
  assert.equal(document.rows[0][5], "Not confirmed");
});
