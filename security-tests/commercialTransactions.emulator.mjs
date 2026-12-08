import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { buildQuotationSnapshot, buildVariationSnapshot } from "../src/app/lib/commercial/commercialModel.js";
import { createInvoiceTransaction, createPaymentTransaction } from "../src/app/lib/commercial/commercialServerOperations.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || "demo-thapello-firestore-rules";
const shouldRun = Boolean(emulatorHost && process.env.NODE_ENV !== "production" && projectId.startsWith("demo-"));
let db;
let adminApp;
const userId = `transaction-test-${randomUUID()}`;
const project = { id: `project-${randomUUID()}`, projectName: "Commercial transaction test", currency: "ZAR" };
const refs = { commercial: [], claims: [], idempotency: [], projects: [] };
const timestamp = () => FieldValue.serverTimestamp();

after(async () => {
  if (!db || !adminApp) return;
  for (const path of [...refs.commercial, ...refs.claims, ...refs.idempotency, ...refs.projects]) {
    await db.doc(path).delete().catch(() => {});
  }
  await deleteApp(adminApp);
});

test("Admin commercial transactions enforce quotation, variation, duplicate, payment, concurrency, and idempotency invariants", { skip: shouldRun ? false : "Set a local Firestore emulator and demo project ID to run transaction integration tests." }, async () => {
  adminApp = initializeApp({ projectId }, `commercial-test-${randomUUID()}`);
  db = getFirestore(adminApp);
  const projectRef = db.collection("projects").doc(project.id);
  refs.projects.push(projectRef.path);
  await projectRef.set({ userId });

  const quoteId = `quote-${randomUUID()}`;
  const quoteNumber = `QT-${randomUUID()}`;
  const quoteSnapshot = buildQuotationSnapshot({
    project,
    items: [{ id: "source-line", name: "Concrete", qty: 1, unit: "m3", pricingBasis: "manual", manualRate: 100 }],
    selectedItemIds: ["source-line"],
    client: { name: "Client" },
    company: { companyName: "Example QS" },
    quotationNumber: quoteNumber,
    vatRatePercent: 0,
  });
  const quoteRef = db.collection("commercialRecords").doc(quoteId);
  refs.commercial.push(quoteRef.path);
  await quoteRef.set({ recordId: quoteId, ownerId: userId, projectId: project.id, kind: "quotation", number: quoteNumber, status: "accepted", snapshot: quoteSnapshot });

  const acceptedVariationId = `variation-${randomUUID()}`;
  const acceptedVariationRef = db.collection("commercialRecords").doc(acceptedVariationId);
  refs.commercial.push(acceptedVariationRef.path);
  await acceptedVariationRef.set({
    recordId: acceptedVariationId, ownerId: userId, projectId: project.id, kind: "variation", number: "VO-EMULATOR", status: "accepted",
    snapshot: buildVariationSnapshot({ project, description: "Extra work", quantity: 1, unit: "item", unitRate: 10, number: "VO-EMULATOR" }),
  });
  const submittedVariationId = `variation-${randomUUID()}`;
  const submittedVariationRef = db.collection("commercialRecords").doc(submittedVariationId);
  refs.commercial.push(submittedVariationRef.path);
  await submittedVariationRef.set({
    recordId: submittedVariationId, ownerId: userId, projectId: project.id, kind: "variation", number: "VO-SUBMITTED", status: "submitted",
    snapshot: buildVariationSnapshot({ project, description: "Pending work", quantity: 1, unit: "item", unitRate: 5, number: "VO-SUBMITTED" }),
  });

  const invoiceNumber = `INV-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const invoiceInput = { projectId: project.id, quotationId: quoteId, variationIds: [acceptedVariationId], invoiceNumber, invoiceDate: "2026-12-07", dueDate: "2027-01-07" };
  await assert.rejects(createInvoiceTransaction({
    db, uid: userId, input: { ...invoiceInput, variationIds: [submittedVariationId], invoiceNumber: `INV-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}` }, serverTimestamp: timestamp,
  }), /accepted variations/);
  const invoice = await createInvoiceTransaction({ db, uid: userId, input: invoiceInput, serverTimestamp: timestamp });
  refs.commercial.push(`commercialRecords/${invoiceNumber}`);
  refs.claims.push(`invoiceClaims/${quoteId}`);
  assert.equal(invoice.snapshot.finance.total, 110);
  assert.equal(invoice.snapshot.lines.length, 2);
  await assert.rejects(createInvoiceTransaction({ db, uid: userId, input: { ...invoiceInput, invoiceNumber: `INV-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}` }, serverTimestamp: timestamp }), /already exists/);
  await assert.rejects(createInvoiceTransaction({ db, uid: userId, input: { ...invoiceInput, quotationId: quoteId, variationIds: [submittedVariationId], invoiceNumber: `INV-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}` }, serverTimestamp: timestamp }), /already exists/);

  const paymentNumber = `PAY-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const paymentInput = { projectId: project.id, invoiceId: invoice.id, paymentNumber, amount: 20, date: "2026-12-07", reference: "Part 1", notes: "" };
  const firstKey = randomUUID();
  const first = await createPaymentTransaction({ db, uid: userId, input: paymentInput, idempotencyKey: firstKey, serverTimestamp: timestamp });
  refs.commercial.push(`commercialRecords/${paymentNumber}`);
  refs.idempotency.push(`paymentIdempotency/${createHash("sha256").update(`${userId}:${firstKey}`).digest("hex")}`);
  const idempotencyKey = randomUUID();
  const retryInput = { ...paymentInput, paymentNumber: `PAY-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}` };
  const idempotent = await createPaymentTransaction({ db, uid: userId, input: retryInput, idempotencyKey, serverTimestamp: timestamp });
  refs.commercial.push(`commercialRecords/${retryInput.paymentNumber}`);
  refs.idempotency.push(`paymentIdempotency/${createHash("sha256").update(`${userId}:${idempotencyKey}`).digest("hex")}`);
  assert.equal((await createPaymentTransaction({ db, uid: userId, input: retryInput, idempotencyKey, serverTimestamp: timestamp })).replayed, true);
  assert.equal(idempotent.paymentsReceived, 40);
  await assert.rejects(createPaymentTransaction({ db, uid: userId, input: { ...retryInput, amount: 21 }, idempotencyKey, serverTimestamp: timestamp }), /different payment details/);

  const concurrentPayments = [1, 2].map((index) => {
    const input = { ...paymentInput, paymentNumber: `PAY-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`, amount: 40 };
    refs.commercial.push(`commercialRecords/${input.paymentNumber}`);
    const concurrentKey = `concurrent-${index}-${randomUUID()}`;
    refs.idempotency.push(`paymentIdempotency/${createHash("sha256").update(`${userId}:${concurrentKey}`).digest("hex")}`);
    return createPaymentTransaction({ db, uid: userId, input, idempotencyKey: concurrentKey, serverTimestamp: timestamp });
  });
  const concurrentResults = await Promise.allSettled(concurrentPayments);
  assert.equal(concurrentResults.filter((result) => result.status === "fulfilled").length, 1);
  const savedInvoice = (await db.collection("commercialRecords").doc(invoice.id).get()).data();
  assert.equal(savedInvoice.paidTotalCents, 8000);
  assert.equal(savedInvoice.snapshot.finance.total, 110);
  assert.equal(first.paymentsReceived, 20);

  const legacyInvoiceId = `INV-LEGACY-${randomUUID()}`;
  const legacyPaymentId = `PAY-LEGACY-${randomUUID()}`;
  refs.commercial.push(`commercialRecords/${legacyInvoiceId}`, `commercialRecords/${legacyPaymentId}`);
  await db.collection("commercialRecords").doc(legacyInvoiceId).set({
    recordId: legacyInvoiceId, ownerId: userId, projectId: project.id, kind: "invoice", number: legacyInvoiceId,
    status: "issued", snapshot: { quotationId: "legacy-quotation", finance: { total: 30 } },
  });
  const historicalPayment = {
    recordId: legacyPaymentId, ownerId: userId, projectId: project.id, kind: "payment", number: legacyPaymentId,
    status: "recorded", snapshot: { invoiceId: legacyInvoiceId, amount: 10, date: "2026-12-01" },
  };
  await db.collection("commercialRecords").doc(legacyPaymentId).set(historicalPayment);
  const legacyPostingNumber = `PAY-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  const legacyIdempotencyKey = randomUUID();
  refs.commercial.push(`commercialRecords/${legacyPostingNumber}`);
  refs.idempotency.push(`paymentIdempotency/${createHash("sha256").update(`${userId}:${legacyIdempotencyKey}`).digest("hex")}`);
  const legacyResult = await createPaymentTransaction({
    db,
    uid: userId,
    input: { ...paymentInput, invoiceId: legacyInvoiceId, paymentNumber: legacyPostingNumber, amount: 20 },
    idempotencyKey: legacyIdempotencyKey,
    serverTimestamp: timestamp,
  });
  assert.equal(legacyResult.paymentsReceived, 30);
  assert.equal((await db.collection("commercialRecords").doc(legacyInvoiceId).get()).data().paidTotalCents, 3000);
  assert.deepEqual((await db.collection("commercialRecords").doc(legacyPaymentId).get()).data(), historicalPayment);
  await assert.rejects(createPaymentTransaction({
    db,
    uid: userId,
    input: { ...paymentInput, invoiceId: legacyInvoiceId, paymentNumber: `PAY-2026-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`, amount: 0.01 },
    idempotencyKey: randomUUID(),
    serverTimestamp: timestamp,
  }), /remaining balance/);
});
