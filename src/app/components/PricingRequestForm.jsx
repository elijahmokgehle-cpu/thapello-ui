"use client";

export default function PricingRequestForm({
  description,
  quantity,
  unit,
  setDescription,
  setQuantity,
  setUnit,
  addPricingRequest,
  maxItemsReached = false,
}) {
  return (
    <section className="rate-entry" aria-labelledby="rate-entry-title">
      <div className="rate-entry__eyebrow"><span className="pulse-dot" /> Custom scope item</div>
      <h2 id="rate-entry-title">Add a custom item to measure and price</h2>
      <p className="rate-entry__hint">
        Enter the item once. Its description, known quantity and unit become the BOQ row inputs.
      </p>
      <form
        className="rate-entry__form"
        onSubmit={(event) => {
          event.preventDefault();
          addPricingRequest();
        }}
      >
        <input
          className="rate-entry__description"
          aria-label="Construction item or pricing request"
          placeholder="Type a construction item or pricing request..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="rate-entry__details">
          <input
            type="number"
            min="0"
            step="any"
            aria-label="Quantity"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <select
            aria-label="Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          >
            <option value="">Select unit</option>
            <option value="m²">m²</option>
            <option value="m³">m³</option>
            <option value="m">m</option>
            <option value="kg">kg</option>
            <option value="tons">tons</option>
            <option value="pcs">pcs</option>
            <option value="No.">No.</option>
            <option value="t">t</option>
            <option value="item">item</option>
          </select>
          <button type="submit" disabled={maxItemsReached}>{maxItemsReached ? "50-item limit reached" : <>Start pricing review <span aria-hidden="true">→</span></>}</button>
        </div>
        {maxItemsReached && <p role="status">Create a separate document or work package for additional line items.</p>}
      </form>
    </section>
  );
}
