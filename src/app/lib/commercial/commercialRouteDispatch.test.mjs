import assert from "node:assert/strict";
import test from "node:test";
import { POST as postCostReporting } from "../../api/cost-reporting/route.js";
import { POST as postPaymentCertificate } from "../../api/payment-certificates/route.js";
import { POST as postRetentionRelease } from "../../api/retention-releases/route.js";
import { GET as getRecords, POST as postRecords } from "../../api/commercial/records/route.js";
import { GET as getPayments, POST as postPayment } from "../../api/commercial/payments/route.js";
import { POST as postDecision } from "../../api/commercial/decisions/route.js";
import { POST as postInvoice } from "../../api/commercial/invoices/route.js";
import { POST as postVariationApplication } from "../../api/commercial/variations/apply/route.js";

const protectedRoutes = [
  { path: "/api/commercial/records", method: "GET", handler: getRecords },
  { path: "/api/commercial/records", method: "POST", handler: postRecords },
  { path: "/api/commercial/payments", method: "GET", handler: getPayments },
  { path: "/api/commercial/payments", method: "POST", handler: postPayment },
  { path: "/api/commercial/decisions", method: "POST", handler: postDecision },
  { path: "/api/commercial/invoices", method: "POST", handler: postInvoice },
  { path: "/api/commercial/variations/apply", method: "POST", handler: postVariationApplication },
  { path: "/api/cost-reporting", method: "POST", handler: postCostReporting },
  { path: "/api/payment-certificates", method: "POST", handler: postPaymentCertificate },
  { path: "/api/retention-releases", method: "POST", handler: postRetentionRelease },
];

test("commercial route modules load and reject unauthenticated requests before Firebase Admin access", async () => {
  for (const { path, method, handler } of protectedRoutes) {
    const response = await handler(new Request(`http://localhost${path}`, { method }));

    assert.equal(response.status, 401, path);
    assert.equal((await response.json()).code, "unauthorized", path);
  }
});
