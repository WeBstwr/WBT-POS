import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { toast } from "../../../store/toastStore.js";
import { CURRENCIES, MODULES, missingRequirement, typeInfo } from "../../../config/businessTypes.js";
import { useMock } from "../../../utils/config.js";
import { clearLocalSession } from "../../../utils/session.js";

export default function Settings() {
  const { business, updateBusiness } = useBusinessStore();
  const type = typeInfo(business.type);
  const [form, setForm] = useState({
    name: business.name,
    phone: business.phone || "",
    address: business.address || "",
    currency: business.currency,
    taxRate: business.taxRate,
    receiptFooter: business.receiptFooter || "",
  });
  const [modules, setModules] = useState(() => new Set(business.modules));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (body) => {
    setBusy(true);
    const res = await api("/api/businesses/current", { method: "PATCH", body });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    updateBusiness(res.data);
    toast.success(res.message);
  };

  const toggle = (k) =>
    setModules((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  return (
    <div className="page" style={{ maxWidth: "96rem" }}>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>{business.name} · {type.label}</p>
        </div>
        <Link to="/setup" className="btn"><Icon name="sparkle" /> Open setup guide</Link>
      </div>

      <div className="stack">
        <form className="card" onSubmit={(e) => { e.preventDefault(); save({ ...form, taxRate: Number(form.taxRate) }); }}>
          <div className="card-head"><h3>Business details & receipts</h3></div>
          <div className="card-body form-grid">
            <div className="field span-2"><label htmlFor="b-name">Business name</label><input id="b-name" className="input" value={form.name} onChange={set("name")} required /></div>
            <div className="field"><label htmlFor="b-phone">Phone</label><input id="b-phone" className="input" value={form.phone} onChange={set("phone")} /></div>
            <div className="field"><label htmlFor="b-addr">Location / address</label><input id="b-addr" className="input" value={form.address} onChange={set("address")} /></div>
            <div className="field">
              <label htmlFor="b-cur">Currency</label>
              <select id="b-cur" className="select" value={form.currency} onChange={set("currency")}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="b-tax">Tax rate (%)</label><input id="b-tax" className="input" type="number" min="0" max="100" step="0.01" value={form.taxRate} onChange={set("taxRate")} /></div>
            <div className="field span-2"><label htmlFor="b-foot">Receipt message</label><input id="b-foot" className="input" value={form.receiptFooter} onChange={set("receiptFooter")} maxLength={140} /></div>
          </div>
          <div className="modal-foot"><button className="btn btn-primary" disabled={busy}>Save details</button></div>
        </form>

        <div className="card">
          <div className="card-head"><h3>Modules</h3><span className="muted small">Switched-off modules disappear from the menu.</span></div>
          <div className="card-body">
            <div className="module-list" style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {[...type.modules, ...type.extraModules].map((k) => {
                const m = MODULES[k];
                const missing = missingRequirement(k, modules);
                const locked = m.required || m.comingSoon || Boolean(missing);
                return (
                  <label key={k} className="row" style={{ padding: "1.2rem 1.4rem", border: "1px solid var(--border)", borderRadius: "var(--radius)", alignItems: "flex-start", background: locked ? "var(--surface-2)" : undefined, cursor: locked ? "default" : "pointer" }}>
                    <input type="checkbox" style={{ marginTop: "0.3rem", width: "1.8rem", height: "1.8rem", accentColor: "var(--primary)" }} checked={m.required || (!m.comingSoon && !missing && modules.has(k))} disabled={locked} onChange={() => toggle(k)} />
                    <span style={{ flex: 1 }}><strong>{m.label}</strong><br /><span className="muted small">{m.description}</span></span>
                    {missing && <span className="badge">Needs {missing}</span>}
                    {m.required && <span className="badge">Always on</span>}
                    {m.comingSoon && <span className="badge badge-warning">Coming in phase {m.phase}</span>}
                  </label>
                );
              })}
            </div>
          </div>
          <div className="modal-foot"><button className="btn btn-primary" disabled={busy} onClick={() => save({ modules: [...modules].filter((k) => !missingRequirement(k, modules)) })}>Save modules</button></div>
        </div>

        {useMock && (
          <div className="card">
            <div className="card-head"><h3>Demo data</h3></div>
            <div className="card-body row-between wrap">
              <p className="muted">You're running on the in-browser mock API. Reset wipes everything and restores the demo shop.</p>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  const { resetDb } = await import("../../../mock/db.js");
                  resetDb();
                  clearLocalSession();
                  window.location.href = "/signin";
                }}
              >
                Reset demo data
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
