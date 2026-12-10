import { readBoundedRequestBody } from "../http/readBoundedRequestBody.js";
import { isAccountAccessAllowed } from "../admin/accountAccess.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

async function defaultGetAuth() {
  const { getFirebaseAdminAuth } = await import("../firebaseAdmin.js");
  return getFirebaseAdminAuth();
}

async function defaultGetDb() {
  const { getFirebaseAdminFirestore } = await import("../firebaseAdmin.js");
  return getFirebaseAdminFirestore();
}

async function parseBody(request, maximumBytes) {
  let value;
  try {
    const raw = await readBoundedRequestBody(request, maximumBytes);
    if (raw === null) return { error: json({ ok: false, code: "request-too-large", message: "The request is too large." }, 413) };
    if (!raw) return { error: json({ ok: false, code: "invalid-request", message: "A valid request body is required." }, 400) };
    value = JSON.parse(raw);
  } catch {
    return { error: json({ ok: false, code: "invalid-request", message: "A valid JSON request body is required." }, 400) };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: json({ ok: false, code: "invalid-request", message: "A valid request body is required." }, 400) };
  }
  return { value };
}

async function getAccountScopedDb(getDb, checkAccountAccess, identity) {
  try {
    const db = await getDb();
    if (!await checkAccountAccess(db, identity.uid, identity.auth_time)) {
      return {
        response: json({
          ok: false,
          code: "account-disabled",
          message: "This account is currently disabled. Contact platform support for assistance.",
        }, 403),
      };
    }
    return { db };
  } catch (error) {
    const code = typeof error?.code === "string" ? error.code : "account-access-check-failed";
    console.error("Commercial account access check failed", code);
    return {
      response: json({
        ok: false,
        code: "account-access-unavailable",
        message: "This commercial operation is temporarily unavailable because account access could not be verified safely.",
      }, 503),
    };
  }
}

export function createCommercialPostHandler({
  getAuth = defaultGetAuth,
  getDb = defaultGetDb,
  operation,
  mode,
  maxBodyBytes = 20000,
  checkAccountAccess = isAccountAccessAllowed,
}) {
  return async function POST(request) {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401);

    let auth;
    try {
      auth = await getAuth();
    } catch {
      return json({ ok: false, code: "server-not-configured", message: "This commercial operation is not configured yet. Contact support." }, 503);
    }
    let identity;
    try { identity = await auth.verifyIdToken(token, true); }
    catch { return json({ ok: false, code: "unauthorized", message: "Your sign-in has expired. Sign in again." }, 401); }
    if (!identity?.uid) return json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401);

    const parsed = await parseBody(request, maxBodyBytes);
    if (parsed.error) return parsed.error;
    const account = await getAccountScopedDb(getDb, checkAccountAccess, identity);
    if (account.response) return account.response;
    const idempotencyKey = mode === "payment" ? request.headers.get("idempotency-key") : undefined;
    try {
      const result = await operation({
        db: account.db,
        uid: identity.uid,
        input: parsed.value,
        idempotencyKey,
      });
      return json({ ok: true, ...result }, result?.replayed ? 200 : 201);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const code = typeof error?.code === "string" ? error.code : "commercial-operation-failed";
      const message = status < 500 && typeof error?.message === "string"
        ? error.message
        : "The commercial record could not be created. Try again or contact support.";
      if (status >= 500) console.error("Commercial server operation failed", code);
      return json({ ok: false, code, message }, status);
    }
  };
}

export function createCommercialGetHandler({
  getAuth = defaultGetAuth,
  getDb = defaultGetDb,
  operation,
  responseKey = "balances",
  configurationMessage = "Commercial balances are not available yet.",
  failureMessage = "Accurate invoice balances are temporarily unavailable.",
  checkAccountAccess = isAccountAccessAllowed,
}) {
  return async function GET(request) {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401);
    let auth;
    try { auth = await getAuth(); }
    catch { return json({ ok: false, code: "server-not-configured", message: configurationMessage }, 503); }
    let identity;
    try { identity = await auth.verifyIdToken(token, true); }
    catch { return json({ ok: false, code: "unauthorized", message: "Your sign-in has expired. Sign in again." }, 401); }
    if (!identity?.uid) return json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401);
    const account = await getAccountScopedDb(getDb, checkAccountAccess, identity);
    if (account.response) return account.response;
    try {
      const result = await operation({ db: account.db, uid: identity.uid, request });
      return json({ ok: true, [responseKey]: result });
    } catch (error) {
      const code = typeof error?.code === "string" ? error.code : "commercial-balances-unavailable";
      console.error("Commercial balance read failed", code);
      return json({ ok: false, code, message: failureMessage }, 503);
    }
  };
}
