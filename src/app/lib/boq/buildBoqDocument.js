/**
 * Application-level BOQ document contract for V1.
 *
 * This is not a professional QS classification. Sections identify the
 * selected catalogue structure; BOQ rows remain flat and canonical.
 *
 * @typedef {Object} BoqDocument
 * @property {string} schemaVersion
 * @property {Array} sections Selected application-level sections.
 * @property {Array} items Canonical BOQ items.
 * @property {Object|null} [structure] Selected registered BOQ structure.
 */

export const BOQ_DOCUMENT_VERSION = "1.0";

/**
 * Build a serializable BOQ document without generating or recalculating data.
 *
 * @param {Object} input
 * @param {Array} [input.sections]
 * @param {Array} [input.items]
 * @param {Object|null} [input.structure]
 * @returns {BoqDocument}
 */
export function buildBoqDocument({
  sections = [],
  items = [],
  structure = null,
} = {}) {
  return {
    schemaVersion: BOQ_DOCUMENT_VERSION,
    structure: structure
      ? {
          id: structure.id,
          label: structure.label,
        }
      : null,
    sections: Array.isArray(sections)
      ? sections.map((section) => ({
          ...section,
          ...(section.metadata
            ? { metadata: { ...section.metadata } }
            : {}),
        }))
      : [],
    items: Array.isArray(items) ? items.map((item) => ({ ...item })) : [],
  };
}
