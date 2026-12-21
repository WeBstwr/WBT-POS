import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import ProductPicker, { HappyHourBanner } from "../../../components/ProductPicker/ProductPicker.jsx";
import CheckoutModal from "../../../components/Checkout/CheckoutModal.jsx";
import { ReceiptModal, Totals } from "../Sell/Sell.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import "../Sell/sell.css";
import "./tabs.css";

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export default function TabDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const tab = useAsync(() => api(`/api/tabs/${id}`), [id]);
  const products = useAsync(() => api("/api/products"), [business.id]);
  const categories = useAsync(() => api("/api/categories"), [business.id]);
  const [busy, setBusy] = useState(false);
  const [discount, setDiscount] = useState("");
  const [closing, setClosing] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(products.reload, 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const t = tab.data;
  if (tab.error) return <div className="page"><div className="form-error">{tab.error}</div></div>;
  if (!t) return <div className="loading-block"><div className="spinner" /></div>;

  const isOpen = t.status === "OPEN";
  const subtotal = t.total;
  const disc = Math.min(round2(Number(discount) || 0), subtotal);
  const tax = round2(((subtotal - disc) * (business.taxRate || 0)) / 100);
  const total = round2(subtotal - disc + tax);

  const mutate = async (call) => {
    setBusy(true);
    const res = await call();
    setBusy(false);
    if (!res.success) {
      toast.error(res.message);
      return false;
    }
    tab.setData(res.data);
    products.reload();
    return true;
  };

  const addProduct = (p) =>
    mutate(() => api(`/api/tabs/${id}/items`, { method: "POST", body: { productId: p.id, qty: 1 } }));
  const setQty = (item, qty) =>
    mutate(() => api(`/api/tabs/${id}/items/${item.id}`, { method: "PATCH", body: { qty } }));

  const submitClose = (payments) =>
    api(`/api/tabs/${id}/close`, { method: "POST", body: { payments, discount: disc } });

  const onClosed = (data) => {
    toast.success(`Tab "${t.name}" closed · receipt #${data.sale.receiptNo}.`);
    setClosing(false);
    setReceipt(data.sale);
    tab.reload();
  };

  const header = (
    <div className="tab-head">
      <Link to="/app/tabs" className="btn btn-ghost btn-sm"><Icon name="arrowLeft" /> All tabs</Link>
      <div>
        <h2>{t.name}</h2>
        <span className="muted small">
          Opened {dateTime(t.openedAt)} by {t.openedByName}
          {t.note && ` · ${t.note}`}
        </span>
      </div>
      {!isOpen && (
        <span className={`badge ${t.status === "CLOSED" ? "badge-success" : "badge-danger"}`}>
          {t.status === "CLOSED" ? `Closed · receipt #${t.receiptNo}` : "Voided"}
        </span>
      )}
    </div>
  );

  const lines = (
    <div className="cart-lines">
      {t.items.length === 0 ? (
        <div className="empty">
          <Icon name="glass" />
          <p>{isOpen ? "Tap drinks on the left to add them to this tab." : "No items."}</p>
        </div>
      ) : (
        t.items.map((i) => (
          <div className="cart-line" key={i.id}>
            <div className="cl-info">
              <strong>{i.name}</strong>
              <span className="muted small">
                {money(i.unitPrice, cur)} each · {i.addedByName}
                {i.priceNote && <span className="badge badge-warning" style={{ marginLeft: "0.6rem" }}>{i.priceNote}</span>}
              </span>
            </div>
            {isOpen ? (
              <div className="qty">
                <button className="btn btn-icon btn-sm" disabled={busy} onClick={() => setQty(i, i.qty - 1)} aria-label={`Less ${i.name}`}><Icon name="minus" /></button>
                <span className="qty-num num">{i.qty}</span>
                <button className="btn btn-icon btn-sm" disabled={busy} onClick={() => setQty(i, i.qty + 1)} aria-label={`More ${i.name}`}><Icon name="plus" /></button>
              </div>
            ) : (
              <span className="qty muted">× {i.qty}</span>
            )}
            <span className="cl-total num">{money(i.lineTotal, cur)}</span>
          </div>
        ))
      )}
    </div>
  );

  if (!isOpen) {
    return (
      <div className="page" style={{ maxWidth: "72rem" }}>
        {header}
        <div className="card" style={{ marginTop: "1.6rem" }}>
          {lines}
          <div className="cart-foot">
            <div className="totals"><div className="grand"><span>Tab total</span><span className="num">{money(t.total, cur)}</span></div></div>
            {t.status === "CLOSED" && <Link className="btn" to="/app/sales">See receipt in Sales</Link>}
          </div>
        </div>
        {receipt && <ReceiptModal sale={receipt} currency={cur} onClose={() => navigate("/app/tabs")} />}
      </div>
    );
  }

  return (
    <div className="register">
      <div className="register-left">
        {header}
        <HappyHourBanner products={products.data} />
        <ProductPicker ref={searchRef} products={products.data} categories={categories.data} loading={products.loading} currency={cur} onPick={addProduct} />
      </div>

      <aside className="register-cart card">
        <div className="cart-head">
          <h3>On this tab</h3>
          {role !== "CASHIER" && (
            <button className="btn btn-ghost btn-sm" onClick={() => setVoiding(true)}><Icon name="trash" /> Void tab</button>
          )}
        </div>
        {lines}
        <div className="cart-foot">
          <div className="discount" style={{ maxWidth: "16rem" }}>
            <label htmlFor="tdisc" className="small muted">Discount</label>
            <input id="tdisc" className="input" type="number" min="0" step="0.01" value={discount} placeholder="0" onChange={(e) => setDiscount(e.target.value)} />
          </div>
          <Totals subtotal={subtotal} discount={disc} tax={tax} total={total} itemCount={t.itemCount} taxRate={business.taxRate} currency={cur} />
          <button className="btn btn-accent btn-lg btn-block" disabled={t.items.length === 0 || busy} onClick={() => setClosing(true)}>
            Close & pay {money(total, cur)}
          </button>
        </div>
      </aside>

      {closing && (
        <CheckoutModal title={`Close tab: ${t.name}`} total={total} currency={cur} submit={submitClose} onClose={() => setClosing(false)} onDone={onClosed} />
      )}
      {voiding && <VoidModal tab={t} onClose={() => setVoiding(false)} onDone={() => navigate("/app/tabs")} />}
    </div>
  );
}

function VoidModal({ tab, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await api(`/api/tabs/${tab.id}/void`, { method: "POST", body: { reason } });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone();
  };
  return (
    <Modal
      title={`Void "${tab.name}"?`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-danger" onClick={submit} disabled={busy || !reason.trim()}>{busy ? "Voiding..." : "Void tab"}</button></>}
    >
      <div className="stack">
        <p>All {tab.itemCount} item(s) go back into stock and no sale is recorded. This can't be undone.</p>
        <div className="field">
          <label htmlFor="void-reason">Reason</label>
          <input id="void-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Opened by mistake" autoFocus />
        </div>
      </div>
    </Modal>
  );
}
