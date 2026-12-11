import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const ADMIN_APP_NAME = "thapello-admin";

export function normalizeFirebaseAdminPrivateKey(privateKey) {
  if (typeof privateKey !== "string") return privateKey;
  const trimmed = privateKey.trim();
  const unquoted = (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ? trimmed.slice(1, -1)
    : trimmed;
  return unquoted.replace(/\\n/g, "\n");
}

export function getFirebaseAdminApp(env = process.env) {
  const existing = getApps().find((app) => app.name === ADMIN_APP_NAME);
  if (existing) return existing;

  if (
    env.FIREBASE_ADMIN_PROJECT_ID &&
    env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
    env.FIREBASE_ADMIN_PROJECT_ID !== env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  ) {
    throw new Error("Firebase Admin and client Firebase project IDs must match.");
  }
  const projectId = env.FIREBASE_ADMIN_PROJECT_ID || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const emulatorMode = env.NODE_ENV !== "production" && Boolean(env.FIRESTORE_EMULATOR_HOST);
  if (emulatorMode && projectId) return initializeApp({ projectId }, ADMIN_APP_NAME);

  const clientEmail = env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = normalizeFirebaseAdminPrivateKey(env.FIREBASE_ADMIN_PRIVATE_KEY);
  const missing = [
    ["FIREBASE_ADMIN_PROJECT_ID or NEXT_PUBLIC_FIREBASE_PROJECT_ID", projectId],
    ["FIREBASE_ADMIN_CLIENT_EMAIL", clientEmail],
    ["FIREBASE_ADMIN_PRIVATE_KEY", privateKey],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length) {
    throw new Error(`Firebase Admin is not configured. Set: ${missing.join(", ")}.`);
  }

  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  }, ADMIN_APP_NAME);
}

export function getFirebaseAdminAuth(env = process.env) {
  return getAuth(getFirebaseAdminApp(env));
}

export function getFirebaseAdminFirestore(env = process.env) {
  return getFirestore(getFirebaseAdminApp(env));
}
