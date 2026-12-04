import assert from "node:assert/strict";
import test from "node:test";
import { statusDescription } from "./conversationStatus.js";

test("conversation status descriptions preserve established labels", () => {
  assert.equal(statusDescription("request-information"), "Waiting for project details");
  assert.equal(statusDescription("qualified"), "Provisional review");
  assert.equal(statusDescription("unsupported"), "Workflow not available");
  assert.equal(statusDescription("invalid-input"), "Input needs correction");
  assert.equal(statusDescription("clarification-required"), "Clarification needed");
  assert.equal(statusDescription("conversational-response"), "Conversation");
});

test("unknown and missing statuses have a safe fallback label", () => {
  assert.equal(statusDescription("new-status"), "In progress");
  assert.equal(statusDescription(null), "In progress");
  assert.equal(statusDescription(undefined), "In progress");
});
