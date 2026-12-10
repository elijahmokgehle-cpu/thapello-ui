import { normalizePlatformRole, PLATFORM_ROLES } from "./platformRoles.js";
import { withSuperAdminMutationLock } from "./superAdminGuard.js";

function operatorError(message, code = "role-assignment-denied") {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function listAllUsers(auth) {
  const users = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

export async function assignPlatformRole({
  auth,
  db,
  uid,
  role,
  actorUid,
  reason,
  bootstrap = false,
  serverTimestamp,
}) {
  if (typeof uid !== "string" || !uid || uid.length > 128 || uid.includes("/") ||
      typeof actorUid !== "string" || !actorUid || actorUid.length > 128 || actorUid.includes("/") ||
      !Object.values(PLATFORM_ROLES).includes(role)) {
    throw operatorError("A valid target UID, operator UID, and supported role are required.");
  }
  if (typeof reason !== "string" || reason.trim().length < 10 || reason.trim().length > 500) {
    throw operatorError("Provide a role-assignment reason of 10 to 500 characters.");
  }
  if (typeof serverTimestamp !== "function") {
    throw new TypeError("A server timestamp provider is required for role assignment.");
  }
  await withSuperAdminMutationLock(db, async () => {
    const users = await listAllUsers(auth);
    const target = users.find((user) => user.uid === uid) || await auth.getUser(uid);
    const activeSuperAdmins = users.filter((user) =>
      user.customClaims?.platformRole === PLATFORM_ROLES.SUPER_ADMIN && !user.disabled
    );
    const currentRole = normalizePlatformRole(target.customClaims?.platformRole);
    if (target.disabled && role === PLATFORM_ROLES.SUPER_ADMIN) {
      throw operatorError("A disabled account cannot be assigned the platform super administrator role.");
    }
    if (currentRole === PLATFORM_ROLES.SUPER_ADMIN && role !== PLATFORM_ROLES.SUPER_ADMIN &&
        activeSuperAdmins.length <= 1) {
      throw operatorError("The last active platform super administrator cannot be removed.", "last-super-admin");
    }
    let actorRole;

    if (activeSuperAdmins.length === 0) {
      if (!bootstrap || role !== PLATFORM_ROLES.SUPER_ADMIN || actorUid !== uid) {
        throw operatorError("With no active super administrator, the explicit bootstrap may only assign the operator's own UID as PLATFORM_SUPER_ADMIN.");
      }
      actorRole = "OPERATOR_BOOTSTRAP";
    } else {
      if (bootstrap || actorUid === uid) {
        throw operatorError("Bootstrap is only for the initial super administrator; role changes must be performed by a different active super administrator.");
      }
      const actor = await auth.getUser(actorUid);
      if (actor.disabled || normalizePlatformRole(actor.customClaims?.platformRole) !== PLATFORM_ROLES.SUPER_ADMIN) {
        throw operatorError("The operator UID must belong to an active platform super administrator.");
      }
      actorRole = PLATFORM_ROLES.SUPER_ADMIN;
    }

    const auditReference = db.collection("adminAuditLogs").doc();
    await auditReference.set({
      actorUid,
      actorRole,
      customerId: uid,
      projectId: null,
      action: "accounts.role.assign",
      reason: reason.trim(),
      visibility: "PLATFORM_ADMIN",
      outcome: "PENDING",
      details: { previousRole: currentRole, assignedRole: role },
      createdAt: serverTimestamp(),
      completedAt: null,
    });

    let claimsUpdated = false;
    try {
      await auth.setCustomUserClaims(uid, {
        ...(target.customClaims || {}),
        platformRole: role,
      });
      claimsUpdated = true;
      await auth.revokeRefreshTokens(uid);
      await auditReference.update({
        outcome: "SUCCEEDED",
        completedAt: serverTimestamp(),
      });
    } catch (error) {
      if (claimsUpdated) {
        try {
          await auth.setCustomUserClaims(uid, target.customClaims || {});
        } catch {
          throw operatorError("Role update recovery failed. Keep the affected account restricted and review its Firebase Authentication claims before proceeding.", "role-recovery-failed");
        }
      }
      try {
        await auditReference.update({
          outcome: "FAILED",
          completedAt: serverTimestamp(),
        });
      } catch {
        throw operatorError("The role operation failed and its audit status could not be finalized. Review the pending audit entry before retrying.", "role-audit-failed");
      }
      throw error;
    }
  });
}
