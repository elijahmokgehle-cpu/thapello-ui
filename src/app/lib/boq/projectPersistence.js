import { calculateBoqTotals } from "./calculateBoqTotals.js";
import {
  normalizeBoqItem,
  serializeBoqItems,
} from "./boqItemContract.js";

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
  const items = normalizeItems(project.boq);
  const totals = calculateBoqTotals(items);
  return {
    ...project,
    projectSchemaVersion: PROJECT_SCHEMA_VERSION,
    boq: serializeBoqItems(items),
    confirmedGrandTotal: totals.confirmedGrandTotal,
    grandTotal: totals.confirmedGrandTotal,
  };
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
  const hasSavedBoq = Array.isArray(project.boq);
  const items = normalizeItems(project.boq);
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

  if (hasSavedBoq && project.boq.length > 0) {
    restored.grandTotal = totals.confirmedGrandTotal;
  }
  return restored;
}
