import { verifyFirebaseIdToken } from "../../lib/research/firebaseIdToken.js";
import { generateGeminiResponse } from "../../lib/intelligence/geminiResponseService.js";
import { reserveAiUsage } from "../../lib/intelligence/aiUsageLimiter.js";
import { isAccountAccessAllowed } from "../../lib/admin/accountAccess.js";
import { loadPersistedConversationContext } from "../../lib/intelligence/persistedConversationContext.js";
import { loadOwnedProjectContext, loadProjectCommercialContext } from "../../lib/intelligence/projectCommercialContext.js";
import { processQsTask } from "../../lib/intelligence/qsTaskEngine.js";
import { readBoundedRequestBody } from "../../lib/http/readBoundedRequestBody.js";
import { runWithRouteDeadline } from "../../lib/http/routeDeadline.js";

export const runtime = "nodejs";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

const PROJECT_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const MAX_BODY_BYTES = 30_000;
const ROUTE_TIMEOUT_MS = 12000;

async function getFirebaseAdminDb() {
  const { getFirebaseAdminFirestore } = await import("../../lib/firebaseAdmin.js");
  return getFirebaseAdminFirestore();
}

function hasCommercialTopic(text) {
  return /\b(?:financial(?:ly)?|commercial position|cost report(?:ing)?|actual progress|payment certificates?|retention|variations?|quotations?|invoices?|payments?|payment|paid|unpaid|received|expenditure|spent|certified|claimed|outstanding|contract value|project costs?|cash position|forecast|commitments?|work.{0,20}(?:completed|done)|(?:completed|done).{0,20}work)\b/i.test(text);
}

function isSpecificCommercialRequest(text) {
  const request = typeof text === "string" ? text.trim() : "";
  if (!request || /^(?:what is|what are|define)\b/i.test(request) &&
      !/\b(?:my|this project|this saved|recorded|actual|certified|approved|proposed|current|outstanding|amount|value|balance|paid|withheld)\b/i.test(request)) return false;
  return hasCommercialTopic(request) &&
    /\b(?:my|this project|this saved|project|saved|recorded|actual|certified|approved|proposed|current|how much|how many|how is|what has|what was|which|list|show|review|summari[sz]e|explain|prepare|outstanding|remaining|paid|unpaid|withheld|are there|is there|do (?:we|you|i) have|does (?:the|this) project|has (?:the|this) project)\b/i.test(request);
}

function isCommercialFollowUp(text) {
  return /\b(?:that|those|these|it|they|there|since then|compared|comparison|difference|what about|how about|what changed|why is that|how does that|can you explain that)\b/i.test(text) ||
    (text.length <= 180 && hasCommercialTopic(text) && /^(?:and|also|what about|how about)\b/i.test(text.trim()));
}

export function requestNeedsCommercialContext(text = "", conversationHistory = []) {
  const request = typeof text === "string" ? text.trim() : "";
  if (!request) return false;
  if (isSpecificCommercialRequest(request)) return true;
  if (!Array.isArray(conversationHistory)) return false;
  const hasRecentProjectQuestion = conversationHistory.slice(-6).some((turn) =>
    turn?.role === "user" && isSpecificCommercialRequest(turn.content)
  );
  return hasRecentProjectQuestion && (isCommercialFollowUp(request) ||
    (request.length <= 180 && hasCommercialTopic(request)));
}

function responseProvenance({ localResult, ownedProjectContext, commercialContext, serverCalculationEvidence }) {
  const sources = [];
  if (serverCalculationEvidence.length) {
    sources.push({
      id: "server-calculation",
      label: "Thapello recomputed the deterministic calculation from user-supplied inputs; the inputs and source prices are not independently verified.",
    });
  }
  if (localResult?.taskResult) {
    sources.push({
      id: "deterministic-result",
      label: "Deterministic QS result based on supplied inputs; not independently verified by the server.",
    });
  }
  if (ownedProjectContext) {
    sources.push({
      id: "saved-project-records",
      label: "Saved project records for an authenticated project; user-entered information is not independently audited.",
    });
  }
  if (commercialContext) {
    sources.push({
      id: "commercial-calculation",
      label: "Deterministic Cost Reporting calculations from authorized saved records; unavailable or incomplete totals are not estimated.",
    });
  }
  const knowledgeEntries = localResult?.internalKnowledge?.entries || localResult?.knowledgeRetrieval?.entries;
  if (Array.isArray(knowledgeEntries) && knowledgeEntries.length) {
    sources.push({
      id: "internal-editorial-knowledge",
      label: "Internal QS editorial guidance; not independently verified professional advice.",
    });
  }
  if (Array.isArray(localResult?.externalResearch?.sources) && localResult.externalResearch.sources.length) {
    sources.push({
      id: "external-research",
      label: "Browser-supplied external research; links are shown for review and sources are not independently verified.",
    });
  }
  if (!sources.length) {
    sources.push({ id: "general-ai-explanation", label: "General AI explanation; verify project-specific facts before relying on them." });
  }
  return sources;
}

