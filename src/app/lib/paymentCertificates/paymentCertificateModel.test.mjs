import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPaymentCertificateDraft,
  buildPaymentCertificateSchedule,
  calculatePaymentCertificateFinance,
  moneyToCents,
  validatePaymentCertificateMetadata,
} from "./paymentCertificateModel.js";

const project = {
  id: "project-a", userId: "owner-a", projectName: "Brick House", projectReference: "BH-01",
  boq: [{ id: "brickwork", itemNumber: "1.1", name: "Brickwork", qty: 120, unit: "m²", rate: 250 }],
};

test("BOQ schedule calculates cumulative and current-period quantities and amounts", () => {
  const result = calculatePaymentCertificateFinance({ lines: [{
    boqItemId: "brickwork", itemNumber: "1.1", description: "Brickwork", unit: "m²", contractQuantity: 120,
    contractRate: 250, previousCumulativeQuantity: 24, currentCumulativeQuantity: 80,
  }] });
  const [line] = result.lines;
  assert.equal(line.currentPeriodQuantity, 56);
  assert.equal(line.previousCumulativeAmountCents, 600000);
  assert.equal(line.currentCumulativeAmountCents, 2000000);
  assert.equal(line.currentPeriodAmountCents, 1400000);
  assert.deepEqual(result.validationErrors, []);
});

test("retention and VAT are deterministically calculated on the period valuation", () => {
  const result = calculatePaymentCertificateFinance({
    lines: [{ boqItemId: "brickwork", itemNumber: "1.1", description: "Brickwork", unit: "m²", contractQuantity: 120, contractRate: 250, previousCumulativeQuantity: 24, currentCumulativeQuantity: 80 }],
    adjustments: { retentionPercent: 10, contraCharges: 500, materialsOnSite: 1000, variationAdjustment: 0, otherAdjustments: 0 },
  });
  assert.equal(result.finance.currentPeriodWorkValueCents, 1400000);
  assert.equal(result.finance.retentionAmountCents, 140000);
  assert.equal(result.finance.vatAmountCents, 217500);
  assert.equal(result.finance.netAmountPayableCents, 1527500);
});

test("a subsequent certificate starts from the previous saved cumulative quantities", () => {
  const first = buildPaymentCertificateDraft({
    project, ownerId: "owner-a", certificateId: "cert-1", number: "PC-001", valuationDate: "2026-01-31",
    periodStart: "2026-01-01", periodEnd: "2026-01-31", boqReference: "BH-01",
  });
  first.lines[0].currentCumulativeQuantity = 80;
  const secondSchedule = buildPaymentCertificateSchedule(project.boq, first);
  assert.equal(secondSchedule[0].previousCumulativeQuantity, 80);
  assert.equal(secondSchedule[0].currentCumulativeQuantity, 80);
});

test("certificate schedules require permanent BOQ IDs and refuse to guess legacy position references", () => {
  assert.throws(() => buildPaymentCertificateSchedule([{ name: "Concrete", qty: 10, unit: "m3", rate: 100 }]), /permanent unique item identifiers/);
  assert.throws(() => buildPaymentCertificateSchedule([{ id: "concrete", name: "Concrete", qty: 10, unit: "m3", rate: 100 }], {
    lines: [{ boqItemId: "index:0", description: "Concrete", unit: "m3", contractQuantity: 10, contractRate: 100, currentCumulativeQuantity: 3 }],
  }), /Manual reconciliation is required/);
});

test("manual-rate and component-priced BOQ items are both claimable; variation additions start unclaimed", () => {
  const schedule = buildPaymentCertificateSchedule([
    { id: "manual-line", name: "Manual item", qty: 4, unit: "m", pricingBasis: "manual", manualRate: 45 },
    {
      id: "built-line", name: "Built-up item", qty: 3, unit: "m2", pricingBasis: "components",
      componentApplicability: { materialRate: "applicable", labourRate: "applicable", otherCost: "not_applicable" },
      materialRate: 20, labourRate: 10, marginPercent: 10,
    },
    { id: "variation-v1", name: "Additional work", qty: 2, unit: "m", pricingBasis: "manual", manualRate: 60, variationId: "v1", variationNumber: "VO-1" },
  ]);
  assert.deepEqual(schedule.map((line) => line.contractRate), [45, 33.333333, 60]);
  assert.deepEqual(schedule.map((line) => line.currentCumulativeQuantity), [0, 0, 0]);
  assert.equal(schedule[2].variationId, "v1");
  assert.equal(schedule[2].variationNumber, "VO-1");
  const result = calculatePaymentCertificateFinance({
    lines: schedule.map((line) => ({ ...line, currentCumulativeQuantity: line.boqItemId === "manual-line" ? 1 : line.currentCumulativeQuantity })),
  });
  assert.deepEqual(result.validationErrors, []);
  assert.equal(result.lines[0].currentPeriodAmountCents, 4500);
});

