"use client";

export default function IntelligencePreviewPanel({ analysis }) {
  if (!analysis) {
    return null;
  }

  const {
    constructionComplexity,
    costLevel,
    labourIntensity,
    materialProfile,
    recommendations,
  } = analysis;

  return (
    <section className="intelligence-preview" aria-labelledby="intelligence-preview-title">
      <div className="subsection-heading">
        <h3 id="intelligence-preview-title">Intelligence assessment</h3>
        <span>Derived context</span>
      </div>

      <div className="intelligence-preview__stat">
        <strong>Construction Complexity:</strong>
        <div>{constructionComplexity || "N/A"}</div>
      </div>

      <div className="intelligence-preview__stat">
        <strong>Cost Level:</strong>
        <div>{costLevel || "N/A"}</div>
      </div>

      <div className="intelligence-preview__stat">
        <strong>Labour Intensity:</strong>
        <div>{labourIntensity || "N/A"}</div>
      </div>

      <div className="intelligence-preview__stat">
        <strong>Material Profile:</strong>
        <ul>
          {(materialProfile || []).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      <div className="intelligence-preview__stat intelligence-preview__recommendations">
        <strong>Recommendations:</strong>
        <ul>
          {(recommendations || []).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
