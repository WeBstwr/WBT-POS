import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { toast } from "../../../store/toastStore.js";
import { DAYS } from "../../../config/businessTypes.js";
import "./happyHour.css";

export function daysLabel(days) {
  const key = [...days].sort().join(",");
  if (key === "0,1,2,3,4,5,6") return "Every day";
  if (key === "1,2,3,4,5") return "Mon–Fri";
  if (key === "0,6") return "Weekends";
  return [...days].sort().map((d) => DAYS[d]).join(", ");
}

export function hoursLabel(r) {
  if (r.startTime === r.endTime) return "all day";
  return `${r.startTime}–${r.endTime}${r.endTime < r.startTime ? " (next day)" : ""}`;
}

export default function HappyHour() {
  const { data, loading, reload } = useAsync(() => api("/api/happy-hours"), []);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const toggle = async (r) => {
    const res = await api(`/api/happy-hours/${r.id}`, { method: "PATCH", body: { active: !r.active } });
    if (!res.success) return toast.error(res.message);
    toast.success(r.active ? `${r.name} paused.` : `${r.name} switched on.`);
    reload();
  };
  const remove = async () => {
    const res = await api(`/api/happy-hours/${deleting.id}`, { method: "DELETE" });
    setDeleting(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Happy hour</h1>
          <p>Automatic discounts on set days and times. Prices switch on the register and on tabs by themselves.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({})}><Icon name="plus" /> New happy hour</button>
      </div>

      {loading && !data && <div className="loading-block"><div className="spinner" /></div>}
      {data?.length === 0 && (
        <div className="card empty">
          <Icon name="clock" />
          <h3>No happy hours yet</h3>
          <p>For example: 20% off beers, Monday to Friday, 17:00 to 19:00.</p>
        </div>
      )}
      <div className="hh-grid">
        {(data || []).map((r) => (
          <div key={r.id} className={`card hh-card ${r.activeNow ? "live" : ""} ${r.active ? "" : "paused"}`}>
            <div className="row-between">
              <h3>{r.name}</h3>
              {r.activeNow ? (
                <span className="badge badge-warning"><Icon name="clock" size="1.3rem" /> On now</span>
              ) : r.active ? (
                <span className="badge">Scheduled</span>
              ) : (
                <span className="badge">Paused</span>
              )}
            </div>
            <div className="hh-off">{r.percentOff}% off</div>
            <div className="muted">
              {daysLabel(r.days)} · {hoursLabel(r)}
            </div>
            <div className="small">{r.categoryNames.length ? r.categoryNames.join(", ") : "All products"}</div>
            <div className="row" style={{ marginTop: "auto", paddingTop: "1rem" }}>
              <button className="btn btn-sm" onClick={() => toggle(r)}>{r.active ? "Pause" : "Switch on"}</button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}><Icon name="edit" /></button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}><Icon name="trash" /></button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <Modal
          title={editing.id ? `Edit ${editing.name}` : "New happy hour"}
          onClose={() => setEditing(null)}
          footer={<><button className="btn" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" form="hh-form">Save</button></>}
        >
          <RuleForm rule={editing} formId="hh-form" onSaved={() => { setEditing(null); reload(); }} />
        </Modal>
      )}
      {deleting && (
        <ConfirmModal
          title="Delete happy hour?"
          message={`"${deleting.name}" will stop applying. Past sales keep the prices they were sold at.`}
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

// Create/edit form, also used by the setup wizard.
export function RuleForm({ rule, formId, onSaved }) {
  const { data: categories } = useAsync(() => api("/api/categories"), []);
  const [form, setForm] = useState({
    name: rule.name || "Happy hour",
    percentOff: rule.percentOff ?? 20,
    days: rule.days || [1, 2, 3, 4, 5],
    startTime: rule.startTime || "17:00",
    endTime: rule.endTime || "19:00",
    categoryIds: rule.categoryIds || [],
  });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleIn = (k, v) =>
    setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const body = { ...form, percentOff: Number(form.percentOff) };
    const res = rule.id
      ? await api(`/api/happy-hours/${rule.id}`, { method: "PATCH", body })
      : await api("/api/happy-hours", { method: "POST", body });
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved(res.data);
  };

  return (
    <form id={formId} className="form-grid" onSubmit={submit}>
      {error && <div className="form-error span-2">{error}</div>}
      <div className="field">
        <label htmlFor="hh-name">Name</label>
        <input id="hh-name" className="input" value={form.name} onChange={set("name")} required />
      </div>
      <div className="field">
        <label htmlFor="hh-off">Discount (%)</label>
        <input id="hh-off" className="input" type="number" min="1" max="99" step="1" value={form.percentOff} onChange={set("percentOff")} required />
      </div>
      <div className="field span-2">
        <span className="label">Days</span>
        <div className="row wrap">
          {DAYS.map((d, i) => (
            <button type="button" key={d} className={`chip ${form.days.includes(i) ? "active" : ""}`} onClick={() => toggleIn("days", i)} aria-pressed={form.days.includes(i)}>
              {d}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="hh-start">Starts</label>
        <input id="hh-start" className="input" type="time" value={form.startTime} onChange={set("startTime")} required />
      </div>
      <div className="field">
        <label htmlFor="hh-end">Ends</label>
        <input id="hh-end" className="input" type="time" value={form.endTime} onChange={set("endTime")} required />
        {form.endTime < form.startTime && <span className="hint">Runs past midnight into the next day.</span>}
        {form.endTime === form.startTime && <span className="hint">Same start and end: runs all day.</span>}
      </div>
      <div className="field span-2">
        <span className="label">Applies to</span>
        <div className="row wrap">
          <button type="button" className={`chip ${form.categoryIds.length === 0 ? "active" : ""}`} onClick={() => setForm((f) => ({ ...f, categoryIds: [] }))}>
            All products
          </button>
          {(categories || []).map((c) => (
            <button type="button" key={c.id} className={`chip ${form.categoryIds.includes(c.id) ? "active" : ""}`} onClick={() => toggleIn("categoryIds", c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
