const EXPORT_ACTION_PATTERN =
  /\b(?:prepare|export|download|generate|create|produce|provide|give|save)\b/i;
const PDF_FORMAT_PATTERN = /\bpdf\b/i;
const EXCEL_FORMAT_PATTERN = /\b(?:excel|spreadsheet|xlsx)\b/i;

export function detectConversationExportFormats(text) {
  if (typeof text !== "string" || !EXPORT_ACTION_PATTERN.test(text)) {
    return [];
  }

  const formats = [];
  if (PDF_FORMAT_PATTERN.test(text)) formats.push("pdf");
  if (EXCEL_FORMAT_PATTERN.test(text)) formats.push("excel");
  return formats;
}
