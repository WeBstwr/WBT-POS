import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import ProductPicker, { HappyHourBanner } from "../../../components/ProductPicker/ProductPicker.jsx";
import CheckoutModal from "../../../components/Checkout/CheckoutModal.jsx";
import { ReceiptModal, Totals } from "../Sell/Sell.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { hasModule } from "../../../config/businessTypes.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import { since, usePolling } from "./Tables.jsx";
import "../Sell/sell.css";
import "./tables.css";

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const STATUS = {
  COOKING: { label: "Cooking", badge: "" },
  READY: { label: "Ready", badge: "badge-warning" },
  SERVED: { label: "Served", badge: "badge-success" },
};

// Subtotal → discount → tax → total, the same way the server works it out.
export function billTotals(subtotal, discount, taxRate) {
  const disc = Math.min(round2(Number(discount) || 0), subtotal);
  const tax = round2(((subtotal - disc) * (taxRate || 0)) / 100);
  return { subtotal, discount: disc, tax, total: round2(subtotal - disc + tax) };
}

export default function OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const kitchenOn = hasModule(business, "kitchen");
  const order = useAsync(() => api(`/api/orders/${id}`), [id]);
  const products = useAsync(() => api("/api/products"), [business.id]);
  const categories = useAsync(() => api("/api/categories"), [business.id]);
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [noteFor, setNoteFor] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const isMgmt = role !== "CASHIER";

  usePolling(order.reload, 15000);

  const o = order.data;
  if (order.error) return <div className="page"><div className="form-error">{order.error}</div></div>;
  if (!o) return <div className="loading-block"><div className="spinner" /></div>;

  const isOpen = o.status === "OPEN";
  const pending = o.items.filter((i) => i.status === "PENDING");
  const rounds = groupRounds(o.items.filter((i) => i.status !== "PENDING"));
  const payable = o.items.filter((i) => i.status !== "PENDING" && i.qty > i.paidQty);

  const mutate = async (call) => {
    setBusy(true);
    const res = await call();
    setBusy(false);
    if (!res.success) {
      toast.error(res.message);
      return null;
    }
    order.setData(res.data);
    return res;
  };

  const addProduct = (p) => mutate(() => api(`/api/orders/${id}/items`, { method: "POST", body: { productId: p.id, qty: 1 } }));
  const setQty = (item, qty) => mutate(() => api(`/api/orders/${id}/items/${item.id}`, { method: "PATCH", body: { qty } }));
  const send = async () => {
    const res = await mutate(() => api(`/api/orders/${id}/send`, { method: "POST" }));
    if (res) {
      toast.success(res.message);
      products.reload();
    }
  };
  const setStatus = async (items, status) => {
    const res = await mutate(() => api(`/api/orders/${id}/status`, { method: "POST", body: { itemIds: items.map((i) => i.id), status } }));
    if (res) toast.success(res.message);
  };

  const onPaid = (data) => {
    setPaying(false);
    order.setData(data.order);
    setReceipt(data.sale);
    toast.success(data.order.status === "CLOSED" ? `Order #${o.number} paid in full.` : `Receipt #${data.sale.receiptNo} paid.`);
  };

  const itemRow = (i) => {
    const sent = i.status !== "PENDING";
    const canLower = isOpen && (!sent || (isMgmt && i.qty > i.paidQty));
    return (
      <div className="cart-line" key={i.id}>
        <div className="cl-info">
          <strong>{i.name}</strong>
          <span className="muted small">
            {money(i.unitPrice, cur)} each
            {i.priceNote && <span className="badge badge-warning" style={{ marginLeft: "0.6rem" }}>{i.priceNote}</span>}
          </span>
          {i.note && <span className="small item-note">“{i.note}”</span>}
        </div>
        <span className="cl-total num">{money(i.lineTotal, cur)}</span>
        <div className="qty">
          {isOpen && !sent ? (
            <>
              <button className="btn btn-icon btn-sm" disabled={busy} onClick={() => setQty(i, i.qty - 1)} aria-label={`Less ${i.name}`}><Icon name="minus" /></button>
              <span className="qty-num num">{i.qty}</span>
              <button className="btn btn-icon btn-sm" disabled={busy} onClick={() => setQty(i, i.qty + 1)} aria-label={`More ${i.name}`}><Icon name="plus" /></button>
              <button className="btn btn-ghost btn-sm note-btn" onClick={() => setNoteFor(i)}>{i.note ? "Edit note" : "Add note"}</button>
            </>
          ) : (
            <span className="item-status">
              <span className="qty-num num">× {i.qty}</span>
              {STATUS[i.status] && <span className={`badge ${STATUS[i.status].badge}`}>{STATUS[i.status].label}</span>}
              {i.paidQty > 0 && <span className="badge badge-info">{i.paidQty === i.qty ? "Paid" : `${i.paidQty} paid`}</span>}
              {isOpen && i.status === "READY" && (
                <button className="btn btn-sm" disabled={busy} onClick={() => setStatus([i], "SERVED")}>Served</button>
              )}
              {canLower && (
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setQty(i, i.qty - 1)} aria-label={`Remove one ${i.name}`}>
                  <Icon name="minus" /> Remove 1
                </button>
              )}
            </span>
          )}
        </div>
      </div>
    );
  };

  const lines = (
    <div className="cart-lines">
      {o.items.length === 0 && (
        <div className="empty">
          <Icon name="utensils" />
          <p>{isOpen ? "Tap dishes on the left to start the order." : "No items."}</p>
        </div>
      )}
      {pending.length > 0 && (
        <>
          <div className="order-group">Not sent yet</div>
          {pending.map(itemRow)}
        </>
      )}
      {rounds.map(([round, items]) => (
        <div key={round}>
          <div className="order-group row-between">
            <span>Round {round} · {timeOf(items[0].sentAt)}</span>
            {isOpen && items.some((i) => i.status === "READY") && (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setStatus(items.filter((i) => i.status === "READY"), "SERVED")}>All served</button>
            )}
          </div>
          {items.map(itemRow)}
        </div>
      ))}
    </div>
  );

  const header = (
    <div className="order-head">
      <Link to="/app/tables" className="btn btn-ghost btn-sm"><Icon name="arrowLeft" /> Tables</Link>
      <div>
        <h2>{o.label} · #{o.number}</h2>
        <span className="muted small">
          {o.guests} guest{o.guests === 1 ? "" : "s"} · opened {!isOpen ? dateTime(o.openedAt) : since(o.openedAt) === "0 min" ? "just now" : `${since(o.openedAt)} ago`} by {o.waiterName}
          {o.note && ` · ${o.note}`}
        </span>
      </div>
      {isOpen ? (
        <div className="row">
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Icon name="edit" /> Guests & table</button>
          {isMgmt && <button className="btn btn-ghost btn-sm" onClick={() => setVoiding(true)}><Icon name="trash" /> Void</button>}
        </div>
      ) : (
        <span className={`badge ${o.status === "CLOSED" ? "badge-success" : "badge-danger"}`}>{o.status === "CLOSED" ? "Paid" : "Voided"}</span>
      )}
    </div>
  );

  const receipts = o.receipts.length > 0 && (
    <div className="small muted">
      Receipts:{" "}
      {o.receipts.map((r, n) => (
        <span key={r.id}>{n > 0 && ", "}#{r.receiptNo} ({money(r.total, cur)})</span>
      ))}
    </div>
  );

  if (!isOpen) {
    return (
      <div className="page" style={{ maxWidth: "76rem" }}>
        {header}
        <div className="card" style={{ marginTop: "1.6rem" }}>
          {lines}
          <div className="cart-foot">
            <div className="totals"><div className="grand"><span>Order total</span><span className="num">{money(o.total, cur)}</span></div></div>
            {receipts}
            {o.status === "CLOSED" && <Link className="btn" to="/app/sales">See receipts in Sales</Link>}
          </div>
        </div>
        {receipt && <ReceiptModal sale={receipt} currency={cur} doneLabel="Back to tables" onClose={() => navigate("/app/tables")} />}
      </div>
    );
  }

  const pendingQty = pending.reduce((a, i) => a + i.qty, 0);

  return (
    <div className="register">
      <div className="register-left">
        {header}
        <HappyHourBanner products={products.data} />
        <ProductPicker products={products.data} categories={categories.data} loading={products.loading} currency={cur} onPick={addProduct} />
      </div>

      <aside className="register-cart card">
        <div className="cart-head">
          <h3>Order</h3>
          <span className="muted small">{o.itemCount} item{o.itemCount === 1 ? "" : "s"}</span>
        </div>
        {lines}
        <div className="cart-foot">
          <div className="totals">
            <div><span>Order total</span><span className="num">{money(o.total, cur)}</span></div>
            {o.paid > 0 && <div><span>Paid so far</span><span className="num">− {money(o.paid, cur)}</span></div>}
            <div className="grand"><span>Due</span><span className="num">{money(o.due, cur)}</span></div>
          </div>
          {receipts}
          {pendingQty > 0 && (
            <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={send}>
              <Icon name={kitchenOn ? "flame" : "check"} /> {kitchenOn ? "Send to kitchen" : "Confirm order"} ({pendingQty})
            </button>
          )}
          <button className="btn btn-accent btn-lg btn-block" disabled={busy || payable.length === 0} onClick={() => setPaying(true)}>
            Take payment
          </button>
        </div>
      </aside>

      {paying && <PayModal order={o} business={business} onClose={() => setPaying(false)} onPaid={onPaid} />}
      {editing && <EditOrderModal order={o} onClose={() => setEditing(false)} onSaved={(d) => { order.setData(d); setEditing(false); }} />}
      {voiding && <VoidOrderModal order={o} onClose={() => setVoiding(false)} onDone={() => navigate("/app/tables")} />}
      {noteFor && (
        <NoteModal
          item={noteFor}
          onClose={() => setNoteFor(null)}
          onSave={async (note) => {
            const res = await mutate(() => api(`/api/orders/${id}/items/${noteFor.id}`, { method: "PATCH", body: { note } }));
            if (res) setNoteFor(null);
          }}
        />
      )}
      {receipt && (
        <ReceiptModal
          sale={receipt}
          currency={cur}
          doneLabel={o.status === "CLOSED" ? "Back to tables" : "Back to order"}
          onClose={() => (o.status === "CLOSED" ? navigate("/app/tables") : setReceipt(null))}
        />
      )}
    </div>
  );
}

