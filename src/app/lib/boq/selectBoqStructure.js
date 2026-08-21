/**
 * Neutral internal BOQ section descriptor.
 *
 * This is a contract only. Values must come from an explicitly approved
 * mapping before the selector returns any descriptors.
 *
 * @typedef {Object} BoqStructureSection
 * @property {string} id Stable internal identifier.
 * @property {string} label Human-readable section label.
 * @property {number} order Deterministic display order.
 * @property {string} [category] Optional neutral trade or category label.
 * @property {Object} metadata JSON-serializable mapping metadata.
 */

/**
 * Select a BOQ structure from already-derived generation signals.
 *
 * The repository currently has no QS-approved section, trade, elemental, or
 * construction-method mapping. Material profiles and recommendations from the
 * intelligence engine are not sufficient evidence to create that taxonomy.
 * Keep this boundary pure and return no structure until approved mappings are
 * supplied here.
 *
 * Future mappings should consume generationContext.selectionSignals and return
 * a deterministic array of structure descriptors without adding BOQ rows,
 * quantities, rates, or pricing decisions.
 *
 * @param {Object} generationContext
 * @returns {BoqStructureSection[]}
 */
export function selectBoqStructure(generationContext = {}) {
  void generationContext;
  return [];
}