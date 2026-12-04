const STATUS_LABELS = {
  "request-information": "Waiting for project details",
  qualified: "Provisional review",
  unsupported: "Workflow not available",
  "invalid-input": "Input needs correction",
  "clarification-required": "Clarification needed",
  "conversational-response": "Conversation",
};

export function statusDescription(status) {
  return STATUS_LABELS[status] || "In progress";
}
