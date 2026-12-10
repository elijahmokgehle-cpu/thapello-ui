import { amountCents } from "./costReportingModel.js";

function eventDay(value) {
  if (typeof value === "string") return value.slice(0, 10);
  return value?.toDate instanceof Function ? value.toDate().toISOString().slice(0, 10) : "";
}

function inPeriod(date, startDate, endDate) {
  const day = eventDay(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && (!startDate || day >= startDate) && (!endDate || day <= endDate);
}

function centsToNumber(cents) {
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}

export function buildCostReportCharts({ report, records = [], expenses = [], perspective = report?.perspective || "contractor" } = {}) {
  if (!report?.projectId) return [];
  const charts = [];
  const projectRecords = records.filter((record) => record.projectId === report.projectId);
  const projectExpenses = expenses.filter((expense) => expense.projectId === report.projectId);
  const period = report.period || {};
  const currency = report.project?.currency || "R";

  const categoryValues = Object.entries(period.periodExpenditureByCategory || {})
    .filter(([, cents]) => Number.isSafeInteger(cents))
    .map(([label, cents]) => ({ label, values: [cents / 100] }));
  if (categoryValues.length) charts.push({ id: "expenditure-category", title: "Expenditure by category", unit: currency, series: [{ label: "Recorded outflow", color: "#236b5c" }], rows: categoryValues });

  const periodInvoices = projectRecords.filter((record) => record.kind === "invoice" && record.status === "issued" && inPeriod(record.snapshot?.invoiceDate, period.startDate, period.endDate)).map((record) => amountCents(record.snapshot?.finance?.total));
  const periodPayments = projectRecords.filter((record) => record.kind === "payment" && record.status === "recorded" && inPeriod(record.snapshot?.date, period.startDate, period.endDate)).map((record) => amountCents(record.snapshot?.amount));
  const safeSum = (values) => values.length && values.every(Number.isSafeInteger) ? values.reduce((sum, value) => Number.isSafeInteger(sum + value) ? sum + value : NaN, 0) : null;
  const invoiceTotal = safeSum(periodInvoices);
  const paymentTotal = safeSum(periodPayments);
  const invoiced = invoiceTotal === null ? null : centsToNumber(invoiceTotal);
  const paid = paymentTotal === null ? null : centsToNumber(paymentTotal);
  if (invoiceTotal !== null || paymentTotal !== null) {
    charts.push({
      id: "invoiced-payments", title: perspective === "client" ? "Invoiced versus payments made" : "Invoiced versus payments received", unit: currency,
      series: [{ label: "Invoiced", color: "#315f8c" }, { label: perspective === "client" ? "Payments made" : "Payments received", color: "#236b5c" }],
      rows: [{ label: "Selected period", values: [invoiced, paid] }],
    });
  }

  const cashFlow = new Map();
  for (const expense of projectExpenses) {
    if (!inPeriod(expense.date, period.startDate, period.endDate) || !Number.isSafeInteger(expense.amountCents)) continue;
    const month = eventDay(expense.date).slice(0, 7);
    const row = cashFlow.get(month) || { label: month, values: [0, 0] };
    row.values[0] += expense.amountCents / 100;
    cashFlow.set(month, row);
  }
  for (const record of projectRecords) {
    if (record.kind !== "payment" || record.status !== "recorded" || !inPeriod(record.snapshot?.date, period.startDate, period.endDate)) continue;
    const cents = amountCents(record.snapshot?.amount);
    if (!Number.isSafeInteger(cents)) continue;
    const month = eventDay(record.snapshot.date).slice(0, 7);
    const row = cashFlow.get(month) || { label: month, values: [0, 0] };
    row.values[1] += cents / 100;
    cashFlow.set(month, row);
  }
  const cashFlowRows = [...cashFlow.values()].sort((a, b) => a.label.localeCompare(b.label));
  if (cashFlowRows.length) charts.push({
    id: "monthly-cash-flow", title: "Monthly cash flow", unit: currency,
    series: [{ label: "Expenditure", color: "#c66a35" }, { label: perspective === "client" ? "Payments made" : "Payments received", color: "#236b5c" }],
    rows: cashFlowRows,
  });

  const boqRows = (report.boqItems || [])
    .filter((item) => item.progressEntryCount > 0 && Number.isFinite(item.contractQuantity) && item.contractQuantity > 0 && Number.isFinite(item.actualQuantity))
    .map((item) => ({ label: item.itemNumber || item.description, values: [Math.min(item.contractQuantity, Math.max(0, item.actualQuantity)), item.contractQuantity] }));
  if (boqRows.length) charts.push({
    id: "boq-progress", title: "BOQ progress and remaining work", unit: "quantity",
    series: [{ label: "Completed", color: "#236b5c" }, { label: "Contract quantity", color: "#315f8c" }], rows: boqRows,
  });

  if (Number.isSafeInteger(report.retentionWithheldCents) && Number.isSafeInteger(report.retentionReleasedCents) && report.sourceCounts?.certifiedCertificates > 0) charts.push({
    id: "retention-position", title: "Retention withheld versus released", unit: currency,
    series: [{ label: "Withheld", color: "#315f8c" }, { label: "Released", color: "#236b5c" }],
    rows: [{ label: "Cumulative project retention", values: [report.retentionWithheldCents / 100, report.retentionReleasedCents / 100] }],
  });

  // Contract/claim/retention charts are omitted until their underlying source data exists.
  return charts.map((chart) => ({ ...chart, periodLabel: `${period.startDate || "All dates"} to ${period.endDate || "Present"}` }));
}
