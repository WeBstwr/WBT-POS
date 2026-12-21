import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import "./tables.css";

export function since(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

// Keeps a list fresh while the page is open, so waiters see what the kitchen marked ready.
export function usePolling(reload, ms) {
  useEffect(() => {
    const timer = setInterval(reload, ms);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export default function Tables() {
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const navigate = useNavigate();
  const [view, setView] = useState("FLOOR");
  const tables = useAsync(() => api("/api/tables"), [business.id]);
  const open = useAsync(() => api("/api/orders", { query: { status: "OPEN" } }), [business.id]);
  const [opening, setOpening] = useState(null); // a table, or "takeaway"
  const [managing, setManaging] = useState(false);
  const canManage = role !== "CASHIER";

  usePolling(() => {
    tables.reload();
    open.reload();
  }, 15000);

  const takeaways = (open.data || []).filter((o) => !o.tableId);
  const areas = groupByArea(tables.data || []);
  const busy = (tables.data || []).filter((t) => t.order).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Tables</h1>
          <p>Tap a free table to seat guests, or a busy one to add to its order and take payment.</p>
        </div>
        <div className="page-actions">
          {canManage && <button className="btn" onClick={() => setManaging(true)}><Icon name="edit" /> Edit tables</button>}
          <button className="btn btn-primary btn-lg" onClick={() => setOpening("takeaway")}><Icon name="plus" /> New takeaway</button>
        </div>
      </div>

      <div className="row-between wrap" style={{ marginBottom: "1.6rem" }}>
        <div className="tabs">
          <button className={`tab ${view === "FLOOR" ? "active" : ""}`} onClick={() => setView("FLOOR")}>Floor</button>
          <button className={`tab ${view === "CLOSED" ? "active" : ""}`} onClick={() => setView("CLOSED")}>Paid orders</button>
          <button className={`tab ${view === "VOID" ? "active" : ""}`} onClick={() => setView("VOID")}>Voided</button>
        </div>
        {view === "FLOOR" && tables.data && (
          <span className="muted">
            {busy} of {tables.data.length} tables busy
            {open.data?.length > 0 && <> · <strong className="num">{money(open.data.reduce((a, o) => a + o.due, 0), cur)}</strong> open</>}
          </span>
        )}
      </div>

      {view === "FLOOR" ? (
        <>
          {tables.loading && !tables.data && <div className="loading-block"><div className="spinner" /></div>}
          {tables.error && <div className="form-error">{tables.error}</div>}
          {tables.data?.length === 0 && (
            <div className="card empty">
              <Icon name="table" />
              <h3>No tables yet</h3>
              <p>{canManage ? "Add the tables on your floor to start taking orders per table." : "Ask a manager to add the tables."}</p>
              {canManage && <button className="btn btn-primary" onClick={() => setManaging(true)}><Icon name="plus" /> Add tables</button>}
            </div>
          )}
          {areas.map(([area, list]) => (
            <section key={area} className="floor-area">
              <h3 className="floor-title">{area}</h3>
              <div className="floor-grid">
                {list.map((t) => (
                  <TableCard key={t.id} table={t} currency={cur} onClick={() => (t.order ? navigate(`/app/orders/${t.order.id}`) : setOpening(t))} />
                ))}
              </div>
            </section>
          ))}
          {takeaways.length > 0 && (
            <section className="floor-area">
              <h3 className="floor-title">Takeaway</h3>
              <div className="floor-grid">
                {takeaways.map((o) => (
                  <TableCard key={o.id} table={{ name: o.label, order: o }} currency={cur} onClick={() => navigate(`/app/orders/${o.id}`)} />
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <OrderHistory status={view} currency={cur} />
      )}

      {opening && (
        <OpenOrderModal
          table={opening === "takeaway" ? null : opening}
          onClose={() => setOpening(null)}
          onOpened={(o) => navigate(`/app/orders/${o.id}`)}
        />
      )}
      {managing && (
        <ManageTablesModal
          tables={tables.data || []}
          onChanged={tables.reload}
          onClose={() => setManaging(false)}
        />
      )}
    </div>
  );
}

function groupByArea(tables) {
  const map = new Map();
  tables.forEach((t) => {
    const key = t.area || "Tables";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  });
  return [...map.entries()];
}

function TableCard({ table: t, currency, onClick }) {
  const o = t.order;
  const state = !o ? "free" : o.readyCount > 0 ? "ready" : "busy";
  return (
    <button className={`card table-card ${state}`} onClick={onClick} aria-label={o ? `${t.name}, order ${o.number}` : `${t.name}, free`}>
      <div className="row-between">
        <h3>{t.name}</h3>
        {o ? <span className="badge badge-primary">{since(o.openedAt)}</span> : <span className="badge">Free</span>}
      </div>
      {o ? (
        <>
          <span className="table-due num">{money(o.due, currency)}</span>
          <span className="muted small">
            #{o.number} · {o.guests} guest{o.guests === 1 ? "" : "s"} · {o.waiterName}
          </span>
          <span className="table-flags">
            {o.pendingCount > 0 && <span className="badge badge-info">{o.pendingCount} not sent</span>}
            {o.cookingCount > 0 && <span className="badge">{o.cookingCount} cooking</span>}
            {o.readyCount > 0 && <span className="badge badge-warning">{o.readyCount} ready</span>}
          </span>
        </>
      ) : (
        <span className="muted">{t.seats} seats</span>
      )}
    </button>
  );
}

function OrderHistory({ status, currency }) {
  const navigate = useNavigate();
  const { data, loading, error } = useAsync(() => api("/api/orders", { query: { status } }), [status]);
  if (loading && !data) return <div className="loading-block"><div className="spinner" /></div>;
  if (error) return <div className="form-error">{error}</div>;
  if (!data.length) {
    return (
      <div className="card empty">
        <Icon name="receipt" />
        <h3>{status === "CLOSED" ? "No paid orders yet" : "No voided orders"}</h3>
      </div>
    );
  }
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr><th>Order</th><th>Table</th><th>Opened</th><th>{status === "CLOSED" ? "Paid" : "Voided"}</th><th>Waiter</th><th className="right">Total</th></tr>
        </thead>
        <tbody>
          {data.map((o) => (
            <tr key={o.id} className="clickable" onClick={() => navigate(`/app/orders/${o.id}`)}>
              <td><strong>#{o.number}</strong></td>
              <td>{o.label}{o.note && <div className="muted small">{o.note}</div>}</td>
              <td>{dateTime(o.openedAt)}</td>
              <td>{dateTime(o.closedAt)}</td>
              <td>{o.waiterName}</td>
              <td className="right num">{money(o.total, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OpenOrderModal({ table, onClose, onOpened }) {
  const [guests, setGuests] = useState(table ? Math.min(2, table.seats) : 1);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = table ? { tableId: table.id, guests, note } : { label, guests, note };
    const res = await api("/api/orders", { method: "POST", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onOpened(res.data);
  };
  return (
    <Modal
      title={table ? `Seat guests at ${table.name}` : "New takeaway order"}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="order-form" disabled={busy}>{busy ? "Opening..." : "Open order"}</button></>}
    >
      <form id="order-form" className="stack" onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}
        {!table && (
          <div className="field">
            <label htmlFor="order-label">Customer name</label>
            <input id="order-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Optional, e.g. Kevin" autoFocus />
          </div>
        )}
        <div className="field">
          <label htmlFor="order-guests">Guests</label>
          <div className="row">
            <button type="button" className="btn btn-icon" onClick={() => setGuests((g) => Math.max(1, g - 1))} aria-label="Fewer guests"><Icon name="minus" /></button>
            <input id="order-guests" className="input num" style={{ width: "8rem", textAlign: "center" }} type="number" min="1" max="100" value={guests} onChange={(e) => setGuests(Number(e.target.value) || 1)} />
            <button type="button" className="btn btn-icon" onClick={() => setGuests((g) => Math.min(100, g + 1))} aria-label="More guests"><Icon name="plus" /></button>
            {table && <span className="muted small">{table.seats} seats</span>}
          </div>
        </div>
        <div className="field">
          <label htmlFor="order-note">Note</label>
          <input id="order-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional, e.g. Birthday, allergic to nuts" />
        </div>
      </form>
    </Modal>
  );
}

// Adds several tables at once, numbering on from what already exists (T1, T2, ...).
export function AddTablesForm({ existing, onAdded }) {
  const [count, setCount] = useState(6);
  const [prefix, setPrefix] = useState("T");
  const [area, setArea] = useState("");
  const [seats, setSeats] = useState(4);
  const [busy, setBusy] = useState(false);

  const taken = new Set(existing.map((t) => t.name.toLowerCase()));
  const names = [];
  for (let n = 1; names.length < Math.max(0, Math.min(Number(count) || 0, 50)) && n < 500; n++) {
    const name = `${prefix.trim()}${prefix.trim().length > 1 ? " " : ""}${n}`;
    if (!taken.has(name.toLowerCase())) names.push(name);
  }

  const submit = async (e) => {
    e.preventDefault();
    if (!prefix.trim() || names.length === 0) return;
    setBusy(true);
    let added = 0;
    for (const name of names) {
      const res = await api("/api/tables", { method: "POST", body: { name, seats, area } });
      if (!res.success) {
        toast.error(res.message);
        break;
      }
      added += 1;
    }
    setBusy(false);
    if (added) toast.success(`${added} table${added === 1 ? "" : "s"} added.`);
    onAdded();
  };

  return (
    <form className="add-tables" onSubmit={submit}>
      <div className="field">
        <label htmlFor="at-count">How many</label>
        <input id="at-count" className="input" type="number" min="1" max="50" value={count} onChange={(e) => setCount(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="at-prefix">Name starts with</label>
        <input id="at-prefix" className="input" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="T or Table" />
      </div>
      <div className="field">
        <label htmlFor="at-seats">Seats each</label>
        <input id="at-seats" className="input" type="number" min="1" max="50" value={seats} onChange={(e) => setSeats(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="at-area">Area</label>
        <input id="at-area" className="input" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Optional, e.g. Terrace" />
      </div>
      <button className="btn btn-primary" disabled={busy || !prefix.trim() || names.length === 0}>
        <Icon name="plus" /> {busy ? "Adding..." : names.length ? `Add ${names[0]}${names.length > 1 ? `–${names[names.length - 1]}` : ""}` : "Add tables"}
      </button>
    </form>
  );
}

function ManageTablesModal({ tables, onChanged, onClose }) {
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    const res = await api(`/api/tables/${removing.id}`, { method: "DELETE" });
    setBusy(false);
    setRemoving(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onChanged();
  };
  return (
    <Modal title="Edit tables" size="lg" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="stack">
        <AddTablesForm existing={tables} onAdded={onChanged} />
        {tables.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Table</th><th>Seats</th><th>Area</th><th /></tr></thead>
              <tbody>
                {tables.map((t) =>
                  editing === t.id ? (
                    <EditTableRow key={t.id} table={t} onDone={() => { setEditing(null); onChanged(); }} onCancel={() => setEditing(null)} />
                  ) : (
                    <tr key={t.id}>
                      <td><strong>{t.name}</strong>{t.order && <span className="badge badge-primary" style={{ marginLeft: "0.8rem" }}>In use</span>}</td>
                      <td>{t.seats}</td>
                      <td>{t.area || <span className="muted">—</span>}</td>
                      <td className="right">
                        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(t.id)} aria-label={`Edit ${t.name}`}><Icon name="edit" /></button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setRemoving(t)} aria-label={`Remove ${t.name}`}><Icon name="trash" /></button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {removing && (
        <ConfirmModal
          title={`Remove ${removing.name}?`}
          message="Past orders on this table keep their history."
          confirmLabel="Remove table"
          danger
          busy={busy}
          onConfirm={remove}
          onClose={() => setRemoving(null)}
        />
      )}
    </Modal>
  );
}

function EditTableRow({ table, onDone, onCancel }) {
  const [form, setForm] = useState({ name: table.name, seats: table.seats, area: table.area || "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    const res = await api(`/api/tables/${table.id}`, { method: "PATCH", body: form });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone();
  };
  return (
    <tr>
      <td><input className="input" aria-label="Table name" value={form.name} onChange={set("name")} /></td>
      <td><input className="input" aria-label="Seats" type="number" min="1" max="50" style={{ width: "8rem" }} value={form.seats} onChange={set("seats")} /></td>
      <td><input className="input" aria-label="Area" value={form.area} onChange={set("area")} /></td>
      <td className="right">
        <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>Save</button>
        <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </td>
    </tr>
  );
}
