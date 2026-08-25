"use client";

export default function PricingRequestForm({
  description,
  quantity,
  unit,
  setDescription,
  setQuantity,
  setUnit,
  addPricingRequest,
}) {
  return (
    <section style={{ marginTop: "20px", marginBottom: "20px" }}>
      <h2>What would you like to price?</h2>
      <div style={{ display: "grid", gap: "10px" }}>
        <input
          placeholder="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <input
          type="number"
          min="0"
          placeholder="Quantity"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <select value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="">Select unit</option>
          <option value="m²">m²</option>
          <option value="m³">m³</option>
          <option value="m">m</option>
          <option value="kg">kg</option>
          <option value="tons">tons</option>
          <option value="pcs">pcs</option>
          <option value="item">item</option>
        </select>
        <button onClick={addPricingRequest}>Add Pricing Request</button>
      </div>
    </section>
  );
}