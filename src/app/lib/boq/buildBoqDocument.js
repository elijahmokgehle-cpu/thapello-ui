/**
 * Application-level BOQ document contract for V1.
 *
 * This is not a professional QS classification. Sections are an extension
 * point for explicitly approved mappings, while items preserve the existing
 * flat manual BOQ contract until such mappings exist.
 *
 * @typedef {Object} BoqDocument
 * @property {string} schemaVersion
 * @property {Array} sections Selected application-level sections.
 * @property {Array} items Canonical BOQ items.
 */

export const BOQ_DOCUMENT_VERSION = "1.0";

/**
 * Build a serializable BOQ document without generating or recalculating data.
 *
 * @param {Object} input
 * @param {Array} [input.sections]
 * @param {Array} [input.items]
 * @returns {BoqDocument}
 */
export function buildBoqDocument({ sections = [], items = [] } = {}) {
  return {
    schemaVersion: BOQ_DOCUMENT_VERSION,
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
