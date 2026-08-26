"use client";

import { useState } from "react";
import { getPricingRequestStatus, summarizePricingRequests } from "../lib/boq/buildPricingRequest";

export default function BOQEditor({ boq, updateItem, addItem, deleteItem, currency }) {
  const [activePricingIndex, setActivePricingIndex] = useState(null);
  const requestSummary = summarizePricingRequests(boq);
  const units = [
    "m²",
    "m³",
    "m",
    "kg",
    "tons",
    "pcs",
    "item",
  ];

  if (!boq || boq.length === 0) return null;

  return (
    <>
      {requestSummary.requested > 0 && (
        <div className="boq-request-summary" aria-live="polite">
          <strong>Pricing Requests</strong>
          <span>{requestSummary.completed} of {requestSummary.requested} priced</span>
          {requestSummary.requiringPricing > 0 ? (
            <span className="boq-request-summary__pending">
              {requestSummary.requiringPricing} requiring pricing
            </span>
          ) : (
            <span className="boq-request-summary__complete">All requests priced</span>
          )}
        </div>
      )}
      <table
        border="1"
        cellPadding="10"
        style={{
          width: "100%",
          borderCollapse: "collapse",
        }}
      >
        <thead>
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Unit</th>
            <th>Material Rate</th>
            <th>Labour Rate</th>
            <th>Other Cost</th>
            <th>Base Rate</th>
            <th>Proposed Margin %</th>
            <th>Margin Amount</th>
            <th>Selling Rate</th>
            <th>Total</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          {boq.map((item, index) => (
            <tr
              key={index}
              style={
                activePricingIndex === index
                  ? { backgroundColor: "#fff8e1" }
                  : undefined
              }
            >
              <td>
                {item.pricingRequest && (
                  <div style={{ marginBottom: "8px" }}>
                    <strong>Pricing Request</strong>
                    <span
                      className={`pricing-status pricing-status--${getPricingRequestStatus(item)
                        .toLowerCase()
                        .replaceAll(" ", "-")}`}
                    >
                      {getPricingRequestStatus(item)}
                    </span>
                    <div>{item.pricingRequest.description || item.name}</div>
                    <div>
                      {item.pricingRequest.quantity ?? item.qty ?? "-"} {item.pricingRequest.unit || item.unit || ""}
                    </div>
                  </div>
                )}
                <input
                  value={item.name}
                  onChange={(e) => updateItem(index, "name", e.target.value)}
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.qty ?? ""}
                  onChange={(e) => updateItem(index, "qty", e.target.value)}
                />
              </td>

              <td>
                <select
                  value={item.unit ?? ""}
                  onChange={(e) => updateItem(index, "unit", e.target.value)}
                >
                  <option value="">Select unit</option>
                  {units.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.materialRate ?? ""}
                  onChange={(e) =>
                    updateItem(index, "materialRate", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.labourRate ?? ""}
                  onChange={(e) =>
                    updateItem(index, "labourRate", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.otherCost ?? ""}
                  onChange={(e) =>
                    updateItem(index, "otherCost", e.target.value)
                  }
                />
              </td>

              <td>
                {item.baseRate !== undefined ? (
                  Number(item.baseRate).toFixed(2)
                ) : item.pricingRequest ? (
                  <button onClick={() => setActivePricingIndex(index)}>
                    {activePricingIndex === index
                      ? "Pricing In Progress"
                      : "Complete Pricing"}
                  </button>
                ) : (
                  "Pricing Required"
                )}
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.marginPercent ?? ""}
                  onChange={(e) =>
                    updateItem(index, "marginPercent", e.target.value)
                  }
                />
              </td>

              <td>
                {item.marginAmount !== undefined
                  ? Number(item.marginAmount).toFixed(2)
                  : "-"}
              </td>

              <td>
                {item.rate !== undefined ? (
                  <input
                    type="number"
                    min="0"
                    value={item.rate}
                    onChange={(e) => updateItem(index, "rate", e.target.value)}
                  />
                ) : (
                  "Pricing Required"
                )}
              </td>

              <td>
                {currency}
                {Number(item.total || 0).toFixed(2)}
              </td>

              <td>
                <button onClick={() => deleteItem(index)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ marginTop: "20px" }}>
        <button onClick={addItem}>Add BOQ Item</button>
      </div>
    </>
  );
}
