import { buildGenerationContext } from "../../lib/boq/buildGenerationContext.js";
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

    // Quantities and rates remain the existing manual BOQ workflow.
    const items = [
      { name: "Concrete", qty: 10, unit: "m³", rate: 100, total: 1000 },
      { name: "Bricks", qty: 500, unit: "pcs", rate: 2, total: 1000 },
    ];

    const grandTotal = items.reduce((sum, item) => sum + item.total, 0);

    return new Response(
      JSON.stringify({
        items,
        grandTotal,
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