"use client";

export default function BOQEditor({ boq, updateItem, addItem, deleteItem, currency }) {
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
            <tr key={index}>
              <td>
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
                {item.baseRate !== undefined
                  ? Number(item.baseRate).toFixed(2)
                  : "Pricing Required"}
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
