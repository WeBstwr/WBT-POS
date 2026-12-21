import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import { StockStatus } from "../../../components/StatusBadge/StatusBadge.jsx";
import { AdjustModal, RestockModal } from "../../../components/StockModals/StockModals.jsx";
import { StatTile } from "../../../components/Charts/Charts.jsx";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, number } from "../../../utils/format.js";

const TYPE_LABEL = { SALE: "Sale", RESTOCK: "Restock", ADJUSTMENT: "Adjustment", REFUND: "Refund" };
const TYPE_CLS = { SALE: "", RESTOCK: "badge-success", ADJUSTMENT: "badge-info", REFUND: "badge-warning" };

export default function Inventory() {
  const [tab, setTab] = useState("attention");
  const recs = useAsync(() => api("/api/inventory/recommendations"), []);
  const movements = useAsync(
    () => (tab === "history" ? api("/api/inventory/movements") : Promise.resolve({ success: true, data: null })),
    [tab],
  );
  const [restock, setRestock] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [search, setSearch] = useState("");

  const all = recs.data || [];
  const counts = all.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  const attention = all.filter((r) => r.status !== "ok");
  const shown = (tab === "attention" ? attention : all).filter((r) =>
    r.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const after = () => {
    recs.reload();
    if (tab === "history") movements.reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Inventory</h1>
          <p>Stock levels, with reorder suggestions based on the last 14 days of sales.</p>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: "2rem" }}>
        <StatTile icon="alert" label="Out of stock" value={number(counts.out || 0)} />
        <StatTile icon="alert" label="Critical" value={number(counts.critical || 0)} />
        <StatTile icon="sparkle" label="Running low" value={number(counts.low || 0)} />
        <StatTile icon="check" label="Healthy" value={number(counts.ok || 0)} />
      </div>

      <div className="row-between wrap" style={{ marginBottom: "1.6rem" }}>
        <div className="tabs">
          <button className={`tab ${tab === "attention" ? "active" : ""}`} onClick={() => setTab("attention")}>
            Needs attention {attention.length > 0 && `(${attention.length})`}
          </button>
          <button className={`tab ${tab === "all" ? "active" : ""}`} onClick={() => setTab("all")}>All stock</button>
          <button className={`tab ${tab === "history" ? "active" : ""}`} onClick={() => setTab("history")}>History</button>
        </div>
        {tab !== "history" && (
          <input className="input" placeholder="Search products" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: "28rem" }} />
        )}
      </div>

      <div className="card">
        {tab === "history" ? (
          <History state={movements} />
        ) : recs.loading && !recs.data ? (
          <div className="loading-block"><div className="spinner" /></div>
        ) : shown.length === 0 ? (
          <div className="empty">
            <Icon name="check" />
            <h3>{tab === "attention" ? "Nothing needs restocking" : "No tracked products"}</h3>
            <p>{tab === "attention" ? "Every tracked product has enough stock for the next week at the current pace." : "Products with stock tracking turned on show here."}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Status</th>
                  <th className="right">In stock</th>
                  <th className="right">Sells / day</th>
                  <th className="right">Days left</th>
                  <th className="right">Suggested order</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.productId}>
                    <td><strong>{r.name}</strong><div className="muted small">Reorder level {r.reorderLevel}</div></td>
                    <td><StockStatus status={r.status} /></td>
                    <td className="right num">{r.stockQty} <span className="muted small">{r.unit}</span></td>
                    <td className="right num">{number(r.avgDaily, 1)}</td>
                    <td className="right num">{r.stockQty <= 0 ? <span className="danger-text">None left</span> : r.daysLeft === null ? <span className="muted">No recent sales</span> : r.daysLeft < 1 ? "<1" : number(r.daysLeft, 0)}</td>
                    <td className="right num">{r.suggestedReorder > 0 ? <strong>{r.suggestedReorder}</strong> : <span className="muted">—</span>}</td>
                    <td className="actions">
                      <button className="btn btn-sm btn-primary" onClick={() => setRestock(r)} aria-label={`Restock ${r.name}`}>Restock</button>
                      <button className="btn btn-sm" onClick={() => setAdjust(r)} aria-label={`Count stock of ${r.name}`}>Count</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {restock && <RestockModal product={restock} suggested={restock.suggestedReorder} onClose={() => setRestock(null)} onDone={after} />}
      {adjust && <AdjustModal product={adjust} onClose={() => setAdjust(null)} onDone={after} />}
    </div>
  );
}

function History({ state }) {
  if (state.loading && !state.data) return <div className="loading-block"><div className="spinner" /></div>;
  if (!state.data?.length) {
    return (
      <div className="empty">
        <Icon name="layers" />
        <h3>No stock movements yet</h3>
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Product</th>
            <th>Type</th>
            <th className="right">Change</th>
            <th>By</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {state.data.map((m) => (
            <tr key={m.id}>
              <td>{dateTime(m.createdAt)}</td>
              <td>{m.productName}</td>
              <td><span className={`badge ${TYPE_CLS[m.type]}`}>{TYPE_LABEL[m.type]}</span></td>
              <td className={`right num ${m.qty < 0 ? "danger-text" : "success-text"}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
              <td>{m.userName}</td>
              <td className="muted small">{[m.supplierName, m.note].filter(Boolean).join(" · ") || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
