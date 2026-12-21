import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import OnbNav from "../OnbNav.jsx";
import Icon from "../../../components/Icon/Icon.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { RuleForm, daysLabel, hoursLabel } from "../../App/HappyHour/HappyHour.jsx";
import { AddTablesForm } from "../../App/Tables/Tables.jsx";
import { AddRoomsForm } from "../../App/Rooms/Rooms.jsx";
import { toast } from "../../../store/toastStore.js";
import { CURRENCIES, MODULES, SETUP_STEPS, missingRequirement, typeInfo } from "../../../config/businessTypes.js";
import "../onboarding.css";

export default function Setup() {
  const navigate = useNavigate();
  const { business, updateBusiness } = useBusinessStore();
  const steps = SETUP_STEPS.filter((s) => !s.module || business.modules.includes(s.module));
  const initial = steps.some((s) => s.key === business.setupStep) ? business.setupStep : steps[0].key;
  const [current, setCurrent] = useState(initial);
  const idx = steps.findIndex((s) => s.key === current);

  const goTo = async (key) => {
    setCurrent(key);
    window.scrollTo({ top: 0 });
    const res = await api("/api/businesses/current/setup", { method: "PATCH", body: { setupStep: key } });
    if (res.success) updateBusiness(res.data);
  };
  const next = () => goTo(steps[Math.min(idx + 1, steps.length - 1)].key);
  const back = () => goTo(steps[Math.max(idx - 1, 0)].key);

  const finish = async () => {
    const res = await api("/api/businesses/current/setup", {
      method: "PATCH",
      body: { setupStep: "done", setupCompleted: true },
    });
    if (!res.success) return toast.error(res.message);
    updateBusiness(res.data);
    toast.success(`${business.name} is ready. Happy selling!`);
    navigate("/app");
  };

  const props = { business, next, back, updateBusiness, isFirst: idx === 0 };

  return (
    <div className="onb">
      <OnbNav />
      <main className="onb-main" style={{ maxWidth: "112rem" }}>
        <div className="onb-title row-between wrap">
          <div>
            <h1>Let's set up {business.name}</h1>
            <p>
              {typeInfo(business.type).label} · step {idx + 1} of {steps.length}. Skip anything and come back
              to it in Settings.
            </p>
          </div>
          <Link to="/app" className="btn btn-ghost">Finish later <Icon name="arrowRight" /></Link>
        </div>
        <div className="wizard">
          <nav className="steps" aria-label="Setup steps">
            {steps.map((s, i) => (
              <button
                key={s.key}
                className={`step ${i < idx ? "done" : ""} ${i === idx ? "current" : ""}`}
                onClick={() => goTo(s.key)}
              >
                <span className="dot">{i < idx ? <Icon name="check" strokeWidth={3} /> : i + 1}</span>
                <span>{s.label}</span>
              </button>
            ))}
          </nav>
          <section className="card wizard-panel">
            {current === "details" && <DetailsStep {...props} />}
            {current === "money" && <MoneyStep {...props} />}
            {current === "modules" && <ModulesStep {...props} />}
            {current === "categories" && <CategoriesStep {...props} />}
            {current === "products" && <ProductsStep {...props} />}
            {current === "rooms" && <RoomsStep {...props} />}
            {current === "tables" && <TablesStep {...props} />}
            {current === "happyHour" && <HappyHourStep {...props} />}
            {current === "staff" && <StaffStep {...props} />}
            {current === "done" && <DoneStep {...props} finish={finish} />}
          </section>
        </div>
      </main>
    </div>
  );
}

