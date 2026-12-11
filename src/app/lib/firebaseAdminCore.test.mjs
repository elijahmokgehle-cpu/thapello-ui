import assert from "node:assert/strict";
import test from "node:test";
import {
  getFirebaseAdminApp,
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
  normalizeFirebaseAdminPrivateKey,
} from "./firebaseAdminCore.js";

test("Firebase Admin private key normalizes escaped newlines and surrounding quotes", () => {
  assert.equal(
    normalizeFirebaseAdminPrivateKey("\"-----BEGIN PRIVATE KEY-----\\nline-one\\n-----END PRIVATE KEY-----\""),
    "-----BEGIN PRIVATE KEY-----\nline-one\n-----END PRIVATE KEY-----",
  );
});

test("Firebase Admin configuration rejects missing credentials", () => {
  assert.throws(
    () => getFirebaseAdminApp({ NODE_ENV: "production" }),
    /Firebase Admin is not configured/,
  );
});

test("Firebase Admin configuration rejects project ID mismatch", () => {
  assert.throws(
    () => getFirebaseAdminApp({
      NODE_ENV: "production",
      FIREBASE_ADMIN_PROJECT_ID: "thapello-ai",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "different-project",
    }),
    /project IDs must match/,
  );
});

test("Firebase Admin SDK reuses the named app", async () => {
  const env = {
    NODE_ENV: "test",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "thapello-test",
  };
  const app = await getFirebaseAdminApp(env);

  try {
    assert.equal(await getFirebaseAdminApp(env), app);
    assert.equal((await getFirebaseAdminAuth(env)).app, app);
    assert.ok(await getFirebaseAdminFirestore(env));
  } finally {
    await app.delete();
  }
});
