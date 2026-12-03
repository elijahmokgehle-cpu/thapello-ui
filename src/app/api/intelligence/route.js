import { verifyFirebaseIdToken } from "../../lib/research/firebaseIdToken.js";
import { generateOpenAIResponse } from "../../lib/intelligence/openaiResponseService.js";

export const runtime = "nodejs";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

export function createIntelligencePostHandler({
  verifyToken = verifyFirebaseIdToken,
  generate = generateOpenAIResponse,
  getApiKey = () => process.env.OPENAI_API_KEY,
  getModel = () => process.env.OPENAI_MODEL,
} = {}) {
  return async function POST(request) {
    const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token || !(await verifyToken(token))) {
      return json({ ok: false, code: "unauthorized", message: "Sign in again to continue." }, 401);
    }
    const apiKey = getApiKey();
    if (!apiKey) {
      return json({ ok: false, code: "model-not-configured", message: "Model-assisted responses are not configured; the local QS response remains available." }, 503);
    }

    let body;
    try {
      const rawBody = await request.text();
      if (!rawBody || rawBody.length > 30000) {
        return json({ ok: false, code: "invalid-request", message: "The conversation request is empty or too large." }, 413);
      }
      body = JSON.parse(rawBody);
    } catch {
      return json({ ok: false, code: "invalid-request", message: "A valid conversation request is required." }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.request !== "string" || body.request.trim().length === 0 ||
        body.request.length > 2000 ||
        !body.localResult || typeof body.localResult !== "object" || Array.isArray(body.localResult)) {
      return json({ ok: false, code: "invalid-request", message: "A request and its application-generated QS result are required." }, 400);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const assistantResponse = await generate({
        request: body.request,
        localResult: body.localResult,
        apiKey,
        model: getModel() || undefined,
        signal: controller.signal,
      });
      return json({ ok: true, assistantResponse });
    } catch (error) {
      const timedOut = error?.name === "AbortError";
      const busy = error?.status === 429;
      return json({
        ok: false,
        code: timedOut ? "model-timeout" : busy ? "model-provider-busy" : "model-unavailable",
        message: timedOut
          ? "The model response timed out. The existing local QS response is still available."
          : busy
            ? "The model provider is temporarily busy. The existing local QS response is still available."
            : "A model-assisted response could not be produced. The existing local QS response is still available.",
      }, timedOut ? 504 : busy ? 503 : 502);
    } finally {
      clearTimeout(timeout);
    }
  };
}

export const POST = createIntelligencePostHandler();
