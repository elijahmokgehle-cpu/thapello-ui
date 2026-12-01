import assert from "node:assert/strict";
import test from "node:test";

import { detectConversationExportFormats } from "./conversationExportFormats.js";

test("detects PDF and Excel requests without confusing format mentions for actions", () => {
  assert.deepEqual(
    detectConversationExportFormats("Prepare this BOQ in PDF."),
    ["pdf"]
  );
  assert.deepEqual(
    detectConversationExportFormats("Export this rate analysis to Excel."),
    ["excel"]
  );
  assert.deepEqual(
    detectConversationExportFormats("Give me both PDF and Excel versions."),
    ["pdf", "excel"]
  );
  assert.deepEqual(
    detectConversationExportFormats("Does this report support PDF?"),
    []
  );
  assert.deepEqual(detectConversationExportFormats(""), []);
});
