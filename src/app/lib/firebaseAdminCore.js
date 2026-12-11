import { createRequire } from "node:module";

const ADMIN_APP_NAME = "thapello-admin";
const require = createRequire(import.meta.url);

function initializationError(code, cause) {
  const error = new Error("Firebase Admin initialization failed.", { cause });
  error.name = "FirebaseAdminInitializationError";
  error.code = code;
  return error;
}

export async function getFirebaseAdminApp(env = process.env) {
  let appSdk;
  try {
    appSdk = require("firebase-admin/app");
  } catch (error) {
    throw initializationError("firebase-admin/app-module-load-failed", error);
  }
  const { getApps, initializeApp, cert } = appSdk;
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
  if (emulatorMode && projectId) {
    try {
      return initializeApp({ projectId }, ADMIN_APP_NAME);
    } catch (error) {
      throw initializationError("firebase-admin/app-initialization-failed", error);
    }
  }

  const clientEmail = env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const missing = [
    ["FIREBASE_ADMIN_PROJECT_ID or NEXT_PUBLIC_FIREBASE_PROJECT_ID", projectId],
    ["FIREBASE_ADMIN_CLIENT_EMAIL", clientEmail],
    ["FIREBASE_ADMIN_PRIVATE_KEY", privateKey],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length) {
    throw new Error(`Firebase Admin is not configured. Set: ${missing.join(", ")}.`);
  }

  try {
    return initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
    }, ADMIN_APP_NAME);
  } catch (error) {
    throw initializationError("firebase-admin/app-initialization-failed", error);
  }
}

export async function getFirebaseAdminAuth(env = process.env) {
  let authSdk;
  try {
    authSdk = require("firebase-admin/auth");
  } catch (error) {
    throw initializationError("firebase-admin/auth-module-load-failed", error);
  }
  try {
    return authSdk.getAuth(await getFirebaseAdminApp(env));
  } catch (error) {
    if (error?.name === "FirebaseAdminInitializationError") throw error;
    throw initializationError("firebase-admin/auth-instance-failed", error);
  }
}

export async function getFirebaseAdminFirestore(env = process.env) {
  let firestoreSdk;
  try {
    firestoreSdk = require("firebase-admin/firestore");
  } catch (error) {
    throw initializationError("firebase-admin/firestore-module-load-failed", error);
  }
  try {
    return firestoreSdk.getFirestore(await getFirebaseAdminApp(env));
  } catch (error) {
    if (error?.name === "FirebaseAdminInitializationError") throw error;
    throw initializationError("firebase-admin/firestore-instance-failed", error);
  }
}
