import { calculateBoqTotals } from "./calculateBoqTotals.js";
import {
  normalizeBoqItem,
  serializeBoqItems,
} from "./boqItemContract.js";
import {
  getCurrentIssuedBoqVersion,
  normalizeBoqWorkflow,
  createBoqIdentifier,
} from "./boqLifecycle.js";

export const PROJECT_SCHEMA_VERSION = 2;

export function projectClassificationLabel(value, otherDescription) {
  const classification = typeof value === "string" ? value.trim() : "";
  if (classification !== "Other") return classification;
  const description = typeof otherDescription === "string" ? otherDescription.trim() : "";
  return description ? `Other: ${description}` : "Other";
}

function normalizeItems(items) {
  return Array.isArray(items) ? items.map(normalizeBoqItem) : [];
}

function assignPermanentItemIds(items = []) {
  const seen = new Set();
  return items.map((item) => {
    const id = typeof item?.id === "string" && item.id.trim() ? item.id.trim() : createBoqIdentifier("line");
    if (seen.has(id)) throw new TypeError("This BOQ contains duplicate item identifiers. Resolve the duplicate IDs before saving so linked commercial records remain unambiguous.");
    seen.add(id);
    return { ...item, id };
  });
}

/**
 * Persist project inputs and canonical BOQ inputs, never derived row values.
 * The legacy grandTotal field is retained as a confirmed total only.
 *
 * @param {Object} project
 * @returns {Object}
 */
export function buildProjectRecord(project = {}) {
  let boqWorkflow = normalizeBoqWorkflow(project.boqWorkflow);
  const issuedVersion = getCurrentIssuedBoqVersion(boqWorkflow);
  const items = assignPermanentItemIds(normalizeItems(issuedVersion?.items ?? project.boq));
  if (boqWorkflow) {
    boqWorkflow = {
      ...boqWorkflow,
      issuedVersions: boqWorkflow.issuedVersions.map((version) => ({
        ...version,
        items: version.id === boqWorkflow.currentVersion.id && boqWorkflow.currentVersion.status === "issued"
          ? items
          : assignPermanentItemIds(version.items),
      })),
    };
  }
  const totals = calculateBoqTotals(items);
  const record = {
    ...project,
    projectSchemaVersion: PROJECT_SCHEMA_VERSION,
    boq: serializeBoqItems(items),
    confirmedGrandTotal: totals.confirmedGrandTotal,
    grandTotal: totals.confirmedGrandTotal,
  };
  for (const field of ["projectTypeOtherDescription", "constructionMethodOtherDescription"]) {
    if (typeof record[field] === "string" && !record[field].trim()) delete record[field];
  }
  if (boqWorkflow) record.boqWorkflow = boqWorkflow;
  else delete record.boqWorkflow;
  return record;
}

/**
 * Restore saved project inputs and recalculate every derived BOQ value.
 * Legacy records without BOQ items retain their stored total for historical
 * display, where consumers must label its status as unknown.
 *
 * @param {Object} project
 * @returns {Object}
 */
export function restoreProjectRecord(project = {}) {
  const boqWorkflow = normalizeBoqWorkflow(project.boqWorkflow);
  const issuedVersion = getCurrentIssuedBoqVersion(boqWorkflow);
  const savedItems = issuedVersion?.items ?? project.boq;
  const hasSavedBoq = Array.isArray(savedItems);
  const items = normalizeItems(savedItems);
  const totals = calculateBoqTotals(items);
  const restored = {
    ...project,
    selectedBoqStructureId:
      project.selectedBoqStructureId ??
      project.structureId ??
      project.boqStructureId ??
      "",
    boq: totals.items,
    confirmedGrandTotal: totals.confirmedGrandTotal,
    boqClassification: totals.classification,
  };
  if (boqWorkflow) restored.boqWorkflow = boqWorkflow;

  if (hasSavedBoq && savedItems.length > 0) {
    restored.grandTotal = totals.confirmedGrandTotal;
  }
  return restored;
}
