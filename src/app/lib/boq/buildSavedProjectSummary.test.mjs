import assert from "node:assert/strict";
import test from "node:test";

import { buildSavedProjectSummary } from "./buildSavedProjectSummary.js";

const incompleteItem = {
  name: "Unpriced item",
  qty: 1,
  unit: "item",
  pricingBasis: "manual",
  manualRate: "",
};

test("does not show a zero provisional subtotal when the BOQ has no priced amounts", () => {
  assert.deepEqual(
    buildSavedProjectSummary({ boq: [incompleteItem] }),
    { label: "No priced amounts available", amount: null }
  );
});

test("shows a provisional subtotal when a partial BOQ has a priced amount", () => {
  assert.deepEqual(
    buildSavedProjectSummary({
      boq: [
        {
          name: "Priced item",
          qty: 2,
          unit: "item",
          pricingBasis: "manual",
          manualRate: 10,
        },
        incompleteItem,
      ],
    }),
    { label: "Provisional subtotal", amount: 20 }
  );
});

test("retains an explicitly supplied zero rate as a priced amount", () => {
  assert.deepEqual(
    buildSavedProjectSummary({
      boq: [
        {
          name: "Zero-priced item",
          qty: 2,
          unit: "item",
          pricingBasis: "manual",
          manualRate: 0,
        },
        incompleteItem,
      ],
    }),
    { label: "Provisional subtotal", amount: 0 }
  );
});

test("shows a confirmed total for a complete BOQ, including a zero total", () => {
  assert.deepEqual(
    buildSavedProjectSummary({
      boq: [{
        name: "Zero-priced item",
        qty: 2,
        unit: "item",
        pricingBasis: "manual",
        manualRate: 0,
      }],
    }),
    { label: "Confirmed grand total", amount: 0 }
  );
});

test("keeps legacy saved totals labelled as having unknown status", () => {
  assert.deepEqual(
    buildSavedProjectSummary({ grandTotal: 0 }),
    { label: "Saved total (status unknown)", amount: 0 }
  );
});
