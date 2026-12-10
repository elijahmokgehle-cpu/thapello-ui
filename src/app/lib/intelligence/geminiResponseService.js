import {
  ASSISTANT_RESPONSE_INSTRUCTIONS,
  CAPABILITIES,
  INTENT_CATEGORIES,
  prepareAssistantContext,
  validateAssistantResponse,
} from "./openaiResponseService.js";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_GENERATE_CONTENT_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_REQUEST_CHARS = 2000;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    intentCategory: { type: "string", enum: INTENT_CATEGORIES },
    usedCapabilities: { type: "array", items: { type: "string", enum: CAPABILITIES } },
    message: { type: "string" },
    followUp: { type: ["string", "null"] },
    usedEvidenceIds: { type: "array", items: { type: "string" } },
  },
  required: ["intentCategory", "usedCapabilities", "message", "followUp", "usedEvidenceIds"],
  additionalProperties: false,
};

function extractOutputText(responseBody) {
  const parts = responseBody?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.filter((part) => part?.thought !== true && typeof part?.text === "string")
    .map((part) => part.text).join("");
}

export async function generateGeminiResponse({
  request,
  localResult,
  conversationHistory,
  projectFacts,
  commercialContext,
  projectContextProvenance,
  serverCalculationEvidence,
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
  signal,
} = {}) {
  if (!apiKey) throw new Error("model-not-configured");
  if (typeof request !== "string" || !request.trim() || request.length > MAX_REQUEST_CHARS) {
    throw new Error("invalid-model-request");
  }
  if (typeof model !== "string" || !/^[A-Za-z0-9.-]+$/.test(model)) {
    throw new Error("invalid-model-configuration");
  }

  const { context, evidenceIds } = prepareAssistantContext({
    localResult,
    conversationHistory,
    projectFacts,
    commercialContext,
    projectContextProvenance,
    serverCalculationEvidence,
  });
  const response = await fetchImpl(
    `${GEMINI_GENERATE_CONTENT_URL}/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: ASSISTANT_RESPONSE_INSTRUCTIONS }] },
        contents: [{
          role: "user",
          parts: [{ text: JSON.stringify({ request: request.trim(), applicationContext: context }) }],
        }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: RESPONSE_SCHEMA,
          maxOutputTokens: 500,
        },
      }),
      signal,
      cache: "no-store",
    },
  );
  if (!response.ok) {
    const error = new Error("model-provider-request-failed");
    error.status = response.status;
    throw error;
  }

  const outputText = extractOutputText(await response.json());
  let parsed;
  try { parsed = JSON.parse(outputText); } catch {
    throw new Error("invalid-model-response");
  }
  return validateAssistantResponse(parsed, context, evidenceIds);
}
