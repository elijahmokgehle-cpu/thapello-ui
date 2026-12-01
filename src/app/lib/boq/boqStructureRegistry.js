import {
  SOUTH_AFRICAN_BUILDING_ITEMS,
  SOUTH_AFRICAN_BUILDING_SECTIONS,
} from "./southAfricanBuildingCatalogue.js";

const BOQ_STRUCTURES = Object.freeze([
  Object.freeze({
    id: "flat-manual",
    label: "South African general building — manual selection",
    description:
      "Browse provisional South African general building definitions and add selected items manually. Provisional definitions are not available for automatic generation.",
    sections: SOUTH_AFRICAN_BUILDING_SECTIONS,
    itemDefinitions: SOUTH_AFRICAN_BUILDING_ITEMS,
  }),
]);

export function listBoqStructures() {
  return BOQ_STRUCTURES.map((structure) => ({
    ...structure,
    sections: [...structure.sections],
    itemDefinitions: [...structure.itemDefinitions],
  }));
}

export function getBoqStructureById(structureId) {
  const structure = BOQ_STRUCTURES.find(({ id }) => id === structureId);
  if (!structure) return null;

  return {
    ...structure,
    sections: [...structure.sections],
    itemDefinitions: [...structure.itemDefinitions],
  };
}
