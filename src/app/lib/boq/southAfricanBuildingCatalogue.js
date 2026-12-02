import { calculateBoqTotals } from "./calculateBoqTotals.js";
import {
  BOQ_LINE_ITEM_LIMIT_MESSAGE,
  createBoqItem,
  MAX_BOQ_LINE_ITEMS,
} from "./boqItemContract.js";

export const SOUTH_AFRICAN_BUILDING_CATALOGUE_ID = "za-general-building";
export const SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION = "0.1.0";

const AAQS_SOURCE = Object.freeze({
  id: "aaqs-smm-2015",
  title: "Standard Method of Measuring Building Work for Africa",
  issuer: "Africa Association of Quantity Surveyors",
  edition: "2015, First Edition",
  url: "https://aaqs.org/standard-method/",
  pdfUrl: "https://aaqs.org/wp-content/uploads/2020/05/StandardMethodsAAQS.pdf",
});

const DEFINITIONS = [
  {
    id: "ZA-GB-PRE-001",
    sectionId: "preliminaries",
    subsection: "Site establishment",
    description:
      "Provide and maintain [specified site establishment facility or service] for [period / stage] at [site location], as described in the project preliminaries.",
    unit: "item",
    methodId: "direct",
    methodLabel: "Direct, contract-specific quantity",
    requiredInputs: ["facility or service", "duration", "location", "payment basis"],
    inclusions: [],
    exclusions: ["No facility, duration, maintenance, removal, or payment basis is assumed."],
    source: { ...AAQS_SOURCE, locator: "Preliminaries, p. 5", scopeNote: "Topic reference; no payment arrangement prescribed." },
  },
  {
    id: "ZA-GB-PRE-002",
    sectionId: "preliminaries",
    subsection: "Access and restrictions",
    description:
      "Comply with [identified site access, working-hour, storage or operational restriction] for [affected work / period].",
    unit: "item",
    methodId: "direct",
    methodLabel: "Direct, contract-specific quantity",
    requiredInputs: ["restriction", "affected work", "period", "responsibility"],
    inclusions: [],
    exclusions: ["No restriction, resulting obligation, cost, or duration is inferred."],
    source: { ...AAQS_SOURCE, locator: "Preliminaries, p. 5", scopeNote: "Topic reference; exact obligation is project-specific." },
  },
  {
    id: "ZA-GB-PRE-003",
    sectionId: "preliminaries",
    subsection: "Health, safety and environmental requirements",
    description:
      "Provide [specified project health, safety or environmental obligation] for [defined scope / period], as required by the contract documents.",
    unit: "item",
    methodId: "direct",
    methodLabel: "Direct, contract-specific quantity",
    requiredInputs: ["obligation", "scope", "period", "applicable project documents"],
    inclusions: [],
    exclusions: ["This BOQ description does not define or replace applicable legal obligations."],
    source: { ...AAQS_SOURCE, locator: "Preliminaries, p. 5", scopeNote: "Topic reference; project and legal requirements need review." },
  },
  {
    id: "ZA-GB-EAR-001",
    sectionId: "earthworks",
    subsection: "Site clearance",
    description:
      "Clear [defined area] of [specified vegetation, debris or obstructions] and deal with material as [specified disposal / stockpile instruction].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Site-specific net area; no catalogue calculation rule",
    requiredInputs: ["site extent", "clearance specification", "disposal or stockpile instruction"],
    inclusions: [],
    exclusions: ["Do not assume disposal, tree removal, protection, or hazardous-material treatment."],
    source: { ...AAQS_SOURCE, locator: "Earthworks, pp. 10–11", scopeNote: "Trade reference; exact item-specific deductions need QS review." },
  },
  {
    id: "ZA-GB-EAR-002",
    sectionId: "earthworks",
    subsection: "Excavation",
    description:
      "Excavate [foundation / trench / pit / reduced-level] in [specified material classification] to [dimensions / levels], including [specified working space or support, if applicable].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Specialized excavation measurement; direct quantity only",
    requiredInputs: ["excavation type", "material classification", "dimensions or levels", "drawing"],
    inclusions: [],
    exclusions: ["Do not infer material class, bulking, support, groundwater treatment, or disposal."],
    source: { ...AAQS_SOURCE, locator: "Earthworks, pp. 10–11", scopeNote: "AAQS addresses excavation classification and measurement; project inputs remain necessary." },
  },
  {
    id: "ZA-GB-EAR-003",
    sectionId: "earthworks",
    subsection: "Disposal / cart away",
    description:
      "Load, cart away and dispose of [specified excavated material] to [approved location / destination], arising from [identified excavation].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Method-defined disposal quantity; direct quantity only",
    requiredInputs: ["material", "measured quantity basis", "destination", "disposal requirements"],
    inclusions: [],
    exclusions: ["No disposal distance, fee, or bulking factor is assumed."],
    source: { ...AAQS_SOURCE, locator: "Earthworks, pp. 10–11", scopeNote: "AAQS states no allowance for bulking in disposal/carting-away measurement; QS must confirm its application." },
  },
  {
    id: "ZA-GB-EAR-004",
    sectionId: "earthworks",
    subsection: "Filling and compaction",
    description:
      "Place and compact [specified fill material] in [defined location / layer arrangement] to [specified project requirement].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Specified net geometry; direct quantity only",
    requiredInputs: ["material source or class", "dimensions or levels", "layer arrangement", "compaction specification"],
    inclusions: [],
    exclusions: ["Do not assume material source, testing, moisture conditioning, shrinkage, or bulking factors."],
    source: { ...AAQS_SOURCE, locator: "Earthworks, pp. 10–11", scopeNote: "Trade reference; compaction requirements are project specifications." },
  },
  {
    id: "ZA-GB-CON-001",
    sectionId: "concrete",
    subsection: "In-situ concrete",
    description:
      "[Concrete element] in [location], of [specified concrete grade / mix and exposure requirement], placed to [drawing reference / dimensions].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Element-specific net volume; direct quantity only",
    requiredInputs: ["element and location", "structural drawing", "grade or mix", "dimensions", "exposure requirement"],
    inclusions: [],
    exclusions: ["Keep reinforcement and formwork separate unless approved project documents specify otherwise; no grade, waste, or deductions are inferred."],
    source: { ...AAQS_SOURCE, locator: "Concrete, pp. 24–31", scopeNote: "Trade measurement reference; concrete technical requirements must come from project documents and applicable standards." },
  },
  {
    id: "ZA-GB-CON-002",
    sectionId: "concrete",
    subsection: "Blinding concrete",
    description:
      "Blinding concrete of [specified mix / thickness] under [identified foundation / element] at [location].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Specified footprint and thickness; direct quantity only",
    requiredInputs: ["location", "footprint", "specified thickness and mix", "drawing or specification"],
    inclusions: [],
    exclusions: ["No mix, thickness, oversize, working space, or waste is assumed."],
    source: { ...AAQS_SOURCE, locator: "Concrete, pp. 24–31", scopeNote: "Trade reference; the project must confirm blinding scope and specification." },
  },
  {
    id: "ZA-GB-CON-003",
    sectionId: "concrete",
    subsection: "Precast concrete element",
    description:
      "Supply and install [identified precast element and type] of [specified dimensions / grade / finish] at [location], as detailed in [drawing / specification].",
    unit: "No.",
    methodId: "count",
    methodLabel: "Count by specified type and schedule",
    requiredInputs: ["element type", "schedule or drawing", "size", "grade or finish", "installation scope"],
    inclusions: [],
    exclusions: ["Transport, lifting, connections, grouting, and testing are not presumed included."],
    source: { ...AAQS_SOURCE, locator: "Concrete, pp. 24–31", scopeNote: "Exact precast item measurement and inclusion rules require QS confirmation." },
  },
  {
    id: "ZA-GB-FOR-001",
    sectionId: "formwork",
    subsection: "Formwork to sides / soffits",
    description:
      "Formwork to [concrete element and surface], [height / finish / support condition], to [drawing reference].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Net supported surface area; direct quantity only",
    requiredInputs: ["element", "faces requiring support", "dimensions", "height or access", "finish", "drawing"],
    inclusions: [],
    exclusions: ["Do not count surfaces not requiring support; special finishes and access conditions need explicit classification."],
    source: { ...AAQS_SOURCE, locator: "Formwork, pp. 24–31", scopeNote: "AAQS provides surface and separation rules; exact application must be checked." },
  },
  {
    id: "ZA-GB-FOR-002",
    sectionId: "formwork",
    subsection: "Edge / end / reveal formwork",
    description:
      "Formwork to [specified edge, end, riser or reveal] of [concrete element], [dimensions / finish], at [location].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Method-defined surface grouping; direct quantity only",
    requiredInputs: ["element", "surface type", "dimensions", "finish", "drawing"],
    inclusions: [],
    exclusions: ["Eligibility and grouping are not inferred from dimensions alone."],
    source: { ...AAQS_SOURCE, locator: "Formwork, pp. 24–31", scopeNote: "AAQS identifies specified grouped edge/riser/end/reveal work measured in m²; QS must confirm applicability." },
  },
  {
    id: "ZA-GB-REI-001",
    sectionId: "reinforcement",
    subsection: "Bar reinforcement",
    description:
      "[Bar type / grade / diameter] reinforcement in [element / location], as scheduled on [structural drawing / bar bending schedule].",
    unit: "t",
    methodId: "schedule-derived-mass",
    methodLabel: "Schedule/design-length mass; calculation not implemented",
    requiredInputs: ["approved reinforcement schedule", "bar type, grade and diameter", "designed lengths", "applicable mass table"],
    inclusions: [],
    exclusions: ["No laps, cutting waste, accessories, or rolling margin are inferred."],
    source: { ...AAQS_SOURCE, locator: "Reinforcement, pp. 24–31", scopeNote: "AAQS describes designed lengths, table-based mass, and no rolling-margin allowance; verify applicable table and rules with QS." },
  },
  {
    id: "ZA-GB-REI-002",
    sectionId: "reinforcement",
    subsection: "Fabric reinforcement",
    description:
      "[Fabric type / designation] reinforcement in [slab / element and location], as scheduled on [structural drawing].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Schedule/net-area rule not implemented",
    requiredInputs: ["fabric designation", "structural drawing", "area", "lap and support scope"],
    inclusions: [],
    exclusions: ["No conversion to mass or allowance for laps, waste, or accessories is assumed."],
    source: { ...AAQS_SOURCE, locator: "Reinforcement, pp. 24–31", scopeNote: "Exact fabric reinforcement measurement treatment was not verified; QS review required." },
  },
  {
    id: "ZA-GB-MAS-001",
    sectionId: "masonry",
    subsection: "Brick / block walling",
    description:
      "[Material and quality] [unit type / size] walling, [thickness], in [bond] and [mortar specification], at [location / drawing reference].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Masonry-specific net area; direct quantity only",
    requiredInputs: ["material and quality", "unit type and size", "thickness", "bond", "mortar", "location and openings"],
    inclusions: [],
    exclusions: ["Opening/recess deductions must follow the masonry rule and must not be generalized to other trades."],
    source: { ...AAQS_SOURCE, locator: "Masonry, pp. 34–35", scopeNote: "AAQS classifies walling by unit material/quality, bond, and mortar, and describes a specific opening/recess threshold; QS must verify exact application." },
  },
  {
    id: "ZA-GB-MAS-002",
    sectionId: "masonry",
    subsection: "Masonry piers / columns",
    description:
      "[Material and quality] [unit type] masonry pier / column of [dimensions], in [bond] and [mortar specification], at [location].",
    unit: "m³",
    methodId: "specialized",
    methodLabel: "Specialized method; direct quantity only",
    requiredInputs: ["element shape and dimensions", "material and unit", "mortar", "bond", "drawing"],
    inclusions: [],
    exclusions: ["Do not apply walling measurement treatment without QS confirmation."],
    source: { ...AAQS_SOURCE, locator: "Masonry, pp. 34–35", scopeNote: "Exact application to this item requires QS review." },
  },
  {
    id: "ZA-GB-MAS-003",
    sectionId: "masonry",
    subsection: "Masonry lintel / accessory",
    description:
      "[Specified masonry accessory / lintel type and size] over [opening reference], including [explicitly specified bearing / installation scope].",
    unit: "No.",
    methodId: "count",
    methodLabel: "Count by scheduled type and size",
    requiredInputs: ["accessory type", "size", "opening schedule", "bearing and installation scope"],
    inclusions: [],
    exclusions: ["Material, reinforcement, bearings, and installation inclusions are not assumed."],
    source: { ...AAQS_SOURCE, locator: null, scopeNote: "No item-specific AAQS locator was verified; trade allocation and measurement require QS review." },
  },
  {
    id: "ZA-GB-ROO-001",
    sectionId: "roofing",
    subsection: "Roof coverings",
    description:
      "[Roof covering material / profile / finish] to [roof area and pitch range], fixed to [specified support / system], as detailed in [roof schedule].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Roof-system area; direct quantity only",
    requiredInputs: ["covering type, profile and finish", "pitch", "roof geometry", "support", "openings", "roof schedule"],
    inclusions: [],
    exclusions: ["Do not assume plan area, laps, wastage, insulation, underlay, or accessory scope."],
    source: { ...AAQS_SOURCE, locator: "Roof Coverings, Claddings, etc., pp. 49–50", scopeNote: "AAQS identifies pitch/dormer classification and specific opening rules; exact application requires QS review." },
  },
  {
    id: "ZA-GB-ROO-002",
    sectionId: "roofing",
    subsection: "Roof framing",
    description:
      "[Roof framing member / system and material] to [roof type / span / spacing], as designed in [structural drawing / schedule].",
    unit: "No.",
    methodId: "schedule-derived-count",
    methodLabel: "Design/schedule-derived; no calculation rule implemented",
    requiredInputs: ["approved roof design or schedule", "member type and material", "span", "spacing", "connections and treatment"],
    inclusions: [],
    exclusions: ["Do not infer member sizes, timber grade, treatment, bracing, connections, or quantity from roof area."],
    source: { ...AAQS_SOURCE, locator: null, scopeNote: "No item-specific AAQS locator was verified; applicable measurement method requires QS review. SANS 10400-L is not cited as a measurement rule." },
  },
  {
    id: "ZA-GB-ROO-003",
    sectionId: "roofing",
    subsection: "Rainwater goods",
    description:
      "[Gutter / downpipe type, material, profile and size] including [explicitly specified fittings], at [location].",
    unit: "m",
    methodId: "specialized",
    methodLabel: "Installed length; accessory rules not implemented",
    requiredInputs: ["type, material, size and profile", "route/length", "fittings and outlets", "support", "drawing"],
    inclusions: [],
    exclusions: ["Fittings, outlets, brackets, and connections are not presumed included."],
    source: { ...AAQS_SOURCE, locator: null, scopeNote: "No item-specific AAQS locator was verified; trade-specific measurement and separation rules require QS review." },
  },
  {
    id: "ZA-GB-FIN-001",
    sectionId: "finishes",
    subsection: "Plastering",
    description:
      "[Plaster type / coats / thickness / finish] to [substrate and surface], at [location], prepared as specified.",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Plastering-specific net area; direct quantity only",
    requiredInputs: ["substrate", "plaster specification", "finish", "location", "dimensions and openings"],
    inclusions: [],
    exclusions: ["Do not reuse opening deductions from painting or another trade."],
    source: { ...AAQS_SOURCE, locator: "Plastering, p. 76", scopeNote: "AAQS describes net area and a plastering-specific opening rule; exact application requires QS review." },
  },
  {
    id: "ZA-GB-FIN-002",
    sectionId: "finishes",
    subsection: "Floor tiling",
    description:
      "[Tile material / type / size / finish] laid to [substrate and location] with [specified bedding / jointing system].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Floor-finish-specific area; direct quantity only",
    requiredInputs: ["tile specification", "substrate", "layout", "bedding/jointing", "location", "dimensions and edges"],
    inclusions: [],
    exclusions: ["Supply, waste, skirting, trims, substrate preparation, and waterproofing must be explicitly allocated."],
    source: { ...AAQS_SOURCE, locator: null, scopeNote: "Exact AAQS rule for this finish was not verified; project specification and QS review required." },
  },
  {
    id: "ZA-GB-FIN-003",
    sectionId: "finishes",
    subsection: "Painting",
    description:
      "[Paint system / coats / preparation] to [substrate and surface], at [location], including [specified preparation].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "Paintwork-specific net area; direct quantity only",
    requiredInputs: ["paint system", "coats", "substrate", "preparation", "surface and location", "dimensions and openings"],
    inclusions: [],
    exclusions: ["Do not assume primer, repairs, access, or coat count; do not reuse plastering deductions."],
    source: { ...AAQS_SOURCE, locator: "Paintwork, pp. 102–103", scopeNote: "AAQS classifies by paint specification, preparation, and substrate, with paint-specific opening treatment; exact application requires QS review." },
  },
  {
    id: "ZA-GB-FIN-004",
    sectionId: "finishes",
    subsection: "Ceiling finish",
    description:
      "[Ceiling system / board or finish type] to [location], including [explicitly specified framing / joints / access panels].",
    unit: "m²",
    methodId: "specialized",
    methodLabel: "System-specific ceiling area; direct quantity only",
    requiredInputs: ["system and type", "dimensions", "support/framing scope", "joints", "access panels", "location"],
    inclusions: [],
    exclusions: ["Framing, insulation, access panels, finish, openings, and suspension system are not assumed."],
    source: { ...AAQS_SOURCE, locator: null, scopeNote: "No item-specific AAQS locator was verified; system-specific measurement requires QS review." },
  },
];

