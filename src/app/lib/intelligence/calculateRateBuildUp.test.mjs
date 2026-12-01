import test from "node:test";
import assert from "node:assert/strict";
import {
  RATE_BUILD_UP_CATEGORIES,
  calculateRateBuildUp,
} from "./calculateRateBuildUp.js";

const request = {
  description: "Supply and place reinforced concrete",
  specification: "30 MPa concrete, exposure class XC2",
  unit: "m³",
  currency: "ZAR",
  pricingDate: "2026-04-01",
  projectContext: {
    location: {
      country: "South Africa",
      province: "Gauteng",
      city: "Johannesburg",
    },
  },
};

function buildUp() {
  const amounts = {
    materials: [4, 100],
    labour: [5, 40],
    plant: [1, 100],
    transport: [1, 50],
    waste: [1, 100],
    subcontractor: [1, 50],
    "other-direct": [1, 50],
    overheads: [1, 50],
  };
  return {
    outputQuantity: 10,
    currency: "ZAR",
    pricingDate: "2026-04-01",
    location: { ...request.projectContext.location },
    specification: request.specification,
    componentApplicability: Object.fromEntries(
      RATE_BUILD_UP_CATEGORIES.map((category) => [category, "applicable"])
    ),
    components: Object.entries(amounts).map(([category, [quantity, rate]]) => ({
      id: `${category}-input`,
      category,
      description: `${category} input`,
      quantity,
      unit: "item",
      rateUnit: "item",
      rate,
      currency: "ZAR",
      pricingDate: "2026-04-01",
      location: { ...request.projectContext.location },
      appliesToSpecification: request.specification,
      sourceName: `${category} quote`,
      sourceReference: `quote://${category}#line=1`,
    })),
    marginPercent: 20,
  };
}

test("calculates a traceable multi-component rate with the established gross-margin formula", () => {
  const result = calculateRateBuildUp({ request, buildUp: buildUp() });

  assert.equal(result.status, "calculated");
  assert.equal(result.calculation.knownCostSubtotal, 1000);
  assert.equal(result.calculation.baseRate, 100);
  assert.equal(result.calculation.marginAmount, 25);
  assert.equal(result.calculation.rate, 125);
  assert.equal(result.calculation.marginMethod, "gross-margin-on-selling-price");
  assert.equal(result.calculation.components.length, 8);
  assert.equal(result.calculation.currency, "ZAR");
  assert.equal(result.evidenceClass, "calculated");
  assert.equal(
    result.verificationStatus,
    "component inputs are not independently verified"
  );
  assert.equal(result.sourceReferences.length, 8);
});

test("keeps historical or geographically mismatched component costs provisional", () => {
  const input = buildUp();
  input.components[0].pricingDate = "2025-01-01";
  input.components[1].location = {
    country: "South Africa",
    province: "Western Cape",
    city: "Cape Town",
  };
  const result = calculateRateBuildUp({ request, buildUp: input });

  assert.equal(result.status, "provisional");
  assert.equal(result.calculation.rate, null);
  assert.equal(result.calculation.provisionalRate, 125);
  assert.ok(result.context.issues.some((issue) => /no escalation was applied/i.test(issue)));
  assert.ok(result.context.issues.some((issue) => /no location adjustment was applied/i.test(issue)));
});

test("does not sum components priced in a different currency", () => {
  const input = buildUp();
  input.components[1].currency = "USD";
  const result = calculateRateBuildUp({ request, buildUp: input });
  const labour = result.calculation.components.find(
    ({ category }) => category === "labour"
  );

  assert.equal(labour.status, "currency-mismatch");
  assert.equal(labour.extendedAmount, 200);
  assert.equal(result.status, "incomplete");
  assert.equal(result.calculation.knownCostSubtotal, 800);
  assert.equal(result.calculation.rate, null);
  assert.equal(result.calculation.provisionalRate, 100);

  const missingTargetCurrency = { ...request, currency: undefined };
  const mixedCurrencyInput = buildUp();
  delete mixedCurrencyInput.currency;
  mixedCurrencyInput.components[1].currency = "USD";
  const mixedCurrency = calculateRateBuildUp({
    request: missingTargetCurrency,
    buildUp: mixedCurrencyInput,
  });
  assert.equal(mixedCurrency.status, "incomplete");
  assert.equal(mixedCurrency.calculation.knownCostSubtotal, null);
  assert.ok(
    mixedCurrency.calculation.componentTotals.every(
      ({ amount, currency }) =>
        amount === null || (currency === "ZAR" || currency === "USD")
    )
  );
});

test("does not let explicitly excluded components qualify or change the calculated total", () => {
  const input = buildUp();
  input.componentApplicability.labour = "not_applicable";
  const result = calculateRateBuildUp({ request, buildUp: input });

  assert.equal(result.status, "calculated");
  assert.equal(result.calculation.knownCostSubtotal, 800);
  assert.equal(result.calculation.rate, 100);
  assert.equal(
    result.calculation.components.find(({ category }) => category === "labour")
      .status,
    "excluded"
  );
});

test("reports missing applicable components without presenting the known subtotal as final", () => {
  const input = buildUp();
  input.components = input.components.filter(({ category }) => category !== "plant");
  const result = calculateRateBuildUp({ request, buildUp: input });

  assert.equal(result.status, "incomplete");
  assert.equal(result.calculation.rate, null);
  assert.equal(result.calculation.provisionalRate, 112.5);
  assert.ok(
    result.missingInformation.some(
      ({ field }) => field === "components.plant"
    )
  );
});

test("rejects inconsistent component units and invalid margins", () => {
  const input = buildUp();
  input.components[0].rateUnit = "kg";
  input.marginPercent = 100;
  const result = calculateRateBuildUp({ request, buildUp: input });

  assert.equal(result.status, "invalid");
  assert.ok(result.errors.some((error) => /rateUnit must exactly match/.test(error)));
  assert.ok(result.errors.some((error) => /marginPercent/.test(error)));
  assert.equal(result.calculation.rate, null);
});

test("reports inconsistent request and build-up context instead of choosing one", () => {
  const input = buildUp();
  input.currency = "USD";
  const result = calculateRateBuildUp({ request, buildUp: input });

  assert.equal(result.status, "invalid");
  assert.ok(result.errors.some((error) => /currency conflicts/.test(error)));
});
