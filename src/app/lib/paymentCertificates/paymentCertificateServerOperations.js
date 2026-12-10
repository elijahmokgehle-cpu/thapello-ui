import { restoreProjectRecord } from "../boq/projectPersistence.js";
import {
  buildPaymentCertificateSchedule,
  calculatePaymentCertificateFinance,
  validatePaymentCertificateMetadata,
} from "./paymentCertificateModel.js";
import { activeCertifiedCertificates } from "./paymentCertificateHistory.js";

const ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const TOP_LEVEL_FIELDS = [
  "action", "certificateId", "projectId", "revision", "expectedSequence", "previousCertificateId",
  "number", "valuationDate", "periodStart", "periodEnd", "boqReference", "client", "lines",
  "adjustments", "vatRatePercent", "signatures", "replacesCertificateId", "correctionReason",
];
const ADJUSTMENT_FIELDS = ["variationAdjustment", "materialsOnSite", "retentionPercent", "contraCharges", "otherAdjustments"];
const CLIENT_FIELDS = ["name", "contact", "email", "telephone", "address"];
const SIGNATURE_FIELDS = ["designation", "date"];

function invalid(message, status = 400, code = "invalid-certificate") {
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

function requiredId(value, label) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw invalid(`A valid ${label} is required.`);
  return value;
}

function text(value, label, maxLength, { required = false } = {}) {
  if (typeof value !== "string") throw invalid(`${label} must be text.`);
  const normalized = value.trim();
  if (normalized.length > maxLength || (required && !normalized)) throw invalid(`${label} is invalid.`);
  return normalized;
}

function normalizeClient(value = {}) {
  onlyFields(value, CLIENT_FIELDS, "Client details");
  return Object.fromEntries(CLIENT_FIELDS.map((field) => [field, text(value[field] ?? "", `Client ${field}`, 500)]));
}

function normalizeSignatures(value = []) {
  if (!Array.isArray(value) || value.length !== 2) throw invalid("Exactly two optional signature blocks are required.");
  return value.map((signature, index) => {
    onlyFields(signature, SIGNATURE_FIELDS, `Signature block ${index + 1}`);
    const designation = text(signature.designation ?? "", `Signature designation ${index + 1}`, 160);
    const date = text(signature.date ?? "", `Signature date ${index + 1}`, 10);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid(`Signature date ${index + 1} is invalid.`);
    if (date) {
      const parsedDate = new Date(`${date}T00:00:00.000Z`);
      if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) throw invalid(`Signature date ${index + 1} is invalid.`);
    }
    return { designation, date };
  });
}

function normalizeAdjustments(value = {}) {
  onlyFields(value, ADJUSTMENT_FIELDS, "Adjustments");
  const result = {};
  for (const field of ADJUSTMENT_FIELDS) {
    const amount = value[field] ?? 0;
    if (!["number", "string"].includes(typeof amount) || (typeof amount === "string" && !amount.trim())) {
      throw invalid(`${field} must be a monetary amount or percentage.`);
    }
    result[field] = amount;
  }
  return result;
}

function normalizeValuationLines(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) throw invalid("A valuation needs between 1 and 100 BOQ lines.");
  return value.map((line) => {
    onlyFields(line, ["boqItemId", "currentCumulativeQuantity"], "Valuation line");
    if (!["number", "string"].includes(typeof line.currentCumulativeQuantity)) throw invalid("Cumulative quantities must be numeric values.");
    return {
      boqItemId: requiredId(line.boqItemId, "BOQ item reference"),
      currentCumulativeQuantity: line.currentCumulativeQuantity,
    };
  });
}

function snapshotProject(project) {
  return {
    projectId: project.id,
    projectName: String(project.projectName || "").trim(),
    projectReference: String(project.projectReference || project.projectName || project.id).trim(),
    location: String(project.location || "").trim(),
    projectType: String(project.projectType || "").trim(),
    currency: String(project.currency || "R"),
  };
}

