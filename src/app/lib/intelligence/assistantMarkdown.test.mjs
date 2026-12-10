import test from "node:test";
import assert from "node:assert/strict";
import { parseAssistantMarkdown } from "./assistantMarkdown.js";

test("parses safe headings, emphasis, paragraphs, and lists into text-only blocks", () => {
  const blocks = parseAssistantMarkdown("## Position\n\nThe **approved** amount is `R 1,200.00`.\n\n- Actual progress\n- Certified work\n1. Review invoices");
  assert.equal(blocks[0].type, "heading");
  assert.deepEqual(blocks[1], {
    type: "paragraph",
    lines: [[
      { type: "text", text: "The " },
      { type: "strong", text: "approved" },
      { type: "text", text: " amount is " },
      { type: "code", text: "R 1,200.00" },
      { type: "text", text: "." },
    ]],
  });
  assert.deepEqual(blocks[2].items.map((item) => item[0].text), ["Actual progress", "Certified work"]);
  assert.equal(blocks[3].ordered, true);
  assert.equal(JSON.stringify(blocks).includes("<script>"), false);
});

test("parses Markdown tables and keeps readable inline link targets", () => {
  const blocks = parseAssistantMarkdown([
    "| Record | Position |",
    "|:---|---:|",
    "| Invoice | R 120.00 |",
    "| [Saved source](https://example.com/guidance) | Published |",
  ].join("\n"));
  assert.equal(blocks[0].type, "table");
  assert.deepEqual(blocks[0].headers.map((cell) => cell[0].text), ["Record", "Position"]);
  assert.equal(blocks[0].rows.length, 2);
  assert.deepEqual(blocks[0].rows[1][0][0], {
    type: "link",
    text: "Saved source",
    href: "https://example.com/guidance",
  });
});

test("does not turn unsafe Markdown destinations into clickable links", () => {
  const blocks = parseAssistantMarkdown("[unsafe](javascript:alert(1))");
  assert.equal(blocks[0].type, "paragraph");
  assert.equal(blocks[0].lines[0].some((token) => token.type === "link"), false);
});