function Actions({ back, isFirst, onSkip, busy, saveLabel = "Save & continue", formId }) {
  return (
    <div className="wizard-actions">
      <button type="button" className="btn btn-ghost" onClick={back} disabled={isFirst}>
        <Icon name="arrowLeft" /> Back
      </button>
      <div className="row">
        {onSkip && (
          <button type="button" className="btn" onClick={onSkip}>Skip for now</button>
        )}
        <button className="btn btn-primary" disabled={busy} form={formId} type={formId ? "submit" : "button"}>
          {busy ? "Saving..." : saveLabel} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

async function saveBusiness(body, updateBusiness) {
  const res = await api("/api/businesses/current", { method: "PATCH", body });
  if (!res.success) {
    toast.error(res.message);
    return false;
  }
  updateBusiness(res.data);
  return true;
}

// ---------- steps ----------
function DetailsStep({ business, next, back, updateBusiness, isFirst }) {
  const [form, setForm] = useState({ name: business.name, phone: business.phone || "", address: business.address || "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await saveBusiness(form, updateBusiness);
    setBusy(false);
    if (ok) next();
  };
  return (
    <form id="step-form" onSubmit={submit}>
      <h2>Business details</h2>
      <p className="lead">These show on your receipts so customers know where they bought from.</p>
      <div className="form-grid">
        <div className="field span-2">
          <label htmlFor="name">Business name</label>
          <input id="name" className="input" value={form.name} onChange={set("name")} required />
        </div>
        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input id="phone" className="input" value={form.phone} onChange={set("phone")} placeholder="07XX XXX XXX" />
        </div>
        <div className="field">
          <label htmlFor="address">Location / address</label>
          <input id="address" className="input" value={form.address} onChange={set("address")} placeholder="e.g. Moi Avenue, Nairobi" />
        </div>
      </div>
      <Actions back={back} isFirst={isFirst} onSkip={next} busy={busy} formId="step-form" />
    </form>
  );
}

function MoneyStep({ business, next, back, updateBusiness }) {
  const [form, setForm] = useState({
    currency: business.currency || "KES",
    taxRate: business.taxRate ?? 0,
    receiptFooter: business.receiptFooter || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await saveBusiness({ ...form, taxRate: Number(form.taxRate) }, updateBusiness);
    setBusy(false);
    if (ok) next();
  };
  return (
    <form id="step-form" onSubmit={submit}>
      <h2>Currency & tax</h2>
      <p className="lead">
        Set the currency you sell in and a tax rate if you charge one on top of prices. Leave tax at 0 if your
        prices already include it.
      </p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="currency">Currency</label>
          <select id="currency" className="select" value={form.currency} onChange={set("currency")}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tax">Tax rate (%)</label>
          <input id="tax" className="input" type="number" min="0" max="100" step="0.01" value={form.taxRate} onChange={set("taxRate")} />
          <span className="hint">e.g. 16 for VAT added at checkout.</span>
        </div>
        <div className="field span-2">
          <label htmlFor="footer">Receipt message</label>
          <input id="footer" className="input" value={form.receiptFooter} onChange={set("receiptFooter")} maxLength={140} />
        </div>
      </div>
      <Actions back={back} onSkip={next} busy={busy} formId="step-form" />
    </form>
  );
}

function ModulesStep({ business, next, back, updateBusiness }) {
  const type = typeInfo(business.type);
  const keys = [...type.modules, ...type.extraModules];
  const [selected, setSelected] = useState(() => new Set(business.modules));
  const [busy, setBusy] = useState(false);
  const toggle = (k) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  const submit = async () => {
    setBusy(true);
    const ok = await saveBusiness({ modules: [...selected].filter((k) => !missingRequirement(k, selected)) }, updateBusiness);
    setBusy(false);
    if (ok) next();
  };
  return (
    <div>
      <h2>Choose your modules</h2>
      <p className="lead">
        We've switched on what a {type.label.toLowerCase()} usually needs. Turn off what you don't use;
        the menu stays tidier.
      </p>
      <div className="module-list">
        {keys.map((k) => {
          const m = MODULES[k];
          const missing = missingRequirement(k, selected);
          const locked = m.required || m.comingSoon || Boolean(missing);
          return (
            <label key={k} className={`module-row ${locked ? "disabled" : ""}`}>
              <input
                type="checkbox"
                checked={m.required || (!m.comingSoon && !missing && selected.has(k))}
                disabled={locked}
                onChange={() => toggle(k)}
              />
              <span style={{ flex: 1 }}>
                <strong>{m.label}</strong>
                <small>{m.description}</small>
              </span>
              {m.required && <span className="badge">Always on</span>}
              {missing && <span className="badge">Needs {missing}</span>}
              {m.comingSoon && <span className="badge badge-warning">Coming in phase {m.phase}</span>}
            </label>
          );
        })}
      </div>
      <Actions back={back} busy={busy} onSkip={next} formId="step-form" />
      <SubmitBridge onSubmit={submit} />
    </div>
  );
}

// Lets the shared Actions bar trigger a step that isn't a <form>.
function SubmitBridge({ onSubmit }) {
  return (
    <form id="step-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }} hidden />
  );
}

function CategoriesStep({ business, next, back }) {
  const { data: existing, loading, reload } = useAsync(() => api("/api/categories"), []);
  const suggestions = typeInfo(business.type).categories;
  const [picked, setPicked] = useState(() => new Set(suggestions));
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const existingNames = new Set((existing || []).map((c) => c.name.toLowerCase()));

  const toggle = (n) =>
    setPicked((s) => {
      const x = new Set(s);
      x.has(n) ? x.delete(n) : x.add(n);
      return x;
    });

  const addCustom = (e) => {
    e.preventDefault();
    const n = custom.trim();
    if (!n) return;
    setPicked((s) => new Set(s).add(n));
    setCustom("");
  };

  const submit = async () => {
    setBusy(true);
    const toCreate = [...picked].filter((n) => !existingNames.has(n.toLowerCase()));
    for (const name of toCreate) {
      const res = await api("/api/categories", { method: "POST", body: { name } });
      if (!res.success) toast.error(res.message);
    }
    setBusy(false);
    if (toCreate.length) toast.success(`${toCreate.length} categor${toCreate.length === 1 ? "y" : "ies"} added.`);
    reload();
    next();
  };

  const all = [...new Set([...suggestions, ...[...picked]])];
  return (
    <div>
      <h2>Product categories</h2>
      <p className="lead">Categories group your products on the register so cashiers find things fast.</p>
      {loading ? (
        <div className="spinner" />
      ) : (
        <>
          {existing?.length > 0 && (
            <p className="small muted" style={{ marginBottom: "1.2rem" }}>
              Already created: {existing.map((c) => c.name).join(", ")}
            </p>
          )}
          <div className="row wrap">
            {all.map((n) => {
              const exists = existingNames.has(n.toLowerCase());
              return (
                <button
                  type="button"
                  key={n}
                  className={`chip ${picked.has(n) || exists ? "active" : ""}`}
                  onClick={() => !exists && toggle(n)}
                  disabled={exists}
                  title={exists ? "Already created" : ""}
                >
                  {(picked.has(n) || exists) && <Icon name="check" size="1.4rem" strokeWidth={3} />}
                  {n}
                </button>
              );
            })}
          </div>
          <form className="row" style={{ marginTop: "2rem", maxWidth: "48rem" }} onSubmit={addCustom}>
            <input className="input" placeholder="Add your own category" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn"><Icon name="plus" /> Add</button>
          </form>
        </>
      )}
      <Actions back={back} onSkip={next} busy={busy} formId="step-form" />
      <SubmitBridge onSubmit={submit} />
    </div>
  );
}

function ProductsStep({ business, next, back }) {
  const { data: categories } = useAsync(() => api("/api/categories"), []);
  const { data: products, reload } = useAsync(() => api("/api/products"), []);
  const units = typeInfo(business.type).units;
  const blank = { name: "", categoryId: "", price: "", stockQty: "", unit: units[0] };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/products", {
      method: "POST",
      body: { ...form, price: Number(form.price), stockQty: Number(form.stockQty || 0), reorderLevel: 5 },
    });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(`${res.data.name} added.`);
    setForm((f) => ({ ...blank, categoryId: f.categoryId, unit: f.unit }));
    reload();
  };

  return (
    <div>
      <h2>Add your first products</h2>
      <p className="lead">
        Add a few best sellers now so you can make a sale straight away. You can add barcodes, costs and the
        rest later under Products.
      </p>
      <form className="quick-row" onSubmit={add}>
        <div className="field">
          <label htmlFor="pname">Name</label>
          <input id="pname" className="input" value={form.name} onChange={set("name")} required />
        </div>
        <div className="field">
          <label htmlFor="pcat">Category</label>
          <select id="pcat" className="select" value={form.categoryId} onChange={set("categoryId")}>
            <option value="">None</option>
            {(categories || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pprice">Price ({business.currency})</label>
          <input id="pprice" className="input" type="number" min="0" step="0.01" value={form.price} onChange={set("price")} required />
        </div>
        <div className="field">
          <label htmlFor="pstock">Stock</label>
          <input id="pstock" className="input" type="number" min="0" step="1" value={form.stockQty} onChange={set("stockQty")} placeholder="0" />
        </div>
        <button className="btn btn-primary" disabled={busy}><Icon name="plus" /> Add</button>
      </form>
      {products?.length > 0 && (
        <div className="added-list">
          {products.map((p) => (
            <span key={p.id} className="badge badge-primary" style={{ fontSize: "1.3rem", padding: "0.4rem 1.2rem" }}>
              {p.name} · {money(p.price, business.currency)}
            </span>
          ))}
        </div>
      )}
      <div className="wizard-actions">
        <button type="button" className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button type="button" className="btn btn-primary" onClick={next}>
          {products?.length ? "Continue" : "Skip for now"} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

function RoomsStep({ business, next, back }) {
  const { data: rooms, reload } = useAsync(() => api("/api/rooms"), []);
  return (
    <div>
      <h2>Your rooms</h2>
      <p className="lead">
        Add your rooms with their nightly rate. Add each room type in turn, for example four Standard rooms from 101,
        then two Deluxe from 201.
      </p>
      <AddRoomsForm existing={rooms || []} onAdded={reload} />
      {rooms?.length > 0 && (
        <div className="added-list">
          {rooms.map((r) => (
            <span key={r.id} className="badge badge-primary" style={{ fontSize: "1.3rem", padding: "0.4rem 1.2rem" }}>
              {r.name} · {r.type} · {money(r.rate, business.currency)}
            </span>
          ))}
        </div>
      )}
      <div className="wizard-actions">
        <button type="button" className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button type="button" className="btn btn-primary" onClick={next}>
          {rooms?.length ? "Continue" : "Skip for now"} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

function TablesStep({ next, back }) {
  const { data: tables, reload } = useAsync(() => api("/api/tables"), []);
  return (
    <div>
      <h2>Your tables</h2>
      <p className="lead">
        Add the tables on your floor so waiters can open an order per table. Group them by area if you have a
        terrace or upstairs. Takeaway orders don't need a table.
      </p>
      <AddTablesForm existing={tables || []} onAdded={reload} />
      {tables?.length > 0 && (
        <div className="added-list">
          {tables.map((t) => (
            <span key={t.id} className="badge badge-primary" style={{ fontSize: "1.3rem", padding: "0.4rem 1.2rem" }}>
              {t.name} · {t.seats} seats{t.area ? ` · ${t.area}` : ""}
            </span>
          ))}
        </div>
      )}
      <div className="wizard-actions">
        <button type="button" className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button type="button" className="btn btn-primary" onClick={next}>
          {tables?.length ? "Continue" : "Skip for now"} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

function HappyHourStep({ next, back }) {
  const { data: rules, reload } = useAsync(() => api("/api/happy-hours"), []);
  const [formKey, setFormKey] = useState(0);
  return (
    <div>
      <h2>Happy hour</h2>
      <p className="lead">
        Set a time when drinks are cheaper. Prices on the register and on tabs switch automatically, so nobody
        has to remember. We've filled in a common one: change it or skip.
      </p>
      <RuleForm key={formKey} rule={{}} formId="hh-setup" onSaved={() => { reload(); setFormKey((k) => k + 1); }} />
      <div className="row" style={{ marginTop: "1.6rem" }}>
        <button className="btn" form="hh-setup"><Icon name="plus" /> Save happy hour</button>
      </div>
      {rules?.length > 0 && (
        <div className="added-list">
          {rules.map((r) => (
            <span key={r.id} className="badge badge-warning" style={{ fontSize: "1.3rem", padding: "0.4rem 1.2rem" }}>
              {r.name} · {r.percentOff}% · {daysLabel(r.days)} {hoursLabel(r)}
            </span>
          ))}
        </div>
      )}
      <div className="wizard-actions">
        <button type="button" className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button type="button" className="btn btn-primary" onClick={next}>
          {rules?.length ? "Continue" : "Skip for now"} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

function StaffStep({ next, back }) {
  const { data: staff, reload } = useAsync(() => api("/api/staff"), []);
  const blank = { fullName: "", email: "", password: "", role: "CASHIER" };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/staff", { method: "POST", body: form });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    setForm(blank);
    reload();
  };

  return (
    <div>
      <h2>Add your staff</h2>
      <p className="lead">
        Each person gets their own login. Cashiers can sell and see their own sales; managers can also run
        products, stock and reports.
      </p>
      <form className="quick-row" onSubmit={add}>
        <div className="field">
          <label htmlFor="sname">Full name</label>
          <input id="sname" className="input" value={form.fullName} onChange={set("fullName")} required />
        </div>
        <div className="field">
          <label htmlFor="semail">Email</label>
          <input id="semail" className="input" type="email" value={form.email} onChange={set("email")} required />
        </div>
        <div className="field">
          <label htmlFor="spass">Password</label>
          <input id="spass" className="input" type="password" value={form.password} onChange={set("password")} minLength={6} required />
        </div>
        <div className="field">
          <label htmlFor="srole">Role</label>
          <select id="srole" className="select" value={form.role} onChange={set("role")}>
            <option value="CASHIER">Cashier</option>
            <option value="MANAGER">Manager</option>
          </select>
        </div>
        <button className="btn btn-primary" disabled={busy}><Icon name="plus" /> Add</button>
      </form>
      {staff?.length > 0 && (
        <div className="added-list">
          {staff.map((s) => (
            <span key={s.id} className="badge badge-primary" style={{ fontSize: "1.3rem", padding: "0.4rem 1.2rem" }}>
              {s.fullName} · {s.role.toLowerCase()}
            </span>
          ))}
        </div>
      )}
      <div className="wizard-actions">
        <button type="button" className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button type="button" className="btn btn-primary" onClick={next}>
          {staff?.length > 1 ? "Continue" : "Skip for now"} <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

function DoneStep({ business, back, finish }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="done-hero">
      <div className="big-tick"><Icon name="check" strokeWidth={3} /></div>
      <h2>{business.name} is ready to sell</h2>
      <p className="lead" style={{ maxWidth: "52rem", margin: "1rem auto 0" }}>
        Anything you skipped stays on your dashboard as a checklist. WBT POS will start flagging items that
        are running low as soon as you make sales.
      </p>
      <div className="row" style={{ justifyContent: "center", marginTop: "2.8rem" }}>
        <button className="btn btn-ghost" onClick={back}><Icon name="arrowLeft" /> Back</button>
        <button
          className="btn btn-primary btn-lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await finish();
            setBusy(false);
          }}
        >
          Go to dashboard <Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}
