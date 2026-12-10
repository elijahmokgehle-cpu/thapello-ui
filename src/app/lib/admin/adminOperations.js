import { normalizePlatformRole, PLATFORM_ROLES } from "./platformRoles.js";
import { withSuperAdminMutationLock } from "./superAdminGuard.js";

const MAX_REASON_LENGTH = 500;
const ACCOUNT_PAGE_SIZE = 100;
const PROJECT_RECORD_LIMIT = 500;
const CUSTOMER_UID_PATTERN = /^[^/]{1,128}$/;

function adminError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function requiredReason(value) {
  if (typeof value !== "string" || value.trim().length < 10 || value.trim().length > MAX_REASON_LENGTH) {
    throw adminError("Provide a reason of 10 to 500 characters.", 400, "invalid-reason");
  }
  return value.trim();
}

function requiredUid(value, label) {
  if (typeof value !== "string" || !CUSTOMER_UID_PATTERN.test(value)) {
    throw adminError(`A valid ${label} is required.`, 400, "invalid-request");
  }
  return value;
}

function accountRole(user) {
  return normalizePlatformRole(user.customClaims?.platformRole);
}

function toJsonValue(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJsonValue(item)]));
  }
  return value;
}

function accountSummary(user) {
  return {
    uid: user.uid,
    email: user.email || "",
    displayName: user.displayName || "",
    disabled: Boolean(user.disabled),
    createdAt: user.metadata?.creationTime || "",
    lastSignInAt: user.metadata?.lastSignInTime || "",
    platformRole: accountRole(user),
  };
}

async function allUsers(auth) {
  const users = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

function newAuditReference(db) {
  return db.collection("adminAuditLogs").doc();
}

async function updateAuditWithRetry(reference, values) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await reference.update(values);
      return null;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
  return lastError;
}

async function recordAuditFinalizationFailure({
  db,
  reference,
  actor,
  action,
  customerId,
  projectId,
  reason,
  visibility,
  details,
  intendedOutcome,
  error,
  serverTimestamp,
}) {
  const errorCode = typeof error?.code === "string" ? error.code.slice(0, 128) : "audit-write-failed";
  const completedAt = serverTimestamp();
  const marked = await updateAuditWithRetry(reference, {
    outcome: "AUDIT_FINALIZATION_FAILED",
    intendedOutcome,
    finalizationErrorCode: errorCode,
    completedAt,
  });
  if (!marked) return true;

  try {
    const recoveryReference = newAuditReference(db);
    await recoveryReference.set({
      actorUid: actor.uid,
      actorRole: actor.role,
      customerId,
      projectId,
      action: "admin.audit-finalization-failed",
      reason,
      visibility,
      outcome: "AUDIT_FINALIZATION_FAILED",
      intendedOutcome,
      relatedAuditId: reference.id,
      details: { ...details, affectedAction: action, finalizationErrorCode: errorCode },
      createdAt: completedAt,
      completedAt,
    });
    return true;
  } catch (recoveryError) {
    console.error("Administrative audit recovery could not be recorded", recoveryError?.code || "audit-write-failed");
    return false;
  }
}

async function runAuditedAction({ db, actor, action, customerId = null, projectId = null, reason = "", visibility, serverTimestamp, details = {} }, operation) {
  const reference = newAuditReference(db);
  const auditContext = {
    actorUid: actor.uid,
    actorRole: actor.role,
    customerId,
    projectId,
    action,
    reason,
    visibility,
    outcome: "PENDING",
    details,
    createdAt: serverTimestamp(),
    completedAt: null,
  };
  await reference.set(auditContext);

  let result;
  try {
    result = await operation();
  } catch (error) {
    const auditError = await updateAuditWithRetry(reference, {
      outcome: "FAILED",
      completedAt: serverTimestamp(),
    });
    if (auditError) {
      const recorded = await recordAuditFinalizationFailure({
        db, reference, actor, action, customerId, projectId, reason, visibility, details,
        intendedOutcome: "FAILED", error: auditError, serverTimestamp,
      });
      if (!recorded) {
        console.error("Administrative failure audit could not be finalized", auditError?.code || "audit-write-failed");
      }
    }
    throw error;
  }

  const { auditDetails = {}, ...response } = result || {};
  const completedDetails = { ...details, ...auditDetails };
  const auditError = await updateAuditWithRetry(reference, {
    outcome: "SUCCEEDED",
    details: completedDetails,
    completedAt: serverTimestamp(),
  });
  if (auditError) {
    const recorded = await recordAuditFinalizationFailure({
      db, reference, actor, action, customerId, projectId, reason, visibility,
      details: completedDetails, intendedOutcome: "SUCCEEDED", error: auditError, serverTimestamp,
    });
    if (!recorded) {
      console.error("Administrative success audit could not be finalized", auditError?.code || "audit-write-failed");
    }
    throw adminError(
      "The administrative action completed, but its audit finalization could not be confirmed. Check the audit history and current state before retrying.",
      503,
      "audit-finalization-failed",
    );
  }
  return response;
}

