import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import ProductPicker from "../../../components/ProductPicker/ProductPicker.jsx";
import CheckoutModal from "../../../components/Checkout/CheckoutModal.jsx";
import { ReceiptModal, Totals } from "../Sell/Sell.jsx";
import { billTotals } from "../Tables/OrderDetail.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money } from "../../../utils/format.js";
import { addDays, nightsBetween, shortDate, todayISO } from "../../../utils/dates.js";
import { toast } from "../../../store/toastStore.js";
import { BOOKING_STATUS } from "./Bookings.jsx";
import "../Rooms/rooms.css";

export default function BookingDetail() {
  const { id } = useParams();
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const booking = useAsync(() => api(`/api/bookings/${id}`), [id]);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null); // "charge" | "settle" | "checkout" | "edit" | "cancel"
  const [receipt, setReceipt] = useState(null);
  const isMgmt = role !== "CASHIER";

  const b = booking.data;
  if (booking.error) return <div className="page"><div className="form-error">{booking.error}</div></div>;
  if (!b) return <div className="loading-block"><div className="spinner" /></div>;

  const inHouse = b.status === "CHECKED_IN";
  const today = todayISO();

  const act = async (path, body) => {
    setBusy(true);
    const res = await api(`/api/bookings/${id}/${path}`, { method: "POST", body });
    setBusy(false);
    if (!res.success) {
      toast.error(res.message);
      return null;
    }
    toast.success(res.message);
    booking.setData(res.data);
    return res;
  };

  const removeCharge = async (c) => {
    setBusy(true);
    const res = await api(`/api/bookings/${id}/charges/${c.id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    booking.setData(res.data);
  };

  // Paid from "Settle bill" or from "Check out" (which then checks the guest out too).
  const onPaid = async (data) => {
    const thenCheckOut = modal === "checkout";
    setModal(null);
    booking.setData(data.booking);
    setReceipt(data.sale);
    toast.success(`Bill settled · receipt #${data.sale.receiptNo}.`);
    if (thenCheckOut) await act("check-out");
  };

  const checkOut = () => (b.balance > 0 ? setModal("checkout") : act("check-out"));

  return (
    <div className="page">
      <div className="booking-head">
        <Link to="/app/bookings" className="btn btn-ghost btn-sm"><Icon name="arrowLeft" /> Bookings</Link>
        <div>
          <h1>{b.guestName}</h1>
          <span className="muted">Booking #{b.number} · Room {b.roomName}{b.roomType && ` · ${b.roomType}`}</span>
        </div>
        <span className={`badge ${BOOKING_STATUS[b.status].badge}`} style={{ fontSize: "1.4rem" }}>{BOOKING_STATUS[b.status].label}</span>
      </div>

      <div className="booking-grid">
        <div className="card">
          <div className="card-head">
            <h3>{b.status === "RESERVED" ? "Stay" : "Bill"}</h3>
            {inHouse && (
              <div className="row">
                <button className="btn btn-sm" onClick={() => setModal("charge")}><Icon name="plus" /> Add charge</button>
                <button className="btn btn-sm" disabled={b.balance <= 0} onClick={() => setModal("settle")}>Settle bill</button>
              </div>
            )}
          </div>
          {b.status === "RESERVED" || b.status === "CANCELLED" ? (
            <div className="card-body">
              <div className="stay-line">
                <span className="nights-pill">{b.nights} night{b.nights === 1 ? "" : "s"}</span>
                <span className="muted">× {money(b.rate, cur)} =</span>
                <strong className="num">{money(b.nights * b.rate, cur)}</strong>
              </div>
              <p className="muted small" style={{ marginTop: "1rem" }}>
                {b.status === "RESERVED" ? "Room nights go on the bill at check-in. Extras can be charged once the guest is in." : "This booking was cancelled."}
              </p>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Charge</th><th className="right">Qty</th><th className="right">Each</th><th className="right">Amount</th><th /></tr></thead>
                  <tbody>
                    {b.charges.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.description}</strong>
                          {c.kind === "ROOM" && <span className="muted small"> · {c.qty} night{c.qty === 1 ? "" : "s"}</span>}
                          <div className="muted small">{dateTime(c.createdAt)} · {c.addedByName}</div>
                        </td>
                        <td className="right num">{c.qty}</td>
                        <td className="right num">{money(c.unitPrice, cur)}</td>
                        <td className="right num">
                          {money(c.lineTotal, cur)}
                          {c.paidQty >= c.qty && <div><span className="badge badge-success">Paid</span></div>}
                          {c.paidQty > 0 && c.paidQty < c.qty && <div><span className="badge badge-info">{c.paidQty} paid</span></div>}
                        </td>
                        <td className="right">
                          {inHouse && isMgmt && c.kind !== "ROOM" && c.paidQty === 0 && (
                            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => removeCharge(c)} aria-label={`Remove ${c.description}`}><Icon name="trash" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="folio-foot">
                <div className="totals">
                  <div><span>Total charges</span><span className="num">{money(b.total, cur)}</span></div>
                  {b.paid > 0 && <div><span>Paid</span><span className="num">− {money(b.paid, cur)}</span></div>}
                  <div className="grand"><span>Balance</span><span className="num">{money(b.balance, cur)}</span></div>
                </div>
                {b.receipts.length > 0 && (
                  <p className="small muted" style={{ marginTop: "0.8rem" }}>
                    Receipts: {b.receipts.map((r) => `#${r.receiptNo} (${money(r.total, cur)})`).join(", ")}
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <aside className="stack">
          <div className="card card-pad stack">
            {b.status === "RESERVED" && (
              <>
                <button className="btn btn-primary btn-lg btn-block" disabled={busy || b.checkIn > today} onClick={() => act("check-in")}>
                  <Icon name="key" /> Check in
                </button>
                {b.checkIn > today && <span className="muted small">Check-in opens on {shortDate(b.checkIn)}.</span>}
                <div className="row">
                  <button className="btn btn-block" onClick={() => setModal("edit")}><Icon name="edit" /> Edit</button>
                  <button className="btn btn-ghost btn-block" onClick={() => setModal("cancel")}>Cancel booking</button>
                </div>
              </>
            )}
            {inHouse && (
              <>
                <button className="btn btn-accent btn-lg btn-block" disabled={busy} onClick={checkOut}>
                  <Icon name="door" /> {b.balance > 0 ? `Settle & check out · ${money(b.balance, cur)}` : "Check out"}
                </button>
                <button className="btn btn-block" onClick={() => setModal("edit")}><Icon name="calendar" /> Change departure</button>
              </>
            )}
            {b.status === "CHECKED_OUT" && <span className="muted">Checked out {dateTime(b.checkedOutAt)}.</span>}
          </div>
          <div className="card card-pad">
            <dl className="facts">
              <dt>Arrival</dt><dd>{shortDate(b.checkIn)}</dd>
              <dt>Departure</dt><dd>{shortDate(b.checkOut)}{inHouse && b.checkOut <= today && <span className="badge badge-warning" style={{ marginLeft: "0.6rem" }}>Today</span>}</dd>
              <dt>Nights</dt><dd>{b.nights}</dd>
              <dt>Rate</dt><dd className="num">{money(b.rate, cur)}</dd>
              <dt>Guests</dt><dd>{b.adults}</dd>
              {b.guestPhone && <><dt>Phone</dt><dd>{b.guestPhone}</dd></>}
              {b.guestIdNo && <><dt>ID no.</dt><dd>{b.guestIdNo}</dd></>}
              {b.note && <><dt>Note</dt><dd>{b.note}</dd></>}
              <dt>Booked by</dt><dd>{b.createdByName}</dd>
            </dl>
          </div>
        </aside>
      </div>

      {modal === "charge" && <ChargeModal booking={b} onClose={() => setModal(null)} onDone={(d) => { booking.setData(d); setModal(null); }} />}
      {(modal === "settle" || modal === "checkout") && (
        <SettleModal booking={b} business={business} checkingOut={modal === "checkout"} onClose={() => setModal(null)} onPaid={onPaid} />
      )}
      {modal === "edit" && <EditBookingModal booking={b} onClose={() => setModal(null)} onSaved={(d) => { booking.setData(d); setModal(null); }} />}
      {modal === "cancel" && <CancelModal booking={b} onClose={() => setModal(null)} onDone={(d) => { booking.setData(d); setModal(null); }} />}
      {receipt && <ReceiptModal sale={receipt} currency={cur} doneLabel="Done" onClose={() => setReceipt(null)} />}
    </div>
  );
}

// Menu items (bar, restaurant) or a custom charge such as laundry.
function ChargeModal({ booking, onClose, onDone }) {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const products = useAsync(() => api("/api/products"), [business.id]);
  const categories = useAsync(() => api("/api/categories"), [business.id]);
  const [mode, setMode] = useState("menu");
  const [picked, setPicked] = useState([]);
  const [other, setOther] = useState({ description: "", amount: "", qty: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = (p) =>
    setPicked((list) => {
      const found = list.find((x) => x.product.id === p.id);
      return found ? list.map((x) => (x === found ? { ...x, qty: x.qty + 1 } : x)) : [...list, { product: p, qty: 1 }];
    });
  const setQty = (row, qty) => setPicked((list) => (qty <= 0 ? list.filter((x) => x !== row) : list.map((x) => (x === row ? { ...x, qty } : x))));
  const total = picked.reduce((a, x) => a + (x.product.effectivePrice ?? x.product.price) * x.qty, 0);

  const submit = async () => {
    setError("");
    setBusy(true);
    const body = mode === "menu" ? { items: picked.map((x) => ({ productId: x.product.id, qty: x.qty })) } : other;
    const res = await api(`/api/bookings/${booking.id}/charges`, { method: "POST", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onDone(res.data);
  };

  return (
    <Modal
      title={`Charge to Room ${booking.roomName}`}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || (mode === "menu" ? picked.length === 0 : !other.description.trim() || !(Number(other.amount) > 0))} onClick={submit}>
            {busy ? "Charging..." : mode === "menu" ? `Charge ${money(total, cur)}` : `Charge ${money((Number(other.amount) || 0) * (Number(other.qty) || 1), cur)}`}
          </button>
        </>
      }
    >
      <div className="stack charge-picker">
        <div className="tabs">
          <button className={`tab ${mode === "menu" ? "active" : ""}`} onClick={() => setMode("menu")}>From the menu</button>
          <button className={`tab ${mode === "other" ? "active" : ""}`} onClick={() => setMode("other")}>Other charge</button>
        </div>
        {error && <div className="form-error">{error}</div>}
        {mode === "menu" ? (
          <>
            <ProductPicker products={products.data} categories={categories.data} loading={products.loading} currency={cur} onPick={pick} />
            {picked.length > 0 && (
              <div className="picked">
                {picked.map((x) => (
                  <div className="picked-row" key={x.product.id}>
                    <span><strong>{x.product.name}</strong> <span className="muted small">{money(x.product.effectivePrice ?? x.product.price, cur)}</span></span>
                    <div className="qty">
                      <button className="btn btn-icon btn-sm" onClick={() => setQty(x, x.qty - 1)} aria-label={`Less ${x.product.name}`}><Icon name="minus" /></button>
                      <span className="qty-num num">{x.qty}</span>
                      <button className="btn btn-icon btn-sm" onClick={() => setQty(x, x.qty + 1)} aria-label={`More ${x.product.name}`}><Icon name="plus" /></button>
                    </div>
                    <span className="num">{money((x.product.effectivePrice ?? x.product.price) * x.qty, cur)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="form-grid">
            <div className="field">
              <label htmlFor="oc-desc">What for</label>
              <input id="oc-desc" className="input" value={other.description} onChange={(e) => setOther({ ...other, description: e.target.value })} placeholder="e.g. Late checkout, Minibar" autoFocus />
            </div>
            <div className="field">
              <label htmlFor="oc-amount">Amount</label>
              <input id="oc-amount" className="input" type="number" min="0" step="0.01" value={other.amount} onChange={(e) => setOther({ ...other, amount: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="oc-qty">Quantity</label>
              <input id="oc-qty" className="input" type="number" min="1" value={other.qty} onChange={(e) => setOther({ ...other, qty: e.target.value })} />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SettleModal({ booking, business, checkingOut, onClose, onPaid }) {
  const cur = business.currency;
  const [discount, setDiscount] = useState("");
  const [paying, setPaying] = useState(false);
  const sums = billTotals(booking.balance, discount, business.taxRate);
  const count = booking.charges.reduce((a, c) => a + (c.qty - c.paidQty), 0);

  if (paying) {
    return (
      <CheckoutModal
        title={`${checkingOut ? "Check out" : "Settle bill"} · ${booking.guestName}, Room ${booking.roomName}`}
        total={sums.total}
        currency={cur}
        backLabel="Back"
        submit={(payments) => api(`/api/bookings/${booking.id}/pay`, { method: "POST", body: { payments, discount: sums.discount } })}
        onClose={() => setPaying(false)}
        onDone={onPaid}
      />
    );
  }
  return (
    <Modal
      title={checkingOut ? `Settle & check out · ${booking.guestName}` : `Settle bill · ${booking.guestName}`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary btn-lg" onClick={() => setPaying(true)}>Continue · {money(sums.total, cur)}</button></>}
    >
      <div className="stack">
        <p className="muted">Everything on the bill so far goes on one receipt. Extras added later can be settled at check-out.</p>
        <div className="discount" style={{ maxWidth: "16rem" }}>
          <label htmlFor="settle-disc" className="small muted">Discount</label>
          <input id="settle-disc" className="input" type="number" min="0" step="0.01" value={discount} placeholder="0" onChange={(e) => setDiscount(e.target.value)} />
        </div>
        <Totals subtotal={sums.subtotal} discount={sums.discount} tax={sums.tax} total={sums.total} itemCount={count} taxRate={business.taxRate} currency={cur} />
      </div>
    </Modal>
  );
}

function EditBookingModal({ booking: b, onClose, onSaved }) {
  const reserved = b.status === "RESERVED";
  const rooms = useAsync(() => api("/api/rooms"), []);
  const cur = useBusinessStore((s) => s.business.currency);
  const [form, setForm] = useState({
    roomId: b.roomId || "", guestName: b.guestName, guestPhone: b.guestPhone, guestIdNo: b.guestIdNo, adults: b.adults,
    checkIn: b.checkIn, checkOut: b.checkOut, rate: b.rate, note: b.note,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const nights = nightsBetween(form.checkIn, form.checkOut);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const body = reserved ? form : { checkOut: form.checkOut, guestName: form.guestName, guestPhone: form.guestPhone, guestIdNo: form.guestIdNo, adults: form.adults, note: form.note };
    const res = await api(`/api/bookings/${b.id}`, { method: "PATCH", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved(res.data);
  };

  return (
    <Modal
      title={reserved ? `Edit booking #${b.number}` : `Change departure · ${b.guestName}`}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="edit-booking" disabled={busy}>{busy ? "Saving..." : "Save"}</button></>}
    >
      <form id="edit-booking" className="stack" onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}
        <div className="form-grid">
          {reserved && (
            <div className="field">
              <label htmlFor="eb-room">Room</label>
              <select id="eb-room" className="select" value={form.roomId} onChange={set("roomId")}>
                {(rooms.data || []).filter((r) => r.housekeeping !== "OUT_OF_ORDER" || r.id === b.roomId).map((r) => (
                  <option key={r.id} value={r.id}>{r.name} · {r.type} · {money(r.rate, cur)}</option>
                ))}
              </select>
            </div>
          )}
          {reserved && (
            <div className="field">
              <label htmlFor="eb-rate">Rate per night</label>
              <input id="eb-rate" className="input" type="number" min="0" step="0.01" value={form.rate} onChange={set("rate")} />
            </div>
          )}
          {reserved && (
            <div className="field">
              <label htmlFor="eb-in">Arrival</label>
              <input id="eb-in" className="input" type="date" value={form.checkIn} onChange={set("checkIn")} />
            </div>
          )}
          <div className="field">
            <label htmlFor="eb-out">Departure</label>
            <input id="eb-out" className="input" type="date" min={addDays(form.checkIn, 1)} value={form.checkOut} onChange={set("checkOut")} />
          </div>
          <div className="field">
            <label htmlFor="eb-name">Guest name</label>
            <input id="eb-name" className="input" value={form.guestName} onChange={set("guestName")} />
          </div>
          <div className="field">
            <label htmlFor="eb-phone">Phone</label>
            <input id="eb-phone" className="input" value={form.guestPhone} onChange={set("guestPhone")} />
          </div>
          <div className="field">
            <label htmlFor="eb-adults">Guests</label>
            <input id="eb-adults" className="input" type="number" min="1" value={form.adults} onChange={set("adults")} />
          </div>
          <div className="field">
            <label htmlFor="eb-idno">ID / passport no.</label>
            <input id="eb-idno" className="input" value={form.guestIdNo} onChange={set("guestIdNo")} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="eb-note">Note</label>
          <input id="eb-note" className="input" value={form.note} onChange={set("note")} />
        </div>
        {nights > 0 && (
          <div className="stay-line">
            <span className="nights-pill">{nights} night{nights === 1 ? "" : "s"}</span>
            <span className="muted">{!reserved && nights !== b.nights && "Room nights on the bill will change to match."}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}

function CancelModal({ booking, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const res = await api(`/api/bookings/${booking.id}/cancel`, { method: "POST", body: { reason } });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone(res.data);
  };
  return (
    <Modal
      title={`Cancel booking #${booking.number}?`}
      size="sm"
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Keep booking</button><button className="btn btn-danger" onClick={submit} disabled={busy}>{busy ? "Cancelling..." : "Cancel booking"}</button></>}
    >
      <div className="stack">
        <p>The room is freed for {shortDate(booking.checkIn)} → {shortDate(booking.checkOut)}.</p>
        <div className="field">
          <label htmlFor="cancel-reason">Reason</label>
          <input id="cancel-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional, e.g. No-show" autoFocus />
        </div>
      </div>
    </Modal>
  );
}