export const SOUTH_AFRICAN_BUILDING_SECTIONS = Object.freeze([
  { id: "preliminaries", label: "Preliminaries" },
  { id: "earthworks", label: "Earthworks" },
  { id: "concrete", label: "Concrete" },
  { id: "formwork", label: "Formwork" },
  { id: "reinforcement", label: "Reinforcement" },
  { id: "masonry", label: "Masonry" },
  { id: "roofing", label: "Roofing" },
  { id: "finishes", label: "Finishes" },
]);

export const SOUTH_AFRICAN_BUILDING_ITEMS = Object.freeze(
  DEFINITIONS.map((definition) =>
    Object.freeze({
      ...definition,
      section: SOUTH_AFRICAN_BUILDING_SECTIONS.find(
        ({ id }) => id === definition.sectionId
      ).label,
      catalogueId: SOUTH_AFRICAN_BUILDING_CATALOGUE_ID,
      catalogueVersion: SOUTH_AFRICAN_BUILDING_CATALOGUE_VERSION,
      status: "provisional",
      measurement: Object.freeze({
        methodId: definition.methodId,
        label: definition.methodLabel,
        requiredInputs: Object.freeze([...definition.requiredInputs]),
        engineSupport:
          definition.methodId === "direct" || definition.methodId === "count"
            ? "direct-entry"
            : "not-implemented",
      }),
      inclusions: Object.freeze([...definition.inclusions]),
      exclusions: Object.freeze([...definition.exclusions]),
      source: Object.freeze({ ...definition.source }),
    })
  )
);

