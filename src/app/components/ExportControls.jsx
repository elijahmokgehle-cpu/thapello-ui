"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { assertGeneratedReportArtifact } from "../lib/intelligence/conversationReportExports";
import { runAcknowledgedExports } from "../lib/intelligence/conversationExportWorkflow";

const SUPPORTED_FORMATS = new Set(["pdf", "excel"]);

function exportLabel(format) {
  return format === "excel" ? "Excel" : "PDF";
}

function downloadArtifact(artifact, format) {
  assertGeneratedReportArtifact(artifact, format);
  const url = URL.createObjectURL(artifact.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = artifact.filename;
  link.hidden = true;
  document.body.appendChild(link);

  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

const ExportControls = forwardRef(function ExportControls(
  { exportPDF, exportExcel, getExportRequestContext, getProjectBriefExportContext, canExportProjectBrief = false },
  ref
) {
  const [pendingExport, setPendingExport] = useState(null);
  const [exportError, setExportError] = useState("");
  const [presentationFormat, setPresentationFormat] = useState("pdf");
  const [scope, setScope] = useState("visible");
  const [scopeItems, setScopeItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [scopedContext, setScopedContext] = useState(null);
  const dialogRef = useRef(null);
  const pdfPresentationDialogRef = useRef(null);
  const scopeDialogRef = useRef(null);
  const pendingExportRef = useRef(null);
  const downloadStartedRef = useRef(false);
  const closingForDownloadRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (pendingExportRef.current && dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [pendingExport]);

  const requestExport = useCallback((requestedFormats, onComplete, requestContext = null) => {
    const requested = Array.isArray(requestedFormats)
      ? requestedFormats
      : [requestedFormats];
    const formats = [...new Set(requested.filter((format) =>
      SUPPORTED_FORMATS.has(format)
    ))];
    const requestErrors = requested
      .filter((format) => !SUPPORTED_FORMATS.has(format))
      .map((format) => ({
        format: typeof format === "string" ? format : "document",
        message: "This document format is not supported.",
      }));

    if (formats.length === 0) {
      const result = {
        artifacts: [],
        errors: requestErrors.length > 0
          ? requestErrors
          : [{ format: "document", message: "Choose a supported format." }],
        cancelled: false,
      };
      if (onComplete) onComplete(result);
      else setExportError(result.errors.map(({ message }) => message).join(" "));
      return;
    }

    if (pendingExportRef.current || dialogRef.current?.open) {
      const result = {
        artifacts: [],
        errors: [{
          format: "document",
          message: "Another export acknowledgement is already open.",
        }],
        cancelled: false,
      };
      if (onComplete) onComplete(result);
      else setExportError(result.errors[0].message);
      return;
    }

    downloadStartedRef.current = false;
    setExportError("");
    const capturedContext =
      requestContext ?? getExportRequestContext?.() ?? null;
    const pending = {
      formats,
      requestErrors,
      onComplete,
      requestContext: capturedContext,
    };
    pendingExportRef.current = pending;
    setPendingExport(pending);
  }, [getExportRequestContext]);

  useImperativeHandle(ref, () => ({ requestExport }), [requestExport]);

  const closeAcknowledgement = () => {
    if (closingForDownloadRef.current) {
      closingForDownloadRef.current = false;
      return;
    }

    const pending = pendingExportRef.current;
    pendingExportRef.current = null;
    setPendingExport(null);
    if (pending) {
      pending.onComplete?.(runAcknowledgedExports({
        formats: pending.formats,
        initialErrors: pending.requestErrors,
      }));
    }
  };

  const confirmDownload = () => {
    const pending = pendingExportRef.current;
    if (
      !pending ||
      downloadStartedRef.current ||
      !dialogRef.current?.open
    ) {
      return;
    }

    downloadStartedRef.current = true;
    pendingExportRef.current = null;
    setPendingExport(null);
    closingForDownloadRef.current = true;
    dialogRef.current.close();

    const result = runAcknowledgedExports({
      acknowledgementAccepted: true,
      formats: pending.formats,
      generators: {
        pdf: typeof exportPDF === "function"
          ? () => exportPDF(pending.requestContext)
          : undefined,
        excel: typeof exportExcel === "function"
          ? () => exportExcel(pending.requestContext)
          : undefined,
      },
      download: downloadArtifact,
      initialErrors: pending.requestErrors,
    });

    if (pending.onComplete) {
      pending.onComplete(result);
    } else if (result.errors.length > 0) {
      setExportError(
        result.errors
          .map(({ format, message }) => `${exportLabel(format)}: ${message}`)
          .join(" ")
      );
    }
  };

  const requestPresentationExport = (presentation) => {
    pdfPresentationDialogRef.current?.close();
    const requestContext = scopedContext;
    requestExport(presentationFormat, null, {
      ...(requestContext || {}),
      ...(presentationFormat === "pdf"
        ? { pdfPresentation: presentation }
        : { excelPresentation: presentation }),
      documentTitle: `${presentation === "internal" ? "Internal Release" : "External Submission"} BOQ ${presentationFormat === "pdf" ? "PDF" : "Excel"}`,
    });
  };

  const beginScopedExport = (format) => {
    setPresentationFormat(format);
    setScope("visible");
    setExportError("");
    const snapshot = getExportRequestContext?.("all") ?? null;
    if (!snapshot) {
      setExportError("BOQ export data is unavailable.");
      return;
    }
    setScopeItems(snapshot.items || []);
    setSelectedIds((snapshot.items || []).filter((item) => !item.hidden).map((item, index) => `index:${index}`));
    scopeDialogRef.current?.showModal();
  };

  const continueToPresentation = () => {
    try {
      const context = getExportRequestContext?.(scope, selectedIds) ?? null;
      setScopedContext(context);
      scopeDialogRef.current?.close();
      pdfPresentationDialogRef.current?.showModal();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Unable to prepare this BOQ selection.");
    }
  };

  return (
    <>
      <section className="export-bar" aria-label="Export actions">
        <span>Shareable outputs</span>
        <div>
          <button
            className="button-secondary"
            onClick={() => beginScopedExport("pdf")}
          >
            Export PDF
          </button>
          <button className="button-secondary" onClick={() => beginScopedExport("excel")}>Export Excel</button>
          {canExportProjectBrief && (
            <button
              className="button-secondary"
              onClick={() => requestExport(
                "pdf",
                null,
                getProjectBriefExportContext?.() || null
              )}
            >
              Download Project Brief
            </button>
          )}
        </div>
      </section>
      <dialog className="pdf-presentation-dialog" ref={scopeDialogRef} aria-labelledby="boq-export-scope-title">
        <div className="pdf-presentation-dialog__content">
          <div className="acknowledgement-dialog__eyebrow">BOQ {presentationFormat === "pdf" ? "PDF" : "Excel"} scope</div>
          <h2 id="boq-export-scope-title">Choose items to export</h2>
          <fieldset className="boq-export-scopes">
            {[["visible", "All visible / active items"], ["selected", "Selected line items only"], ["hidden", "Hidden items only"], ["all", "All items, including hidden items"]].map(([value, label]) => <label key={value}><input type="radio" name="boq-export-scope" checked={scope === value} onChange={() => setScope(value)} />{label}</label>)}
          </fieldset>
          {scope === "selected" && <fieldset className="boq-export-item-selection"><legend>Select BOQ lines</legend>{scopeItems.map((item, index) => { const itemKey = `index:${index}`; return <label key={item.id || itemKey}><input type="checkbox" checked={selectedIds.includes(itemKey)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, itemKey])] : current.filter((id) => id !== itemKey))} />{item.name || `Item ${index + 1}`}{item.hidden ? " · Hidden" : ""}</label>; })}</fieldset>}
          <div className="pdf-presentation-dialog__footer">
            <button type="button" className="button-primary" onClick={continueToPresentation}>Continue</button>
            <button type="button" className="button-secondary" onClick={() => scopeDialogRef.current?.close()}>Cancel</button>
          </div>
        </div>
      </dialog>
      <dialog
        className="pdf-presentation-dialog"
        ref={pdfPresentationDialogRef}
        aria-labelledby="pdf-presentation-title"
      >
        <div className="pdf-presentation-dialog__content">
          <div className="acknowledgement-dialog__eyebrow">BOQ {presentationFormat === "pdf" ? "PDF" : "Excel"} format</div>
          <h2 id="pdf-presentation-title">Choose a {presentationFormat === "pdf" ? "PDF" : "Excel"} presentation</h2>
          <p>Scope: {scopedContext?.version?.exportLabel || scopedContext?.exportScopeLabel}. Select a release mode for this item set.</p>
          <div className="pdf-presentation-options">
            <article>
              <h3>Internal Release</h3>
              <p>Detailed internal company document with available pricing build-ups and calculations.</p>
              <button className="button-primary" type="button" onClick={() => requestPresentationExport("internal")}>
                Prepare Internal Release {presentationFormat === "pdf" ? "PDF" : "Excel"}
              </button>
            </article>
            <article>
              <h3>External Submission</h3>
              <p>Clean BOQ for clients, contractors, or tenders without internal cost build-ups.</p>
              <button className="button-primary" type="button" onClick={() => requestPresentationExport("external")}>
                Prepare External Submission {presentationFormat === "pdf" ? "PDF" : "Excel"}
              </button>
            </article>
          </div>
          <div className="pdf-presentation-dialog__footer">
            <button className="button-secondary" type="button" onClick={() => pdfPresentationDialogRef.current?.close()}>
              Cancel
            </button>
          </div>
        </div>
      </dialog>
      {exportError && (
        <p className="export-controls__error" role="alert">
          {exportError}
        </p>
      )}

      <dialog
        className="acknowledgement-dialog"
        ref={dialogRef}
        aria-labelledby="acknowledgement-title"
        aria-describedby="acknowledgement-intro"
        onClose={closeAcknowledgement}
      >
        <div className="acknowledgement-dialog__content">
          <div className="acknowledgement-dialog__eyebrow">Thapello Rates Intelligence</div>
          <h2 id="acknowledgement-title">
            Before you download {pendingExport?.requestContext?.documentTitle
              ? `your ${pendingExport.requestContext.documentTitle}`
              : "your BOQ report"}
          </h2>
          <p id="acknowledgement-intro">
            Thapello Rates Intelligence is a tool designed to assist with construction pricing, calculations, and cost intelligence. You remain responsible for reviewing the information you supply, including descriptions, quantities, rates, scope, and other project details, and for ensuring that you are authorised to use and share that information.
          </p>
          <p>
            Your report may contain values you supplied as well as values calculated, suggested, or estimated by Thapello using the information and methods available to the application. These should not be assumed to be independently verified market rates, supplier quotations, certified quantities, or professional QS assessments unless explicitly supported by appropriate evidence.
          </p>
          <p>
            Please review the report and obtain supporting quotations, evidence, or professional review where appropriate. Downloading the report does not certify that the BOQ is complete, accurate, market-verified, or suitable for every intended use.
          </p>
          <p className="acknowledgement-dialog__confirmation">
            By selecting <strong>I Agree &amp; Download</strong>, you confirm that you have read and understood this acknowledgement and wish to proceed with the download.
          </p>
          <div className="acknowledgement-dialog__footer">
            <div>
              <button className="button-secondary" type="button" onClick={() => dialogRef.current?.close()}>
                Cancel
              </button>
              <button className="button-primary" type="button" onClick={confirmDownload}>
                I Agree &amp; Download
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
});

export default ExportControls;
