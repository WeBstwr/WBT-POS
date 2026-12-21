import { useState } from "react";
import Modal from "../Modal/Modal.jsx";
import useBusinessStore from "../../store/businessStore.js";
import { api } from "../../utils/api.js";
import { useAsync } from "../../utils/useAsync.js";
import { hasModule } from "../../config/businessTypes.js";
import { toast } from "../../store/toastStore.js";

// product: { productId|id, name, unit, stockQty, cost? }, suggested: number
export function RestockModal({ product, suggested, onClose, onDone }) {
  const business = useBusinessStore((s) => s.business);
  const withSuppliers = hasModule(business, "suppliers");
  const { data: suppliers } = useAsync(
    () => (withSuppliers ? api("/api/suppliers") : Promise.resolve({ success: true, data: [] })),
    [],
  );
  const [form, setForm] = useState({ qty: suggested || "", supplierId: "", cost: "", note: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/inventory/restock", {
      method: "POST",
      body: { productId: product.productId || product.id, ...form, qty: Number(form.qty) },
    });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone?.(res.data);
    onClose();
  };

  return (
    <Modal
      title={`Restock ${product.name}`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="restock-form" disabled={busy}>
            {busy ? "Saving..." : "Add stock"}
          </button>
        </>
      }
    >
      <form id="restock-form" className="stack" onSubmit={submit}>
        <p className="muted">
          In stock now: <strong>{product.stockQty} {product.unit}</strong>
          {suggested > 0 && <> · suggested reorder: <strong>{suggested}</strong></>}
        </p>
        <div className="field">
          <label htmlFor="rqty">Quantity received</label>
          <input id="rqty" className="input" type="number" min="1" step="1" value={form.qty} onChange={set("qty")} required autoFocus />
        </div>
        {withSuppliers && (
          <div className="field">
            <label htmlFor="rsup">Supplier</label>
            <select id="rsup" className="select" value={form.supplierId} onChange={set("supplierId")}>
              <option value="">Not recorded</option>
              {(suppliers || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="rcost">New unit cost ({business.currency})</label>
          <input id="rcost" className="input" type="number" min="0" step="0.01" value={form.cost} onChange={set("cost")} placeholder="Leave blank to keep current" />
        </div>
        <div className="field">
          <label htmlFor="rnote">Note</label>
          <input id="rnote" className="input" value={form.note} onChange={set("note")} placeholder="e.g. Invoice number" />
        </div>
      </form>
    </Modal>
  );
}

export function AdjustModal({ product, onClose, onDone }) {
  const [form, setForm] = useState({ newQty: product.stockQty, note: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const diff = Number(form.newQty) - product.stockQty;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await api("/api/inventory/adjust", {
      method: "POST",
      body: { productId: product.productId || product.id, newQty: Number(form.newQty), note: form.note },
    });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone?.(res.data);
    onClose();
  };

  return (
    <Modal
      title={`Count stock: ${product.name}`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="adjust-form" disabled={busy}>
            {busy ? "Saving..." : "Save count"}
          </button>
        </>
      }
    >
      <form id="adjust-form" className="stack" onSubmit={submit}>
        <p className="muted">
          System says <strong>{product.stockQty} {product.unit}</strong>. Enter what you actually counted.
        </p>
        <div className="field">
          <label htmlFor="aqty">Counted quantity</label>
          <input id="aqty" className="input" type="number" min="0" step="1" value={form.newQty} onChange={set("newQty")} required autoFocus />
          {Number.isFinite(diff) && diff !== 0 && (
            <span className={`hint ${diff < 0 ? "danger-text" : "success-text"}`}>
              {diff > 0 ? "+" : ""}{diff} {product.unit} difference
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="anote">Reason</label>
          <input id="anote" className="input" value={form.note} onChange={set("note")} placeholder="e.g. Damaged, expired, monthly count" />
        </div>
      </form>
    </Modal>
  );
}