export function listSouthAfricanBuildingSections() {
  return SOUTH_AFRICAN_BUILDING_SECTIONS.map((section) => ({ ...section }));
}

export function listSouthAfricanBuildingItems() {
  return SOUTH_AFRICAN_BUILDING_ITEMS.map((item) => ({
    ...item,
    measurement: {
      ...item.measurement,
      requiredInputs: [...item.measurement.requiredInputs],
    },
    inclusions: [...item.inclusions],
    exclusions: [...item.exclusions],
    source: { ...item.source },
  }));
}

export function getSouthAfricanBuildingItem(itemId) {
  const item = SOUTH_AFRICAN_BUILDING_ITEMS.find(({ id }) => id === itemId);
  if (!item) return null;
  return listSouthAfricanBuildingItems().find(({ id }) => id === itemId);
}

export function searchSouthAfricanBuildingItems(query = "", sectionId = "") {
  const normalizedQuery = String(query).trim().toLowerCase();
  return SOUTH_AFRICAN_BUILDING_ITEMS.filter((item) => {
    if (sectionId && item.sectionId !== sectionId) return false;
    if (!normalizedQuery) return true;
    return [
      item.id,
      item.section,
      item.subsection,
      item.description,
      item.unit,
      item.measurement.label,
    ].some((value) => value.toLowerCase().includes(normalizedQuery));
  }).map(({ id }) => getSouthAfricanBuildingItem(id));
}

