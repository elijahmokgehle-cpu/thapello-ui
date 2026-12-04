import { summarizeBoqFinancials } from "../lib/boq/summarizeBoqFinancials";

function formatAmount(amount, currency) {
  return Number.isFinite(amount)
    ? `${currency}${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "Not available";
}

function amountLabel(result, currency) {
  if (!result) return "Not available";
  const value = formatAmount(result.amount, currency);
  return result.status === "partial" ? `${value} · partial / provisional` : value;
}

function FinancialSummaryBlock({ title, summary, currency }) {
  const rows = [
    { label: "Currently calculable material costs", value: amountLabel(summary.materialCost, currency) },
    { label: "Currently calculable labour costs", value: amountLabel(summary.labourCost, currency) },
    { label: "Currently calculable other costs", value: amountLabel(summary.otherCost, currency) },
    { label: "Currently calculable margin", value: amountLabel(summary.margin, currency) },
    { label: "Manual-rate amount before margin", value: summary.manualRateItemCount === 0 ? "No manual-rate items" : summary.manualRateAmount ? amountLabel(summary.manualRateAmount, currency) : "Not currently calculable" },
    { label: "Total excluding VAT", value: amountLabel(summary.excludingVat, currency), emphasis: true },
    { label: `VAT (${summary.vatRatePercent ?? DEFAULT_VAT_RATE_PERCENT}%)`, value: summary.vatConfigured ? formatAmount(summary.vatAmount, currency) : "Not configured" },
    { label: "Total including VAT", value: summary.vatConfigured ? amountLabel(summary.includingVat, currency) : "Not calculated · VAT not configured", emphasis: true },
  ];
  return (
    <section className="boq-financial-summary" aria-label={title}>
      <div className="boq-financial-summary__heading">
        <div><span>Financial summary</span><h3>{title}</h3></div>
        <p>{summary.outstandingItems.length ? "Partial calculated amounts; unresolved rows are not treated as zero-cost." : "Calculated from current BOQ inputs."}</p>
      </div>
      <p className="boq-financial-summary__counts">
        Items: {summary.counts.complete} complete · {summary.counts.provisional} provisional · {summary.counts.incomplete} incomplete · {summary.counts.invalid} invalid
      </p>
      <dl className="boq-financial-summary__rows">
        {rows.map(({ label, value, emphasis }) => <div className={emphasis ? "boq-financial-summary__row boq-financial-summary__row--emphasis" : "boq-financial-summary__row"} key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {summary.outstandingItems.length > 0 && <div className="boq-financial-summary__outstanding"><strong>Outstanding items</strong><ul>{summary.outstandingItems.map((item) => <li key={item.id ?? item.index}>Row {item.index + 1}: {item.name || "Unnamed item"} · {item.classification}</li>)}</ul></div>}
      {!summary.arithmeticValid && <p role="alert" className="boq-financial-summary__error">A calculation overflow prevents the BOQ totals from being displayed.</p>}
    </section>
  );
}

const DEFAULT_VAT_RATE_PERCENT = 15;

export default function BoqFinancialSummary({ items = [], currency = "R" }) {
  const visible = items.filter((item) => !item.hidden);
  const hidden = items.filter((item) => item.hidden);
  const all = [...visible, ...hidden];
  return <div className="boq-financial-summaries">
    <FinancialSummaryBlock title="Visible BOQ items" summary={summarizeBoqFinancials(visible)} currency={currency} />
    {hidden.length > 0 && <FinancialSummaryBlock title="Hidden items subtotal" summary={summarizeBoqFinancials(hidden)} currency={currency} />}
    {hidden.length > 0 && <FinancialSummaryBlock title="All items total (visible and hidden)" summary={summarizeBoqFinancials(all)} currency={currency} />}
  </div>;
}
