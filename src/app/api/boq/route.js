import { processQsTask } from "../../lib/intelligence/qsTaskEngine.js";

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
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return new Response(
        JSON.stringify({ error: "Generation request must be an object" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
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

    if (
      body.structureId !== undefined &&
      typeof body.structureId !== "string"
    ) {
      return new Response(
        JSON.stringify({
          error: "Invalid BOQ structure selection",
          fields: ["structureId"],
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const engineResult = processQsTask({
      taskId: "boq-preparation",
      projectInformation: body,
      structureId: body.structureId,
    });
    const generated = engineResult.results.boqPreparation.generation;
    if (
      generated.status === "structure-selection-required" ||
      generated.status === "invalid-structure" ||
      generated.status === "line-item-limit-exceeded"
    ) {
      return new Response(
        JSON.stringify({
          error: generated.message,
          proposedItemCount: generated.proposedItemCount,
          maximumItemCount: generated.maximumItemCount,
        }),
        { status: 422, headers: { "Content-Type": "application/json" } }
      );
    }

    if (generated.status === "invalid-generated-items") {
      return new Response(
        JSON.stringify({
          error: "Registered BOQ item definitions failed contract validation",
          details: generated.validation?.errors || [],
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const generationContext = generated.generationContext;
    const items = generated.items;
    const contextNotes = [];
    if (generationContext.intelligence.missingProfileFields.length > 0) {
      contextNotes.push(
        `Project profile unspecified: ${generationContext.intelligence.missingProfileFields.join(", ")}.`
      );
    }
    if (generationContext.missingProjectContextFields.length > 0) {
      contextNotes.push(
        `Project context unspecified: ${generationContext.missingProjectContextFields.join(", ")}.`
      );
    }

    return new Response(
      JSON.stringify({
        items,
        grandTotal: generated.confirmedGrandTotal,
        generationStatus: generated.status,
        message: [generated.message, ...contextNotes].filter(Boolean).join(" "),
        boqDocument: generated.document,
        generationContext: {
          ...generationContext,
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
