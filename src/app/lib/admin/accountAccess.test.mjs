import assert from "node:assert/strict";
import test from "node:test";
import { isAccountAccessAllowed } from "./accountAccess.js";

function accessDatabase(accessRecord) {
  return {
    collection(name) {
      assert.equal(name, "adminAccountAccess");
      return {
        doc(uid) {
          assert.equal(uid, "customer-a");
          return {
            async get() {
              return {
                exists: accessRecord !== null,
                data: () => accessRecord,
              };
            },
          };
        },
      };
    },
  };
}

test("legacy accounts remain available until an administrative access record is created", async () => {
  assert.equal(await isAccountAccessAllowed(accessDatabase(null), "customer-a", 100), true);
});

test("disabled accounts and tokens issued before revocation are rejected", async () => {
  const disabled = accessDatabase({ enabled: false, validAfterSeconds: 200 });
  const reenabled = accessDatabase({ enabled: true, validAfterSeconds: 200 });

  assert.equal(await isAccountAccessAllowed(disabled, "customer-a", 201), false);
  assert.equal(await isAccountAccessAllowed(reenabled, "customer-a", 200), false);
  assert.equal(await isAccountAccessAllowed(reenabled, "customer-a", 201), true);
  assert.equal(await isAccountAccessAllowed(reenabled, "customer-a", undefined), false);
});
