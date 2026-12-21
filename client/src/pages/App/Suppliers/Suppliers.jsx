import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { toast } from "../../../store/toastStore.js";

export default function Suppliers() {
  const { data, loading, reload } = useAsync(() => api("/api/suppliers"), []);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const remove = async () => {
    const res = await api(`/api/suppliers/${deleting.id}`, { method: "DELETE" });
    setDeleting(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Suppliers</h1>
          <p>The people you buy stock from. Pick one when you restock to keep a record.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({})}><Icon name="plus" /> Add supplier</button>
      </div>
      <div className="card">
        {loading && !data ? (
          <div className="loading-block"><div className="spinner" /></div>
        ) : data?.length === 0 ? (
          <div className="empty">
            <Icon name="truck" />
            <h3>No suppliers yet</h3>
            <p>Add the distributors and wholesalers you buy from.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Notes</th><th></th></tr></thead>
              <tbody>
                {(data || []).map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong></td>
                    <td>{s.phone ? <a href={`tel:${s.phone}`}>{s.phone}</a> : "—"}</td>
                    <td>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : "—"}</td>
                    <td className="muted small">{s.notes || "—"}</td>
                    <td className="actions">
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}><Icon name="edit" /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDeleting(s)} aria-label={`Delete ${s.name}`}><Icon name="trash" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <SupplierModal supplier={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {deleting && (
        <ConfirmModal
          title="Delete supplier?"
          message={`${deleting.name} will be removed. Past restocks keep their quantities but lose the supplier link.`}
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function SupplierModal({ supplier, onClose, onSaved }) {
  const isNew = !supplier.id;
  const [form, setForm] = useState({ name: supplier.name || "", phone: supplier.phone || "", email: supplier.email || "", notes: supplier.notes || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = isNew
      ? await api("/api/suppliers", { method: "POST", body: form })
      : await api(`/api/suppliers/${supplier.id}`, { method: "PATCH", body: form });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved();
    onClose();
  };
  return (
    <Modal
      title={isNew ? "Add supplier" : `Edit ${supplier.name}`}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="sup-form" disabled={busy}>{busy ? "Saving..." : "Save"}</button></>}
    >
      <form id="sup-form" className="form-grid" onSubmit={submit}>
        {error && <div className="form-error span-2">{error}</div>}
        <div className="field span-2"><label htmlFor="s-name">Name</label><input id="s-name" className="input" value={form.name} onChange={set("name")} required autoFocus /></div>
        <div className="field"><label htmlFor="s-phone">Phone</label><input id="s-phone" className="input" value={form.phone} onChange={set("phone")} /></div>
        <div className="field"><label htmlFor="s-email">Email</label><input id="s-email" className="input" type="email" value={form.email} onChange={set("email")} /></div>
        <div className="field span-2"><label htmlFor="s-notes">Notes</label><textarea id="s-notes" className="textarea" value={form.notes} onChange={set("notes")} placeholder="Delivery days, account number, contact person..." /></div>
      </form>
    </Modal>
  );
}
