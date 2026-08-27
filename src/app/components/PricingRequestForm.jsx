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
    <section className="rate-entry" aria-labelledby="rate-entry-title">
      <div className="rate-entry__eyebrow"><span className="pulse-dot" /> Primary workflow</div>
      <h2 id="rate-entry-title">What do you want to price?</h2>
      <p className="rate-entry__hint">
        Describe a construction item to begin a controlled pricing review.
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
            <option value="item">item</option>
          </select>
          <button type="submit">Start pricing review <span aria-hidden="true">→</span></button>
        </div>
      </form>
    </section>
  );
}