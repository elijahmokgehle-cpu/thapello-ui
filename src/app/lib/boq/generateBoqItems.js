import { getBoqStructureById } from "./boqStructureRegistry.js";
import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { createSouthAfricanCatalogueBoqItem } from "./southAfricanBuildingCatalogue.js";
import { interpretConstructionScope } from "./interpretConstructionScope.js";

export function suggestBoqItemsForScope(input = {}) {
  return interpretConstructionScope(input);
}

/**
 * Generate only explicitly approved definitions. Provisional catalogue
 * definitions remain browseable but are not automatically generated.
 *
 * @param {Object} generationContext
 * @returns {{ items: Array, status: string, message: string }}
 */
export function generateBoqItems(generationContext = {}) {
  const structureId = generationContext.selectedStructure?.id;
  const structure = getBoqStructureById(structureId);
  if (!structure) {
    return {
      items: [],
      status: "invalid-structure",
      message: "Select a supported BOQ structure before generating.",
    };
  }

  const approvedDefinitions = structure.itemDefinitions.filter(
    ({ status }) => status === "approved"
  );
  if (approvedDefinitions.length === 0) {
    return {
      items: [],
      status: "definitions-unavailable",
      message:
        "This structure has no approved preset item definitions. Provisional items are available for manual selection; existing BOQ data was not changed.",
    };
  }

  return {
    items: approvedDefinitions.map(createSouthAfricanCatalogueBoqItem),
    status: "generated",
    message: "BOQ items generated.",
  };
}

export function mergeGeneratedBoqItems(existingItems, generatedItems) {
  return calculateBoqTotals([
    ...existingItems,
    ...generatedItems,
  ]).items;
}
