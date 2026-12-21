import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import Receipt from "../../../components/Receipt/Receipt.jsx";
import ProductPicker, { HappyHourBanner } from "../../../components/ProductPicker/ProductPicker.jsx";
import CheckoutModal from "../../../components/Checkout/CheckoutModal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import useCartStore from "../../../store/cartStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import { hasModule } from "../../../config/businessTypes.js";
import "./sell.css";

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const PRICE_REFRESH_MS = 60000;

export default function Sell() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const cart = useCartStore();
  const products = useAsync(() => api("/api/products"), [business.id]);
  const categories = useAsync(() => api("/api/categories"), [business.id]);
  const [checkingOut, setCheckingOut] = useState(false);
  const [toTab, setToTab] = useState(false);
  const [toRoom, setToRoom] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const searchRef = useRef(null);
  const withTabs = hasModule(business, "tabs");
  const withRooms = hasModule(business, "bookings");

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    // happy hours start and end: keep prices current
    const timer = setInterval(products.reload, PRICE_REFRESH_MS);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prices always come from the latest product list, so happy hour applies as it starts or ends.
  const live = (item) => products.data?.find((p) => p.id === item.productId);
  const priceOf = (item) => live(item)?.effectivePrice ?? item.price;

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
      const stock = live(item)?.stockQty ?? item.stockQty;
      if (qty > stock) {
        toast.error(`Only ${stock} ${item.unit} of ${item.name} in stock.`);
        qty = stock;
      }
    }
    cart.setQty(item.productId, qty);
  };

  const subtotal = round2(cart.items.reduce((a, i) => a + priceOf(i) * i.qty, 0));
  const discount = Math.min(round2(Number(cart.discount) || 0), subtotal);
  const tax = round2(((subtotal - discount) * (business.taxRate || 0)) / 100);
  const total = round2(subtotal - discount + tax);
  const itemCount = cart.items.reduce((a, i) => a + i.qty, 0);

  const openCheckout = async () => {
    await products.reload(); // make sure prices are current before taking money
    setCheckingOut(true);
  };

  const submitSale = (payments) =>
    api("/api/sales", {
      method: "POST",
      body: {
        items: cart.items.map((i) => ({ productId: i.productId, qty: i.qty })),
        discount,
        customerName: cart.customerName,
        payments,
      },
    });

  const onSold = (sale) => {
    toast.success(`Receipt #${sale.receiptNo} saved.`);
    cart.clearCart();
    setCheckingOut(false);
    setReceipt(sale);
    products.reload();
  };

  return (
    <div className="register">
      <div className="register-left">
        <HappyHourBanner products={products.data} />
        <ProductPicker
          ref={searchRef}
          products={products.data}
          categories={categories.data}
          loading={products.loading}
          currency={cur}
          onPick={add}
        />
      </div>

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
            cart.items.map((i) => {
              const price = priceOf(i);
              const deal = live(i)?.happyHour;
              return (
                <div className="cart-line" key={i.productId}>
                  <div className="cl-info">
                    <strong>{i.name}</strong>
                    <span className="muted small">
                      {money(price, cur)} each
                      {deal && <span className="badge badge-warning" style={{ marginLeft: "0.6rem" }}>−{deal.percentOff}%</span>}
                    </span>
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
                  <span className="cl-total num">{money(price * i.qty, cur)}</span>
                </div>
              );
            })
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
              <input id="disc" className="input" type="number" min="0" step="0.01" value={cart.discount || ""} placeholder="0" onChange={(e) => cart.setDiscount(e.target.value)} />
            </div>
          </div>
          <Totals subtotal={subtotal} discount={discount} tax={tax} total={total} itemCount={itemCount} taxRate={business.taxRate} currency={cur} />
          <div className="cart-actions">
            {withTabs && (
              <button className="btn btn-lg" disabled={cart.items.length === 0} onClick={() => setToTab(true)}>
                <Icon name="glass" /> Put on a tab
              </button>
            )}
            {withRooms && (
              <button className="btn btn-lg" disabled={cart.items.length === 0} onClick={() => setToRoom(true)}>
                <Icon name="bed" /> Charge to room
              </button>
            )}
            <button className="btn btn-accent btn-lg btn-block" disabled={cart.items.length === 0} onClick={openCheckout}>
              Charge {money(total, cur)}
            </button>
          </div>
        </div>
      </aside>

      {checkingOut && (
        <CheckoutModal total={total} currency={cur} submit={submitSale} onClose={() => setCheckingOut(false)} onDone={onSold} />
      )}
      {toTab && <PutOnTabModal onClose={() => setToTab(false)} />}
      {toRoom && <ChargeToRoomModal currency={cur} onClose={() => setToRoom(false)} onDone={() => { setToRoom(false); products.reload(); }} />}
      {receipt && <ReceiptModal sale={receipt} currency={cur} onClose={() => { setReceipt(null); searchRef.current?.focus(); }} />}
    </div>
  );
}

