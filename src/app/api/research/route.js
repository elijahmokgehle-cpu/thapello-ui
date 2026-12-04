import { verifyFirebaseIdToken } from "../../lib/research/firebaseIdToken.js";
import { searchResearchProvider } from "../../lib/research/researchProvider.js";

export const runtime = "nodejs";
const MAX_RESEARCH_REQUEST_BYTES = 16 * 1024;

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

async function readBoundedBody(request) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESEARCH_REQUEST_BYTES) return null;

  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESEARCH_REQUEST_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function createResearchPostHandler({
  verifyToken = verifyFirebaseIdToken,
  search = searchResearchProvider,
  getApiKey = () => process.env.TAVILY_API_KEY,
} = {}) {
  return async function POST(request) {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token || !(await verifyToken(token))) {
      return json({ ok: false, code: "unauthorized", message: "Sign in again to use external research." }, 401);
    }
    const apiKey = getApiKey();
    if (!apiKey) {
      return json({ ok: false, code: "research-not-configured", message: "External research is not configured on this deployment. No web results were retrieved." }, 503);
    }

    let body;
    try {
      const rawBody = await readBoundedBody(request);
      if (rawBody === null) {
        return json({ ok: false, code: "request-too-large", message: "The research request is too large." }, 413);
      }
      body = JSON.parse(rawBody);
    } catch {
      return json({ ok: false, code: "invalid-request", message: "A valid research query is required." }, 400);
    }
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    const location = typeof body?.location === "string" ? body.location.trim() : "";
    if (!query || query.length > 500 || location.length > 120) {
      return json({ ok: false, code: "invalid-request", message: "The research query must be 1–500 characters and location no longer than 120 characters." }, 400);
    }
    const asksPrice = /\b(?:price|prices|cost|costs|rate|rates)\b/i.test(query);
    const hasLocation = Boolean(location) || /\b(?:in|at|near|across|throughout)\s+(?:[a-z][\w'-]*)(?:\s+[a-z][\w'-]*){0,2}\b/i.test(query);
    if (asksPrice && !hasLocation) {
      return json({ ok: true, clarificationRequired: true, message: "Which town, province or country should I use for this price research? No search was run." });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const searchQuery = location && !query.toLowerCase().includes(location.toLowerCase())
        ? `${query} ${location}`
        : query;
      const sources = await search(searchQuery, { apiKey, signal: controller.signal });
      if (!sources.length) {
        return json({ ok: true, sources: [], message: "I found no usable web sources for this request. No price or technical conclusion has been inferred." });
      }
      return json({
        ok: true,
        sources,
        message: `I found ${sources.length} published source${sources.length === 1 ? "" : "s"} to review. These are search results, not independently verified prices, availability or project-specific advice. Compare each source's specification, date, location, VAT and delivery terms before relying on it.`,
      });
    } catch (error) {
      const timedOut = error?.name === "AbortError";
      const busy = error?.status === 429;
      return json({
        ok: false,
        code: timedOut ? "research-timeout" : busy ? "research-provider-busy" : "research-unavailable",
        message: timedOut
          ? "External research timed out. No findings were produced; please try again later."
          : busy
            ? "The research provider is temporarily busy. No findings were produced; please try again later."
            : "External research is temporarily unavailable. No findings were produced.",
      }, timedOut ? 504 : busy ? 503 : 502);
    } finally {
      clearTimeout(timeout);
    }
  };
}

export const POST = createResearchPostHandler();
