import { buildGenerationContext } from "../../lib/boq/buildGenerationContext.js";
import { buildBoqDocument } from "../../lib/boq/buildBoqDocument.js";
import { validateBoqItems } from "../../lib/boq/boqItemContract.js";
import { calculateBoqTotals } from "../../lib/boq/calculateBoqTotals.js";
import { generateBoqItems } from "../../lib/boq/generateBoqItems.js";
import { selectBoqStructure } from "../../lib/boq/selectBoqStructure.js";

const PROFILE_FIELDS = [
  "projectType",
  "buildingCategory",
  "constructionMethod",
  "qualityLevel",
];

function invalidProfileFields(body) {
  return PROFILE_FIELDS.filter(
    (field) => body[field] !== undefined && typeof body[field] !== "string"
  );
}

export async function POST(request) {
  try {
    const body = await request.json();
    const invalidFields = invalidProfileFields(body);

    if (invalidFields.length > 0) {
      return new Response(
        JSON.stringify({
          error: "Invalid project profile fields",
          fields: invalidFields,
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const generationContext = buildGenerationContext(body);
    const selectedStructure = selectBoqStructure(generationContext);
    const generatedItems = generateBoqItems({
      ...generationContext,
      selectedStructure,
    });
    const generatedItemsValidation = validateBoqItems(generatedItems);

    // Preserve the existing manual BOQ workflow until approved generation
    // mappings exist.
    const legacyItems = [
      { name: "Concrete", qty: 10, unit: "m³", rate: 100, total: 1000 },
      { name: "Bricks", qty: 500, unit: "pcs", rate: 2, total: 1000 },
    ];
    const hasValidGeneratedItems =
      Array.isArray(generatedItems) &&
      generatedItems.length > 0 &&
      generatedItemsValidation.valid;
    const { items, grandTotal } = calculateBoqTotals(
      hasValidGeneratedItems ? generatedItems : legacyItems
    );
    const boqDocument = buildBoqDocument({
      sections: selectedStructure,
      items,
    });

    return new Response(
      JSON.stringify({
        items,
        grandTotal,
        boqDocument,
        generationContext: {
          ...generationContext,
          selectedStructure,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error(err);
    return new Response(
      JSON.stringify({ error: "Failed to generate BOQ" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}