export function Totals({ subtotal, discount, tax, total, itemCount, taxRate, currency }) {
  return (
    <div className="totals">
      <div><span>Subtotal · {itemCount} item{itemCount === 1 ? "" : "s"}</span><span className="num">{money(subtotal, currency)}</span></div>
      {discount > 0 && <div><span>Discount</span><span className="num">− {money(discount, currency)}</span></div>}
      {tax > 0 && <div><span>Tax ({taxRate}%)</span><span className="num">{money(tax, currency)}</span></div>}
      <div className="grand"><span>Total</span><span className="num">{money(total, currency)}</span></div>
    </div>
  );
}

export function ReceiptModal({ sale, currency, onClose, doneLabel = "New sale" }) {
  return (
    <Modal
      title="Sale complete"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => window.print()}><Icon name="print" /> Print</button>
          <button className="btn btn-primary" onClick={onClose} autoFocus>{doneLabel}</button>
        </>
      }
    >
      {sale.change > 0 && (
        <div className="change-banner no-print">
          Give change: <strong className="num">{money(sale.change, currency)}</strong>
        </div>
      )}
      <Receipt sale={sale} />
    </Modal>
  );
}

// Moves the cart onto an open tab (or a new one).
function PutOnTabModal({ onClose }) {
  const navigate = useNavigate();
  const cart = useCartStore();
  const tabs = useAsync(() => api("/api/tabs"), []);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const moveTo = async (tabId) => {
    setBusy(true);
    let id = tabId;
    if (!id) {
      const res = await api("/api/tabs", { method: "POST", body: { name } });
      if (!res.success) {
        setBusy(false);
        return toast.error(res.message);
      }
      id = res.data.id;
    }
    for (const i of [...cart.items]) {
      const res = await api(`/api/tabs/${id}/items`, { method: "POST", body: { productId: i.productId, qty: i.qty } });
      if (!res.success) {
        setBusy(false);
        toast.error(res.message);
        navigate(`/app/tabs/${id}`);
        return;
      }
      cart.removeItem(i.productId);
    }
    cart.clearCart();
    toast.success("Added to the tab.");
    navigate(`/app/tabs/${id}`);
  };

  return (
    <Modal title="Put on a tab" size="sm" onClose={onClose}>
      <div className="stack">
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) moveTo(null); }}>
          <input className="input" placeholder="New tab: table or customer name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <button className="btn btn-primary" disabled={busy || !name.trim()}>Open</button>
        </form>
        {tabs.loading && !tabs.data && <div className="spinner" />}
        {tabs.data?.length > 0 && <p className="label">Or add to an open tab</p>}
        <div className="tab-choices">
          {(tabs.data || []).map((t) => (
            <button key={t.id} className="btn tab-choice" disabled={busy} onClick={() => moveTo(t.id)}>
              <strong>{t.name}</strong>
              <span className="muted small">{t.itemCount} items</span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// Posts the whole cart to a checked-in guest's room bill; they pay at check-out.
function ChargeToRoomModal({ currency, onClose, onDone }) {
  const cart = useCartStore();
  const guests = useAsync(() => api("/api/bookings", { query: { view: "inhouse" } }), []);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const q = search.trim().toLowerCase();
  const list = (guests.data || []).filter((b) => !q || b.guestName.toLowerCase().includes(q) || b.roomName.toLowerCase().includes(q));

  const charge = async (b) => {
    setBusy(true);
    const res = await api(`/api/bookings/${b.id}/charges`, {
      method: "POST",
      body: { items: cart.items.map((i) => ({ productId: i.productId, qty: i.qty })) },
    });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    cart.clearCart();
    toast.success(`Charged to Room ${b.roomName} (${b.guestName}).`);
    onDone();
  };

  return (
    <Modal title="Charge to a room" size="sm" onClose={onClose}>
      <div className="stack">
        <input className="input" placeholder="Search guest or room number" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        {guests.loading && !guests.data && <div className="spinner" />}
        {guests.data && list.length === 0 && <p className="muted">{guests.data.length ? "No guest matches." : "No guests are checked in."}</p>}
        <div className="tab-choices">
          {list.map((b) => (
            <button key={b.id} className="btn tab-choice" disabled={busy} onClick={() => charge(b)}>
              <strong>Room {b.roomName}</strong>
              <span className="muted small">{b.guestName} · bill {money(b.balance, currency)}</span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
