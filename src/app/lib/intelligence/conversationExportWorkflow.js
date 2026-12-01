import { assertGeneratedReportArtifact } from "./conversationReportExports.js";

const SUPPORTED_FORMATS = new Set(["pdf", "excel"]);

export function runAcknowledgedExports({
  acknowledgementAccepted = false,
  formats = [],
  generators = {},
  download,
  initialErrors = [],
} = {}) {
  if (!Array.isArray(formats)) {
    throw new TypeError("formats must be an array.");
  }
  if (!Array.isArray(initialErrors)) {
    throw new TypeError("initialErrors must be an array.");
  }

  if (acknowledgementAccepted !== true) {
    return {
      artifacts: [],
      errors: [...initialErrors],
      cancelled: true,
    };
  }

  const artifacts = [];
  const errors = [...initialErrors];
  for (const format of formats) {
    if (!SUPPORTED_FORMATS.has(format)) {
      errors.push({
        format: typeof format === "string" ? format : "document",
        message: "This document format is not supported.",
      });
      continue;
    }

    try {
      const generate = generators[format];
      if (typeof generate !== "function") {
        throw new Error(`${format === "excel" ? "Excel" : "PDF"} export is unavailable.`);
      }
      const artifact = assertGeneratedReportArtifact(generate(), format);
      if (typeof download !== "function") {
        throw new Error("The generated document cannot be downloaded in this workspace.");
      }
      download(artifact, format);
      artifacts.push({ ...artifact, format });
    } catch (error) {
      errors.push({
        format,
        message:
          error instanceof Error
            ? error.message
            : "The document could not be generated.",
      });
    }
  }

  return { artifacts, errors, cancelled: false };
}
