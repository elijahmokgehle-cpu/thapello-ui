import assert from "node:assert/strict";
import test from "node:test";

import { runAcknowledgedExports } from "./conversationExportWorkflow.js";

function artifact(format = "pdf") {
  const isExcel = format === "excel";
  return {
    filename: isExcel ? "Report.xlsx" : "Report.pdf",
    contentType: isExcel
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/pdf",
    blob: new Blob([isExcel ? "PK\u0003\u0004" : "%PDF-"], {
      type: isExcel
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf",
    }),
  };
}

test("cancellation before acknowledgement invokes no generator or download", () => {
  let generated = false;
  let downloaded = false;
  const result = runAcknowledgedExports({
    formats: ["pdf"],
    generators: {
      pdf: () => {
        generated = true;
        return artifact();
      },
    },
    download: () => {
      downloaded = true;
    },
  });

  assert.equal(result.cancelled, true);
  assert.deepEqual(result.artifacts, []);
  assert.equal(generated, false);
  assert.equal(downloaded, false);
});

test("accepted acknowledgement generates and returns a valid artifact", () => {
  let downloadedFormat = null;
  const result = runAcknowledgedExports({
    acknowledgementAccepted: true,
    formats: ["pdf"],
    generators: { pdf: artifact },
    download: (_file, format) => {
      downloadedFormat = format;
    },
  });

  assert.equal(result.cancelled, false);
  assert.equal(result.errors.length, 0);
  assert.equal(result.artifacts.length, 1);
  assert.equal(result.artifacts[0].format, "pdf");
  assert.equal(downloadedFormat, "pdf");
});

test("accepted combined request downloads both generated document formats", () => {
  const downloaded = [];
  const result = runAcknowledgedExports({
    acknowledgementAccepted: true,
    formats: ["pdf", "excel"],
    generators: {
      pdf: () => artifact("pdf"),
      excel: () => artifact("excel"),
    },
    download: (_file, format) => downloaded.push(format),
  });

  assert.deepEqual(downloaded, ["pdf", "excel"]);
  assert.deepEqual(
    result.artifacts.map(({ format }) => format),
    ["pdf", "excel"]
  );
  assert.deepEqual(result.errors, []);
});

test("invalid generated output produces an error and no attachment", () => {
  const result = runAcknowledgedExports({
    acknowledgementAccepted: true,
    formats: ["pdf"],
    generators: {
      pdf: () => ({
        filename: "empty.pdf",
        contentType: "application/pdf",
        blob: new Blob([], { type: "application/pdf" }),
      }),
    },
    download: () => assert.fail("Invalid artifacts must not be downloaded."),
  });

  assert.equal(result.artifacts.length, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /valid file/);
});
