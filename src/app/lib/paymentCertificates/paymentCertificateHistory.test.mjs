import assert from "node:assert/strict";
import test from "node:test";
import {
  mergePaymentCertificateHistory,
  PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE,
  paymentCertificateHistoryHasMore,
  sortPaymentCertificateHistory,
} from "./paymentCertificateHistory.js";

test("project-scoped pages retain and order history beyond 500 certificates", () => {
  let history = [];
  for (let offset = 0; offset < 600; offset += PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE) {
    const page = Array.from({ length: PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE }, (_, index) => {
      const sequence = offset + index + 1;
      return { id: `certificate-${sequence}`, sequence };
    });
    history = mergePaymentCertificateHistory(history, page, { append: offset > 0 });
    assert.equal(paymentCertificateHistoryHasMore(page), true);
  }
  assert.equal(history.length, 600);
  assert.equal(history[0].sequence, 600);
  assert.equal(history.at(-1).sequence, 1);
  assert.equal(paymentCertificateHistoryHasMore([]), false);
});

test("history page merges replace matching records without duplicating them", () => {
  const merged = mergePaymentCertificateHistory(
    [{ id: "a", sequence: 2 }, { id: "b", sequence: 1 }],
    [{ id: "a", sequence: 2, status: "certified" }],
    { append: true },
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].status, "certified");
});

test("replacement versions sort ahead of their originals at the shared certificate sequence", () => {
  const history = sortPaymentCertificateHistory([
    { id: "original", sequence: 3, updatedAt: { seconds: 20 } },
    { id: "replacement", sequence: 3, replacementVersion: 1, updatedAt: { seconds: 20 } },
  ]);
  assert.equal(history[0].id, "replacement");
});

test("cancelled replacements remain in history but do not sort as the active chain head", () => {
  const history = sortPaymentCertificateHistory([
    { id: "original", sequence: 3, status: "certified" },
    { id: "cancelled-replacement", sequence: 3, replacementVersion: 2, status: "cancelled" },
  ]);
  assert.deepEqual(history.map((entry) => entry.id), ["original", "cancelled-replacement"]);
  assert.equal(history[0].status, "certified");
  assert.equal(history.length, 2);
});
