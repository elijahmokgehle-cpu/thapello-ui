import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { assignPlatformRole } from "../../src/app/lib/admin/roleAssignment.js";

const VALID_ROLES = new Set(["CUSTOMER", "PLATFORM_ADMIN", "PLATFORM_SUPER_ADMIN"]);
const VALUE_OPTIONS = new Set(["--uid", "--role", "--actor-uid", "--reason"]);
const FLAG_OPTIONS = new Set(["--bootstrap-initial-super-admin"]);
const isBootstrap = (args) => args.has("--bootstrap-initial-super-admin");

class OperatorError extends Error {}

function parseArguments(argv) {
  const args = new Map();
  for (let index = 2; index < argv.length;) {
    const key = argv[index];
    if (FLAG_OPTIONS.has(key)) {
      if (args.has(key)) throw new OperatorError("The bootstrap flag may only be specified once.");
      args.set(key, true);
      index += 1;
      continue;
    }
    if (!VALUE_OPTIONS.has(key) || !argv[index + 1] || argv[index + 1].startsWith("--") || args.has(key)) {
      throw new OperatorError("Usage: node scripts/admin/set-platform-role.mjs --uid <firebase-uid> --role <role> --actor-uid <operator-uid> --reason <reason> [--bootstrap-initial-super-admin]");
    }
    args.set(key, argv[index + 1]);
    index += 2;
  }
  return args;
}

function validateUid(value, label) {
  if (typeof value !== "string" || value.length > 128 || !value || value.includes("/")) {
    throw new OperatorError(`A valid ${label} is required.`);
  }
  return value;
}

async function main() {
  const args = parseArguments(process.argv);
  const uid = validateUid(args.get("--uid"), "target Firebase UID");
  const actorUid = validateUid(args.get("--actor-uid"), "operator Firebase UID");
  const role = args.get("--role");
  const reason = args.get("--reason")?.trim();
  const bootstrap = isBootstrap(args);
  if (!VALID_ROLES.has(role)) throw new OperatorError("An explicit supported platform role is required.");
  if (!reason || reason.length < 10 || reason.length > 500) {
    throw new OperatorError("Provide a role-assignment reason of 10 to 500 characters.");
  }

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey || (clientProjectId && clientProjectId !== projectId)) {
    throw new OperatorError("Firebase Admin credentials are missing or target a different Firebase project.");
  }

  const appName = "thapello-platform-role-assignment";
  const app = getApps().find((entry) => entry.name === appName) || initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  }, appName);
  const auth = getAuth(app);
  const db = getFirestore(app);
  await assignPlatformRole({
    auth,
    db,
    uid,
    role,
    actorUid,
    reason,
    bootstrap,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  });

  console.log(`Assigned ${role} to Firebase UID ${uid} in project ${projectId}.`);
  console.log("The account must sign in again before the new role is available.");
}

main().catch((error) => {
  const message = error instanceof OperatorError
    ? error.message
    : error?.code || error?.name || "unknown-error";
  console.error("Platform role assignment failed:", message);
  process.exitCode = 1;
});
