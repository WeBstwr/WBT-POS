import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal from "../../../components/Modal/Modal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { addDays, isoDate, nightsBetween, shortDate, todayISO, weekday } from "../../../utils/dates.js";
import { toast } from "../../../store/toastStore.js";
import "../Rooms/rooms.css";

export const BOOKING_STATUS = {
  RESERVED: { label: "Reserved", badge: "badge-info" },
  CHECKED_IN: { label: "In house", badge: "badge-primary" },
  CHECKED_OUT: { label: "Checked out", badge: "" },
  CANCELLED: { label: "Cancelled", badge: "badge-danger" },
};

const VIEWS = [
  ["arrivals", "Arrivals"],
  ["inhouse", "In house"],
  ["departures", "Departures"],
  ["upcoming", "Upcoming"],
  ["past", "Past"],
  ["calendar", "Calendar"],
];

const EMPTY = {
  arrivals: ["No arrivals due", "Guests arriving today show here, ready to check in."],
  inhouse: ["Nobody checked in", "Checked-in guests show here with their bill."],
  departures: ["No departures today", "Guests due to leave today show here."],
  upcoming: ["No upcoming bookings", "Future reservations show here."],
  past: ["No past bookings yet", "Checked-out and cancelled bookings show here."],
};

export default function Bookings() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const navigate = useNavigate();
  const [view, setView] = useState("arrivals");
  const [params, setParams] = useSearchParams();
  // /app/bookings?new=1 (the dashboard's "New booking") opens the form straight away
  const [creating, setCreating] = useState(() => (params.get("new") ? {} : null));
  const closeForm = () => {
    setCreating(null);
    if (params.get("new")) setParams({}, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bookings</h1>
          <p>Reservations, check-in and check-out. Guests' drinks, meals and extras go on their room bill.</p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={() => setCreating({})}><Icon name="plus" /> New booking</button>
      </div>
      <div className="tabs" style={{ marginBottom: "1.6rem" }}>
        {VIEWS.map(([k, label]) => (
          <button key={k} className={`tab ${view === k ? "active" : ""}`} onClick={() => setView(k)}>{label}</button>
        ))}
      </div>
      {view === "calendar" ? (
        <Calendar onNew={(room, date) => setCreating({ room, date })} onOpen={(b) => navigate(`/app/bookings/${b.id}`)} />
      ) : (
        <BookingList view={view} currency={cur} />
      )}
      {creating && (
        <NewBookingModal room={creating.room} date={creating.date} onClose={closeForm} onSaved={(b) => navigate(`/app/bookings/${b.id}`)} />
      )}
    </div>
  );
}

