import { summarizeBoqFinancials } from "../lib/boq/summarizeBoqFinancials";

function formatAmount(amount, currency) {
  return Number.isFinite(amount)
    ? `${currency}${amount.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : "Not available";
}

function amountLabel(result, currency) {
  if (!result) return "Not available";
  const formatted = formatAmount(result.amount, currency);
  return result.status === "provisional"
    ? `${formatted} · provisional`
    : formatted;
}

export default function BoqFinancialSummary({ items = [], currency = "R" }) {
  const summary = summarizeBoqFinancials(items);
  const rows = [
    { label: "Total material cost", value: amountLabel(summary.materialCost, currency) },
    { label: "Total labour cost", value: amountLabel(summary.labourCost, currency) },
    { label: "Total other cost", value: amountLabel(summary.otherCost, currency) },
    { label: "Total margin", value: amountLabel(summary.margin, currency) },
    {
      label: "Total manual-rate amount (before margin)",
      value: summary.manualRateAmount
        ? amountLabel(summary.manualRateAmount, currency)
        : "Not applicable",
    },
    {
      label: "Total excluding VAT",
      value: amountLabel(summary.excludingVat, currency),
      emphasis: true,
    },
    {
      label: "Total VAT",
      value: summary.vatConfigured
        ? formatAmount(summary.vatAmount, currency)
        : "Not configured",
    },
    {
      label: "Total including VAT",
      value: summary.vatConfigured
        ? amountLabel(summary.includingVat, currency)
        : "Not calculated · VAT not configured",
      emphasis: true,
    },
  ];

  return (
    <section className="boq-financial-summary" aria-labelledby="boq-financial-summary-title">
      <div className="boq-financial-summary__heading">
        <div>
          <span>Financial summary</span>
          <h3 id="boq-financial-summary-title">BOQ totals</h3>
        </div>
        <p>
          {summary.classification === "complete"
            ? "Calculated from the current BOQ inputs."
            : summary.classification === "invalid"
              ? "One or more inputs are invalid; a reliable total is unavailable."
              : "Known values are provisional until all BOQ inputs are complete."}
        </p>
      </div>
      <dl className="boq-financial-summary__rows">
        {rows.map(({ label, value, emphasis }) => (
          <div
            className={emphasis ? "boq-financial-summary__row boq-financial-summary__row--emphasis" : "boq-financial-summary__row"}
            key={label}
          >
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {summary.outstandingItems.length > 0 && (
        <div className="boq-financial-summary__outstanding" aria-live="polite">
          <strong>Outstanding items</strong>
          <ul>
            {summary.outstandingItems.map((item) => (
              <li key={item.id ?? item.index}>
                Row {item.index + 1}: {item.name || "Unnamed item"} — {item.classification}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!summary.arithmeticValid && (
        <p role="alert" className="boq-financial-summary__error">
          A calculation overflow prevents the BOQ totals from being displayed.
        </p>
      )}
    </section>
  );
}
