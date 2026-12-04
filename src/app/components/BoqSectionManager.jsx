"use client";

import { useState } from "react";

export default function BoqSectionManager({ sections = [], onAddSection, disabled = false }) {
  const [label, setLabel] = useState("");
  const submit = (event) => {
    event.preventDefault();
    const value = label.trim();
    if (!value) return;
    onAddSection(value);
    setLabel("");
  };
  return <section className="boq-section-manager" aria-label="BOQ sections">
    <h3>Sections</h3>
    {sections.length > 0
      ? <ul>{sections.map((section) => <li key={section.id}>{section.label}</li>)}</ul>
      : <p>No sections have been added.</p>}
    <form className="boq-section-form" onSubmit={submit}>
      <label>Add section<input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={100} placeholder="e.g. External works" /></label>
      <button type="submit" className="button-secondary" disabled={disabled || !label.trim()}>Add section</button>
    </form>
  </section>;
}