function snapshotContractor(profile = {}) {
  return {
    name: String(profile.companyName || "").trim(),
    registrationNumber: String(profile.registrationNumber || "").trim(),
    address: String(profile.physicalAddress || "").trim(),
    telephone: String(profile.telephone || "").trim(),
    email: String(profile.email || "").trim(),
    vatNumber: String(profile.vatNumber || "").trim(),
  };
}

function verifyPriorCertificate(previous, { uid, projectId, expectedSequence }) {
  if (!previous || previous.ownerId !== uid || previous.projectId !== projectId || previous.status !== "certified" || previous.sequence + 1 !== expectedSequence) {
    throw invalid("The previous certificate is unavailable or does not continue this project sequence. Reload certificate history.", 409, "certificate-sequence-conflict");
  }
}

function applyCurrentQuantities(schedule, submittedLines) {
  const inputById = new Map();
  for (const line of submittedLines) {
    if (inputById.has(line.boqItemId)) throw invalid("A BOQ item appears more than once in the valuation.");
    inputById.set(line.boqItemId, line.currentCumulativeQuantity);
  }
  if (inputById.size !== schedule.length || schedule.some((line) => !inputById.has(line.boqItemId))) {
    throw invalid("The valuation lines do not match the saved certificate BOQ schedule. Reload the draft and try again.", 409, "valuation-schedule-conflict");
  }
  return schedule.map((line) => ({ ...line, currentCumulativeQuantity: inputById.get(line.boqItemId) }));
}

function canonicalizeInput(input) {
  onlyFields(input, TOP_LEVEL_FIELDS, "Payment certificate request");
  if (!input || !["saveDraft", "certify"].includes(input.action)) throw invalid("Choose a valid certificate action.");
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw invalid("Reload this certificate before saving or certifying it.", 409, "stale-certificate");
  if (!Number.isSafeInteger(input.expectedSequence) || input.expectedSequence < 1) throw invalid("Reload certificate history before starting a sequence.", 409, "certificate-sequence-conflict");
  if (input.previousCertificateId !== null && input.previousCertificateId !== undefined) requiredId(input.previousCertificateId, "previous certificate reference");
  const number = text(input.number, "Certificate number", 80, { required: true });
  const boqReference = text(input.boqReference, "BOQ reference", 160, { required: true });
  const metadataErrors = validatePaymentCertificateMetadata({
    number, valuationDate: input.valuationDate, periodStart: input.periodStart,
    periodEnd: input.periodEnd, boqReference,
  });
  if (metadataErrors.length) throw invalid(metadataErrors.join(" "));
  const vatRatePercent = typeof input.vatRatePercent === "number"
    ? input.vatRatePercent
    : (typeof input.vatRatePercent === "string" && input.vatRatePercent.trim() ? Number(input.vatRatePercent) : NaN);
  const adjustments = normalizeAdjustments(input.adjustments);
  const submittedLines = normalizeValuationLines(input.lines);
  return {
    action: input.action,
    certificateId: requiredId(input.certificateId, "certificate"),
    projectId: requiredId(input.projectId, "project"),
    revision: input.revision,
    expectedSequence: input.expectedSequence,
    previousCertificateId: input.previousCertificateId || null,
    number,
    valuationDate: input.valuationDate,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    boqReference,
    client: normalizeClient(input.client),
    submittedLines,
    adjustments,
    vatRatePercent,
    signatures: normalizeSignatures(input.signatures ?? [{}, {}]),
    replacesCertificateId: input.replacesCertificateId ? requiredId(input.replacesCertificateId, "replaced certificate") : null,
    correctionReason: input.correctionReason ? text(input.correctionReason, "Correction reason", 2000, { required: true }) : "",
  };
}

function findRootCertificateId(certificateId, certificatesById) {
  let current = certificatesById.get(certificateId);
  const visited = new Set();
  while (current) {
    if (visited.has(current.id)) return null;
    visited.add(current.id);
    if (!current.replacesCertificateId) return current.id;
    current = certificatesById.get(current.replacesCertificateId);
  }
  return null;
}

