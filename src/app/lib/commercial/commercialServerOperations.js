import { createHash } from "node:crypto";
import { buildManualInvoiceSnapshot } from "./commercialModel.js";
import { calculateBoqTotals } from "../boq/calculateBoqTotals.js";
import {
  MAX_BOQ_LINE_ITEMS,
  normalizeBoqItem,
  serializeBoqItems,
  validateBoqItem,
} from "../boq/boqItemContract.js";
import {
  createBoqIdentifier,
  createBoqRevision,
  normalizeBoqWorkflow,
} from "../boq/boqLifecycle.js";
import { restoreProjectRecord } from "../boq/projectPersistence.js";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const COMMERCIAL_NUMBER_PATTERN = /^(?:QT|VO|CR)-\d{4}-[A-F0-9]{12}$/;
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

function validCommercialNumber(value) {
  if (typeof value !== "string" || !COMMERCIAL_NUMBER_PATTERN.test(value)) {
    throw invalid("A valid commercial record number is required.");
  }
  return value;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function snapshotProjectId(snapshot, kind) {
  if (kind === "quotation") return snapshot.project?.projectId || "";
  if (kind === "variation") return snapshot.project?.id || "";
  if (kind === "report") return snapshot.project?.id || "";
  return "";
}

function toJsonValue(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, toJsonValue(entry)]));
  }
  return value;
}

export async function createCommercialRecordTransaction({ db, uid, input, serverTimestamp }) {
  onlyFields(input, ["recordId", "projectId", "kind", "status", "snapshot", "number"]);
  const kind = input.kind;
  const validStatus = { quotation: "draft", variation: "draft", report: "saved", change: "observed" }[kind];
  if (!validStatus || input.status !== validStatus) throw invalid("Only a new draft commercial record can be saved.");
  if (!isObject(input.snapshot)) throw invalid("Commercial record details are incomplete.");
  const projectId = input.projectId ? requiredId(input.projectId, "project") : "";
  if (!projectId && kind === "change") throw invalid("A BOQ change notice must be linked to a saved project.");
  const number = kind === "change" ? requiredId(input.number, "change reference") : validCommercialNumber(input.number);
  const recordId = kind === "change" ? requiredId(input.recordId, "change record") : number;
  if (recordId !== number) throw invalid("The commercial record reference does not match its number.");

  const linkedProjectId = kind === "change" ? projectId : snapshotProjectId(input.snapshot, kind);
  if (linkedProjectId !== projectId) throw invalid("The commercial snapshot does not match its project association.", 409, "project-mismatch");
  if (input.snapshot.appliedBoqItemId || input.snapshot.appliedAt) {
    throw invalid("A new commercial record cannot claim an existing BOQ application.");
  }
  const lines = input.snapshot.lines;
  if (["quotation", "variation"].includes(kind) && (!Array.isArray(lines) || !lines.length || lines.length > 200)) {
    throw invalid("The commercial record needs a valid set of line items.");
  }
  if (kind === "variation" && lines.length !== 1) throw invalid("A variation must contain exactly one additional line item.");
  if (kind === "change" && (typeof input.snapshot.key !== "string" || !input.snapshot.key)) {
    throw invalid("The BOQ change notice has no stable comparison reference.");
  }
  if (kind === "quotation" && input.snapshot.documentType !== "quotation") {
    throw invalid("The quotation snapshot is invalid.");
  }
  if (kind === "variation" && input.snapshot.documentType !== "variation") {
    throw invalid("The variation snapshot is invalid.");
  }
  if (kind === "report" && input.snapshot.documentType !== "report") {
    throw invalid("The commercial report snapshot is invalid.");
  }

  const recordRef = db.collection("commercialRecords").doc(recordId);
  const projectRef = projectId ? db.collection("projects").doc(projectId) : null;
  const variationIds = kind === "quotation"
    ? [...new Set(lines.map((line) => line?.variationId).filter((value) => typeof value === "string" && value))]
    : [];
  const variationRefs = variationIds.map((id) => db.collection("commercialRecords").doc(requiredId(id, "variation")));

  return db.runTransaction(async (transaction) => {
    const [existingSnapshot, projectSnapshot, ...linkedVariationSnapshots] = await Promise.all([
      transaction.get(recordRef),
      projectRef ? transaction.get(projectRef) : Promise.resolve(null),
      ...variationRefs.map((ref) => transaction.get(ref)),
    ]);

    if (existingSnapshot.exists) {
      const existing = existingSnapshot.data();
      if (kind === "change" && existing.ownerId === uid && existing.projectId === projectId &&
          existing.kind === "change" && existing.snapshot?.key === input.snapshot.key) {
        return { id: recordId, replayed: true };
      }
      throw invalid("That commercial record number already exists. Retry to generate another.", 409, "duplicate-number");
    }

    let project = null;
    if (projectSnapshot) {
      if (!projectSnapshot.exists) throw invalid("The project is unavailable for this account.", 404, "not-found");
      project = { id: projectSnapshot.id, ...projectSnapshot.data() };
      verifyOwnerProject(project, uid, projectId);
    }
    const projectItems = project ? restoreProjectRecord(project).boq : [];
    const projectItemIds = new Set(projectItems.map((item) => String(item.id || "")).filter(Boolean));
    const sourceItemIds = kind === "variation"
      ? [input.snapshot.sourceItemId || lines[0]?.sourceItemId]
      : kind === "quotation"
        ? lines.map((line) => line?.sourceItemId)
        : [];
    if (sourceItemIds.some((id) => id && !projectItemIds.has(String(id)))) {
      throw invalid("A linked BOQ line does not belong to this project.", 409, "boq-link-invalid");
    }

    linkedVariationSnapshots.forEach((snapshot, index) => {
      const variation = safeRecord(snapshot, "Variation");
      if (variation.ownerId !== uid || variation.kind !== "variation" ||
          variation.projectId !== projectId || variation.status === "rejected") {
        throw invalid("A selected variation is unavailable for this account or project.", 409, "variation-invalid");
      }
      if (snapshot.id !== variationIds[index]) throw invalid("The selected variation reference is invalid.");
    });

    transaction.create(recordRef, {
      recordId,
      ownerId: uid,
      projectId,
      kind,
      number,
      status: validStatus,
      snapshot: input.snapshot,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: recordId, replayed: false };
  });
}

export async function listCommercialRecordsForOwner({ db, uid, projectId = "" }) {
  let query = db.collection("commercialRecords").where("ownerId", "==", uid);
  if (projectId) {
    const projectSnapshot = await db.collection("projects").doc(projectId).get();
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid) {
      throw invalid("The project is unavailable for this account.", 404, "not-found");
    }
    query = query.where("projectId", "==", projectId);
  }
  const snapshot = await query.orderBy("updatedAt", "desc").limit(500).get();
  return snapshot.docs.map((entry) => ({ id: entry.id, ...toJsonValue(entry.data()) }));
}

