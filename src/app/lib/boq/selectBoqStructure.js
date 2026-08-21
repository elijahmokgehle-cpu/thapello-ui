/**
 * Neutral internal BOQ section descriptor.
 *
 * This is a contract only. Values must come from an explicitly approved
 * mapping before the selector returns any descriptors. The current repository
 * provides project-profile values, material profiles, complexity and labour
 * assessments, and recommendations, but none of these define BOQ sections.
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
 * No QS-approved section, trade, elemental, or construction-method mapping is
 * present. The missing evidence is an approved taxonomy with stable section
 * identifiers, labels, ordering, category semantics, and explicit rules that
 * relate normalized selection signals to those sections. Material profiles and
 * recommendations are not sufficient evidence to create that taxonomy.
 * Keep this boundary pure and return no structure until that mapping input is
 * supplied here.
 *
 * Future approved mappings should consume the normalized values in
 * generationContext.selectionSignals and return a deterministic array of
 * structure descriptors. Mapping metadata may record its approved source or
 * version, but must not add BOQ rows, quantities, rates, or pricing decisions.
 *
 * @param {Object} generationContext
 * @returns {BoqStructureSection[]}
 */
export function selectBoqStructure(generationContext = {}) {
  void generationContext;
  return [];
}