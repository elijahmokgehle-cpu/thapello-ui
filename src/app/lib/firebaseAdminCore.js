const ADMIN_APP_NAME = "thapello-admin";

export async function getFirebaseAdminApp(env = process.env) {
  const { getApps, initializeApp, cert } = await import("firebase-admin/app");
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
  const privateKey = env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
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

export async function getFirebaseAdminAuth(env = process.env) {
  const { getAuth } = await import("firebase-admin/auth");
  return getAuth(await getFirebaseAdminApp(env));
}

export async function getFirebaseAdminFirestore(env = process.env) {
  const { getFirestore } = await import("firebase-admin/firestore");
  return getFirestore(await getFirebaseAdminApp(env));
}