export function createSouthAfricanCatalogueBoqItem(itemOrId) {
  const item =
    typeof itemOrId === "string"
      ? getSouthAfricanBuildingItem(itemOrId)
      : itemOrId;
  if (!item || item.catalogueId !== SOUTH_AFRICAN_BUILDING_CATALOGUE_ID) {
    throw new RangeError("A valid South African catalogue item is required.");
  }

  return createBoqItem({
    name: item.description,
    qty: "",
    unit: item.unit,
    pricingBasis: "unresolved",
    quantitySource: "manual",
    catalogueId: item.catalogueId,
    catalogueVersion: item.catalogueVersion,
    catalogueItemId: item.id,
    catalogueStatus: item.status,
    catalogueMeasurementMethod: item.measurement.methodId,
    catalogueMeasurementLabel: item.measurement.label,
    catalogueMeasurementEngineSupport: item.measurement.engineSupport,
    catalogueRequiredMeasurementInputs: [...item.measurement.requiredInputs],
    catalogueDefinitionSnapshot: {
      description: item.description,
      unit: item.unit,
      section: item.section,
      subsection: item.subsection,
      status: item.status,
      catalogueVersion: item.catalogueVersion,
      measurement: { ...item.measurement },
      inclusions: [...item.inclusions],
      exclusions: [...item.exclusions],
      source: { ...item.source },
    },
  });
}

