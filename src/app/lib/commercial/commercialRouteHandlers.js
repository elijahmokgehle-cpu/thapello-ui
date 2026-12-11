import { readBoundedRequestBody } from "../http/readBoundedRequestBody.js";
import { isAccountAccessAllowed } from "../admin/accountAccess.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

const SAFE_ERROR_TYPES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "FirebaseAppError",
  "FirebaseAdminInitializationError",
  "FirebaseError",
]);

const SAFE_ERROR_CODES = new Set([
  "app/duplicate-app",
  "app/invalid-app-argument",
  "app/invalid-credential",
  "app/no-app",
  "auth/invalid-credential",
  "firebase-admin/app-initialization-failed",
  "firebase-admin/app-module-load-failed",
  "firebase-admin/auth-instance-failed",
  "firebase-admin/auth-initialization-failed",
  "firebase-admin/auth-module-load-failed",
  "firebase-admin/firestore-instance-failed",
  "firebase-admin/firestore-module-load-failed",
  "firebase-admin/module-load-failed",
  "ERR_INVALID_ARG_TYPE",
  "ERR_INVALID_ARG_VALUE",
  "ERR_MODULE_NOT_FOUND",
  "ERR_OSSL_ASN1_HEADER_TOO_LONG",
  "ERR_OSSL_EVP_UNSUPPORTED",
  "ERR_OSSL_PEM_NO_START_LINE",
  "ERR_OSSL_UNSUPPORTED",
  "ERR_PACKAGE_PATH_NOT_EXPORTED",
  "ERR_REQUIRE_ESM",
  "MODULE_NOT_FOUND",
]);

function getSafeErrorCode(error) {
  const rawCode = typeof error?.code === "string" ? error.code : "";
  return SAFE_ERROR_CODES.has(rawCode) ? rawCode : "unknown";
}

function getFirebaseAdminErrorSummary(error) {
  const type = SAFE_ERROR_TYPES.has(error?.name) ? error.name : "Error";
  const code = getSafeErrorCode(error);
  const rawMessage = typeof error?.message === "string" ? error.message : "";
  let message = "Firebase Admin initialization failed.";

  if (code === "firebase-admin/module-load-failed") {
    message = "Firebase Admin module loading failed.";
  } else if (code === "firebase-admin/auth-initialization-failed") {
    message = "Firebase Admin auth instance initialization failed.";
  } else if (code === "firebase-admin/app-module-load-failed") {
    message = "Firebase Admin app SDK module loading failed.";
  } else if (code === "firebase-admin/app-initialization-failed") {
    message = "Firebase Admin app initialization failed.";
  } else if (code === "firebase-admin/auth-module-load-failed") {
    message = "Firebase Admin Auth SDK module loading failed.";
  } else if (code === "firebase-admin/auth-instance-failed") {
    message = "Firebase Admin Auth instance creation failed.";
  } else if (code === "firebase-admin/firestore-module-load-failed") {
    message = "Firebase Admin Firestore SDK module loading failed.";
  } else if (code === "firebase-admin/firestore-instance-failed") {
    message = "Firebase Admin Firestore instance creation failed.";
  } else if (/Firebase Admin is not configured/i.test(rawMessage)) {
    message = "Required Firebase Admin configuration is missing.";
  } else if (/Firebase Admin and client Firebase project IDs must match/i.test(rawMessage)) {
    message = "Firebase Admin and client project IDs do not match.";
  } else if (
    /private key|PEM|decoder|asn\.1/i.test(rawMessage) ||
    code.startsWith("ERR_OSSL_")
  ) {
    message = "Firebase Admin private key parsing failed.";
  } else if (
    /cannot find (?:module|package)|module_not_found/i.test(rawMessage) ||
    code === "ERR_MODULE_NOT_FOUND" ||
    code === "MODULE_NOT_FOUND"
  ) {
    message = "Firebase Admin module loading failed.";
  } else if (/server-only|client component/i.test(rawMessage)) {
    message = "Firebase Admin server module was loaded in an invalid runtime context.";
  } else if (/credential|service account|client email/i.test(rawMessage) || code === "app/invalid-credential") {
    message = "Firebase Admin rejected the configured credential.";
  } else if (/duplicate app|already exists/i.test(rawMessage) || code === "app/duplicate-app") {
    message = "Firebase Admin app initialization conflicted with an existing app.";
  } else if (/default firebase app|firebase app does not exist/i.test(rawMessage) || code === "app/no-app") {
    message = "Firebase Admin app was not initialized.";
  }

  return { type, code, message };
}

function getFirebaseAdminInitializationDiagnostic(error, depth = 0) {
  const diagnostic = getFirebaseAdminErrorSummary(error);
  if (depth < 2 && error?.cause && error.cause !== error) {
    diagnostic.cause = getFirebaseAdminInitializationDiagnostic(error.cause, depth + 1);
  }
  return diagnostic;
}

function logFirebaseAdminInitializationFailure(error) {
  console.error(
    "Commercial Firebase Admin initialization failed",
    getFirebaseAdminInitializationDiagnostic(error),
  );
}

class FirebaseAdminInitializationError extends Error {
  constructor(code, cause) {
    super("Firebase Admin initialization failed.", { cause });
    this.name = "FirebaseAdminInitializationError";
    this.code = code;
  }
}

async function defaultGetAuth() {
  let firebaseAdmin;
  try {
    firebaseAdmin = await import("../firebaseAdmin.js");
  } catch (error) {
    throw new FirebaseAdminInitializationError("firebase-admin/module-load-failed", error);
  }
  try {
    return await firebaseAdmin.getFirebaseAdminAuth();
  } catch (error) {
    throw new FirebaseAdminInitializationError("firebase-admin/auth-initialization-failed", error);
  }
}

async function defaultGetDb() {
  const { getFirebaseAdminFirestore } = await import("../firebaseAdmin.js");
  return await getFirebaseAdminFirestore();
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
    console.error("Commercial account access check failed", getSafeErrorCode(error));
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
    } catch (error) {
      logFirebaseAdminInitializationFailure(error);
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
      if (status >= 500) console.error("Commercial server operation failed", getSafeErrorCode(error));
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
    catch (error) {
      logFirebaseAdminInitializationFailure(error);
      return json({ ok: false, code: "server-not-configured", message: configurationMessage }, 503);
    }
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
      console.error("Commercial balance read failed", getSafeErrorCode(error));
      return json({ ok: false, code, message: failureMessage }, 503);
    }
  };
}
