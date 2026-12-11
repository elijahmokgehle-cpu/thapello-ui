import assert from "node:assert/strict";
import test from "node:test";
import {
  getFirebaseAdminApp,
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
} from "./firebaseAdminCore.js";

test("Firebase Admin SDK loads on demand and reuses the named app", async () => {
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
