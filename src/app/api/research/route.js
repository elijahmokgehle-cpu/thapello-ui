import { verifyFirebaseIdToken } from "../../lib/research/firebaseIdToken.js";
import { searchResearchProvider } from "../../lib/research/researchProvider.js";
import { reserveAiUsage } from "../../lib/intelligence/aiUsageLimiter.js";
import { isAccountAccessAllowed } from "../../lib/admin/accountAccess.js";
import { readBoundedRequestBody } from "../../lib/http/readBoundedRequestBody.js";
import { runWithRouteDeadline } from "../../lib/http/routeDeadline.js";

export const runtime = "nodejs";
const MAX_RESEARCH_REQUEST_BYTES = 16 * 1024;
const ROUTE_TIMEOUT_MS = 10000;
const KNOWN_LOCATIONS = /\b(?:in|at|near|across|throughout)\s+(?:the\s+)?(?:south africa|gauteng|western cape|eastern cape|northern cape|north west|free state|kwazulu-natal|limpopo|mpumalanga|western australia|new south wales|victoria|ontario|british columbia|london|johannesburg|pretoria|cape town|durban|bloemfontein|polokwane|nelspruit|gqeberha|port elizabeth|windhoek|harare|lusaka|nairobi|accra|lagos|new york|los angeles|sydney|melbourne|toronto|vancouver)\b/i;
const NON_LOCATION_TERMS = new Set([
  "a", "an", "the", "practice", "theory", "general", "current", "local", "construction",
  "building", "project", "work", "site", "market", "region",
]);

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

async function getFirebaseAdminDb() {
  const { getFirebaseAdminFirestore } = await import("../../lib/firebaseAdmin.js");
  return getFirebaseAdminFirestore();
}

export function queryHasResearchLocation(query) {
  if (KNOWN_LOCATIONS.test(query)) return true;
  const phrase = query.match(/\b(?:in|at|near|across|throughout)\s+(?:the\s+)?([A-Z][A-Za-z'-]*(?:\s+[A-Z][A-Za-z'-]*){0,3})\b/);
  if (!phrase) return false;
  const words = phrase[1].toLowerCase().split(/\s+/);
  return words.some((word) => !NON_LOCATION_TERMS.has(word));
}

export function createResearchPostHandler({
  verifyToken = verifyFirebaseIdToken,
  search = searchResearchProvider,
  getApiKey = () => process.env.TAVILY_API_KEY,
  getDb = getFirebaseAdminDb,
  reserveUsage = reserveAiUsage,
  checkAccountAccess = isAccountAccessAllowed,
  timeoutMs = ROUTE_TIMEOUT_MS,
} = {}) {
  return async function POST(request) {
    try {
      return await runWithRouteDeadline(async (signal) => {
        try {
          const authorization = request.headers.get("authorization") || "";
          const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
          const identity = token ? await verifyToken(token, { signal }) : null;
          if (!identity?.uid) {
            return json({ ok: false, code: "unauthorized", message: "Sign in again to use external research." }, 401);
          }
          let body;
          try {
            const rawBody = await readBoundedRequestBody(request, MAX_RESEARCH_REQUEST_BYTES, signal);
            if (rawBody === null) {
              return json({ ok: false, code: "request-too-large", message: "The research request is too large." }, 413);
            }
            body = JSON.parse(rawBody);
          } catch (error) {
            if (error?.name === "AbortError") throw error;
            return json({ ok: false, code: "invalid-request", message: "A valid research query is required." }, 400);
          }
          const query = typeof body?.query === "string" ? body.query.trim() : "";
          const location = typeof body?.location === "string" ? body.location.trim() : "";
          if (!query || query.length > 500 || location.length > 120) {
            return json({ ok: false, code: "invalid-request", message: "The research query must be 1–500 characters and location no longer than 120 characters." }, 400);
          }
          const apiKey = getApiKey();
          if (!apiKey) {
            return json({ ok: false, code: "research-not-configured", message: "External research is not configured on this deployment. No web results were retrieved." }, 503);
          }
          const asksPrice = /\b(?:price|prices|cost|costs|rate|rates)\b/i.test(query);
          if (asksPrice && !location && !queryHasResearchLocation(query)) {
            return json({ ok: true, clarificationRequired: true, message: "Which town, province or country should I use for this price research? No search was run." });
          }

          let db;
          let usage;
          try {
            db = await getDb();
            if (signal.aborted) throw Object.assign(new Error("route-timeout"), { name: "AbortError" });
            if (!await checkAccountAccess(db, identity.uid, identity.authTime)) {
              return json({ ok: false, code: "account-disabled", message: "This account is currently disabled. Contact platform support for assistance." }, 403);
            }
            usage = await reserveUsage({ db, uid: identity.uid, provider: "tavily" });
          } catch {
            if (signal.aborted) throw Object.assign(new Error("route-timeout"), { name: "AbortError" });
            return json({ ok: false, code: "usage-control-unavailable", message: "External research is temporarily unavailable because request limits could not be checked safely." }, 503);
          }
          if (!usage?.allowed) {
            return json({
              ok: false,
              code: "rate-limit-exceeded",
              message: "External research request limit reached. Please wait before trying again.",
              retryAfterSeconds: usage.retryAfterSeconds,
            }, 429);
          }

          const searchQuery = location && !query.toLowerCase().includes(location.toLowerCase())
            ? `${query} ${location}`
            : query;
          const sources = await search(searchQuery, { apiKey, signal });
          if (!Array.isArray(sources) || !sources.length) {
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
              ? "External research timed out. No findings were produced; please try again."
              : busy
                ? "The research provider is temporarily busy. No findings were produced; please try again."
                : "External research is temporarily unavailable. No findings were produced.",
          }, timedOut ? 504 : busy ? 503 : 502);
        }
      }, timeoutMs);
    } catch (error) {
      if (error?.name === "AbortError") {
        return json({ ok: false, code: "research-timeout", message: "External research exceeded its time limit. No findings were produced; please try again." }, 504);
      }
      return json({ ok: false, code: "research-unavailable", message: "External research is temporarily unavailable. No findings were produced." }, 502);
    }
  };
}

export const POST = createResearchPostHandler();
