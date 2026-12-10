import { createHash } from "node:crypto";
import { restoreProjectRecord } from "../boq/projectPersistence.js";
import { DEFAULT_VAT_RATE_PERCENT } from "../commercial/commercialModel.js";
import { amountCents, expenseCashOutflowCents } from "./costReportingModel.js";

const ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const CATEGORIES = new Set(["Materials", "Labour", "Plant and equipment", "Subcontractor", "Transport", "Professional services", "Other"]);
const VAT_TREATMENTS = new Set(["exclusive", "inclusive", "exempt", "not-applicable"]);

function invalid(message, status = 400, code = "invalid-cost-entry") {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function onlyFields(value, fields, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((field) => !fields.includes(field))) {
    throw invalid(`${label} contains unsupported fields.`);
  }
}

function text(value, label, max, { required = false } = {}) {
  if (typeof value !== "string") throw invalid(`${label} must be text.`);
  const normalized = value.trim();
  if (normalized.length > max || (required && !normalized)) throw invalid(`${label} is invalid.`);
  return normalized;
}

function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeInput(input) {
  onlyFields(input, ["action", "entryId", "projectId", "date", "boqItemId", "quantity", "notes", "description", "category", "supplier", "reference", "amount", "vatTreatment"], "Cost entry");
  if (!input || !["progress", "expense"].includes(input.action)) throw invalid("Choose a valid cost register.");
  if (typeof input.entryId !== "string" || !ID_PATTERN.test(input.entryId)) throw invalid("A valid entry reference is required.");
  if (typeof input.projectId !== "string" || !ID_PATTERN.test(input.projectId)) throw invalid("A valid project is required.");
  if (!validDay(input.date)) throw invalid("Enter a valid entry date.");
  if (input.action === "progress") {
    onlyFields(input, ["action", "entryId", "projectId", "date", "boqItemId", "quantity", "notes"], "Progress entry");
    if (typeof input.boqItemId !== "string" || !ID_PATTERN.test(input.boqItemId) || input.boqItemId.startsWith("index:")) throw invalid("Choose a BOQ item with a permanent saved identifier.");
    const quantity = typeof input.quantity === "number" ? input.quantity : Number(input.quantity);
    const scaled = quantity * 1_000_000;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000 || !Number.isSafeInteger(Math.round(scaled)) || Math.abs(scaled - Math.round(scaled)) > 1e-6) throw invalid("Quantity must be positive, within range, and support no more than six decimal places.");
    return { action: input.action, entryId: input.entryId, projectId: input.projectId, date: input.date, boqItemId: input.boqItemId, quantity, notes: text(input.notes ?? "", "Notes", 2000) };
  }
  onlyFields(input, ["action", "entryId", "projectId", "date", "notes", "description", "category", "supplier", "reference", "amount", "vatTreatment"], "Expense entry");
  const amount = amountCents(input.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw invalid("Enter a positive amount with no more than two decimal places.");
  if (typeof input.category !== "string" || !CATEGORIES.has(input.category)) throw invalid("Choose a valid expense category.");
  if (typeof input.vatTreatment !== "string" || !VAT_TREATMENTS.has(input.vatTreatment)) throw invalid("Choose a valid VAT treatment.");
  const vatRatePercent = ["exclusive", "inclusive"].includes(input.vatTreatment) ? DEFAULT_VAT_RATE_PERCENT : 0;
  const expense = { inputAmountCents: amount, vatTreatment: input.vatTreatment, vatRatePercent };
  const cashOutflowCents = expenseCashOutflowCents(expense);
  if (!Number.isSafeInteger(cashOutflowCents) || cashOutflowCents <= 0) throw invalid("The expense exceeds the supported safe currency range.");
  return {
    action: input.action, entryId: input.entryId, projectId: input.projectId, date: input.date,
    description: text(input.description, "Description", 300, { required: true }), category: input.category,
    supplier: text(input.supplier ?? "", "Supplier", 240), reference: text(input.reference ?? "", "Reference", 160),
    inputAmountCents: amount, amountCents: cashOutflowCents, vatTreatment: input.vatTreatment,
    vatRatePercent, notes: text(input.notes ?? "", "Notes", 2000),
  };
}