test("certificate schedule continuity follows permanent IDs after BOQ rows are reordered", () => {
  const schedule = buildPaymentCertificateSchedule([
    { id: "line-b", itemNumber: "2", name: "B", qty: 10, unit: "m3", rate: 200 },
    { id: "line-a", itemNumber: "1", name: "A", qty: 10, unit: "m3", rate: 100 },
  ], { lines: [
    { boqItemId: "line-a", itemNumber: "1", description: "A", unit: "m3", contractQuantity: 10, contractRate: 100, currentCumulativeQuantity: 3 },
    { boqItemId: "line-b", itemNumber: "2", description: "B", unit: "m3", contractQuantity: 10, contractRate: 200, currentCumulativeQuantity: 2 },
  ] });
  assert.deepEqual(schedule.map((line) => line.boqItemId), ["line-a", "line-b"]);
  assert.deepEqual(schedule.map((line) => line.previousCumulativeQuantity), [3, 2]);
});

test("cumulative quantities cannot decrease or exceed the BOQ quantity", () => {
  const belowPrevious = calculatePaymentCertificateFinance({ lines: [{ boqItemId: "brickwork", description: "Brickwork", unit: "m²", contractQuantity: 120, contractRate: 250, previousCumulativeQuantity: 24, currentCumulativeQuantity: 23 }] });
  assert.ok(belowPrevious.validationErrors.some((message) => message.includes("cannot be below")));
  const aboveContract = calculatePaymentCertificateFinance({ lines: [{ boqItemId: "brickwork", description: "Brickwork", unit: "m²", contractQuantity: 120, contractRate: 250, previousCumulativeQuantity: 24, currentCumulativeQuantity: 121 }] });
  assert.ok(aboveContract.validationErrors.some((message) => message.includes("cannot exceed")));
});

test("unsafe cent totals and monetary inputs with fractional cents are rejected", () => {
  const largeLine = (id) => ({
    boqItemId: id, description: id, unit: "item", contractQuantity: 10_000,
    contractRate: 5_000_000_000, previousCumulativeQuantity: 0, currentCumulativeQuantity: 10_000,
  });
  const result = calculatePaymentCertificateFinance({ lines: [largeLine("a"), largeLine("b")] });
  assert.ok(result.validationErrors.some((message) => message.includes("safe currency range")));
  assert.equal(result.finance.currentCumulativeWorkValueCents, null);
  assert.equal(result.finance.netAmountPayableCents, null);
  assert.throws(() => moneyToCents("1.001"), /monetary amount/);
  const excessQuantityPrecision = calculatePaymentCertificateFinance({ lines: [{ boqItemId: "q", description: "Quantity", unit: "m", contractQuantity: 2, contractRate: 1, previousCumulativeQuantity: 0, currentCumulativeQuantity: "1.0000001" }] });
  assert.ok(excessQuantityPrecision.validationErrors.some((message) => message.includes("six decimal places")));
  const excessRatePrecision = calculatePaymentCertificateFinance({ lines: [{ boqItemId: "r", description: "Rate", unit: "m", contractQuantity: 2, contractRate: "1.0000001", previousCumulativeQuantity: 0, currentCumulativeQuantity: 1 }] });
  assert.ok(excessRatePrecision.validationErrors.some((message) => message.includes("six decimal places")));
});

test("subtotal and final payable overflow are rejected before persistence", () => {
  const line = { boqItemId: "large", description: "Large item", unit: "item", contractQuantity: 10_000, contractRate: 8_000_000_000, previousCumulativeQuantity: 0, currentCumulativeQuantity: 10_000 };
  const payableOverflow = calculatePaymentCertificateFinance({ lines: [line] });
  assert.ok(payableOverflow.validationErrors.some((message) => message.includes("final amount payable")));
  assert.equal(payableOverflow.finance.netAmountPayableCents, null);

  const subtotalOverflow = calculatePaymentCertificateFinance({ lines: [line], adjustments: { variationAdjustment: 20_000_000_000_000 } });
  assert.ok(subtotalOverflow.validationErrors.some((message) => message.includes("subtotal")));
  assert.equal(subtotalOverflow.finance.subtotalBeforeVatCents, null);
});

test("draft creation rejects a project that is not owned by the supplied user", () => {
  assert.throws(() => buildPaymentCertificateDraft({ project, ownerId: "owner-b" }), /belong to the signed-in user/);
});

test("certificate metadata validates dates, period ordering, number and BOQ reference", () => {
  assert.deepEqual(validatePaymentCertificateMetadata({ number: "PC-1", valuationDate: "2026-01-31", periodStart: "2026-01-01", periodEnd: "2026-01-31", boqReference: "BH-01" }), []);
  assert.ok(validatePaymentCertificateMetadata({ number: "", valuationDate: "2026-02-31", periodStart: "2026-02-10", periodEnd: "2026-02-01", boqReference: "" }).length >= 4);
});