function savedReplacementVersion(certificate, rootNumber) {
  const prefix = `${rootNumber}-R`;
  const suffix = typeof certificate.number === "string" && certificate.number.startsWith(prefix)
    ? certificate.number.slice(prefix.length)
    : "";
  const numberVersion = /^[1-9]\d*$/.test(suffix) ? Number(suffix) : null;
  const storedVersion = certificate.replacementVersion;
  if (Number.isSafeInteger(storedVersion) && storedVersion > 0) {
    if (numberVersion !== storedVersion) return null;
    return storedVersion;
  }
  return Number.isSafeInteger(numberVersion) && numberVersion > 0 ? numberVersion : null;
}

async function createReplacementDraft({ db, uid, input, serverTimestamp, now }) {
  onlyFields(input, ["action", "certificateId", "projectId", "replacesCertificateId", "correctionReason"], "Certificate replacement request");
  const certificateId = requiredId(input.certificateId, "replacement certificate");
  const projectId = requiredId(input.projectId, "project");
  const replacesCertificateId = requiredId(input.replacesCertificateId, "replaced certificate");
  const correctionReason = text(input.correctionReason, "Correction reason", 2000, { required: true });
  const replacementRef = db.collection("paymentCertificates").doc(certificateId);
  const originalRef = db.collection("paymentCertificates").doc(replacesCertificateId);
  const projectRef = db.collection("projects").doc(projectId);
  const headRef = db.collection("paymentCertificateHeads").doc(projectId);
  const certificatesQuery = db.collection("paymentCertificates").where("ownerId", "==", uid).where("projectId", "==", projectId);

  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, headSnapshot, originalSnapshot, replacementSnapshot, certificatesSnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(headRef), transaction.get(originalRef), transaction.get(replacementRef), transaction.get(certificatesQuery),
    ]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) throw invalid("The project is unavailable for this account.", 404, "project-not-found");
    const original = originalSnapshot.exists ? originalSnapshot.data() : null;
    if (!original || original.ownerId !== uid || original.projectId !== projectId || original.status !== "certified") throw invalid("Only an owned certified certificate can be corrected.", 404, "certificate-not-found");
    if ((original.lines || []).some((line) => !line.boqItemId || String(line.boqItemId).startsWith("index:"))) throw invalid("This certificate contains legacy position-based BOQ references. Manual reconciliation is required before a replacement can be prepared; the original remains unchanged.", 409, "certificate-legacy-boq-reference");
    const head = headSnapshot.exists ? headSnapshot.data() : null;
    if (replacementSnapshot.exists) {
      const prior = replacementSnapshot.data();
      if (prior.ownerId === uid && prior.projectId === projectId && prior.replacesCertificateId === replacesCertificateId && prior.correctionReason === correctionReason) {
        return { certificate: { id: replacementSnapshot.id, ...prior }, replayed: true };
      }
      throw invalid("That replacement request reference is already in use.", 409, "certificate-replacement-conflict");
    }
    const projectCertificates = certificatesSnapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
    let activeCertificates;
    try {
      activeCertificates = activeCertifiedCertificates(projectCertificates);
    } catch {
      throw invalid("The project's certified replacement history is ambiguous. Review certificate history before starting another correction.", 409, "certificate-replacement-history-ambiguous");
    }
    if (!activeCertificates.some((entry) => entry.id === replacesCertificateId) ||
        !head || head.latestCertificateId !== replacesCertificateId || head.latestSequence !== original.sequence) {
      throw invalid("Only the latest certified certificate can be corrected safely. Earlier certificates require manual review of later cumulative valuations.", 409, "certificate-correction-not-latest");
    }
    const certificatesById = new Map(projectCertificates.map((entry) => [entry.id, entry]));
    const rootCertificateId = findRootCertificateId(replacesCertificateId, certificatesById);
    const root = rootCertificateId ? certificatesById.get(rootCertificateId) : null;
    const rootNumber = typeof root?.number === "string" ? root.number : "";
    if (!root || !rootNumber) throw invalid("The replacement chain root is unavailable; manual history review is required.", 409, "certificate-replacement-history-ambiguous");
    const relatedReplacements = projectCertificates.filter((entry) => {
      if (!entry.replacesCertificateId) return false;
      if (entry.correctionRootCertificateId === rootCertificateId) return true;
      const relatedRoot = findRootCertificateId(entry.id, certificatesById);
      return relatedRoot === rootCertificateId ||
        (!relatedRoot && typeof entry.number === "string" && entry.number.startsWith(`${rootNumber}-R`));
    });
    const versions = relatedReplacements.map((entry) => {
      if (entry.correctionRootNumber && entry.correctionRootNumber !== rootNumber) return null;
      return savedReplacementVersion(entry, rootNumber);
    });
    const sortedVersions = [...versions].sort((a, b) => a - b);
    if (sortedVersions.some((version) => !Number.isSafeInteger(version) || version < 1) ||
        new Set(sortedVersions).size !== sortedVersions.length ||
        sortedVersions.some((version, index) => version !== index + 1)) {
      throw invalid("Replacement numbering history is incomplete or conflicting. Manual review is required to avoid reusing a certificate number.", 409, "certificate-replacement-history-ambiguous");
    }
    const version = (sortedVersions.at(-1) || 0) + 1;
    const number = `${rootNumber}-R${version}`;
    if (!Number.isSafeInteger(version) || projectCertificates.some((entry) => entry.number === number)) {
      throw invalid("A unique sequential replacement number cannot be allocated safely. Review certificate history before continuing.", 409, "certificate-replacement-history-ambiguous");
    }
    const replacement = {
      ...original,
      certificateId,
      number,
      status: "draft",
      sequence: original.sequence,
      revision: 0,
      replacesCertificateId,
      replacesCertificateNumber: original.number,
      correctionRootCertificateId: original.correctionRootCertificateId || original.certificateId || replacesCertificateId,
      correctionRootNumber: rootNumber,
      replacementVersion: version,
      correctionReason,
      correctionInitiatedBy: uid,
      correctionInitiatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      certifiedAt: null,
    };
    transaction.create(replacementRef, replacement);
    transaction.set(headRef, { ownerId: uid, projectId, latestCertificateId: certificateId, latestSequence: original.sequence, updatedAt: serverTimestamp() });
    return { certificate: { ...replacement, id: certificateId, createdAt: { seconds: Math.floor(now() / 1000) }, updatedAt: { seconds: Math.floor(now() / 1000) }, correctionInitiatedAt: { seconds: Math.floor(now() / 1000) } }, replayed: false };
  });
}

