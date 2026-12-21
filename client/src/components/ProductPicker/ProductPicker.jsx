import { forwardRef, useMemo, useState } from "react";
import Icon from "../Icon/Icon.jsx";
import { money } from "../../utils/format.js";
import { toast } from "../../store/toastStore.js";
import "./productPicker.css";

// Search box (Enter adds an exact barcode/SKU match or the only result), category chips and product tiles.
// Happy-hour prices show struck through. `products` should come from GET /api/products.
const ProductPicker = forwardRef(function ProductPicker({ products, categories, loading, currency, onPick }, searchRef) {
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products || []).filter(
      (p) =>
        (!categoryId || p.categoryId === categoryId) &&
        (!q || p.name.toLowerCase().includes(q) || p.barcode === q || (p.sku || "").toLowerCase() === q),
    );
  }, [products, search, categoryId]);

  const onKey = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = (products || []).find((p) => p.barcode === q || (p.sku || "").toLowerCase() === q);
    const hit = exact || (list.length === 1 ? list[0] : null);
    if (hit) {
      onPick(hit);
      setSearch("");
    } else {
      toast.info(list.length ? "Several matches: tap the one you want." : "No product matches that.");
    }
  };

  return (
    <section className="picker">
      <div className="picker-search">
        <Icon name="search" />
        <input
          ref={searchRef}
          className="input"
          placeholder="Search by name, or scan a barcode and press Enter (F2)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={onKey}
          autoFocus
        />
      </div>
      <div className="picker-cats">
        <button className={`chip ${!categoryId ? "active" : ""}`} onClick={() => setCategoryId("")}>All</button>
        {(categories || []).map((c) => (
          <button key={c.id} className={`chip ${categoryId === c.id ? "active" : ""}`} onClick={() => setCategoryId(c.id)}>
            {c.name}
          </button>
        ))}
      </div>

      {loading && !products ? (
        <div className="loading-block"><div className="spinner" /></div>
      ) : list.length === 0 ? (
        <div className="card empty">
          <Icon name="box" />
          <h3>{products?.length ? "No matches" : "No products yet"}</h3>
          <p>{products?.length ? "Try another search or category." : "Add products under Products to start selling."}</p>
        </div>
      ) : (
        <div className="product-grid">
          {list.map((p) => {
            const out = p.trackStock && p.stockQty <= 0;
            const low = p.trackStock && !out && p.stockQty <= p.reorderLevel;
            const deal = p.happyHour && p.effectivePrice < p.price;
            return (
              <button key={p.id} className={`product-tile ${out ? "out" : ""} ${deal ? "deal" : ""}`} onClick={() => onPick(p)} disabled={out}>
                {deal && <span className="pt-deal">−{p.happyHour.percentOff}%</span>}
                <span className="pt-name">{p.name}</span>
                <span className="pt-price">
                  {money(deal ? p.effectivePrice : p.price, currency)}
                  {deal && <s>{money(p.price, currency)}</s>}
                </span>
                {p.trackStock && (
                  <span className={`pt-stock ${out ? "danger-text" : low ? "warn" : ""}`}>
                    {out ? "Out of stock" : `${p.stockQty} ${p.unit}`}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
});

export default ProductPicker;

// Banner for whichever happy hours are running, derived from the product list.
export function HappyHourBanner({ products }) {
  const running = new Map();
  (products || []).forEach((p) => p.happyHour && running.set(p.happyHour.id, p.happyHour));
  if (running.size === 0) return null;
  return (
    <div className="hh-banner">
      <Icon name="clock" />
      {[...running.values()].map((h) => (
        <span key={h.id}>
          <strong>{h.name}</strong> · {h.percentOff}% off {h.startTime === h.endTime ? "all day" : `until ${h.endTime}`}
        </span>
      ))}
    </div>
  );
}