export function addSouthAfricanCatalogueItem(
  existingItems = [],
  itemId,
  options = {}
) {
  const definition = getSouthAfricanBuildingItem(itemId);
  if (!definition) {
    throw new RangeError(`Unknown South African catalogue item "${itemId}".`);
  }

  const duplicate = existingItems.some(
    (item) =>
      item.catalogueItemId === definition.id &&
      item.name === definition.description
  );
  if (duplicate) {
    return {
      added: false,
      items: calculateBoqTotals(existingItems).items,
    };
  }

  if (existingItems.length >= MAX_BOQ_LINE_ITEMS) {
    return {
      added: false,
      reason: "line-item-limit",
      message: BOQ_LINE_ITEM_LIMIT_MESSAGE,
      items: calculateBoqTotals(existingItems).items,
    };
  }

  const item = createSouthAfricanCatalogueBoqItem(definition);
  if (options.description !== undefined) {
    if (typeof options.description !== "string" || !options.description.trim()) {
      throw new TypeError("Catalogue item description must be a non-empty string.");
    }
    item.name = options.description.trim();
  }
  if (options.quantity !== undefined && options.quantity !== null) {
    const quantity = Number(options.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new RangeError("Catalogue item quantity must be finite and non-negative.");
    }
    item.qty = quantity;
    item.catalogueQuantitySource =
      options.quantitySource === "explicit-user-input"
        ? "explicit-user-input"
        : "manual-entry";
  }
  if (options.scopeSuggestion) {
    item.scopeSuggestion = {
      reason: options.scopeSuggestion.reason,
      matchType: options.scopeSuggestion.matchType,
      clarifications: [...options.scopeSuggestion.clarifications],
    };
  }
  return {
    added: true,
    items: calculateBoqTotals([...existingItems, item]).items,
  };
}
