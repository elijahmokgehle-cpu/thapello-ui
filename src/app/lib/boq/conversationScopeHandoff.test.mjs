import assert from "node:assert/strict";
import test from "node:test";

import { getConfirmedBoqScopeHandoff } from "./conversationScopeHandoff.js";

function createTurn({
  status = "qualified",
  fact = {},
  scopeDescription = "replace the roof covering",
  requirementStatus = "supplied",
} = {}) {
  return {
    projectFactLedger: {
      scopeDescription: {
        value: scopeDescription,
        status: "user-provided",
        userConfirmationStatus: "confirmed-by-user",
        verificationStatus: "not-independently-verified",
        ...fact,
      },
    },
    result: {
      status,
      understood: { taskId: "boq-preparation" },
      conversationContext: {
        projectInformation: { scopeDescription },
        projectFactLedger: {},
      },
      informationAssessment: {
        requirements: [
          { field: "scopeDescription", status: requirementStatus },
        ],
      },
    },
  };
}

test("confirmed nonconflicting BOQ scope is eligible without independent verification", () => {
  const handoff = getConfirmedBoqScopeHandoff(createTurn());

  assert.equal(handoff.scopeDescription, "replace the roof covering");
  assert.equal(handoff.fact.verificationStatus, "not-independently-verified");
});

test("unconfirmed, conflicting, mismatched, or blocked scope cannot be handed off", () => {
  assert.equal(
    getConfirmedBoqScopeHandoff(
      createTurn({ fact: { userConfirmationStatus: "unconfirmed" } })
    ),
    null
  );
  assert.equal(
    getConfirmedBoqScopeHandoff(
      createTurn({ fact: { status: "conflicting-user-statement" } })
    ),
    null
  );
  assert.equal(
    getConfirmedBoqScopeHandoff(
      createTurn({
        fact: { value: "replace the ceiling lining" },
      })
    ),
    null
  );
  assert.equal(
    getConfirmedBoqScopeHandoff(createTurn({ status: "request-information" })),
    null
  );
  assert.equal(
    getConfirmedBoqScopeHandoff(
      createTurn({ requirementStatus: "conflicting" })
    ),
    null
  );
});
