import test from "node:test";
import assert from "node:assert/strict";
import { clearFirebaseCertificateCacheForTests, verifyFirebaseIdToken } from "./firebaseIdToken.js";

test("rejects malformed, wrong-audience and missing-project Firebase tokens", async () => {
  const wrongProjectToken = [
    Buffer.from(JSON.stringify({ alg: "RS256", kid: "kid" })).toString("base64url"),
    Buffer.from(JSON.stringify({ aud: "other", iss: "https://securetoken.google.com/other" })).toString("base64url"),
    "invalid-signature",
  ].join(".");
  let fetched = false;
  const fetchImpl = async () => { fetched = true; throw new Error("unexpected fetch"); };
  assert.equal(await verifyFirebaseIdToken("bad-token", { projectId: "thapello", fetchImpl }), null);
  assert.equal(await verifyFirebaseIdToken(wrongProjectToken, { projectId: "thapello", fetchImpl }), null);
  assert.equal(await verifyFirebaseIdToken(wrongProjectToken, { projectId: "", fetchImpl }), null);
  assert.equal(fetched, false);
  clearFirebaseCertificateCacheForTests();
});
