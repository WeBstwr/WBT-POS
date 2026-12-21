import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import Receipt from "../../../components/Receipt/Receipt.jsx";
import { SaleStatus } from "../../../components/StatusBadge/StatusBadge.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, isoDay, money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import { PAYMENT_METHODS } from "../../../config/businessTypes.js";

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDay(d);
};

export default function Sales() {
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDay());
  const [status, setStatus] = useState("");
  const { data, loading, error, reload } = useAsync(
    () => api("/api/sales", { query: { from, to, status } }),
    [from, to, status],
  );
  const [openId, setOpenId] = useState(null);

  const completed = (data || []).filter((s) => s.status === "COMPLETED");
  const total = completed.reduce((a, s) => a + s.total, 0);

  const preset = (n) => {
    setFrom(daysAgo(n));
    setTo(isoDay());
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Sales</h1>
          <p>{role === "CASHIER" ? "Sales you've rung up." : "Every sale, with receipts and refunds."}</p>
        </div>
      </div>

      <div className="row wrap" style={{ marginBottom: "1.6rem" }}>
        <div className="tabs">
          <button className={`tab ${from === isoDay() && to === isoDay() ? "active" : ""}`} onClick={() => preset(0)}>Today</button>
          <button className={`tab ${from === daysAgo(6) && to === isoDay() ? "active" : ""}`} onClick={() => preset(6)}>7 days</button>
          <button className={`tab ${from === daysAgo(29) && to === isoDay() ? "active" : ""}`} onClick={() => preset(29)}>30 days</button>
        </div>
        <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={{ width: "auto" }} aria-label="From" />
        <span className="muted">to</span>
        <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} style={{ width: "auto" }} aria-label="To" />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: "auto" }} aria-label="Status">
          <option value="">All statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="REFUNDED">Refunded</option>
        </select>
        {data && (
          <span className="muted small" style={{ marginLeft: "auto" }}>
            {completed.length} completed · <strong className="num">{money(total, cur)}</strong>
          </span>
        )}
      </div>

      <div className="card">
        {loading && !data ? (
          <div className="loading-block"><div className="spinner" /></div>
        ) : error ? (
          <div className="card-body"><div className="form-error">{error}</div></div>
        ) : data.length === 0 ? (
          <div className="empty">
            <Icon name="receipt" />
            <h3>No sales in this period</h3>
            <p>Try a wider date range.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  {role !== "CASHIER" && <th>Cashier</th>}
                  <th>Items</th>
                  <th>Paid by</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => setOpenId(s.id)}>
                    <td><strong>#{s.receiptNo}</strong>{s.customerName && <div className="muted small">{s.customerName}</div>}</td>
                    <td>{dateTime(s.createdAt)}</td>
                    {role !== "CASHIER" && <td>{s.cashierName}</td>}
                    <td>{s.itemCount}</td>
                    <td>{s.methods.map((m) => PAYMENT_METHODS[m]).join(" + ")}</td>
                    <td><SaleStatus status={s.status} /></td>
                    <td className="right num"><strong>{money(s.total, cur)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openId && <SaleModal id={openId} canRefund={role !== "CASHIER"} onClose={() => setOpenId(null)} onChanged={reload} />}
    </div>
  );
}

function SaleModal({ id, canRefund, onClose, onChanged }) {
  const { data: sale, loading, error, setData } = useAsync(() => api(`/api/sales/${id}`), [id]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const refund = async () => {
    setBusy(true);
    const res = await api(`/api/sales/${id}/refund`, { method: "POST" });
    setBusy(false);
    setConfirm(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    setData(res.data);
    onChanged();
  };

  return (
    <>
      <Modal
        title={sale ? `Receipt #${sale.receiptNo}` : "Receipt"}
        size="sm"
        onClose={onClose}
        footer={
          sale && (
            <>
              {canRefund && sale.status === "COMPLETED" && (
                <button className="btn btn-danger" onClick={() => setConfirm(true)} style={{ marginRight: "auto" }}>
                  <Icon name="refund" /> Refund
                </button>
              )}
              <button className="btn" onClick={() => window.print()}><Icon name="print" /> Print</button>
              <button className="btn btn-primary" onClick={onClose}>Close</button>
            </>
          )
        }
      >
        {loading && <div className="loading-block"><div className="spinner" /></div>}
        {error && <div className="form-error">{error}</div>}
        {sale && <Receipt sale={sale} />}
      </Modal>
      {confirm && (
        <ConfirmModal
          title="Refund this sale?"
          message={`Receipt #${sale.receiptNo} will be marked refunded and its items go back into stock. This can't be undone.`}
          confirmLabel="Refund sale"
          danger
          busy={busy}
          onConfirm={refund}
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}