function groupRounds(items) {
  const map = new Map();
  items.forEach((i) => {
    if (!map.has(i.round)) map.set(i.round, []);
    map.get(i.round).push(i);
  });
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// Whole bill, chosen items (one guest's share), or the whole bill split evenly.
function PayModal({ order, business, onClose, onPaid }) {
  const cur = business.currency;
  const payable = order.items.filter((i) => i.status !== "PENDING" && i.qty > i.paidQty);
  const blocked = order.pendingCount > 0;
  const [mode, setMode] = useState(blocked ? "ITEMS" : "ALL");
  const [picks, setPicks] = useState({});
  const [people, setPeople] = useState(Math.max(2, order.guests));
  const [discount, setDiscount] = useState("");
  const [checkout, setCheckout] = useState(false);

  const left = (i) => i.qty - i.paidQty;
  const chosen = mode === "ITEMS"
    ? payable.filter((i) => picks[i.id] > 0).map((i) => ({ item: i, qty: picks[i.id] }))
    : payable.map((i) => ({ item: i, qty: left(i) }));
  const subtotal = round2(chosen.reduce((a, c) => a + c.item.unitPrice * c.qty, 0));
  const sums = billTotals(subtotal, discount, business.taxRate);
  const count = chosen.reduce((a, c) => a + c.qty, 0);
  const pick = (i, qty) => setPicks((p) => ({ ...p, [i.id]: Math.max(0, Math.min(left(i), qty)) }));

  const evenRows = () => {
    const share = Math.floor((sums.total / people) * 100) / 100;
    return Array.from({ length: people }, (_, n) => ({
      label: `Guest ${n + 1}`,
      method: "CASH",
      amount: (n === people - 1 ? round2(sums.total - share * (people - 1)) : share).toFixed(2),
      reference: "",
    }));
  };

  const submit = (payments) =>
    api(`/api/orders/${order.id}/pay`, {
      method: "POST",
      body: {
        payments,
        discount: sums.discount,
        ...(mode === "ITEMS" ? { items: chosen.map((c) => ({ id: c.item.id, qty: c.qty })) } : {}),
      },
    });

  if (checkout) {
    return (
      <CheckoutModal
        title={`${order.label} · #${order.number}${mode === "EVEN" ? ` · split ${people} ways` : mode === "ITEMS" ? " · part of the bill" : ""}`}
        total={sums.total}
        currency={cur}
        submit={submit}
        initialPayments={mode === "EVEN" ? evenRows() : undefined}
        maxRows={mode === "EVEN" ? people : 3}
        backLabel="Back"
        onClose={() => setCheckout(false)}
        onDone={onPaid}
      />
    );
  }

  return (
    <Modal
      title={`Pay ${order.label} · #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-lg" disabled={count === 0} onClick={() => setCheckout(true)}>
            Continue · {money(sums.total, cur)}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="pay-modes" role="radiogroup" aria-label="How to pay">
          {[["ALL", "Whole bill"], ["ITEMS", "By item"], ["EVEN", "Split evenly"]].map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} className={`chip ${mode === k ? "active" : ""}`} disabled={blocked && k !== "ITEMS"} onClick={() => setMode(k)}>
              {label}
            </button>
          ))}
        </div>
        {blocked && (
          <div className="form-error">
            {order.pendingCount} item(s) haven't been sent yet. Send or remove them to take the whole bill; you can still pay for items already served.
          </div>
        )}

        {mode === "ITEMS" && (
          <div>
            <p className="muted small">Pick what this guest is paying for.</p>
            {payable.map((i) => (
              <div className="pay-item" key={i.id}>
                <span>
                  <strong>{i.name}</strong>
                  <span className="muted small"> · {money(i.unitPrice, cur)} · {left(i)} left</span>
                </span>
                <div className="qty">
                  <button className="btn btn-icon btn-sm" onClick={() => pick(i, (picks[i.id] || 0) - 1)} aria-label={`Pay one less ${i.name}`}><Icon name="minus" /></button>
                  <span className="qty-num num">{picks[i.id] || 0}</span>
                  <button className="btn btn-icon btn-sm" onClick={() => pick(i, (picks[i.id] || 0) + 1)} aria-label={`Pay one more ${i.name}`}><Icon name="plus" /></button>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => pick(i, left(i))}>All</button>
              </div>
            ))}
          </div>
        )}

        {mode === "EVEN" && (
          <div className="stack">
            <div className="field">
              <label htmlFor="split-people">Split between</label>
              <div className="row">
                <button type="button" className="btn btn-icon" onClick={() => setPeople((n) => Math.max(2, n - 1))} aria-label="Fewer people"><Icon name="minus" /></button>
                <span className="qty-num num" id="split-people">{people}</span>
                <button type="button" className="btn btn-icon" onClick={() => setPeople((n) => Math.min(20, n + 1))} aria-label="More people"><Icon name="plus" /></button>
                <span className="muted">people</span>
              </div>
            </div>
            <div className="share">
              Each pays
              <strong className="num">{money(evenRows()[0]?.amount || 0, cur)}</strong>
              <span className="small">Each guest can pay by a different method on the next screen.</span>
            </div>
          </div>
        )}

        <div className="discount" style={{ maxWidth: "16rem" }}>
          <label htmlFor="pay-disc" className="small muted">Discount</label>
          <input id="pay-disc" className="input" type="number" min="0" step="0.01" value={discount} placeholder="0" onChange={(e) => setDiscount(e.target.value)} />
        </div>
        <Totals subtotal={sums.subtotal} discount={sums.discount} tax={sums.tax} total={sums.total} itemCount={count} taxRate={business.taxRate} currency={cur} />
      </div>
    </Modal>
  );
}

function EditOrderModal({ order, onClose, onSaved }) {
  const tables = useAsync(() => api("/api/tables"), []);
  const [guests, setGuests] = useState(order.guests);
  const [note, setNote] = useState(order.note);
  const [tableId, setTableId] = useState(order.tableId || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const free = (tables.data || []).filter((t) => !t.order || t.id === order.tableId);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = { guests, note, ...(tableId && tableId !== order.tableId ? { tableId } : {}) };
    const res = await api(`/api/orders/${order.id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved(res.data);
  };
  return (
    <Modal
      title={`${order.label} · #${order.number}`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="edit-order" disabled={busy}>{busy ? "Saving..." : "Save"}</button></>}
    >
      <form id="edit-order" className="stack" onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}
        <div className="field">
          <label htmlFor="eo-table">Table</label>
          <select id="eo-table" className="select" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {!order.tableId && <option value="">Takeaway</option>}
            {free.map((t) => <option key={t.id} value={t.id}>{t.name}{t.area ? ` · ${t.area}` : ""}{t.id === order.tableId ? " (current)" : ""}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="eo-guests">Guests</label>
          <input id="eo-guests" className="input" type="number" min="1" max="100" value={guests} onChange={(e) => setGuests(Number(e.target.value) || 1)} />
        </div>
        <div className="field">
          <label htmlFor="eo-note">Note</label>
          <input id="eo-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}

function NoteModal({ item, onClose, onSave }) {
  const [note, setNote] = useState(item.note || "");
  return (
    <Modal
      title={`Note for ${item.name}`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="note-form">Save note</button></>}
    >
      <form id="note-form" className="stack" onSubmit={(e) => { e.preventDefault(); onSave(note); }}>
        <div className="field">
          <label htmlFor="item-note">The kitchen sees this</label>
          <input id="item-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. No onions, well done" autoFocus />
        </div>
        <div className="row wrap">
          {["No onions", "Well done", "Extra spicy", "No chilli", "Sauce on the side"].map((s) => (
            <button key={s} type="button" className="chip" onClick={() => setNote(s)}>{s}</button>
          ))}
        </div>
      </form>
    </Modal>
  );
}

function VoidOrderModal({ order, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await api(`/api/orders/${order.id}/void`, { method: "POST", body: { reason } });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone();
  };
  return (
    <Modal
      title={`Void order #${order.number}?`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-danger" onClick={submit} disabled={busy || !reason.trim()}>{busy ? "Voiding..." : "Void order"}</button></>}
    >
      <div className="stack">
        <p>Items that went to the kitchen go back into stock and no sale is recorded. This can't be undone.</p>
        <div className="field">
          <label htmlFor="void-reason">Reason</label>
          <input id="void-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Guests left before ordering" autoFocus />
        </div>
      </div>
    </Modal>
  );
}
