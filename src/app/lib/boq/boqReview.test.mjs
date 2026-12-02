import assert from "node:assert/strict";
import test from "node:test";

import { assessBoqReview, getBoqTaskConflict } from "./boqReview.js";
import {
  createBoqItem,
} from "./boqItemContract.js";
import { submitConversationRequest } from "../intelligence/conversationQsService.js";

function completeBoq() {
  return [
    createBoqItem({
      id: "line-1",
      name: "Roof covering",
      qty: 12,
      unit: "m²",
      sectionId: "roof",
      notes: "User-supplied scope.",
      pricingBasis: "manual",
      manualRate: 20,
    }),
  ];
}

function conversationConflict() {
  const first = submitConversationRequest({
    text: "Prepare a BOQ. Scope of work: replace the roof covering.",
  });
  const second = submitConversationRequest({
    text: "Scope of work: replace the ceiling lining.",
    conversationContext: first.conversationContext,
  });
  const third = submitConversationRequest({
    text: "Prepare a BOQ.",
    conversationContext: second.conversationContext,
  });
  return third;
}

test("the conversation service's persistent scope conflict blocks approval and remains explicit in review", () => {
  const task = conversationConflict();
  const conflicts = task.conversationContext.projectConflicts;
  const assessment = assessBoqReview({
    items: completeBoq(),
    sections: [{ id: "roof", label: "Roofing" }],
    unresolvedProjectConflicts: conflicts,
  });

  assert.equal(task.blockedByProjectConflicts, true);
  assert.equal(task.conversationContext.projectInformation.scopeDescription, undefined);
  assert.deepEqual(
    conflicts.find(({ field }) => field === "scopeDescription").values
      .map(({ value }) => value),
    ["replace the roof covering", "replace the ceiling lining"]
  );
  assert.equal(assessment.valid, true);
  assert.equal(assessment.canApprove, false);
  assert.equal(
    assessment.findings.find(
      ({ type, field }) =>
        type === "project-information-conflict" &&
        field === "scopeDescription"
    ).severity,
    "blocking"
  );
  assert.match(
    getBoqTaskConflict(conflicts, "BOQ generation").message,
    /Neither disputed scope is being used/
  );
});

test("a nonessential project conflict stays visible without blocking supported BOQ review", () => {
  const assessment = assessBoqReview({
    items: completeBoq(),
    sections: [{ id: "roof", label: "Roofing" }],
    unresolvedProjectConflicts: [{
      field: "location",
      values: [
        { value: "Durban", sourceReference: "turn-1" },
        { value: "Pretoria", sourceReference: "turn-2" },
      ],
    }],
  });

  assert.equal(assessment.canApprove, true);
  assert.equal(assessment.findings[0].severity, "notice");
  assert.deepEqual(assessment.sectionTotals, [{
    id: "roof",
    label: "Roofing",
    itemCount: 1,
    classification: "complete",
    confirmedGrandTotal: 240,
    provisionalSubtotal: null,
    arithmeticValid: true,
  }]);
});

test("review findings use existing item validation and identify incomplete pricing", () => {
  const assessment = assessBoqReview({
    items: [
      createBoqItem({
        id: "line-1",
        name: "Unpriced item",
        qty: 2,
        unit: "item",
        pricingBasis: "manual",
        manualRate: "",
      }),
    ],
  });

  assert.equal(assessment.valid, false);
  assert.equal(assessment.canApprove, false);
  assert.ok(assessment.findings.some(
    ({ field, message }) =>
      field === "manualRate" && /required/.test(message)
  ));
  assert.ok(assessment.findings.some(({ type }) => type === "unpriced-item"));
});

test("review identifies repeated item descriptions as possible duplicates, not confirmed errors", () => {
  const item = createBoqItem({
    name: "Concrete blinding",
    qty: 10,
    unit: "mÂ³",
    sectionId: "concrete",
    pricingBasis: "manual",
    manualRate: 100,
  });
  const assessment = assessBoqReview({ items: [item, { ...item, id: "line-2" }] });
  const finding = assessment.findings.find(({ type }) => type === "possible-duplicate-item");

  assert.equal(finding.severity, "notice");
  assert.equal(finding.relatedIndex, 0);
  assert.match(finding.message, /check whether it is a duplicate or a valid separate quantity/i);
});