function recomputeRateTask(body) {
  const inputs = body.deterministicInputs;
  if (!inputs) return null;
  if (!inputs || typeof inputs !== "object" || Array.isArray(inputs) ||
      inputs.taskId !== "rate-analysis" ||
      !inputs.rateRequest || typeof inputs.rateRequest !== "object" || Array.isArray(inputs.rateRequest) ||
      !inputs.rateBuildUp || typeof inputs.rateBuildUp !== "object" || Array.isArray(inputs.rateBuildUp)) {
    const error = new Error("invalid-deterministic-input");
    error.status = 400;
    error.code = "invalid-deterministic-input";
    throw error;
  }
  return processQsTask({
    taskId: "rate-analysis",
    request: body.request,
    rateRequest: inputs.rateRequest,
    rateBuildUp: inputs.rateBuildUp,
  });
}

function rateCalculationEvidence(taskResult) {
  const buildUp = taskResult?.results?.rateAnalysis?.rateBuildUp;
  const calculation = buildUp?.calculation;
  if (!buildUp || !calculation || buildUp.status === "invalid") return [];
  const evidence = [];
  const currency = typeof calculation.currency === "string" ? calculation.currency.slice(0, 8) : "";
  const sourceStatus = "server-recalculated from user-supplied inputs; source prices and applicability are not independently verified";
  const add = (id, label, value, { money = false } = {}) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    const exact = Number(value.toPrecision(12));
    const rounded = Number(value.toFixed(2));
    evidence.push({
      id: `server-calculation:${id}`,
      label,
      value: `${money && currency ? `${currency} ` : ""}${exact}${rounded === exact ? "" : `; rounded ${rounded}`}`,
      verificationStatus: sourceStatus,
    });
  };
  add("rate", buildUp.status === "calculated" ? "calculated rate" : "provisional rate", calculation.rate ?? calculation.provisionalRate, { money: true });
  add("known-cost-subtotal", "known cost subtotal", calculation.knownCostSubtotal, { money: true });
  add("base-rate", "base rate", calculation.baseRate ?? calculation.provisionalBaseRate, { money: true });
  add("output-quantity", "output quantity", calculation.outputQuantity);
  add("margin-percent", "gross margin percentage", calculation.marginPercent);
  add("margin-amount", "gross margin amount", calculation.marginAmount, { money: true });
  for (const [index, component] of (Array.isArray(calculation.components) ? calculation.components : []).entries()) {
    const prefix = `component-${index + 1}`;
    add(`${prefix}-quantity`, `${component.category || "component"} quantity`, component.quantity);
    add(`${prefix}-rate`, `${component.category || "component"} rate`, component.rate, { money: true });
    add(`${prefix}-amount`, `${component.category || "component"} extended amount`, component.extendedAmount, { money: true });
  }
  return evidence;
}

