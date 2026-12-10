import { FieldValue } from "firebase-admin/firestore";
import { readBoundedRequestBody } from "../http/readBoundedRequestBody.js";
import { normalizePlatformRole, PLATFORM_ROLES } from "./platformRoles.js";
import {
  getAdminAuditHistory,
  getAdminCustomerData,
  listPlatformAccounts,
  readPlatformSettings,
  updatePlatformAccountStatus,
  updatePlatformSettings,
} from "./adminOperations.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" },
});

function routeError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function defaultGetAuth() {
  const { getFirebaseAdminAuth } = await import("../firebaseAdmin.js");
  return getFirebaseAdminAuth();
}

async function defaultGetDb() {
  const { getFirebaseAdminFirestore } = await import("../firebaseAdmin.js");
  return getFirebaseAdminFirestore();
}

async function authorize(request, getAuth) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return { response: json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401) };

  let auth;
  try {
    auth = await getAuth();
  } catch {
    return { response: json({ ok: false, code: "server-not-configured", message: "Administrative services are not configured." }, 503) };
  }

  let identity;
  try {
    identity = await auth.verifyIdToken(token, true);
  } catch {
    return { response: json({ ok: false, code: "unauthorized", message: "Your sign-in has expired. Sign in again." }, 401) };
  }
  if (!identity?.uid) {
    return { response: json({ ok: false, code: "unauthorized", message: "Sign in to continue." }, 401) };
  }
  return {
    auth,
    actor: {
      uid: identity.uid,
      role: normalizePlatformRole(identity.platformRole),
    },
  };
}

function createHandler({
  getAuth = defaultGetAuth,
  getDb = defaultGetDb,
  serverTimestamp = () => FieldValue.serverTimestamp(),
  allowedRoles,
  action,
}) {
  return async function handle(request) {
    const authorization = await authorize(request, getAuth);
    if (authorization.response) return authorization.response;
    if (!allowedRoles.includes(authorization.actor.role)) {
      return json({ ok: false, code: "forbidden", message: "You do not have permission to perform this administrative action." }, 403);
    }

    let db;
    try {
      db = await getDb();
    } catch {
      return json({ ok: false, code: "server-not-configured", message: "Administrative services are not configured." }, 503);
    }

    try {
      const result = await action({
        request,
        auth: authorization.auth,
        actor: authorization.actor,
        db,
        serverTimestamp,
      });
      return json({ ok: true, ...result });
    } catch (error) {
      const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500
        ? error.status
        : 503;
      const reportableServiceError = error?.code === "audit-finalization-failed";
      const code = (status < 500 || reportableServiceError) && typeof error?.code === "string"
        ? error.code
        : "admin-service-unavailable";
      const message = (status < 500 || reportableServiceError) && typeof error?.message === "string"
        ? error.message
        : "The administrative request could not be completed. Try again or contact support.";
      if (status >= 500) console.error("Administrative request failed", code);
      return json({ ok: false, code, message }, status);
    }
  };
}

async function parseBody(request, maximumBytes = 8192) {
  let raw;
  try {
    raw = await readBoundedRequestBody(request, maximumBytes);
    if (raw === null) throw routeError(413, "request-too-large", "The administrative request is too large.");
    if (!raw) throw routeError(400, "invalid-request", "A valid JSON request body is required.");
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw routeError(400, "invalid-request", "A valid JSON request body is required.");
    }
    return body;
  } catch (error) {
    if (error?.status) throw error;
    throw routeError(400, "invalid-request", "A valid JSON request body is required.");
  }
}

const ADMIN_ROLES = [PLATFORM_ROLES.ADMIN, PLATFORM_ROLES.SUPER_ADMIN];
const SUPER_ADMIN_ONLY = [PLATFORM_ROLES.SUPER_ADMIN];

export function createAdminAccountsGetHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: ADMIN_ROLES,
    action: ({ request, auth, actor, db, serverTimestamp }) => {
      const pageToken = new URL(request.url).searchParams.get("pageToken") || "";
      return listPlatformAccounts({ auth, db, actor, pageToken, serverTimestamp });
    },
  });
}

export function createAdminAccountsPatchHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: ADMIN_ROLES,
    action: async ({ request, auth, actor, db, serverTimestamp }) => {
      const body = await parseBody(request);
      return updatePlatformAccountStatus({ auth, db, actor, body, serverTimestamp });
    },
  });
}

export function createAdminSettingsGetHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: ADMIN_ROLES,
    action: ({ actor, db, serverTimestamp }) => readPlatformSettings({ db, actor, serverTimestamp }),
  });
}

export function createAdminSettingsPatchHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: ADMIN_ROLES,
    action: async ({ request, actor, db, serverTimestamp }) => {
      const body = await parseBody(request);
      return updatePlatformSettings({ db, actor, body, serverTimestamp });
    },
  });
}

export function createAdminAuditGetHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: ADMIN_ROLES,
    action: ({ actor, db, serverTimestamp }) => getAdminAuditHistory({ db, actor, serverTimestamp }),
  });
}

export function createAdminCustomerDataGetHandler(dependencies = {}) {
  return createHandler({
    ...dependencies,
    allowedRoles: SUPER_ADMIN_ONLY,
    action: ({ request, auth, actor, db, serverTimestamp }) => {
      const url = new URL(request.url);
      return getAdminCustomerData({
        auth,
        db,
        actor,
        customerId: url.searchParams.get("customerId") || "",
        projectId: url.searchParams.get("projectId") || "",
        reason: request.headers.get("x-admin-reason") || "",
        serverTimestamp,
      });
    },
  });
}