async function cancelReplacementDraft({ db, uid, input, serverTimestamp, now }) {
  onlyFields(input, ["action", "certificateId", "projectId"], "Certificate replacement cancellation request");
  const certificateId = requiredId(input.certificateId, "replacement certificate");
  const projectId = requiredId(input.projectId, "project");
  const replacementRef = db.collection("paymentCertificates").doc(certificateId);
  const projectRef = db.collection("projects").doc(projectId);
  const headRef = db.collection("paymentCertificateHeads").doc(projectId);
  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, replacementSnapshot, headSnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(replacementRef), transaction.get(headRef),
    ]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid) throw invalid("The project is unavailable for this account.", 404, "project-not-found");
    const replacement = replacementSnapshot.exists ? replacementSnapshot.data() : null;
    if (!replacement || replacement.ownerId !== uid || replacement.projectId !== projectId || !replacement.replacesCertificateId) throw invalid("The replacement draft is unavailable for this account.", 404, "certificate-not-found");
    if (replacement.status === "cancelled" && headSnapshot.data()?.latestCertificateId === replacement.replacesCertificateId) return { certificate: { id: certificateId, ...replacement }, replayed: true };
    const head = headSnapshot.exists ? headSnapshot.data() : null;
    if (replacement.status !== "draft" || head?.latestCertificateId !== certificateId || head.latestSequence !== replacement.sequence) throw invalid("Only the current replacement draft can be cancelled.", 409, "certificate-replacement-conflict");
    const originalRef = db.collection("paymentCertificates").doc(replacement.replacesCertificateId);
    const originalSnapshot = await transaction.get(originalRef);
    const original = originalSnapshot.exists ? originalSnapshot.data() : null;
    if (!original || original.ownerId !== uid || original.projectId !== projectId || original.status !== "certified") throw invalid("The original certified certificate is unavailable.", 409, "certificate-replacement-conflict");
    const cancelled = { ...replacement, status: "cancelled", cancelledBy: uid, cancelledAt: serverTimestamp(), updatedAt: serverTimestamp() };
    transaction.update(replacementRef, cancelled);
    transaction.set(headRef, { ownerId: uid, projectId, latestCertificateId: originalSnapshot.id, latestSequence: original.sequence, updatedAt: serverTimestamp() });
    return { certificate: { ...cancelled, id: certificateId, cancelledAt: { seconds: Math.floor(now() / 1000) }, updatedAt: { seconds: Math.floor(now() / 1000) } }, replayed: false };
  });
}

