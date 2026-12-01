import { calculateBoqTotals } from "./calculateBoqTotals.js";
import {
  normalizeBoqItem,
  serializeBoqItems,
} from "./boqItemContract.js";
import {
  getCurrentIssuedBoqVersion,
  normalizeBoqWorkflow,
} from "./boqLifecycle.js";

export const PROJECT_SCHEMA_VERSION = 2;

function normalizeItems(items) {
  return Array.isArray(items) ? items.map(normalizeBoqItem) : [];
}

/**
 * Persist project inputs and canonical BOQ inputs, never derived row values.
 * The legacy grandTotal field is retained as a confirmed total only.
 *
 * @param {Object} project
 * @returns {Object}
 */
export function buildProjectRecord(project = {}) {
  const boqWorkflow = normalizeBoqWorkflow(project.boqWorkflow);
  const issuedVersion = getCurrentIssuedBoqVersion(boqWorkflow);
  const items = normalizeItems(issuedVersion?.items ?? project.boq);
  const totals = calculateBoqTotals(items);
  const record = {
    ...project,
    projectSchemaVersion: PROJECT_SCHEMA_VERSION,
    boq: serializeBoqItems(items),
    confirmedGrandTotal: totals.confirmedGrandTotal,
    grandTotal: totals.confirmedGrandTotal,
  };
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