function BookingList({ view, currency }) {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(() => api("/api/bookings", { query: { view } }), [view]);
  const [busy, setBusy] = useState(null);

  const checkIn = async (b) => {
    setBusy(b.id);
    const res = await api(`/api/bookings/${b.id}/check-in`, { method: "POST" });
    setBusy(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    reload();
  };

  if (loading && !data) return <div className="loading-block"><div className="spinner" /></div>;
  if (error) return <div className="form-error">{error}</div>;
  if (!data.length) {
    const [title, text] = EMPTY[view];
    return <div className="card empty"><Icon name="calendar" /><h3>{title}</h3><p>{text}</p></div>;
  }
  const today = todayISO();
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr><th>#</th><th>Guest</th><th>Room</th><th>Stay</th><th>Status</th><th className="right">{view === "past" ? "Total" : "Balance"}</th><th /></tr>
        </thead>
        <tbody>
          {data.map((b) => (
            <tr key={b.id} className="clickable" onClick={() => navigate(`/app/bookings/${b.id}`)}>
              <td className="muted">#{b.number}</td>
              <td><strong>{b.guestName}</strong>{b.guestPhone && <div className="muted small">{b.guestPhone}</div>}</td>
              <td>{b.roomName}<div className="muted small">{b.roomType}</div></td>
              <td>
                {shortDate(b.checkIn)} → {shortDate(b.checkOut)}
                <div className="muted small">
                  {b.nights} night{b.nights === 1 ? "" : "s"}
                  {b.status === "RESERVED" && b.checkIn < today && " · late"}
                </div>
              </td>
              <td><span className={`badge ${BOOKING_STATUS[b.status].badge}`}>{BOOKING_STATUS[b.status].label}</span></td>
              <td className="right num">{money(view === "past" ? b.total : b.balance, currency)}</td>
              <td className="right" onClick={(e) => e.stopPropagation()}>
                {b.status === "RESERVED" && b.checkIn <= today && (
                  <button className="btn btn-primary btn-sm" disabled={busy === b.id} onClick={() => checkIn(b)}>Check in</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const DAYS = 14;

// Rooms down the side, two weeks across. Tap a free night to book it, a bar to open the booking.
function Calendar({ onNew, onOpen }) {
  const [from, setFrom] = useState(todayISO());
  const { data, loading, error } = useAsync(() => api("/api/bookings/calendar", { query: { from, days: DAYS } }), [from]);
  const today = todayISO();
  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i));

  if (error) return <div className="form-error">{error}</div>;
  return (
    <div className="stack">
      <div className="row">
        <button className="btn btn-sm" onClick={() => setFrom(addDays(from, -7))} aria-label="Previous week"><Icon name="arrowLeft" /></button>
        <button className="btn btn-sm" onClick={() => setFrom(todayISO())}>Today</button>
        <button className="btn btn-sm" onClick={() => setFrom(addDays(from, 7))} aria-label="Next week"><Icon name="arrowRight" /></button>
        <span className="muted">{shortDate(days[0])} – {shortDate(days[DAYS - 1])}</span>
      </div>
      {loading && !data ? (
        <div className="loading-block"><div className="spinner" /></div>
      ) : (
        <div className="cal-wrap">
          <div className="cal" style={{ gridTemplateColumns: `12rem repeat(${DAYS}, minmax(6rem, 1fr))` }}>
            <div className="cal-head" />
            {days.map((d) => (
              <div key={d} className={`cal-head ${d === today ? "today" : ""}`}>{weekday(d)}<br />{shortDate(d)}</div>
            ))}
            {data.rooms.map((r, row) => (
              <CalendarRow key={r.id} room={r} row={row + 2} days={days} bookings={data.bookings.filter((b) => b.roomId === r.id)} today={today} onNew={onNew} onOpen={onOpen} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CalendarRow({ room, row, days, bookings, today, onNew, onOpen }) {
  const first = days[0];
  const last = addDays(days[days.length - 1], 1);
  return (
    <>
      <div className="cal-room" style={{ gridRow: row, gridColumn: 1 }}>{room.name}<small>{room.type}</small></div>
      {days.map((d, i) => (
        <div
          key={d}
          className={`cal-cell ${d < today ? "past" : ""}`}
          style={{ gridRow: row, gridColumn: i + 2 }}
          onClick={() => d >= today && onNew(room, d)}
          aria-label={`Book room ${room.name} on ${shortDate(d)}`}
        />
      ))}
      {bookings.map((b) => {
        // a guest who left early only held the room until the day they left
        const leftOn = b.status === "CHECKED_OUT" && b.checkedOutAt ? isoDate(new Date(b.checkedOutAt)) : null;
        const stayEnd = leftOn && leftOn < b.checkOut ? (leftOn > b.checkIn ? leftOn : addDays(b.checkIn, 1)) : b.checkOut;
        const start = b.checkIn < first ? first : b.checkIn;
        const end = stayEnd > last ? last : stayEnd;
        if (end <= first) return null;
        const col = nightsBetween(first, start) + 2;
        const span = Math.max(1, nightsBetween(start, end));
        return (
          <button
            key={b.id}
            className={`cal-bar ${b.status}`}
            style={{ gridRow: row, gridColumn: `${col} / span ${span}` }}
            onClick={() => onOpen(b)}
            title={`${b.guestName} · ${shortDate(b.checkIn)} → ${shortDate(b.checkOut)}`}
          >
            {b.guestName}
          </button>
        );
      })}
    </>
  );
}

// New reservation, or (walkIn) a guest standing at the desk: check in straight away.
export function NewBookingModal({ room, date, walkIn = false, onClose, onSaved }) {
  const rooms = useAsync(() => api("/api/rooms"), []);
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const start = date || todayISO();
  const [form, setForm] = useState({
    roomId: room?.id || "",
    guestName: "",
    guestPhone: "",
    guestIdNo: "",
    adults: 1,
    checkIn: start,
    checkOut: addDays(start, 1),
    rate: "",
    note: "",
    checkInNow: walkIn,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const picked = (rooms.data || []).find((r) => r.id === form.roomId) || room;
  const nights = form.checkIn && form.checkOut ? nightsBetween(form.checkIn, form.checkOut) : 0;
  const rate = form.rate === "" ? picked?.rate || 0 : Number(form.rate) || 0;
  const today = todayISO();
  const canCheckInNow = form.checkIn === today;

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const body = { ...form, checkInNow: form.checkInNow && canCheckInNow };
    if (body.rate === "") delete body.rate;
    const res = await api("/api/bookings", { method: "POST", body });
    setBusy(false);
    if (!res.success) return setError(res.message);
    toast.success(res.message);
    onSaved(res.data);
  };

  return (
    <Modal
      title={walkIn ? `Walk-in guest · Room ${room.name}` : "New booking"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="booking-form" disabled={busy}>
            {busy ? "Saving..." : form.checkInNow && canCheckInNow ? "Book & check in" : "Save booking"}
          </button>
        </>
      }
    >
      <form id="booking-form" className="stack" onSubmit={submit}>
        {error && <div className="form-error">{error}</div>}
        <div className="form-grid">
          <div className="field">
            <label htmlFor="bk-room">Room</label>
            <select id="bk-room" className="select" value={form.roomId} onChange={set("roomId")} required>
              <option value="">Pick a room</option>
              {(rooms.data || []).filter((r) => r.housekeeping !== "OUT_OF_ORDER").map((r) => (
                <option key={r.id} value={r.id}>{r.name} · {r.type} · {money(r.rate, cur)} · sleeps {r.capacity}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bk-adults">Guests</label>
            <input id="bk-adults" className="input" type="number" min="1" max="20" value={form.adults} onChange={set("adults")} />
          </div>
          <div className="field">
            <label htmlFor="bk-name">Guest name</label>
            <input id="bk-name" className="input" value={form.guestName} onChange={set("guestName")} required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="bk-phone">Phone</label>
            <input id="bk-phone" className="input" value={form.guestPhone} onChange={set("guestPhone")} placeholder="Optional" />
          </div>
          <div className="field">
            <label htmlFor="bk-in">Arrival</label>
            <input id="bk-in" className="input" type="date" min={today} value={form.checkIn} onChange={(e) => {
              const v = e.target.value;
              setForm((f) => ({ ...f, checkIn: v, checkOut: f.checkOut <= v ? addDays(v, 1) : f.checkOut }));
            }} required />
          </div>
          <div className="field">
            <label htmlFor="bk-out">Departure</label>
            <input id="bk-out" className="input" type="date" min={form.checkIn ? addDays(form.checkIn, 1) : today} value={form.checkOut} onChange={set("checkOut")} required />
          </div>
          <div className="field">
            <label htmlFor="bk-id">ID / passport no.</label>
            <input id="bk-id" className="input" value={form.guestIdNo} onChange={set("guestIdNo")} placeholder="Optional" />
          </div>
          <div className="field">
            <label htmlFor="bk-rate">Rate per night</label>
            <input id="bk-rate" className="input" type="number" min="0" step="0.01" value={form.rate} onChange={set("rate")} placeholder={picked ? String(picked.rate) : "Room rate"} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="bk-note">Note</label>
          <input id="bk-note" className="input" value={form.note} onChange={set("note")} placeholder="Optional, e.g. late arrival, extra pillows" />
        </div>
        {nights > 0 && picked && (
          <div className="stay-line">
            <span className="nights-pill">{nights} night{nights === 1 ? "" : "s"}</span>
            <span className="muted">× {money(rate, cur)} =</span>
            <strong className="num">{money(nights * rate, cur)}</strong>
          </div>
        )}
        {canCheckInNow && (
          <label className="check">
            <input type="checkbox" checked={form.checkInNow} onChange={set("checkInNow")} /> Check the guest in now
          </label>
        )}
      </form>
    </Modal>
  );
}
