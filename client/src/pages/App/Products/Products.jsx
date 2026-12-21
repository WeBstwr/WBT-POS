import { useMemo, useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { toast } from "../../../store/toastStore.js";
import { typeInfo } from "../../../config/businessTypes.js";
import "./products.css";

export default function Products() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const products = useAsync(() => api("/api/products", { query: { includeInactive: "true" } }), []);
  const categories = useAsync(() => api("/api/categories"), []);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState(null); // product or {} for new
  const [archiving, setArchiving] = useState(null);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products.data || []).filter(
      (p) =>
        (showArchived || p.active) &&
        (!categoryId || p.categoryId === categoryId) &&
        (!q || p.name.toLowerCase().includes(q) || (p.barcode || "").includes(q) || (p.sku || "").toLowerCase().includes(q)),
    );
  }, [products.data, search, categoryId, showArchived]);

  const reloadAll = () => {
    products.reload();
    categories.reload();
  };

  const archive = async () => {
    setBusy(true);
    const res = await api(`/api/products/${archiving.id}`, { method: "DELETE" });
    setBusy(false);
    setArchiving(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reloadAll();
  };

  const restore = async (p) => {
    const res = await api(`/api/products/${p.id}`, { method: "PATCH", body: { active: true } });
    if (!res.success) return toast.error(res.message);
    toast.success(`${p.name} restored.`);
    reloadAll();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Products</h1>
          <p>Your catalogue: prices, costs, barcodes and reorder levels.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({})}><Icon name="plus" /> Add product</button>
      </div>

      <div className="products-layout">
        <div className="card">
          <div className="card-head" style={{ flexWrap: "wrap" }}>
            <div className="row wrap" style={{ flex: 1 }}>
              <input className="input" placeholder="Search name, SKU or barcode" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: "32rem" }} />
              <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} style={{ width: "auto" }} aria-label="Category">
                <option value="">All categories</option>
                {(categories.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
            </div>
          </div>
          {products.loading && !products.data ? (
            <div className="loading-block"><div className="spinner" /></div>
          ) : list.length === 0 ? (
            <div className="empty">
              <Icon name="box" />
              <h3>{products.data?.length ? "No products match" : "No products yet"}</h3>
              <p>{products.data?.length ? "Try a different search." : "Add your first product to start selling."}</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="right">Price</th>
                    <th className="right">Cost</th>
                    <th className="right">Stock</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id} style={p.active ? undefined : { opacity: 0.55 }}>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="muted small">
                          {[p.sku && `SKU ${p.sku}`, p.barcode].filter(Boolean).join(" · ") || "—"}
                          {!p.active && " · archived"}
                        </div>
                      </td>
                      <td>{p.categoryName || <span className="muted">—</span>}</td>
                      <td className="right num">{money(p.price, cur)}</td>
                      <td className="right num muted">{money(p.cost, cur)}</td>
                      <td className="right num">
                        {p.trackStock ? (
                          <span className={p.stockQty <= 0 ? "danger-text" : p.stockQty <= p.reorderLevel ? "warn-text" : ""}>
                            {p.stockQty} <span className="muted small">{p.unit}</span>
                          </span>
                        ) : (
                          <span className="muted small">Not tracked</span>
                        )}
                      </td>
                      <td className="actions">
                        {p.active ? (
                          <>
                            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><Icon name="edit" /></button>
                            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setArchiving(p)} aria-label={`Archive ${p.name}`}><Icon name="trash" /></button>
                          </>
                        ) : (
                          <button className="btn btn-sm" onClick={() => restore(p)}>Restore</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <CategoriesCard categories={categories} onChange={reloadAll} />
      </div>

      {editing && (
        <ProductModal
          product={editing}
          categories={categories.data || []}
          units={typeInfo(business.type).units}
          currency={cur}
          onClose={() => setEditing(null)}
          onSaved={reloadAll}
        />
      )}
      {archiving && (
        <ConfirmModal
          title="Archive product?"
          message={`${archiving.name} will be hidden from the register. Past sales keep their history and you can restore it any time.`}
          confirmLabel="Archive"
          danger
          busy={busy}
          onConfirm={archive}
          onClose={() => setArchiving(null)}
        />
      )}
    </div>
  );
}

function ProductModal({ product, categories, units, currency, onClose, onSaved }) {
  const isNew = !product.id;
  const [form, setForm] = useState({
    name: product.name || "",
    categoryId: product.categoryId || "",
    price: product.price ?? "",
    cost: product.cost ?? "",
    sku: product.sku || "",
    barcode: product.barcode || "",
    unit: product.unit || units[0],
    trackStock: product.trackStock ?? true,
    reorderLevel: product.reorderLevel ?? 5,
    stockQty: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const margin = Number(form.price) > 0 && form.cost !== "" ? ((Number(form.price) - Number(form.cost)) / Number(form.price)) * 100 : null;

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const body = {
      ...form,
      price: Number(form.price),
      cost: Number(form.cost || 0),
      reorderLevel: Number(form.reorderLevel || 0),
    };
    if (isNew) body.stockQty = Number(form.stockQty || 0);
    else delete body.stockQty;
    const res = isNew
      ? await api("/api/products", { method: "POST", body })
      : await api(`/api/products/${product.id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved();
    onClose();
  };

  return (
    <Modal
      title={isNew ? "Add product" : `Edit ${product.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="product-form" disabled={busy}>{busy ? "Saving..." : "Save product"}</button>
        </>
      }
    >
      <form id="product-form" className="form-grid" onSubmit={submit}>
        {error && <div className="form-error span-2">{error}</div>}
        <div className="field span-2">
          <label htmlFor="p-name">Name</label>
          <input id="p-name" className="input" value={form.name} onChange={set("name")} required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="p-cat">Category</label>
          <select id="p-cat" className="select" value={form.categoryId} onChange={set("categoryId")}>
            <option value="">None</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-unit">Unit</label>
          <input id="p-unit" className="input" list="unit-list" value={form.unit} onChange={set("unit")} />
          <datalist id="unit-list">{units.map((u) => <option key={u} value={u} />)}</datalist>
        </div>
        <div className="field">
          <label htmlFor="p-price">Selling price ({currency})</label>
          <input id="p-price" className="input" type="number" min="0" step="0.01" value={form.price} onChange={set("price")} required />
        </div>
        <div className="field">
          <label htmlFor="p-cost">Cost price ({currency})</label>
          <input id="p-cost" className="input" type="number" min="0" step="0.01" value={form.cost} onChange={set("cost")} />
          {margin !== null && <span className="hint">Margin {margin.toFixed(0)}%</span>}
        </div>
        <div className="field">
          <label htmlFor="p-sku">SKU</label>
          <input id="p-sku" className="input" value={form.sku} onChange={set("sku")} />
        </div>
        <div className="field">
          <label htmlFor="p-bar">Barcode</label>
          <input id="p-bar" className="input" value={form.barcode} onChange={set("barcode")} placeholder="Scan or type" />
        </div>
        <div className="field span-2">
          <label className="check"><input type="checkbox" checked={form.trackStock} onChange={set("trackStock")} /> Track stock for this product</label>
          <span className="hint">Turn off for services or made-to-order items.</span>
        </div>
        {form.trackStock && (
          <>
            {isNew && (
              <div className="field">
                <label htmlFor="p-stock">Opening stock</label>
                <input id="p-stock" className="input" type="number" min="0" step="1" value={form.stockQty} onChange={set("stockQty")} placeholder="0" />
              </div>
            )}
            <div className="field">
              <label htmlFor="p-reorder">Reorder level</label>
              <input id="p-reorder" className="input" type="number" min="0" step="1" value={form.reorderLevel} onChange={set("reorderLevel")} />
              <span className="hint">We flag it as critical at or below this.</span>
            </div>
            {!isNew && (
              <p className="hint span-2 muted small">To change stock, use Restock or Count stock under Inventory so it's recorded.</p>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}

function CategoriesCard({ categories, onChange }) {
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [deleting, setDeleting] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    const res = await api("/api/categories", { method: "POST", body: { name } });
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    setName("");
    onChange();
  };
  const rename = async (id) => {
    const res = await api(`/api/categories/${id}`, { method: "PATCH", body: { name: editName } });
    if (!res.success) return toast.error(res.message);
    setEditingId(null);
    onChange();
  };
  const remove = async () => {
    const res = await api(`/api/categories/${deleting.id}`, { method: "DELETE" });
    setDeleting(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onChange();
  };

  return (
    <div className="card">
      <div className="card-head"><h3>Categories</h3></div>
      <div className="card-body stack">
        <form className="row" onSubmit={add}>
          <input className="input" placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} required />
          <button className="btn btn-icon" aria-label="Add category"><Icon name="plus" /></button>
        </form>
        {(categories.data || []).length === 0 && <p className="muted small">No categories yet.</p>}
        <ul style={{ listStyle: "none" }}>
          {(categories.data || []).map((c) => (
            <li key={c.id} className="row-between" style={{ padding: "0.8rem 0", borderBottom: "1px solid var(--border)" }}>
              {editingId === c.id ? (
                <form className="row" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); rename(c.id); }}>
                  <input className="input" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
                  <button className="btn btn-icon btn-sm" aria-label="Save"><Icon name="check" /></button>
                  <button type="button" className="btn btn-icon btn-sm btn-ghost" onClick={() => setEditingId(null)} aria-label="Cancel"><Icon name="x" /></button>
                </form>
              ) : (
                <>
                  <span>{c.name} <span className="muted small">· {c.productCount}</span></span>
                  <span className="row" style={{ gap: "0.2rem" }}>
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setEditingId(c.id); setEditName(c.name); }} aria-label={`Rename ${c.name}`}><Icon name="edit" /></button>
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDeleting(c)} aria-label={`Delete ${c.name}`}><Icon name="trash" /></button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
      {deleting && (
        <ConfirmModal
          title="Delete category?"
          message={`"${deleting.name}" will be deleted. Its ${deleting.productCount} product(s) stay, just without a category.`}
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