export async function listPlatformAccounts({ auth, db, actor, pageToken = "", serverTimestamp }) {
  if (typeof pageToken !== "string" || pageToken.length > 2048) {
    throw adminError("The account page token is invalid.", 400, "invalid-page-token");
  }
  return runAuditedAction({
    db,
    actor,
    action: "accounts.list",
    visibility: "PLATFORM_ADMIN",
    serverTimestamp,
  }, async () => {
    const page = await auth.listUsers(ACCOUNT_PAGE_SIZE, pageToken || undefined);
    const accounts = page.users.map(accountSummary);
    return {
      accounts,
      nextPageToken: page.pageToken || null,
      auditDetails: { accountUids: accounts.map((account) => account.uid), accountCount: accounts.length },
    };
  });
}

export async function updatePlatformAccountStatus({ auth, db, actor, body, serverTimestamp }) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["uid", "disabled", "reason"].includes(key))) {
    throw adminError("Only account status changes are supported. Role changes are not permitted here.", 400, "unsupported-fields");
  }
  const uid = requiredUid(body.uid, "account UID");
  if (typeof body.disabled !== "boolean") {
    throw adminError("Choose whether the account should be enabled or disabled.", 400, "invalid-status");
  }
  const reason = requiredReason(body.reason);
  if (uid === actor.uid) throw adminError("Administrators cannot change their own account status here.", 403, "self-management-denied");

  return withSuperAdminMutationLock(db, async () => {
    let target;
    try {
      target = await auth.getUser(uid);
    } catch (error) {
      if (error?.code === "auth/user-not-found") {
        throw adminError("The account was not found.", 404, "account-not-found");
      }
      throw error;
    }
    const targetRole = accountRole(target);
    if (actor.role === PLATFORM_ROLES.ADMIN && targetRole !== PLATFORM_ROLES.CUSTOMER) {
      throw adminError("Platform administrators may only manage customer accounts.", 403, "account-role-restricted");
    }

    if (targetRole === PLATFORM_ROLES.SUPER_ADMIN && body.disabled && !target.disabled) {
      const activeSuperAdmins = (await allUsers(auth)).filter((user) =>
        accountRole(user) === PLATFORM_ROLES.SUPER_ADMIN && !user.disabled
      );
      if (activeSuperAdmins.length <= 1) {
        throw adminError("The last active platform super administrator cannot be disabled.", 409, "last-super-admin");
      }
    }

    const changed = Boolean(target.disabled) !== body.disabled;
    return runAuditedAction({
      db,
      actor,
      action: body.disabled ? "accounts.disable" : "accounts.enable",
      customerId: uid,
      reason,
      visibility: "PLATFORM_ADMIN",
      serverTimestamp,
      details: { targetRole },
    }, async () => {
      const accessReference = db.collection("adminAccountAccess").doc(uid);
      await accessReference.set({
        enabled: false,
        validAfterSeconds: Number.MAX_SAFE_INTEGER,
        updatedBy: actor.uid,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      if (changed) await auth.updateUser(uid, { disabled: body.disabled });
      await auth.revokeRefreshTokens(uid);

      const refreshedAccount = await auth.getUser(uid);
      const validAfterMilliseconds = Date.parse(refreshedAccount.tokensValidAfterTime || "");
      if (!Number.isFinite(validAfterMilliseconds)) {
        throw adminError("Account access was restricted, but Firebase did not confirm token revocation. Retry the status change.", 503, "token-revocation-unconfirmed");
      }
      const validAfterSeconds = Math.floor(validAfterMilliseconds / 1000);
      await accessReference.set({
        enabled: !body.disabled,
        validAfterSeconds,
        updatedBy: actor.uid,
        updatedByRole: actor.role,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      return {
        account: accountSummary({ ...refreshedAccount, disabled: body.disabled }),
        changed,
      };
    });
  });
}

export async function readPlatformSettings({ db, actor, serverTimestamp }) {
  return runAuditedAction({
    db,
    actor,
    action: "platform-settings.read",
    visibility: "PLATFORM_ADMIN",
    serverTimestamp,
  }, async () => {
    const snapshot = await db.collection("platformSettings").doc("general").get();
    const data = snapshot.exists ? snapshot.data() : {};
    return {
      settings: {
        supportContactEmail: typeof data.supportContactEmail === "string" ? data.supportContactEmail : "",
        updatedAt: toJsonValue(data.updatedAt || null),
      },
    };
  });
}

export async function updatePlatformSettings({ db, actor, body, serverTimestamp }) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["supportContactEmail", "reason"].includes(key))) {
    throw adminError("The settings request contains unsupported fields.", 400, "unsupported-fields");
  }
  const email = body.supportContactEmail;
  if (typeof email !== "string" || email.trim().length > 254 ||
      (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
    throw adminError("Enter a valid support contact email address or leave it blank.", 400, "invalid-setting");
  }
  const reason = requiredReason(body.reason);
  const normalizedEmail = email.trim();
  return runAuditedAction({
    db,
    actor,
    action: "platform-settings.update",
    reason,
    visibility: "PLATFORM_ADMIN",
    serverTimestamp,
    details: { setting: "supportContactEmail" },
  }, async () => {
    await db.collection("platformSettings").doc("general").set({
      supportContactEmail: normalizedEmail,
      updatedBy: actor.uid,
      updatedByRole: actor.role,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    return { settings: { supportContactEmail: normalizedEmail } };
  });
}

export async function getAdminAuditHistory({ db, actor, serverTimestamp }) {
  const visibilities = actor.role === PLATFORM_ROLES.SUPER_ADMIN
    ? ["PLATFORM_ADMIN", "PLATFORM_SUPER_ADMIN"]
    : ["PLATFORM_ADMIN"];
  return runAuditedAction({
    db,
    actor,
    action: "admin-audit.read",
    visibility: "PLATFORM_ADMIN",
    serverTimestamp,
  }, async () => {
    const pages = await Promise.all(visibilities.map((visibility) =>
      db.collection("adminAuditLogs")
        .where("visibility", "==", visibility)
        .orderBy("createdAt", "desc")
        .limit(100)
        .get()
    ));
    const entries = pages.flatMap((page) => page.docs.map((document) => ({
      id: document.id,
      ...toJsonValue(document.data()),
    }))).filter((entry) => entry.action !== "admin-audit.read" || entry.outcome !== "PENDING");
    entries.sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")));
    return { entries: entries.slice(0, 100) };
  });
}

function projectSummary(document) {
  const data = document.data();
  return {
    id: document.id,
    projectName: String(data.projectName || "Unnamed project"),
    location: String(data.location || ""),
    currency: String(data.currency || ""),
    projectType: String(data.projectType || ""),
    archivedAt: toJsonValue(data.archivedAt || null),
  };
}

async function readOwnedCollection(db, collectionName, customerId, projectId) {
  const snapshot = await db.collection(collectionName)
    .where("ownerId", "==", customerId)
    .where("projectId", "==", projectId)
    .limit(PROJECT_RECORD_LIMIT + 1)
    .get();
  const truncated = snapshot.docs.length > PROJECT_RECORD_LIMIT;
  return {
    records: snapshot.docs.slice(0, PROJECT_RECORD_LIMIT).map((document) => ({
      ...toJsonValue(document.data()),
      id: document.id,
    })),
    truncated,
  };
}

export async function getAdminCustomerData({
  auth,
  db,
  actor,
  customerId,
  projectId = "",
  reason: rawReason,
  serverTimestamp,
}) {
  const targetUid = requiredUid(customerId, "customer UID");
  const targetProjectId = projectId ? requiredUid(projectId, "project ID") : "";
  const reason = requiredReason(rawReason);
  return runAuditedAction({
    db,
    actor,
    action: targetProjectId ? "customer-project.read" : "customer-projects.list",
    customerId: targetUid,
    projectId: targetProjectId || null,
    reason,
    visibility: "PLATFORM_SUPER_ADMIN",
    serverTimestamp,
  }, async () => {
    let account;
    try {
      account = await auth.getUser(targetUid);
    } catch (error) {
      if (error?.code === "auth/user-not-found") {
        throw adminError("The customer account was not found.", 404, "customer-not-found");
      }
      throw error;
    }
    if (accountRole(account) !== PLATFORM_ROLES.CUSTOMER) {
      throw adminError("Project oversight is available only for customer accounts.", 404, "customer-not-found");
    }

    if (!targetProjectId) {
      const snapshot = await db.collection("projects").where("userId", "==", targetUid).limit(PROJECT_RECORD_LIMIT + 1).get();
      const projects = snapshot.docs.slice(0, PROJECT_RECORD_LIMIT).map(projectSummary);
      return {
        projects,
        truncated: snapshot.docs.length > PROJECT_RECORD_LIMIT,
        auditDetails: { projectIds: projects.map((project) => project.id) },
      };
    }

    const projectSnapshot = await db.collection("projects").doc(targetProjectId).get();
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== targetUid) {
      throw adminError("The project was not found for this customer.", 404, "project-not-found");
    }

    const collectionNames = [
      "commercialRecords",
      "invoiceClaims",
      "paymentCertificates",
      "retentionEvents",
      "actualProgressEntries",
      "projectExpenses",
      "registerAdjustments",
    ];
    const results = await Promise.all(collectionNames.map((name) =>
      readOwnedCollection(db, name, targetUid, targetProjectId)
    ));
    const recordGroups = Object.fromEntries(collectionNames.map((name, index) => [name, results[index].records]));
    const truncation = Object.fromEntries(collectionNames.map((name, index) => [name, results[index].truncated]));
    return {
      project: { ...toJsonValue(projectSnapshot.data()), id: projectSnapshot.id },
      records: recordGroups,
      truncated: truncation,
    };
  });
}
