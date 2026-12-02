import { getBoqStructureById } from "./boqStructureRegistry.js";
import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { createSouthAfricanCatalogueBoqItem } from "./southAfricanBuildingCatalogue.js";
import { interpretConstructionScope } from "./interpretConstructionScope.js";
import { MAX_BOQ_LINE_ITEMS } from "./boqItemContract.js";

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

  if (approvedDefinitions.length > MAX_BOQ_LINE_ITEMS) {
    return {
      items: [],
      status: "line-item-limit-exceeded",
      proposedItemCount: approvedDefinitions.length,
      maximumItemCount: MAX_BOQ_LINE_ITEMS,
      message: `The proposed BOQ contains ${approvedDefinitions.length} line items, above the ${MAX_BOQ_LINE_ITEMS}-item document limit. Narrow the scope or prepare separate documents; no items were generated.`,
    };
  }

  return {
    items: approvedDefinitions.map(createSouthAfricanCatalogueBoqItem),
    status: "generated",
    message: "BOQ items generated.",
  };
}

export function mergeGeneratedBoqItems(existingItems, generatedItems) {
  const existing = Array.isArray(existingItems) ? existingItems : [];
  const merged = [
    ...existing,
    ...generatedItems,
  ];
  const calculated = calculateBoqTotals(merged).items;
  if (calculated.length > MAX_BOQ_LINE_ITEMS && calculated.length > existing.length) {
    throw new RangeError(
      `The generated BOQ would exceed the ${MAX_BOQ_LINE_ITEMS}-item document limit. No items were added; narrow the scope or prepare another document.`
    );
  }
  return calculated;
}
