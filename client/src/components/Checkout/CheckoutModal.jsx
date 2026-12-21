import { useState } from "react";
import Icon from "../Icon/Icon.jsx";
import Modal from "../Modal/Modal.jsx";
import { money } from "../../utils/format.js";
import { PAYMENT_METHODS } from "../../config/businessTypes.js";
import "./checkout.css";

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Payment screen shared by the register and tab closing.
// submit(payments) must return an api() result; onDone gets res.data.
// initialPayments lets a caller pre-split the bill (e.g. evenly between guests).
export default function CheckoutModal({
  total, currency, submit, onClose, onDone, title = "Take payment", initialPayments, maxRows = 3, backLabel = "Back to cart",
}) {
  const [payments, setPayments] = useState(
    () => initialPayments || [{ method: "CASH", amount: total.toFixed(2), reference: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const paid = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const remaining = round2(total - paid);
  const cashPaid = payments.filter((p) => p.method === "CASH").reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const change = remaining < 0 ? -remaining : 0;
  const changeOk = change === 0 || change <= cashPaid;
  const canComplete = remaining <= 0 && changeOk && !busy;

  const update = (i, patch) => setPayments((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const addSplit = () => {
    const used = payments.map((p) => p.method);
    const method = ["MPESA", "CARD", "CASH"].find((m) => !used.includes(m)) || "CASH";
    setPayments((ps) => [...ps, { method, amount: remaining > 0 ? remaining.toFixed(2) : "", reference: "" }]);
  };

  const quick = [...new Set([total, ...[50, 100, 500, 1000].map((s) => Math.ceil(total / s) * s)])]
    .filter((v) => v >= total)
    .slice(0, 4);

  const complete = async () => {
    setError("");
    setBusy(true);
    const res = await submit(payments.map((p) => ({ method: p.method, amount: Number(p.amount) || 0, reference: p.reference })));
    setBusy(false);
    if (!res.success) return setError(res.message);
    onDone(res.data);
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{backLabel}</button>
          <button className="btn btn-primary btn-lg" onClick={complete} disabled={!canComplete}>
            {busy ? "Saving..." : "Complete sale"}
          </button>
        </>
      }
    >
      <div className="checkout">
        <div className="due">
          <span>Total due</span>
          <strong className="num">{money(total, currency)}</strong>
        </div>

        {payments.map((p, i) => (
          <div className="pay-row" key={i}>
            {p.label && <strong className="small">{p.label}</strong>}
            <div className="pay-methods" role="radiogroup" aria-label="Payment method">
              {Object.entries(PAYMENT_METHODS).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={p.method === k}
                  className={`chip ${p.method === k ? "active" : ""}`}
                  onClick={() => update(i, { method: k })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="pay-inputs">
              <div className="field">
                <label>Amount</label>
                <input className="input" type="number" min="0" step="0.01" value={p.amount} onChange={(e) => update(i, { amount: e.target.value })} />
              </div>
              {p.method !== "CASH" && (
                <div className="field">
                  <label>{p.method === "MPESA" ? "M-Pesa code" : "Card ref / last 4"}</label>
                  <input className="input" value={p.reference} onChange={(e) => update(i, { reference: e.target.value.toUpperCase() })} placeholder={p.method === "MPESA" ? "e.g. QK7ABC12XY" : "Optional"} />
                </div>
              )}
              {payments.length > 1 && (
                <button className="btn btn-ghost btn-icon" onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} aria-label="Remove payment">
                  <Icon name="x" />
                </button>
              )}
            </div>
            {p.method === "CASH" && payments.length === 1 && (
              <div className="row wrap">
                {quick.map((v) => (
                  <button key={v} type="button" className="btn btn-sm" onClick={() => update(i, { amount: v.toFixed(2) })}>
                    {v === total ? "Exact" : money(v, currency)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        <button type="button" className="btn btn-ghost btn-sm" onClick={addSplit} disabled={payments.length >= maxRows}>
          <Icon name="plus" /> Split payment
        </button>

        <div className={`balance ${remaining > 0 ? "short" : change > 0 ? "change" : "even"}`}>
          {remaining > 0 && <>Still to pay: <strong className="num">{money(remaining, currency)}</strong></>}
          {remaining <= 0 && change > 0 && changeOk && <>Change to give: <strong className="num">{money(change, currency)}</strong></>}
          {remaining <= 0 && change > 0 && !changeOk && <>Only cash can be more than the total. Reduce the M-Pesa or card amount.</>}
          {remaining === 0 && <>Paid in full</>}
        </div>
        {error && <div className="form-error">{error}</div>}
      </div>
    </Modal>
  );
}