function requestHash(uid, entry) {
  const { date, ...rest } = entry;
  return createHash("sha256").update(JSON.stringify({ uid, ...rest, date })).digest("hex");
}

export async function createCostReportingEntryTransaction({ db, uid, input, serverTimestamp, timestampFromDate }) {
  if (!uid) throw invalid("Sign in to continue.", 401, "unauthorized");
  if (typeof serverTimestamp !== "function" || typeof timestampFromDate !== "function") throw new TypeError("Server timestamp operations are required.");
  const entry = normalizeInput(input);
  const projectRef = db.collection("projects").doc(entry.projectId);
  const collectionName = entry.action === "progress" ? "actualProgressEntries" : "projectExpenses";
  const entryRef = db.collection(collectionName).doc(entry.entryId);
  const hash = requestHash(uid, entry);

  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, entrySnapshot] = await Promise.all([transaction.get(projectRef), transaction.get(entryRef)]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) {
      throw invalid("The project is unavailable for this account.", 404, "project-not-found");
    }
    if (entrySnapshot.exists) {
      const existing = entrySnapshot.data();
      if (existing.ownerId !== uid || existing.projectId !== entry.projectId || existing.requestHash !== hash) {
        throw invalid("This entry reference is already in use. Refresh and try again.", 409, "cost-entry-conflict");
      }
      return { entryId: entry.entryId, replayed: true };
    }

    const project = restoreProjectRecord(projectSnapshot.data());
    let record;
    if (entry.action === "progress") {
      const boqItem = (project.boq || []).find((item) => typeof item.id === "string" && item.id === entry.boqItemId);
      if (!boqItem) throw invalid("The selected BOQ item is not part of this project.", 409, "boq-item-not-found");
      record = {
        ownerId: uid, projectId: entry.projectId, date: timestampFromDate(new Date(`${entry.date}T00:00:00.000Z`)),
        boqItemId: entry.boqItemId, itemDescription: String(boqItem.name || "").slice(0, 300),
        quantity: entry.quantity, notes: entry.notes, entryId: entry.entryId, requestHash: hash,
        createdAt: serverTimestamp(),
      };
    } else {
      record = {
        ownerId: uid, projectId: entry.projectId, date: timestampFromDate(new Date(`${entry.date}T00:00:00.000Z`)),
        description: entry.description, category: entry.category, supplier: entry.supplier, reference: entry.reference,
        inputAmountCents: entry.inputAmountCents, amountCents: entry.amountCents, vatTreatment: entry.vatTreatment,
        vatRatePercent: entry.vatRatePercent, notes: entry.notes, entryId: entry.entryId, requestHash: hash,
        createdAt: serverTimestamp(),
      };
    }
    transaction.create(entryRef, record);
    return { entryId: entry.entryId, replayed: false };
  });
}

