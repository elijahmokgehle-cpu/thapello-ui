import { createHash } from "node:crypto";
import { buildManualInvoiceSnapshot } from "./commercialModel.js";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const NUMBER_PATTERNS = {
  invoice: /^INV-\d{4}-[A-F0-9]{12}$/,
  payment: /^PAY-\d{4}-[A-F0-9]{12}$/,
};

function invalid(message, status = 400, code = "invalid-request") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requiredId(value, label) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw invalid(`A valid ${label} is required.`);
  return value;
}

function onlyFields(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) {
    throw invalid("The request contains unsupported fields.");
  }
}

function validDate(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid(`A valid ${label} is required.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw invalid(`A valid ${label} is required.`);
  return value;
}

function validNumber(value, kind) {
  if (typeof value !== "string" || !NUMBER_PATTERNS[kind].test(value)) throw invalid(`A valid ${kind} number is required.`);
  return value;
}

function safeRecord(snapshot, label, status = 404) {
  if (!snapshot.exists) throw invalid(`${label} was not found.`, status, "not-found");
  return snapshot.data();
}

function verifyOwnerProject(project, ownerId, projectId) {
  if (project.userId !== ownerId) {
    throw invalid("The project is unavailable for this account.", 404, "not-found");
  }
  if (projectId && projectId !== project.id) throw invalid("The project does not match the commercial record.", 409, "project-mismatch");
}

function invoiceNumber(uid, value, kind) {
  const valid = validNumber(value, kind);
  // Document IDs are supplied by the browser for compatibility with existing numbering,
  // but are restricted to the application's generated format.
  if (!uid) throw invalid("Authentication is required.", 401, "unauthorized");
  return valid;
}

function paymentAmountCents(value) {
  if (!["number", "string"].includes(typeof value) || (typeof value === "string" && value.trim() === "")) {
    throw invalid("Enter a positive payment amount with no more than two decimal places.");
  }
  const amount = typeof value === "number" ? value : Number(value);
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(cents) || cents <= 0 || Math.abs(amount * 100 - cents) > 1e-7) {
    throw invalid("Enter a positive payment amount with no more than two decimal places.");
  }
  return cents;
}

function normalizeText(value, label, maxLength) {
  if (typeof value !== "string") throw invalid(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw invalid(`${label} is too long.`);
  return trimmed;
}

function centsFromExistingPayments(records, { uid, projectId, invoiceId }) {
  let totalAmount = 0;
  for (const snapshot of records.docs) {
    const payment = snapshot.data();
    if (payment.ownerId !== uid || payment.kind !== "payment" || payment.projectId !== projectId || payment.snapshot?.invoiceId !== invoiceId) {
      throw invalid("Existing payment relationships need review before another payment can be recorded.", 409, "payment-data-invalid");
    }
    const amount = payment.snapshot?.amount;
    const numericAmount = amount;
    if (typeof numericAmount !== "number" || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw invalid("Existing payment data needs review before another payment can be recorded.", 409, "payment-data-invalid");
    }
    totalAmount += numericAmount;
  }
  const totalCents = Math.round(totalAmount * 100);
  if (!Number.isSafeInteger(totalCents)) throw invalid("Existing payment total is outside the supported range.", 409, "payment-data-invalid");
  return totalCents;
}

function paymentResponse(paymentId, paidTotalCents, invoiceTotalCents, replayed = false) {
  return {
    paymentId,
    paymentsReceived: paidTotalCents / 100,
    outstanding: Math.max(0, invoiceTotalCents - paidTotalCents) / 100,
    replayed,
  };
}

export async function createInvoiceTransaction({ db, uid, input, serverTimestamp }) {
  onlyFields(input, ["projectId", "quotationId", "variationIds", "invoiceNumber", "invoiceDate", "dueDate", "client", "company", "lines", "vatRatePercent", "paymentTerms", "layoutId"]);
  const projectId = input.projectId ? requiredId(input.projectId, "project") : "";
  const quotationId = input.quotationId ? requiredId(input.quotationId, "quotation") : "";
  const number = invoiceNumber(uid, input.invoiceNumber, "invoice");
  const invoiceDate = validDate(input.invoiceDate, "invoice date");
  const dueDate = validDate(input.dueDate, "due date");
  if (dueDate < invoiceDate) throw invalid("The due date cannot be before the invoice date.");
  const variationIds = input.variationIds ?? [];
  if (!Array.isArray(variationIds) || variationIds.length > 50) throw invalid("Selected variations are invalid.");
  const uniqueVariationIds = [...new Set(variationIds.map((id) => requiredId(id, "variation")))];

  const invoiceRef = db.collection("commercialRecords").doc(number);
  const projectRef = projectId ? db.collection("projects").doc(projectId) : null;
  const quotationRef = quotationId ? db.collection("commercialRecords").doc(quotationId) : null;
  const variationRefs = uniqueVariationIds.map((id) => db.collection("commercialRecords").doc(id));

  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, quoteSnapshot, numberSnapshot, ...variationSnapshots] = await Promise.all([
      projectRef ? transaction.get(projectRef) : Promise.resolve(null),
      quotationRef ? transaction.get(quotationRef) : Promise.resolve(null),
      transaction.get(invoiceRef),
      ...variationRefs.map((ref) => transaction.get(ref)),
    ]);
    let project = null;
    if (projectSnapshot) {
      project = { id: projectSnapshot.id, ...safeRecord(projectSnapshot, "Project") };
      verifyOwnerProject(project, uid, projectId);
    }
    let quoteRecord = null;
    if (quoteSnapshot) {
      const quoteData = safeRecord(quoteSnapshot, "Quotation");
      if (quoteData.ownerId !== uid || quoteData.kind !== "quotation") throw invalid("The quotation is unavailable for this account.", 404, "not-found");
      if (projectId && quoteData.projectId && quoteData.projectId !== projectId) throw invalid("The quotation does not belong to this project.", 409, "project-mismatch");
      quoteRecord = { id: quoteSnapshot.id, ...quoteData };
      if (!projectId && quoteData.projectId) {
        const linkedProjectRef = db.collection("projects").doc(requiredId(quoteData.projectId, "project"));
        const linkedProjectSnapshot = await transaction.get(linkedProjectRef);
        project = { id: linkedProjectSnapshot.id, ...safeRecord(linkedProjectSnapshot, "Project") };
        verifyOwnerProject(project, uid, quoteData.projectId);
      }
    }
    if (numberSnapshot.exists) throw invalid("That invoice number already exists. Retry to generate another.", 409, "duplicate-number");

    const linkedVariations = variationSnapshots.map((snapshot) => {
      const variation = { id: snapshot.id, ...safeRecord(snapshot, "Variation") };
      if (variation.ownerId !== uid || variation.kind !== "variation") {
        throw invalid("The variation is unavailable for this account or project.", 409, "variation-invalid");
      }
      return variation;
    });
    const associatedProjectId = projectId || quoteRecord?.projectId || project?.id || linkedVariations[0]?.projectId || null;
    if (linkedVariations.some((variation) => variation.projectId && variation.projectId !== associatedProjectId)) {
      throw invalid("The linked variations must belong to the invoice project.", 409, "project-mismatch");
    }
    if (!project && associatedProjectId) {
      const associatedProjectRef = db.collection("projects").doc(requiredId(associatedProjectId, "project"));
      const associatedProjectSnapshot = await transaction.get(associatedProjectRef);
      project = { id: associatedProjectSnapshot.id, ...safeRecord(associatedProjectSnapshot, "Project") };
      verifyOwnerProject(project, uid, associatedProjectId);
    }
    let snapshot;
    try {
      snapshot = buildManualInvoiceSnapshot({
      project: project || (associatedProjectId ? { id: associatedProjectId } : {}),
        quotation: quoteRecord,
        invoiceNumber: number,
        invoiceDate,
        dueDate,
        client: input.client,
        company: input.company,
        lines: input.lines,
        vatRatePercent: input.vatRatePercent,
        paymentTerms: input.paymentTerms,
        layoutId: input.layoutId,
      });
    } catch {
      throw invalid("The invoice details are incomplete or invalid.", 400, "invoice-details-invalid");
    }
    snapshot.variationIds = linkedVariations.map((variation) => variation.id);

    const invoice = {
      recordId: number,
      ownerId: uid,
      projectId: associatedProjectId,
      kind: "invoice",
      number,
      status: "draft",
      snapshot,
      paidTotalCents: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    transaction.create(invoiceRef, invoice);
    return { id: number, ...invoice };
  });
}

export async function recordCommercialDecisionTransaction({ db, uid, input, serverTimestamp, now = () => new Date() }) {
  onlyFields(input, ["recordId", "decision", "note"]);
  const recordId = requiredId(input.recordId, "commercial record");
  const decision = input.decision;
  if (!["accepted", "rejected"].includes(decision)) throw invalid("Choose acceptance or rejection.");
  const note = normalizeText(input.note ?? "", "Decision note", 1000);
  const recordRef = db.collection("commercialRecords").doc(recordId);

  return db.runTransaction(async (transaction) => {
    const recordSnapshot = await transaction.get(recordRef);
    const record = safeRecord(recordSnapshot, "Commercial record");
    if (record.ownerId !== uid || !["quotation", "variation"].includes(record.kind)) {
      throw invalid("The commercial record is unavailable for this account.", 404, "not-found");
    }
    const snapshotProjectId = record.kind === "quotation"
      ? record.snapshot?.project?.projectId
      : record.snapshot?.project?.id;
    if (snapshotProjectId && snapshotProjectId !== record.projectId) {
      throw invalid("The commercial snapshot does not match its project association.", 409, "project-mismatch");
    }
    const projectRef = db.collection("projects").doc(requiredId(record.projectId, "project"));
    const projectSnapshot = await transaction.get(projectRef);
    const project = { id: projectSnapshot.id, ...safeRecord(projectSnapshot, "Project") };
    verifyOwnerProject(project, uid, record.projectId);

    const history = record.decisionHistory === undefined ? [] : record.decisionHistory;
    if (!Array.isArray(history) || history.length > 20) {
      throw invalid("The saved decision history needs review.", 409, "decision-history-invalid");
    }
    if (record.status === decision) {
      const priorDecision = history.find((entry) => entry?.decision === decision);
      const legacy = !Object.hasOwn(record, "decisionHistory");
      if (!priorDecision && !legacy) {
        throw invalid("The saved decision history does not match the commercial status.", 409, "decision-history-invalid");
      }
      return {
        recordId,
        status: decision,
        decision: priorDecision || null,
        replayed: true,
        legacy,
      };
    }
    if (["accepted", "rejected"].includes(record.status)) {
      throw invalid("A client decision has already been recorded for this document.", 409, "decision-already-recorded");
    }
    const expectedStatus = record.kind === "quotation" ? "issued" : "submitted";
    if (record.status !== expectedStatus) {
      const message = record.kind === "quotation"
        ? "Only an issued quotation can record a client decision."
        : "Only a submitted variation can record a client decision.";
      throw invalid(message, 409, "invalid-decision-status");
    }
    if (history.length >= 20) throw invalid("The saved decision history cannot accept another entry.", 409, "decision-history-invalid");

    const decisionRecord = {
      decision,
      recordedAt: now().toISOString(),
      recordedBy: uid,
      note,
    };
    transaction.update(recordRef, {
      status: decision,
      decisionHistory: [...history, decisionRecord],
      updatedAt: serverTimestamp(),
    });
    return { recordId, status: decision, decision: decisionRecord, replayed: false, legacy: false };
  });
}

export async function createPaymentTransaction({ db, uid, input, idempotencyKey, serverTimestamp, now = () => new Date() }) {
  onlyFields(input, ["projectId", "invoiceId", "paymentNumber", "amount", "date", "reference", "notes"]);
  const requestedProjectId = input.projectId ? requiredId(input.projectId, "project") : null;
  const invoiceId = requiredId(input.invoiceId, "invoice");
  const number = invoiceNumber(uid, input.paymentNumber, "payment");
  const amountCents = paymentAmountCents(input.amount);
  const date = validDate(input.date, "payment date");
  const reference = normalizeText(input.reference ?? "", "Payment reference", 200);
  const notes = normalizeText(input.notes ?? "", "Payment notes", 1000);
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length < 8 || idempotencyKey.length > 128 || /[\r\n]/.test(idempotencyKey)) {
    throw invalid("A valid idempotency key is required.");
  }
  const payloadBase = { projectId: requestedProjectId, invoiceId, number, amountCents, date, reference, notes };
  const idempotencyId = createHash("sha256").update(`${uid}:${idempotencyKey}`).digest("hex");
  const invoiceRef = db.collection("commercialRecords").doc(invoiceId);
  const paymentRef = db.collection("commercialRecords").doc(number);
  const idempotencyRef = db.collection("paymentIdempotency").doc(idempotencyId);
  const priorPaymentsQuery = db.collection("commercialRecords")
    .where("ownerId", "==", uid)
    .where("kind", "==", "payment")
    .where("snapshot.invoiceId", "==", invoiceId);

  return db.runTransaction(async (transaction) => {
    const [invoiceSnapshot, paymentNumberSnapshot, idempotencySnapshot] = await Promise.all([
      transaction.get(invoiceRef),
      transaction.get(paymentRef),
      transaction.get(idempotencyRef),
    ]);
    const invoice = safeRecord(invoiceSnapshot, "Invoice");
    if (invoice.ownerId !== uid || invoice.kind !== "invoice" || invoice.status !== "issued") {
      throw invalid("The invoice is unavailable for this account or project.", 404, "not-found");
    }
    const projectId = invoice.projectId || null;
    if (requestedProjectId && requestedProjectId !== projectId) throw invalid("The invoice is unavailable for this account or project.", 404, "not-found");
    const requestHash = createHash("sha256").update(JSON.stringify({ ...payloadBase, projectId })).digest("hex");
    if (projectId) {
      const projectRef = db.collection("projects").doc(projectId);
      const projectSnapshot = await transaction.get(projectRef);
      const project = { id: projectSnapshot.id, ...safeRecord(projectSnapshot, "Project") };
      verifyOwnerProject(project, uid, projectId);
    }
    const invoiceTotalCents = Math.round(Number(invoice.snapshot?.finance?.total) * 100);
    if (!Number.isFinite(invoiceTotalCents) || !Number.isSafeInteger(invoiceTotalCents) || invoiceTotalCents <= 0) {
      throw invalid("The saved invoice total needs review before recording a payment.", 409, "invoice-total-invalid");
    }

    if (idempotencySnapshot.exists) {
      const idempotency = idempotencySnapshot.data();
      if (idempotency.ownerId !== uid || idempotency.requestHash !== requestHash) {
        throw invalid("This idempotency key was already used for different payment details.", 409, "idempotency-conflict");
      }
      const existingPaymentSnapshot = await transaction.get(db.collection("commercialRecords").doc(idempotency.paymentId));
      safeRecord(existingPaymentSnapshot, "Payment", 500);
      return paymentResponse(idempotency.paymentId, Number(invoice.paidTotalCents || 0), invoiceTotalCents, true);
    }
    if (paymentNumberSnapshot.exists) throw invalid("That payment number already exists. Retry to generate another.", 409, "duplicate-number");

    let paidTotalCents;
    if (Object.hasOwn(invoice, "paidTotalCents")) {
      if (!Number.isSafeInteger(invoice.paidTotalCents) || invoice.paidTotalCents < 0) {
        throw invalid("The saved invoice payment total needs review before recording another payment.", 409, "payment-data-invalid");
      }
      paidTotalCents = invoice.paidTotalCents;
    } else {
      const priorPayments = await transaction.get(priorPaymentsQuery);
      paidTotalCents = centsFromExistingPayments(priorPayments, { uid, projectId, invoiceId });
    }
    if (paidTotalCents + amountCents > invoiceTotalCents) {
      throw invalid("The payment exceeds the invoice's remaining balance.", 409, "payment-exceeds-balance");
    }
    const nextPaidTotalCents = paidTotalCents + amountCents;
    const payment = {
      recordId: number,
      ownerId: uid,
      projectId,
      kind: "payment",
      number,
      status: "recorded",
      snapshot: {
        invoiceId,
        invoiceNumber: invoice.number,
        amount: amountCents / 100,
        date,
        reference,
        notes,
        recordedAt: now().toISOString(),
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    transaction.update(invoiceRef, { paidTotalCents: nextPaidTotalCents });
    transaction.create(paymentRef, payment);
    transaction.create(idempotencyRef, {
      ownerId: uid,
      requestHash,
      paymentId: number,
      invoiceId,
      createdAt: serverTimestamp(),
    });
    return paymentResponse(number, nextPaidTotalCents, invoiceTotalCents);
  });
}

export async function getPaymentBalances({ db, uid }) {
  if (typeof uid !== "string" || !uid) throw invalid("Authentication is required.", 401, "unauthorized");
  const records = await db.collection("commercialRecords").where("ownerId", "==", uid).get();
  const invoices = new Map();
  for (const snapshot of records.docs) {
    const record = snapshot.data();
    if (record.kind === "invoice" && record.ownerId === uid) {
      invoices.set(snapshot.id, record);
    }
  }
  const paymentTotals = new Map();
  for (const snapshot of records.docs) {
    const record = snapshot.data();
    if (record.kind !== "payment" || record.ownerId !== uid) continue;
    const invoiceId = record.snapshot?.invoiceId;
    const invoice = invoices.get(invoiceId);
    if (!invoice) continue;
    if (record.projectId !== invoice.projectId) {
      throw invalid("Existing payment relationships need review before displaying balances.", 409, "payment-data-invalid");
    }
    const amount = Number(record.snapshot?.amount);
    if (typeof record.snapshot?.amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
      throw invalid("Existing payment data needs review before displaying balances.", 409, "payment-data-invalid");
    }
    const nextTotal = (paymentTotals.get(invoiceId) || 0) + amount;
    paymentTotals.set(invoiceId, nextTotal);
  }
  const balances = {};
  for (const [invoiceId, invoice] of invoices) {
    const totalCents = Math.round(Number(invoice.snapshot?.finance?.total) * 100);
    const legacyPaidTotalCents = Math.round((paymentTotals.get(invoiceId) || 0) * 100);
    if (Object.hasOwn(invoice, "paidTotalCents") && (!Number.isSafeInteger(invoice.paidTotalCents) || invoice.paidTotalCents < 0)) {
      throw invalid("The saved invoice payment total needs review before displaying balances.", 409, "payment-data-invalid");
    }
    const paidTotalCents = Object.hasOwn(invoice, "paidTotalCents") ? invoice.paidTotalCents : legacyPaidTotalCents;
    if (!Number.isSafeInteger(totalCents) || totalCents < 0 || !Number.isSafeInteger(paidTotalCents)) continue;
    balances[invoiceId] = {
      invoiceTotalCents: totalCents,
      paidTotalCents,
      outstandingCents: Math.max(0, totalCents - paidTotalCents),
    };
  }
  return balances;
}
