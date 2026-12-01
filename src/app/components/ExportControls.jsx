"use client";

import { useEffect, useRef, useState } from "react";

export default function ExportControls({ exportPDF, exportExcel }) {
  const [pendingExport, setPendingExport] = useState(null);
  const dialogRef = useRef(null);
  const pendingExportRef = useRef(null);
  const downloadStartedRef = useRef(false);
  const closingForDownloadRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (pendingExportRef.current && dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [pendingExport]);

  const requestExport = (format) => {
    if (pendingExportRef.current || dialogRef.current?.open) return;
    downloadStartedRef.current = false;
    pendingExportRef.current = format;
    setPendingExport(format);
  };

  const closeAcknowledgement = () => {
    if (closingForDownloadRef.current) {
      closingForDownloadRef.current = false;
      return;
    }
    pendingExportRef.current = null;
    setPendingExport(null);
  };

  const confirmDownload = () => {
    const format = pendingExportRef.current;
    if (
      !format ||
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

    if (format === "pdf") exportPDF();
    else if (format === "excel") exportExcel();
  };

  return (
    <>
      <section className="export-bar" aria-label="Export actions">
        <span>Shareable outputs</span>
        <div>
          <button className="button-secondary" onClick={() => requestExport("pdf")}>Export PDF</button>
          <button className="button-secondary" onClick={() => requestExport("excel")}>Export Excel</button>
        </div>
      </section>

      <dialog
        className="acknowledgement-dialog"
        ref={dialogRef}
        aria-labelledby="acknowledgement-title"
        aria-describedby="acknowledgement-intro"
        onClose={closeAcknowledgement}
      >
        <div className="acknowledgement-dialog__content">
          <div className="acknowledgement-dialog__eyebrow">Thapello Rates Intelligence</div>
          <h2 id="acknowledgement-title">Before you download your BOQ report</h2>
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
}