export async function createRegisterAdjustmentTransaction({ db, uid, input, serverTimestamp, timestampFromDate }) {
  if (!uid) throw invalid("Sign in to continue.", 401, "unauthorized");
  const fields = ["action", "projectId", "entryId", "effectiveDate", "reason", "quantity", "amount", "vatTreatment", "description", "category", "supplier", "reference", "notes"];
  onlyFields(input, fields, "Register adjustment");
  const kind = input.action?.endsWith("Progress") ? "progress" : input.action?.endsWith("Expense") ? "expense" : "";
  const eventType = input.action?.startsWith("reverse") ? "reversal" : input.action?.startsWith("correct") ? "correction" : "";
  if (!kind || !eventType) throw invalid("Choose a valid register correction or reversal.");
  if (typeof input.projectId !== "string" || !ID_PATTERN.test(input.projectId) || typeof input.entryId !== "string" || !ID_PATTERN.test(input.entryId)) throw invalid("A valid project and original entry reference are required.");
  if (!validDay(input.effectiveDate)) throw invalid("Enter the correction or reversal date.");
  const reason = text(input.reason, "Reason", 1000, { required: true });
  const projectRef = db.collection("projects").doc(input.projectId);
  const originalCollection = kind === "progress" ? "actualProgressEntries" : "projectExpenses";
  const originalRef = db.collection(originalCollection).doc(input.entryId);
  const adjustmentId = createHash("sha256").update(`${input.projectId}:${kind}:${input.entryId}`).digest("hex");
  const adjustmentRef = db.collection("registerAdjustments").doc(adjustmentId);
  const requestHash = createHash("sha256").update(JSON.stringify({ ...input, reason })).digest("hex");
  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, originalSnapshot, adjustmentSnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(originalRef), transaction.get(adjustmentRef),
    ]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) throw invalid("The project is unavailable for this account.", 404, "project-not-found");
    const original = originalSnapshot.data();
    if (!originalSnapshot.exists || original.ownerId !== uid || original.projectId !== input.projectId) throw invalid("The source register entry is unavailable for this project.", 404, "register-entry-not-found");
    if (adjustmentSnapshot.exists) {
      const existing = adjustmentSnapshot.data();
      if (existing.ownerId === uid && existing.requestHash === requestHash) return { adjustmentId, replayed: true };
      throw invalid("This original entry already has a correction or reversal. Its history is preserved and cannot be replaced.", 409, "register-adjustment-exists");
    }
    let replacementData = null;
    if (eventType === "correction" && kind === "progress") {
      const quantity = typeof input.quantity === "number" ? input.quantity : Number(input.quantity);
      const scaled = quantity * 1_000_000;
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000 || !Number.isSafeInteger(Math.round(scaled)) || Math.abs(scaled - Math.round(scaled)) > 1e-6) throw invalid("Corrected quantity must be positive and use no more than six decimal places.");
      const project = restoreProjectRecord(projectSnapshot.data());
      if (!(project.boq || []).some((item) => typeof item.id === "string" && item.id === original.boqItemId)) throw invalid("The original BOQ item no longer exists in this project. Manual reconciliation is required; no positional remapping was attempted.", 409, "boq-item-not-found");
      replacementData = { quantity, date: original.date, notes: text(input.notes ?? original.notes ?? "", "Notes", 2000) };
    } else if (eventType === "correction") {
      const inputAmountCents = amountCents(input.amount);
      if (!Number.isSafeInteger(inputAmountCents) || inputAmountCents <= 0) throw invalid("Corrected expenditure must be a positive amount to two decimal places.");
      const vatTreatment = input.vatTreatment ?? original.vatTreatment;
      if (!VAT_TREATMENTS.has(vatTreatment)) throw invalid("Choose a valid VAT treatment.");
      const vatRatePercent = ["exclusive", "inclusive"].includes(vatTreatment) ? DEFAULT_VAT_RATE_PERCENT : 0;
      const amountCentsValue = expenseCashOutflowCents({ inputAmountCents, vatTreatment, vatRatePercent });
      if (!Number.isSafeInteger(amountCentsValue)) throw invalid("The corrected expenditure exceeds the supported safe currency range.");
      const category = input.category ?? original.category;
      if (!CATEGORIES.has(category)) throw invalid("The corrected expenditure category is invalid.");
      replacementData = {
        inputAmountCents, amountCents: amountCentsValue, vatTreatment, vatRatePercent, category,
        description: text(input.description ?? original.description, "Description", 300, { required: true }),
        supplier: text(input.supplier ?? original.supplier ?? "", "Supplier", 240), reference: text(input.reference ?? original.reference ?? "", "Reference", 160),
        notes: text(input.notes ?? original.notes ?? "", "Notes", 2000), date: original.date,
      };
    }
    transaction.create(adjustmentRef, {
      adjustmentId, ownerId: uid, projectId: input.projectId, entryType: kind, targetEntryId: input.entryId,
      targetCollection: originalCollection, eventType, reason, effectiveDate: input.effectiveDate,
      replacementData, requestHash, recordedBy: uid, createdAt: serverTimestamp(),
    });
    return { adjustmentId, replayed: false };
  });
}