export async function savePaymentCertificateTransaction({ db, uid, input, serverTimestamp, now = () => Date.now() }) {
  if (!uid) throw invalid("Sign in to continue.", 401, "unauthorized");
  if (typeof serverTimestamp !== "function") throw new TypeError("A server timestamp operation is required.");
  if (input?.action === "createReplacement") return createReplacementDraft({ db, uid, input, serverTimestamp, now });
  if (input?.action === "cancelReplacement") return cancelReplacementDraft({ db, uid, input, serverTimestamp, now });
  const request = canonicalizeInput(input);
  const certificateCollection = db.collection("paymentCertificates");
  const certificateRef = certificateCollection.doc(request.certificateId);
  const projectRef = db.collection("projects").doc(request.projectId);
  const headRef = db.collection("paymentCertificateHeads").doc(request.projectId);
  const companyRef = db.collection("companyProfiles").doc(uid);

  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, headSnapshot, certificateSnapshot, companySnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(headRef), transaction.get(certificateRef), transaction.get(companyRef),
    ]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) {
      throw invalid("The project is unavailable for this account.", 404, "project-not-found");
    }
    const project = { id: projectSnapshot.id, ...restoreProjectRecord(projectSnapshot.data()) };
    if (!Array.isArray(project.boq) || project.boq.length === 0) throw invalid("The selected project has no saved BOQ to value.");
    if (project.boq.some((item) => typeof item.id !== "string" || !item.id.trim()) || new Set(project.boq.map((item) => item.id)).size !== project.boq.length) throw invalid("Save the project BOQ to assign permanent unique item identifiers before preparing a certificate.", 409, "boq-identifiers-required");
    const head = headSnapshot.exists ? headSnapshot.data() : null;
    const existing = certificateSnapshot.exists ? certificateSnapshot.data() : null;
    const isExisting = Boolean(existing);
    let previousCertificateId;
    let sequence;

    if (isExisting) {
      if (existing.ownerId !== uid || existing.projectId !== request.projectId) throw invalid("The certificate is unavailable for this account.", 404, "certificate-not-found");
      if (existing.status !== "draft") throw invalid("Certified certificates cannot be changed.", 409, "certificate-immutable");
      if ((existing.lines || []).some((line) => !line.boqItemId || String(line.boqItemId).startsWith("index:"))) throw invalid("This historical draft contains position-based BOQ references. Manual reconciliation is required before it can be saved or certified.", 409, "certificate-legacy-boq-reference");
      const currentRevision = Number.isSafeInteger(existing.revision) ? existing.revision : 0;
      if (currentRevision !== request.revision) throw invalid("This draft has changed since it was opened. Reload it before saving or certifying.", 409, "stale-certificate");
      if (!head || head.latestCertificateId !== request.certificateId || head.latestSequence !== existing.sequence) throw invalid("Only the latest certificate draft can be edited or certified.", 409, "certificate-sequence-conflict");
      if (request.expectedSequence !== existing.sequence || request.previousCertificateId !== (existing.previousCertificateId || null)) throw invalid("The certificate sequence has changed. Reload it before continuing.", 409, "certificate-sequence-conflict");
      if (Boolean(request.replacesCertificateId) !== Boolean(existing.replacesCertificateId) || (request.replacesCertificateId && request.replacesCertificateId !== existing.replacesCertificateId) || request.correctionReason !== (existing.correctionReason || "")) throw invalid("The replacement relationship and reason are immutable after the replacement draft is created.", 409, "certificate-replacement-conflict");
      previousCertificateId = existing.previousCertificateId || null;
      sequence = existing.sequence;
    } else {
      if (request.action === "certify" || request.revision !== 0) throw invalid("Save the draft before certifying it.", 409, "certificate-not-found");
      previousCertificateId = head?.latestCertificateId || null;
      sequence = (head?.latestSequence || 0) + 1;
      if (request.expectedSequence !== sequence || request.previousCertificateId !== previousCertificateId) throw invalid("A newer certificate exists. Reload history and start from the latest certified valuation.", 409, "certificate-sequence-conflict");
    }

    let previous = null;
    if (previousCertificateId) {
      const previousSnapshot = await transaction.get(certificateCollection.doc(previousCertificateId));
      previous = previousSnapshot.exists ? { id: previousSnapshot.id, ...previousSnapshot.data() } : null;
      verifyPriorCertificate(previous, { uid, projectId: request.projectId, expectedSequence: sequence });
    } else if (sequence !== 1) {
      throw invalid("The certificate sequence has no valid prior certificate.", 409, "certificate-sequence-conflict");
    }

    const baseLines = isExisting
      ? (Array.isArray(existing.lines) ? existing.lines.map((line) => ({ ...line, currentCumulativeQuantity: line.previousCumulativeQuantity })) : [])
      : buildPaymentCertificateSchedule(project.boq, previous);
    const lines = applyCurrentQuantities(baseLines, request.submittedLines);
    const calculation = calculatePaymentCertificateFinance({
      lines, adjustments: request.adjustments, vatRatePercent: request.vatRatePercent, previousCertificate: previous,
    });
    if (calculation.validationErrors.length) throw invalid(calculation.validationErrors.join(" "));

    const company = companySnapshot.exists ? companySnapshot.data() : {};
    const record = {
      certificateId: request.certificateId,
      ownerId: uid,
      projectId: request.projectId,
      number: request.number,
      status: request.action === "certify" ? "certified" : "draft",
      sequence,
      project: snapshotProject(project),
      contractor: snapshotContractor(company),
      client: request.client,
      valuationDate: request.valuationDate,
      periodStart: request.periodStart,
      periodEnd: request.periodEnd,
      boqReference: request.boqReference,
      previousCertificateId,
      lines: calculation.lines,
      adjustments: Object.fromEntries(Object.entries(request.adjustments).map(([key, value]) => [key, Number(value)])),
      vatRatePercent: request.vatRatePercent,
      signatures: request.signatures,
      ...(existing?.replacesCertificateId ? {
        replacesCertificateId: existing.replacesCertificateId,
        replacesCertificateNumber: existing.replacesCertificateNumber,
        correctionRootCertificateId: existing.correctionRootCertificateId,
        correctionRootNumber: existing.correctionRootNumber,
        replacementVersion: existing.replacementVersion,
        correctionReason: existing.correctionReason,
        correctionInitiatedBy: existing.correctionInitiatedBy,
        correctionInitiatedAt: existing.correctionInitiatedAt,
      } : {}),
      finance: calculation.finance,
      revision: (Number.isSafeInteger(existing?.revision) ? existing.revision : 0) + 1,
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
      certifiedAt: request.action === "certify" ? serverTimestamp() : null,
    };

    if (isExisting) {
      transaction.update(certificateRef, record);
    } else {
      transaction.create(certificateRef, record);
      transaction.set(headRef, {
        ownerId: uid, projectId: request.projectId, latestCertificateId: request.certificateId,
        latestSequence: sequence, updatedAt: serverTimestamp(),
      });
    }

    return {
      certificate: {
        ...record,
        id: request.certificateId,
        createdAt: existing?.createdAt ?? null,
        updatedAt: { seconds: Math.floor(now() / 1000) },
        certifiedAt: request.action === "certify" ? { seconds: Math.floor(now() / 1000) } : null,
      },
    };
  });
}