function addVariationSection(workflow, recordId) {
  if (!workflow) return { workflow: null, sectionId: "" };
  const current = normalizeBoqWorkflow(workflow);
  const existing = current.sections.find((section) => section.label === "Variation Orders");
  if (existing) return { workflow: current, sectionId: existing.id };
  let sectionId = "variation-orders";
  if (current.sections.some((section) => section.id === sectionId)) {
    sectionId = `variation-${recordId.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;
  }
  return {
    workflow: { ...current, sections: [...current.sections, { id: sectionId, label: "Variation Orders" }] },
    sectionId,
  };
}

export async function applyVariationToBoqTransaction({ db, uid, input, serverTimestamp }) {
  onlyFields(input, ["variationId"]);
  const variationId = requiredId(input.variationId, "variation");
  const variationRef = db.collection("commercialRecords").doc(variationId);

  return db.runTransaction(async (transaction) => {
    const variationSnapshot = await transaction.get(variationRef);
    const variation = safeRecord(variationSnapshot, "Variation");
    if (variation.ownerId !== uid || variation.kind !== "variation") {
      throw invalid("The variation is unavailable for this account.", 404, "not-found");
    }
    if (variation.status !== "approved") {
      throw invalid("Only an approved variation can be added to the BOQ. Record client acceptance and internal approval first.", 409, "variation-not-approved");
    }
    const projectId = requiredId(variation.projectId, "project");
    const projectRef = db.collection("projects").doc(projectId);
    const projectSnapshot = await transaction.get(projectRef);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid) {
      throw invalid("The project is unavailable for this account.", 404, "not-found");
    }
    const project = { ...restoreProjectRecord(projectSnapshot.data()), id: projectSnapshot.id };
    const linkedItemId = variation.snapshot?.appliedBoqItemId;
    if (linkedItemId) {
      const appliedItem = project.boq.find((item) => item.id === linkedItemId && item.variationId === variationId);
      if (!appliedItem) throw invalid("The variation application history conflicts with the saved BOQ. Manual review is required.", 409, "variation-application-conflict");
      return { projectId, boqItemId: linkedItemId, alreadyApplied: true };
    }
    if (!Array.isArray(variation.snapshot?.lines) || variation.snapshot.lines.length !== 1) {
      throw invalid("The variation does not contain one valid additional BOQ line.", 409, "variation-line-invalid");
    }
    if (project.boq.length >= MAX_BOQ_LINE_ITEMS) {
      throw invalid("The BOQ has reached its 50-line limit. Create an additional BOQ document or work package before applying this variation.", 409, "boq-line-limit");
    }

    const line = variation.snapshot.lines[0];
    const quantity = typeof line.quantity === "number" || typeof line.quantity === "string" ? Number(line.quantity) : NaN;
    const rate = typeof line.unitRate === "number" || typeof line.unitRate === "string" ? Number(line.unitRate) : NaN;
    if (typeof line.description !== "string" || !line.description.trim() ||
        typeof line.unit !== "string" || !line.unit.trim() ||
        !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(rate) || rate < 0) {
      throw invalid("The variation description, unit, quantity, or rate is invalid.", 409, "variation-line-invalid");
    }
    const sourceItemId = variation.snapshot.sourceItemId || line.sourceItemId || "";
    if (sourceItemId && !project.boq.some((item) => item.id === sourceItemId)) {
      throw invalid("The variation's related BOQ item is no longer available in this project.", 409, "boq-link-invalid");
    }

    const workflow = normalizeBoqWorkflow(project.boqWorkflow);
    let items = project.boq;
    let nextWorkflow = workflow;
    if (workflow?.currentVersion.status === "issued") {
      const revision = createBoqRevision(workflow, { userId: uid });
      nextWorkflow = revision.workflow;
      items = revision.items;
    } else if (workflow && workflow.currentVersion.status !== "draft") {
      throw invalid("Return the current BOQ workflow to draft before applying this variation. No approval or review status was changed.", 409, "boq-not-editable");
    }

    const boqItemId = `variation-${variationId}`;
    const existingItem = items.find((item) => item.id === boqItemId || item.variationId === variationId);
    if (existingItem) {
      throw invalid("A BOQ item already references this variation, but its application marker is missing. Manual review is required.", 409, "variation-application-conflict");
    }
    const { workflow: sectionWorkflow, sectionId } = addVariationSection(nextWorkflow, variationId);
    const newItem = normalizeBoqItem({
      id: boqItemId,
      name: line.description.trim(),
      qty: quantity,
      unit: line.unit.trim(),
      pricingBasis: "manual",
      manualRate: rate,
      sectionId: sectionId || undefined,
      variationId,
      variationNumber: variation.number,
      sourceBoqItemId: sourceItemId || undefined,
      notes: `Additional BOQ item from approved variation ${variation.number}.`,
    });
    const validation = validateBoqItem(newItem);
    if (!validation.valid) throw invalid(`The variation line is not a valid BOQ item: ${validation.errors.join(" ")} `, 409, "variation-line-invalid");
    const updatedItems = [...items, newItem];
    const totals = calculateBoqTotals(updatedItems);
    const serializedItems = serializeBoqItems(updatedItems);

    transaction.update(projectRef, {
      boq: serializedItems,
      confirmedGrandTotal: totals.confirmedGrandTotal,
      grandTotal: totals.confirmedGrandTotal,
      ...(sectionWorkflow ? { boqWorkflow: sectionWorkflow } : {}),
      timestamp: serverTimestamp(),
    });
    transaction.update(variationRef, {
      snapshot: {
        ...variation.snapshot,
        appliedBoqItemId: boqItemId,
        appliedAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    });
    return { projectId, boqItemId, variationNumber: variation.number, alreadyApplied: false };
  });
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
  onlyFields(input, ["projectId", "quotationId", "certificateId", "variationIds", "invoiceNumber", "invoiceDate", "dueDate", "client", "company", "lines", "vatRatePercent", "paymentTerms", "layoutId"]);
  const projectId = input.projectId ? requiredId(input.projectId, "project") : "";
  const quotationId = input.quotationId ? requiredId(input.quotationId, "quotation") : "";
  const certificateId = input.certificateId ? requiredId(input.certificateId, "payment certificate") : "";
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
  const certificateRef = certificateId ? db.collection("paymentCertificates").doc(certificateId) : null;
  const variationRefs = uniqueVariationIds.map((id) => db.collection("commercialRecords").doc(id));

  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, quoteSnapshot, certificateSnapshot, numberSnapshot, ...variationSnapshots] = await Promise.all([
      projectRef ? transaction.get(projectRef) : Promise.resolve(null),
      quotationRef ? transaction.get(quotationRef) : Promise.resolve(null),
      certificateRef ? transaction.get(certificateRef) : Promise.resolve(null),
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
    let certificateRecord = null;
    if (certificateSnapshot) {
      const certificate = safeRecord(certificateSnapshot, "Payment certificate");
      if (certificate.ownerId !== uid || certificate.status !== "certified") throw invalid("Only a saved certified payment certificate can be linked to an invoice.", 409, "certificate-link-invalid");
      if (projectId && certificate.projectId !== projectId) throw invalid("The payment certificate does not belong to this project.", 409, "project-mismatch");
      certificateRecord = { id: certificateSnapshot.id, ...certificate };
    }
    if (numberSnapshot.exists) throw invalid("That invoice number already exists. Retry to generate another.", 409, "duplicate-number");

    const linkedVariations = variationSnapshots.map((snapshot) => {
      const variation = { id: snapshot.id, ...safeRecord(snapshot, "Variation") };
      if (variation.ownerId !== uid || variation.kind !== "variation") {
        throw invalid("The variation is unavailable for this account or project.", 409, "variation-invalid");
      }
      return variation;
    });
    const associatedProjectId = projectId || quoteRecord?.projectId || project?.id || certificateRecord?.projectId || linkedVariations[0]?.projectId || null;
    if (certificateRecord && certificateRecord.projectId !== associatedProjectId) throw invalid("The linked certificate and invoice must belong to the same project.", 409, "project-mismatch");
    if (linkedVariations.some((variation) => variation.projectId && variation.projectId !== associatedProjectId)) {
      throw invalid("The linked variations must belong to the invoice project.", 409, "project-mismatch");
    }
    if (!project && associatedProjectId) {
      const associatedProjectRef = db.collection("projects").doc(requiredId(associatedProjectId, "project"));
      const associatedProjectSnapshot = await transaction.get(associatedProjectRef);
      project = { id: associatedProjectSnapshot.id, ...safeRecord(associatedProjectSnapshot, "Project") };
      verifyOwnerProject(project, uid, associatedProjectId);
    }
    const boqById = new Map((project?.boq || []).filter((item) => typeof item.id === "string" && item.id.trim()).map((item) => [item.id, item]));
    for (const line of Array.isArray(input.lines) ? input.lines : []) {
      if (!line?.sourceItemId) continue;
      if (String(line.sourceItemId).startsWith("index:")) throw invalid("Position-based BOQ links are no longer accepted. Save the project and select its permanent item identifier.", 409, "boq-link-legacy");
      const sourceItem = boqById.get(String(line.sourceItemId));
      if (!sourceItem) throw invalid("A linked BOQ item does not belong to this invoice project.", 409, "boq-link-invalid");
      if (String(sourceItem.unit || "") !== String(line.unit || "")) throw invalid("A linked invoice line must use the BOQ item's unit.", 409, "boq-unit-mismatch");
    }
    let snapshot;
    try {
      snapshot = buildManualInvoiceSnapshot({
      project: project || (associatedProjectId ? { id: associatedProjectId } : {}),
        quotation: quoteRecord,
        certificate: certificateRecord,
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
  if (!["accepted", "rejected", "approved"].includes(decision)) throw invalid("Choose a valid client decision or internal approval.");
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
    if (decision !== "approved" && ["accepted", "rejected", "approved"].includes(record.status)) {
      throw invalid("A client decision has already been recorded for this document.", 409, "decision-already-recorded");
    }
    if (decision === "approved" && (record.kind !== "variation" || record.status !== "accepted")) {
      throw invalid("Only a variation with recorded client acceptance can be marked approved for contract value.", 409, "invalid-approval-status");
    }
    const expectedStatus = decision === "approved" ? "accepted" : record.kind === "quotation" ? "issued" : "submitted";
    if (record.status !== expectedStatus) {
      const message = decision === "approved"
        ? "Only a variation with recorded client acceptance can be marked approved for contract value."
        : record.kind === "quotation"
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
