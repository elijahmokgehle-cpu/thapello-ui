import { getBoqStructureById } from "./boqStructureRegistry.js";

/**
 * Select a registered structure without inferring one from project profile.
 *
 * @param {Object} generationContext
 * @param {string} structureId
 * @returns {{ valid: boolean, structure: Object|null, error: string|null }}
 */
export function selectBoqStructure(generationContext = {}, structureId) {
  void generationContext;
  if (typeof structureId !== "string" || structureId.trim() === "") {
    return {
      valid: false,
      structure: null,
      error: "Choose a BOQ structure before generating.",
    };
  }

  const structure = getBoqStructureById(structureId);
  if (!structure) {
    return {
      valid: false,
      structure: null,
      error: "The selected BOQ structure is not supported.",
    };
  }

  return { valid: true, structure, error: null };
}