import {
  listSouthAfricanBuildingItems,
  SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION,
} from "../boq/southAfricanBuildingCatalogue.js";

const CATEGORY_DEFINITIONS = [
  { id: "site-clearance", label: "Site clearance and preparation", sectionIds: ["earthworks"], itemIds: ["ZA-GB-EAR-001"], explanation: "Preparing the defined site area and dealing with specified obstructions." },
  { id: "earthworks", label: "Earthworks and excavation", sectionIds: ["earthworks"], itemIds: ["ZA-GB-EAR-002", "ZA-GB-EAR-003", "ZA-GB-EAR-004"], explanation: "Excavating, filling, compaction and disposal where these are part of the project." },
  { id: "foundations", label: "Foundations and substructure", sectionIds: [], itemIds: [], explanation: "Foundation and below-ground structural work. The current catalogue has no dedicated foundation selection definitions." },
  { id: "concrete", label: "Concrete works", sectionIds: ["concrete"], itemIds: ["ZA-GB-CON-001", "ZA-GB-CON-002", "ZA-GB-CON-003"], explanation: "In-situ, blinding and precast concrete items where specified by project documents." },
  { id: "formwork", label: "Formwork", sectionIds: ["formwork"], itemIds: ["ZA-GB-FOR-001", "ZA-GB-FOR-002"], explanation: "Temporary support to concrete faces that require formwork." },
  { id: "reinforcement", label: "Reinforcement", sectionIds: ["reinforcement"], itemIds: ["ZA-GB-REI-001", "ZA-GB-REI-002"], explanation: "Bar or fabric reinforcement only as detailed in approved structural schedules." },
  { id: "masonry", label: "Masonry and walling", sectionIds: ["masonry"], itemIds: ["ZA-GB-MAS-001", "ZA-GB-MAS-002", "ZA-GB-MAS-003"], explanation: "Brick or block walling and related masonry items; the project must specify material, dimensions and mortar." },
  { id: "roofing", label: "Roofing", sectionIds: ["roofing"], itemIds: ["ZA-GB-ROO-001", "ZA-GB-ROO-002", "ZA-GB-ROO-003"], explanation: "Roof coverings, framing and rainwater goods. Structural choices require approved design information." },
  { id: "doors-windows", label: "Doors and windows", sectionIds: [], itemIds: [], explanation: "Openings and joinery are not yet defined in the current catalogue." },
  { id: "plastering", label: "Plastering and finishes", sectionIds: ["finishes"], itemIds: ["ZA-GB-FIN-001"], explanation: "Plastering with substrate, finish and opening details to be confirmed." },
  { id: "floor-finishes", label: "Floor finishes", sectionIds: ["finishes"], itemIds: ["ZA-GB-FIN-002"], explanation: "Floor tiling is represented; other finish systems are not yet defined." },
  { id: "ceilings", label: "Ceilings", sectionIds: ["finishes"], itemIds: ["ZA-GB-FIN-004"], explanation: "Ceiling systems require project-specific system, support and access details." },
  { id: "painting", label: "Painting and decoration", sectionIds: ["finishes"], itemIds: ["ZA-GB-FIN-003"], explanation: "Paintwork requires the paint system, coats, preparation and substrate details." },
  { id: "plumbing", label: "Plumbing and drainage", sectionIds: [], itemIds: [], explanation: "No plumbing or drainage catalogue definitions are currently available." },
  { id: "electrical", label: "Electrical installations", sectionIds: [], itemIds: [], explanation: "No electrical installation catalogue definitions are currently available." },
  { id: "external-works", label: "External works", sectionIds: [], itemIds: [], explanation: "External works are not yet represented by specific catalogue definitions." },
];

function catalogueItemsFor(category, items = listSouthAfricanBuildingItems()) {
  return items.filter((item) => category.itemIds.includes(item.id));
}

