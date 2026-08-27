"use client";

export default function ExportControls({ exportPDF, exportExcel }) {
  return (
    <section className="export-bar" aria-label="Export actions">
      <span>Shareable outputs</span>
      <div>
        <button className="button-secondary" onClick={exportPDF}>Export PDF</button>
        <button className="button-secondary" onClick={exportExcel}>Export Excel</button>
      </div>
    </section>
  );
}
