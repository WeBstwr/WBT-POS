import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import { RoleBadge } from "../../../components/StatusBadge/StatusBadge.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import useUserStore from "../../../store/userStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { toast } from "../../../store/toastStore.js";
import { initials } from "../../../utils/format.js";

export default function Staff() {
  const role = useBusinessStore((s) => s.role);
  const me = useUserStore((s) => s.user);
  const { data, loading, reload } = useAsync(() => api("/api/staff"), []);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);

  const canManage = (m) => m.role !== "OWNER" && m.userId !== me.id && (role === "OWNER" || m.role === "CASHIER");

  const update = async (m, body) => {
    const res = await api(`/api/staff/${m.id}`, { method: "PATCH", body });
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reload();
  };
  const remove = async () => {
    const res = await api(`/api/staff/${removing.id}`, { method: "DELETE" });
    setRemoving(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Staff</h1>
          <p>
            Cashiers sell and see their own sales. Managers also run products, stock, suppliers and reports.
            {role === "MANAGER" && " As a manager you can add and manage cashiers."}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" /> Add staff</button>
      </div>
      <div className="card">
        {loading && !data ? (
          <div className="loading-block"><div className="spinner" /></div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Person</th><th>Phone</th><th>Role</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {(data || []).map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="row">
                        <span className="avatar" style={{ width: "3.4rem", height: "3.4rem", fontSize: "1.2rem" }}>{initials(m.fullName)}</span>
                        <div>
                          <strong>{m.fullName}</strong>{m.userId === me.id && <span className="muted small"> (you)</span>}
                          <div className="muted small">{m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>{m.phone || "—"}</td>
                    <td>
                      {canManage(m) && role === "OWNER" ? (
                        <select className="select" style={{ width: "auto", height: "3.4rem" }} value={m.role} onChange={(e) => update(m, { role: e.target.value })} aria-label={`Role for ${m.fullName}`}>
                          <option value="MANAGER">Manager</option>
                          <option value="CASHIER">Cashier</option>
                        </select>
                      ) : (
                        <RoleBadge role={m.role} />
                      )}
                    </td>
                    <td>{m.active ? <span className="badge badge-success">Active</span> : <span className="badge">Disabled</span>}</td>
                    <td className="actions">
                      {canManage(m) && (
                        <>
                          <button className="btn btn-sm" onClick={() => update(m, { active: !m.active })} aria-label={`${m.active ? "Disable" : "Enable"} ${m.fullName}`}>{m.active ? "Disable" : "Enable"}</button>
                          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setRemoving(m)} aria-label={`Remove ${m.fullName}`}><Icon name="trash" /></button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <AddStaffModal myRole={role} onClose={() => setAdding(false)} onSaved={reload} />}
      {removing && (
        <ConfirmModal
          title="Remove from staff?"
          message={`${removing.fullName} will lose access to this business. Their past sales stay on record.`}
          confirmLabel="Remove"
          danger
          onConfirm={remove}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

function AddStaffModal({ myRole, onClose, onSaved }) {
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "", role: "CASHIER" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/staff", { method: "POST", body: form });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved();
    onClose();
  };
  return (
    <Modal
      title="Add staff member"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="staff-form" disabled={busy}>{busy ? "Adding..." : "Add"}</button></>}
    >
      <form id="staff-form" className="form-grid" onSubmit={submit}>
        {error && <div className="form-error span-2">{error}</div>}
        <p className="span-2 muted small">
          They'll sign in with this email and password. If they already have a WBT POS account, just enter their email: they'll get access to this business with their existing password.
        </p>
        <div className="field span-2"><label htmlFor="st-name">Full name</label><input id="st-name" className="input" value={form.fullName} onChange={set("fullName")} autoFocus /></div>
        <div className="field"><label htmlFor="st-email">Email</label><input id="st-email" className="input" type="email" value={form.email} onChange={set("email")} required /></div>
        <div className="field"><label htmlFor="st-phone">Phone</label><input id="st-phone" className="input" value={form.phone} onChange={set("phone")} /></div>
        <div className="field"><label htmlFor="st-pass">Password</label><input id="st-pass" className="input" type="password" value={form.password} onChange={set("password")} minLength={6} /></div>
        <div className="field">
          <label htmlFor="st-role">Role</label>
          <select id="st-role" className="select" value={form.role} onChange={set("role")}>
            <option value="CASHIER">Cashier</option>
            {myRole === "OWNER" && <option value="MANAGER">Manager</option>}
          </select>
        </div>
      </form>
    </Modal>
  );
}