export function createIntelligencePostHandler({
  verifyToken = verifyFirebaseIdToken,
  generate = generateGeminiResponse,
  getApiKey = () => process.env.GEMINI_API_KEY,
  getModel = () => process.env.GEMINI_MODEL,
  getDb = getFirebaseAdminDb,
  reserveUsage = reserveAiUsage,
  checkAccountAccess = isAccountAccessAllowed,
  getConversationContext = loadPersistedConversationContext,
  getProjectContext = loadOwnedProjectContext,
  getCommercialContext = loadProjectCommercialContext,
  timeoutMs = ROUTE_TIMEOUT_MS,
} = {}) {
  return async function POST(request) {
    try {
      return await runWithRouteDeadline(async (signal) => {
        try {
          const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
          const identity = token ? await verifyToken(token, { signal }) : null;
          if (!identity?.uid) {
            return json({ ok: false, code: "unauthorized", message: "Sign in again to continue." }, 401);
          }
          let body;
          try {
            const rawBody = await readBoundedRequestBody(request, MAX_BODY_BYTES, signal);
            if (rawBody === null) {
              return json({ ok: false, code: "request-too-large", message: "The conversation request is too large." }, 413);
            }
            if (!rawBody) throw new Error("empty-request");
            body = JSON.parse(rawBody);
          } catch (error) {
            if (error?.name === "AbortError") throw error;
            return json({ ok: false, code: "invalid-request", message: "A valid conversation request is required." }, 400);
          }
          if (!body || typeof body !== "object" || Array.isArray(body) ||
              typeof body.request !== "string" || body.request.trim().length === 0 ||
              body.request.length > 2000 ||
              !body.localResult || typeof body.localResult !== "object" || Array.isArray(body.localResult) ||
              (body.projectId !== undefined && (typeof body.projectId !== "string" || !PROJECT_ID_PATTERN.test(body.projectId))) ||
              (body.conversationId !== undefined && (typeof body.conversationId !== "string" || !PROJECT_ID_PATTERN.test(body.conversationId))) ||
              (body.turnId !== undefined && (typeof body.turnId !== "string" || body.turnId.length > 128)) ||
              (body.deterministicInputs !== undefined && (!body.deterministicInputs ||
                typeof body.deterministicInputs !== "object" || Array.isArray(body.deterministicInputs)))) {
            return json({ ok: false, code: "invalid-request", message: "A request and its application-generated QS result are required." }, 400);
          }

          const apiKey = getApiKey();
          if (!apiKey) {
            return json({ ok: false, code: "model-not-configured", message: "Model-assisted responses are not configured; the local QS response remains available." }, 503);
          }

          let db;
          let usage;
          try {
            db = await getDb();
            if (signal.aborted) throw Object.assign(new Error("route-timeout"), { name: "AbortError" });
            if (!await checkAccountAccess(db, identity.uid, identity.authTime)) {
              return json({ ok: false, code: "account-disabled", message: "This account is currently disabled. Contact platform support for assistance." }, 403);
            }
            usage = await reserveUsage({ db, uid: identity.uid, provider: "gemini" });
          } catch {
            if (signal.aborted) throw Object.assign(new Error("route-timeout"), { name: "AbortError" });
            return json({ ok: false, code: "usage-control-unavailable", message: "Thapello AI is temporarily unavailable because request limits could not be checked safely." }, 503);
          }
          if (!usage?.allowed) {
            return json({
              ok: false,
              code: "rate-limit-exceeded",
              message: "Thapello AI request limit reached. Please wait before trying again.",
              retryAfterSeconds: usage.retryAfterSeconds,
            }, 429);
          }

          let ownedProjectContext = null;
          if (body.projectId) {
            ownedProjectContext = await getProjectContext({ db, uid: identity.uid, projectId: body.projectId });
          }
          let conversationContext = { history: [], projectFacts: [], associatedProjectId: null };
          if (body.conversationId) {
            conversationContext = await getConversationContext({
              db, uid: identity.uid, conversationId: body.conversationId,
              projectId: body.projectId || null, turnId: body.turnId || null,
            });
          }

          let commercialContext = null;
          if (body.projectId && requestNeedsCommercialContext(body.request, conversationContext.history)) {
            commercialContext = await getCommercialContext({ db, uid: identity.uid, projectId: body.projectId });
            ownedProjectContext = commercialContext.projectWorkflowContext || ownedProjectContext;
          }
          if (signal.aborted) throw Object.assign(new Error("route-timeout"), { name: "AbortError" });
          const recomputedRateTask = recomputeRateTask(body);
          const serverCalculationEvidence = rateCalculationEvidence(recomputedRateTask);
          let localResult = ownedProjectContext
            ? { ...body.localResult, projectWorkflow: ownedProjectContext }
            : body.localResult;
          if (recomputedRateTask) {
            localResult = { ...localResult, taskResult: recomputedRateTask };
          }
          const assistantResponse = await generate({
            request: body.request,
            localResult,
            conversationHistory: conversationContext.history,
            projectFacts: conversationContext.projectFacts,
            commercialContext,
            serverCalculationEvidence,
            projectContextProvenance: ownedProjectContext
              ? "authenticated saved project records; user-entered information is not independently audited"
              : "browser-supplied project context; unverified",
            apiKey,
            model: getModel() || undefined,
            signal,
          });
          return json({
            ok: true,
            assistantResponse,
            provenance: responseProvenance({ localResult, ownedProjectContext, commercialContext, serverCalculationEvidence }),
          });
        } catch (error) {
          if (["invalid-project", "project-not-found", "invalid-conversation", "conversation-not-found", "certificate-history-ambiguous", "invalid-deterministic-input"].includes(error?.code)) {
            return json({ ok: false, code: error.code, message: error.message }, error.status);
          }
          if (error?.message === "ai-usage-control-unavailable") {
            return json({ ok: false, code: "usage-control-unavailable", message: "Thapello AI is temporarily unavailable because request limits could not be checked safely." }, 503);
          }
          const timedOut = error?.name === "AbortError";
          const busy = error?.status === 429;
          return json({
            ok: false,
            code: timedOut ? "model-timeout" : busy ? "model-provider-busy" : "model-unavailable",
            message: timedOut
              ? "The model response timed out. The existing local QS response is still available; you can retry."
              : busy
                ? "The model provider is temporarily busy. The existing local QS response is still available; you can retry."
                : "A model-assisted response could not be produced. The existing local QS response is still available.",
          }, timedOut ? 504 : busy ? 503 : 502);
        }
      }, timeoutMs);
    } catch (error) {
      if (error?.name === "AbortError") {
        return json({
          ok: false,
          code: "model-timeout",
          message: "The AI request exceeded its time limit. The existing local QS response remains available; you can retry.",
        }, 504);
      }
      return json({ ok: false, code: "model-unavailable", message: "A model-assisted response could not be produced. The existing local QS response is still available." }, 502);
    }
  };
}

export const POST = createIntelligencePostHandler();