export function listGuidedConstructionCategories() {
  const items = listSouthAfricanBuildingItems();
  return CATEGORY_DEFINITIONS.map((category) => {
    const catalogueItems = catalogueItemsFor(category, items);
    return {
      ...category,
      catalogueSupport: catalogueItems.length > 0 ? "provisional-definitions" : "gap",
      catalogueItems: catalogueItems.map(({ id, subsection, description, measurement }) => ({
        id,
        subsection,
        description,
        requiredInputs: [...measurement.requiredInputs],
      })),
    };
  });
}

export function createConstructionCategoryQuestion() {
  return {
    id: "construction-categories",
    type: "category-review",
    label: "Review the construction categories",
    helpText: "For each part of the work, choose Include, Exclude, or Skip for now. Anything left untouched remains not yet reviewed; it is not treated as excluded.",
    required: false,
    categories: listGuidedConstructionCategories(),
  };
}

export function createConstructionSpecificationQuestions(categoryReview = {}) {
  const categories = listGuidedConstructionCategories();
  return categories
    .filter(({ id }) => categoryReview[id] === "included")
    .map((category) => {
      const catalogueGuidance = category.catalogueItems.length
        ? `Catalogue guidance: ${category.catalogueItems.map((item) => `${item.subsection} (${item.id})`).join("; ")}. Inputs identified by the catalogue include: ${[...new Set(category.catalogueItems.flatMap((item) => item.requiredInputs))].join(", ")}. Catalogue entries are provisional measurement descriptions, not selectable material specifications.`
        : "Catalogue gap: no supported detailed definition or selectable technical options are currently available for this category.";
      const professionalReview = ["foundations", "concrete", "reinforcement", "roofing"].includes(category.id)
        ? "Any structural design choice must be checked against approved engineer or architect information; do not use this conversation as design approval."
        : "This is preliminary project information and may need review against drawings and specifications.";
      return {
        id: `specification:${category.id}`,
        categoryId: category.id,
        type: "text",
        label: `Proposed information for ${category.label}`,
        helpText: `${category.explanation} ${catalogueGuidance} ${professionalReview} Enter only information supplied for this project. Do not guess; you can leave it undecided.`,
        required: false,
        rows: 2,
        maxLength: 1200,
        allowUnknown: true,
        unknownLabel: "Not sure yet",
      };
    });
}

export function buildGuidedConstructionSelections(categoryReview = {}, specificationQuestions = [], categoryReviewStatus = "confirmed-by-user") {
  const specs = new Map(specificationQuestions.map((question) => [question.categoryId, question]));
  return {
    catalogueVersion: SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION,
    reviewRequired: false,
    reviewReason: null,
    categories: listGuidedConstructionCategories().map((category) => {
      const categoryStatus = categoryReviewStatus === "deliberately-skipped"
        ? "deliberately-skipped"
        : categoryReview[category.id] || "not-yet-reviewed";
      const specification = specs.get(category.id);
      const specificationStatus = categoryStatus !== "included"
        ? "not-applicable"
        : specification?.status === "confirmed-by-user"
          ? "confirmed-by-user"
          : specification?.status === "unknown"
            ? "unknown"
            : specification?.status === "deliberately-skipped"
              ? "deliberately-skipped"
              : "not-yet-answered";
      return {
        id: category.id,
        label: category.label,
        status: categoryStatus,
        categoryProvenance: ["included", "excluded", "deliberately-skipped"].includes(categoryStatus)
          ? "user-selected"
          : null,
        catalogueSupport: category.catalogueSupport,
        specification: specificationStatus === "confirmed-by-user" ? specification.value : null,
        specificationStatus,
        provenance: specificationStatus === "confirmed-by-user" ? "user-provided-unverified" : null,
        requiresProfessionalConfirmation: ["foundations", "concrete", "reinforcement", "roofing"].includes(category.id),
      };
    }),
  };
}

export function markGuidedConstructionForReview(selections, reason = "project-information-revised") {
  if (!selections || !Array.isArray(selections.categories)) return selections;
  return {
    ...selections,
    reviewRequired: true,
    reviewReason: reason,
    categories: selections.categories.map((category) => ({
      ...category,
      ...(category.specificationStatus === "confirmed-by-user"
        ? { specificationStatus: "requires-review" }
        : {}),
    })),
  };
}
