import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import Receipt from "../../../components/Receipt/Receipt.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import useCartStore from "../../../store/cartStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import { PAYMENT_METHODS } from "../../../config/businessTypes.js";
import "./sell.css";

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export default function Sell() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const cart = useCartStore();
  const products = useAsync(() => api("/api/products"), [business.id]);
  const categories = useAsync(() => api("/api/categories"), [business.id]);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products.data || []).filter(
      (p) =>
        (!categoryId || p.categoryId === categoryId) &&
        (!q || p.name.toLowerCase().includes(q) || p.barcode === q || (p.sku || "").toLowerCase() === q),
    );
  }, [products.data, search, categoryId]);

  const add = (p) => {
    const inCart = cart.items.find((i) => i.productId === p.id)?.qty || 0;
    if (p.trackStock && inCart + 1 > p.stockQty) {
      toast.error(p.stockQty <= 0 ? `${p.name} is out of stock.` : `Only ${p.stockQty} ${p.unit} of ${p.name} in stock.`);
      return;
    }
    cart.addItem(p);
  };

  const changeQty = (item, qty) => {
    if (item.trackStock) {
      const p = products.data?.find((x) => x.id === item.productId);
      const stock = p ? p.stockQty : item.stockQty;
      if (qty > stock) {
        toast.error(`Only ${stock} ${item.unit} of ${item.name} in stock.`);
        qty = stock;
      }
    }
    cart.setQty(item.productId, qty);
  };

  const onSearchKey = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = (products.data || []).find((p) => p.barcode === q || (p.sku || "").toLowerCase() === q);
    const hit = exact || (list.length === 1 ? list[0] : null);
    if (hit) {
      add(hit);
      setSearch("");
    } else {
      toast.info(list.length ? "Several matches: tap the one you want." : "No product matches that.");
    }
  };

  const subtotal = round2(cart.items.reduce((a, i) => a + i.price * i.qty, 0));
  const discount = Math.min(round2(Number(cart.discount) || 0), subtotal);
  const tax = round2(((subtotal - discount) * (business.taxRate || 0)) / 100);
  const total = round2(subtotal - discount + tax);
  const itemCount = cart.items.reduce((a, i) => a + i.qty, 0);

  const onSold = (sale) => {
    cart.clearCart();
    setCheckingOut(false);
    setReceipt(sale);
    products.reload();
  };

  return (
    <div className="register">
      <section className="register-products">
        <div className="register-search">
          <Icon name="search" />
          <input
            ref={searchRef}
            className="input"
            placeholder="Search by name, or scan a barcode and press Enter (F2)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={onSearchKey}
            autoFocus
          />
        </div>
        <div className="register-cats">
          <button className={`chip ${!categoryId ? "active" : ""}`} onClick={() => setCategoryId("")}>All</button>
          {(categories.data || []).map((c) => (
            <button key={c.id} className={`chip ${categoryId === c.id ? "active" : ""}`} onClick={() => setCategoryId(c.id)}>
              {c.name}
            </button>
          ))}
        </div>

        {products.loading && !products.data ? (
          <div className="loading-block"><div className="spinner" /></div>
        ) : list.length === 0 ? (
          <div className="card empty">
            <Icon name="box" />
            <h3>{products.data?.length ? "No matches" : "No products yet"}</h3>
            <p>{products.data?.length ? "Try another search or category." : "Add products under Products to start selling."}</p>
          </div>
        ) : (
          <div className="product-grid">
            {list.map((p) => {
              const out = p.trackStock && p.stockQty <= 0;
              const low = p.trackStock && !out && p.stockQty <= p.reorderLevel;
              return (
                <button key={p.id} className={`product-tile ${out ? "out" : ""}`} onClick={() => add(p)} disabled={out}>
                  <span className="pt-name">{p.name}</span>
                  <span className="pt-price">{money(p.price, cur)}</span>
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

      <aside className="register-cart card">
        <div className="cart-head">
          <h3>Current sale</h3>
          {cart.items.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={cart.clearCart}>
              <Icon name="trash" /> Clear
            </button>
          )}
        </div>

        <div className="cart-lines">
          {cart.items.length === 0 ? (
            <div className="empty">
              <Icon name="cart" />
              <p>Tap a product or scan a barcode to add it.</p>
            </div>
          ) : (
            cart.items.map((i) => (
              <div className="cart-line" key={i.productId}>
                <div className="cl-info">
                  <strong>{i.name}</strong>
                  <span className="muted small">{money(i.price, cur)} each</span>
                </div>
                <div className="qty">
                  <button className="btn btn-icon btn-sm" onClick={() => changeQty(i, i.qty - 1)} aria-label={`Less ${i.name}`}>
                    <Icon name="minus" />
                  </button>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    value={i.qty}
                    onChange={(e) => changeQty(i, Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                    aria-label={`Quantity of ${i.name}`}
                  />
                  <button className="btn btn-icon btn-sm" onClick={() => changeQty(i, i.qty + 1)} aria-label={`More ${i.name}`}>
                    <Icon name="plus" />
                  </button>
                </div>
                <span className="cl-total num">{money(i.price * i.qty, cur)}</span>
              </div>
            ))
          )}
        </div>

        <div className="cart-foot">
          <div className="cart-extra">
            <input
              className="input"
              placeholder="Customer name (optional)"
              value={cart.customerName}
              onChange={(e) => cart.setCustomerName(e.target.value)}
            />
            <div className="discount">
              <label htmlFor="disc" className="small muted">Discount</label>
              <input
                id="disc"
                className="input"
                type="number"
                min="0"
                step="0.01"
                value={cart.discount || ""}
                placeholder="0"
                onChange={(e) => cart.setDiscount(e.target.value)}
              />
            </div>
          </div>
          <div className="totals">
            <div><span>Subtotal · {itemCount} item{itemCount === 1 ? "" : "s"}</span><span className="num">{money(subtotal, cur)}</span></div>
            {discount > 0 && <div><span>Discount</span><span className="num">− {money(discount, cur)}</span></div>}
            {tax > 0 && <div><span>Tax ({business.taxRate}%)</span><span className="num">{money(tax, cur)}</span></div>}
            <div className="grand"><span>Total</span><span className="num">{money(total, cur)}</span></div>
          </div>
          <button
            className="btn btn-accent btn-lg btn-block"
            disabled={cart.items.length === 0}
            onClick={() => setCheckingOut(true)}
          >
            Charge {money(total, cur)}
          </button>
        </div>
      </aside>

      {checkingOut && (
        <CheckoutModal
          total={total}
          currency={cur}
          onClose={() => setCheckingOut(false)}
          onSold={onSold}
          payload={{
            items: cart.items.map((i) => ({ productId: i.productId, qty: i.qty })),
            discount,
            customerName: cart.customerName,
          }}
        />
      )}

      {receipt && (
        <Modal
          title="Sale complete"
          size="sm"
          onClose={() => setReceipt(null)}
          footer={
            <>
              <button className="btn" onClick={() => window.print()}><Icon name="print" /> Print</button>
              <button className="btn btn-primary" onClick={() => { setReceipt(null); searchRef.current?.focus(); }} autoFocus>
                New sale
              </button>
            </>
          }
        >
          {receipt.change > 0 && (
            <div className="change-banner no-print">
              Give change: <strong className="num">{money(receipt.change, cur)}</strong>
            </div>
          )}
          <Receipt sale={receipt} />
        </Modal>
      )}
    </div>
  );
}

function CheckoutModal({ total, currency, payload, onClose, onSold }) {
  const [payments, setPayments] = useState([{ method: "CASH", amount: total.toFixed(2), reference: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const paid = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const remaining = round2(total - paid);
  const cashPaid = payments.filter((p) => p.method === "CASH").reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const change = remaining < 0 ? -remaining : 0;
  const changeOk = change === 0 || change <= cashPaid;
  const canComplete = remaining <= 0 && changeOk && !busy;

  const update = (i, patch) => setPayments((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const addSplit = () => {
    const used = payments.map((p) => p.method);
    const method = ["MPESA", "CARD", "CASH"].find((m) => !used.includes(m)) || "CASH";
    setPayments((ps) => [...ps, { method, amount: remaining > 0 ? remaining.toFixed(2) : "", reference: "" }]);
  };

  const quick = [...new Set([total, ...[50, 100, 500, 1000].map((s) => Math.ceil(total / s) * s)])]
    .filter((v) => v >= total)
    .slice(0, 4);

  const complete = async () => {
    setError("");
    setBusy(true);
    const res = await api("/api/sales", {
      method: "POST",
      body: { ...payload, payments: payments.map((p) => ({ ...p, amount: Number(p.amount) || 0 })) },
    });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(`Receipt #${res.data.receiptNo} saved.`);
    onSold(res.data);
  };

  return (
    <Modal
      title="Take payment"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Back to cart</button>
          <button className="btn btn-primary btn-lg" onClick={complete} disabled={!canComplete}>
            {busy ? "Saving..." : "Complete sale"}
          </button>
        </>
      }
    >
      <div className="checkout">
        <div className="due">
          <span>Total due</span>
          <strong className="num">{money(total, currency)}</strong>
        </div>

        {payments.map((p, i) => (
          <div className="pay-row" key={i}>
            <div className="pay-methods" role="radiogroup" aria-label="Payment method">
              {Object.entries(PAYMENT_METHODS).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={p.method === k}
                  className={`chip ${p.method === k ? "active" : ""}`}
                  onClick={() => update(i, { method: k })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="pay-inputs">
              <div className="field">
                <label>Amount</label>
                <input className="input" type="number" min="0" step="0.01" value={p.amount} onChange={(e) => update(i, { amount: e.target.value })} />
              </div>
              {p.method !== "CASH" && (
                <div className="field">
                  <label>{p.method === "MPESA" ? "M-Pesa code" : "Card ref / last 4"}</label>
                  <input className="input" value={p.reference} onChange={(e) => update(i, { reference: e.target.value.toUpperCase() })} placeholder={p.method === "MPESA" ? "e.g. QK7ABC12XY" : "Optional"} />
                </div>
              )}
              {payments.length > 1 && (
                <button className="btn btn-ghost btn-icon" onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} aria-label="Remove payment">
                  <Icon name="x" />
                </button>
              )}
            </div>
            {p.method === "CASH" && payments.length === 1 && (
              <div className="row wrap">
                {quick.map((v) => (
                  <button key={v} type="button" className="btn btn-sm" onClick={() => update(i, { amount: v.toFixed(2) })}>
                    {v === total ? "Exact" : money(v, currency)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        <button type="button" className="btn btn-ghost btn-sm" onClick={addSplit} disabled={payments.length >= 3}>
          <Icon name="plus" /> Split payment
        </button>

        <div className={`balance ${remaining > 0 ? "short" : change > 0 ? "change" : "even"}`}>
          {remaining > 0 && <>Still to pay: <strong className="num">{money(remaining, currency)}</strong></>}
          {remaining <= 0 && change > 0 && changeOk && <>Change to give: <strong className="num">{money(change, currency)}</strong></>}
          {remaining <= 0 && change > 0 && !changeOk && <>Only cash can be more than the total. Reduce the M-Pesa or card amount.</>}
          {remaining === 0 && <>Paid in full</>}
        </div>
        {error && <div className="form-error">{error}</div>}
      </div>
    </Modal>
  );
}
