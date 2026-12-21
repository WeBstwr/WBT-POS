import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import "./tabs.css";

function since(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h} h ${mins % 60} min`;
}

export default function Tabs() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const navigate = useNavigate();
  const [view, setView] = useState("OPEN");
  const { data, loading, error } = useAsync(() => api("/api/tabs", { query: { status: view } }), [view]);
  const [opening, setOpening] = useState(false);
  const openTotal = view === "OPEN" ? (data || []).reduce((a, t) => a + t.total, 0) : 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Tabs</h1>
          <p>Run a table's or customer's bill through the night, then close it in one payment.</p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={() => setOpening(true)}><Icon name="plus" /> Open a tab</button>
      </div>

      <div className="row-between wrap" style={{ marginBottom: "1.6rem" }}>
        <div className="tabs">
          <button className={`tab ${view === "OPEN" ? "active" : ""}`} onClick={() => setView("OPEN")}>Open</button>
          <button className={`tab ${view === "CLOSED" ? "active" : ""}`} onClick={() => setView("CLOSED")}>Closed</button>
          <button className={`tab ${view === "VOID" ? "active" : ""}`} onClick={() => setView("VOID")}>Voided</button>
        </div>
        {view === "OPEN" && data?.length > 0 && (
          <span className="muted">
            {data.length} open · <strong className="num">{money(openTotal, cur)}</strong> running
          </span>
        )}
      </div>

      {loading && !data && <div className="loading-block"><div className="spinner" /></div>}
      {error && <div className="form-error">{error}</div>}

      {data && data.length === 0 && (
        <div className="card empty">
          <Icon name="glass" />
          <h3>{view === "OPEN" ? "No open tabs" : view === "CLOSED" ? "No closed tabs yet" : "No voided tabs"}</h3>
          {view === "OPEN" && <p>Open a tab when a table or customer wants to pay at the end.</p>}
        </div>
      )}

      {data && data.length > 0 && view === "OPEN" && (
        <div className="tab-grid">
          {data.map((t) => (
            <button key={t.id} className="card tab-card" onClick={() => navigate(`/app/tabs/${t.id}`)}>
              <div className="row-between">
                <h3>{t.name}</h3>
                <span className="badge badge-primary">{since(t.openedAt)}</span>
              </div>
              {t.note && <span className="muted small">{t.note}</span>}
              <span className="tab-total num">{money(t.total, cur)}</span>
              <span className="muted small">{t.itemCount} item{t.itemCount === 1 ? "" : "s"} · opened by {t.openedByName}</span>
            </button>
          ))}
        </div>
      )}

      {data && data.length > 0 && view !== "OPEN" && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tab</th><th>Opened</th><th>{view === "CLOSED" ? "Closed" : "Voided"}</th><th>By</th>
                {view === "CLOSED" && <th>Receipt</th>}<th className="right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => navigate(`/app/tabs/${t.id}`)}>
                  <td><strong>{t.name}</strong>{t.note && <div className="muted small">{t.note}</div>}</td>
                  <td>{dateTime(t.openedAt)}</td>
                  <td>{dateTime(t.closedAt)}</td>
                  <td>{t.closedByName}</td>
                  {view === "CLOSED" && <td>#{t.receiptNo}</td>}
                  <td className="right num">{money(t.total, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {opening && <OpenTabModal onClose={() => setOpening(false)} onOpened={(t) => navigate(`/app/tabs/${t.id}`)} />}
    </div>
  );
}

export function OpenTabModal({ onClose, onOpened }) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/tabs", { method: "POST", body: { name, note } });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onOpened(res.data);
  };
  return (
    <Modal
      title="Open a tab"
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="tab-form" disabled={busy}>{busy ? "Opening..." : "Open tab"}</button></>}
    >
      <form id="tab-form" className="stack" onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}
        <div className="field">
          <label htmlFor="tab-name">Table or customer</label>
          <input id="tab-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Table 4, or Kevin" required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="tab-note">Note</label>
          <input id="tab-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, e.g. ID held at the bar" />
        </div>
      </form>
    </Modal>
  );
}
