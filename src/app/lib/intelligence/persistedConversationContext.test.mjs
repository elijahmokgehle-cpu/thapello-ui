import test from "node:test";
import assert from "node:assert/strict";
import { loadPersistedConversationContext } from "./persistedConversationContext.js";

function database({ userId = "user-a", projectId = "project-a", facts = {}, messages = [] } = {}) {
  let historyLimit;
  return {
    get historyLimit() { return historyLimit; },
    collection(...path) {
      if (path.length === 1 && path[0] === "conversations") return {
        doc(id) { return {
          async get() { return { exists: true, data: () => ({ userId, projectId, conversationContext: { projectFactLedger: facts } }) }; },
          collection(name) {
            assert.equal(name, "messages");
            return {
              orderBy() { return this; },
              limit(value) { historyLimit = value; return this; },
              async get() { return { docs: messages.map((entry, index) => ({ id: String(index), data: () => entry })) }; },
            };
          },
        }; },
      };
      throw new Error(`Unexpected collection path: ${path.join("/")}`);
    },
  };
}

test("restores bounded prior turns and only user-confirmed, non-conflicting facts for the same project", async () => {
  const result = await loadPersistedConversationContext({
    db: database({
      facts: {
        area: { value: "240", source: "user-message", userConfirmationStatus: "confirmed-by-user", verificationStatus: "not-independently-verified" },
        location: { value: "Pretoria", userConfirmationStatus: "unconfirmed" },
        currency: { value: "ZAR", userConfirmationStatus: "confirmed-by-user", status: "conflicting-user-statement" },
      },
      messages: [
        { turnId: "old", role: "user", content: "Start with the saved BOQ." },
        { turnId: "current", role: "user", content: "What about the certificate?" },
      ],
    }),
    uid: "user-a", conversationId: "conversation-a", projectId: "project-a", turnId: "current",
  });
  assert.deepEqual(result.history, [{ role: "user", content: "Start with the saved BOQ.", turnId: "old" }]);
  assert.equal(result.projectFacts.length, 1);
  assert.equal(result.projectFacts[0].field, "area");
  assert.equal(result.projectFacts[0].verificationStatus, "not-independently-verified");
});

test("does not carry history across a project change and rejects another user's conversation", async () => {
  const changed = await loadPersistedConversationContext({ db: database(), uid: "user-a", conversationId: "conversation-a", projectId: "project-b" });
  assert.deepEqual(changed.history, []);
  await assert.rejects(loadPersistedConversationContext({ db: database({ userId: "other-user" }), uid: "user-a", conversationId: "conversation-a", projectId: "project-a" }), (error) => error.status === 404);
});

test("limits history by complete exchanges rather than individual message documents", async () => {
  const messages = [];
  for (let turn = 1; turn <= 12; turn += 1) {
    messages.push(
      { turnId: `turn-${turn}`, role: "user", sequence: turn * 2, content: `User question ${turn}` },
      { turnId: `turn-${turn}`, role: "assistant", sequence: turn * 2 + 1, content: `Assistant answer ${turn}` },
    );
  }
  messages.push(
    { turnId: "current-turn", role: "user", sequence: 26, content: "Current question" },
    { turnId: "current-turn", role: "assistant", sequence: 27, content: "Current answer" },
  );
  const db = database({ messages });
  const result = await loadPersistedConversationContext({
    db,
    uid: "user-a",
    conversationId: "conversation-a",
    projectId: "project-a",
    turnId: "current-turn",
  });
  assert.equal(db.historyLimit, 22);
  assert.equal(result.history.length, 20);
  assert.equal(result.history[0].content, "User question 3");
  assert.equal(result.history.at(-1).content, "Assistant answer 12");
});
