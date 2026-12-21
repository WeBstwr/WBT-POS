import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import Modal, { ConfirmModal } from "../../../components/Modal/Modal.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { hasModule } from "../../../config/businessTypes.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { money } from "../../../utils/format.js";
import { shortDate, todayISO } from "../../../utils/dates.js";
import { toast } from "../../../store/toastStore.js";
import { usePolling } from "../Tables/Tables.jsx";
import { NewBookingModal } from "../Bookings/Bookings.jsx";
import "./rooms.css";

// What a room card shows, in priority order.
export function roomState(r) {
  if (r.occupant) return r.occupant.checkOut <= todayISO() ? "leaving" : "occupied";
  if (r.housekeeping === "OUT_OF_ORDER") return "ooo";
  if (r.arriving) return "arriving";
  if (r.housekeeping === "DIRTY") return "dirty";
  return "free";
}

const STATE = {
  free: { label: "Available", badge: "badge-success" },
  occupied: { label: "Occupied", badge: "badge-primary" },
  leaving: { label: "Leaving today", badge: "badge-warning" },
  arriving: { label: "Arriving", badge: "badge-info" },
  dirty: { label: "Needs cleaning", badge: "badge-warning" },
  ooo: { label: "Out of order", badge: "badge-danger" },
};

export default function Rooms() {
  const { business, role } = useBusinessStore();
  const cur = business.currency;
  const navigate = useNavigate();
  const rooms = useAsync(() => api("/api/rooms"), [business.id]);
  const [managing, setManaging] = useState(false);
  const [booking, setBooking] = useState(null); // { room } for a new booking / walk-in
  const canManage = role !== "CASHIER";
  const withBookings = hasModule(business, "bookings");

  usePolling(rooms.reload, 30000);

  const setHousekeeping = async (room, status) => {
    const res = await api(`/api/rooms/${room.id}/housekeeping`, { method: "PATCH", body: { status } });
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    rooms.reload();
  };

  const open = (r) => {
    const b = r.occupant || r.arriving;
    if (b && withBookings) navigate(`/app/bookings/${b.bookingId}`);
    else if (!b && withBookings && r.housekeeping !== "OUT_OF_ORDER") setBooking({ room: r });
  };

  const list = rooms.data || [];
  const count = (st) => list.filter((r) => roomState(r) === st).length;
  const floors = new Map();
  list.forEach((r) => {
    const key = r.floor ? `Floor ${r.floor}` : "Rooms";
    if (!floors.has(key)) floors.set(key, []);
    floors.get(key).push(r);
  });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Rooms</h1>
          <p>Who's in, who's arriving, and what needs cleaning. Tap an available room to check a walk-in guest in.</p>
        </div>
        <div className="page-actions">
          {canManage && <button className="btn" onClick={() => setManaging(true)}><Icon name="edit" /> Edit rooms</button>}
          {withBookings && <button className="btn btn-primary btn-lg" onClick={() => setBooking({})}><Icon name="plus" /> New booking</button>}
        </div>
      </div>

      {list.length > 0 && (
        <div className="room-summary">
          <span><strong className="num">{count("occupied") + count("leaving")}</strong> of {list.length} occupied</span>
          <span><strong className="num">{count("arriving")}</strong> arriving</span>
          <span><strong className="num">{count("leaving")}</strong> leaving today</span>
          <span><strong className="num">{list.filter((r) => r.housekeeping === "DIRTY").length}</strong> to clean</span>
          <span><strong className="num">{count("free")}</strong> available</span>
        </div>
      )}

      {rooms.loading && !rooms.data && <div className="loading-block"><div className="spinner" /></div>}
      {rooms.error && <div className="form-error">{rooms.error}</div>}
      {rooms.data?.length === 0 && (
        <div className="card empty">
          <Icon name="bed" />
          <h3>No rooms yet</h3>
          <p>{canManage ? "Add your rooms with their nightly rates to start taking bookings." : "Ask a manager to add the rooms."}</p>
          {canManage && <button className="btn btn-primary" onClick={() => setManaging(true)}><Icon name="plus" /> Add rooms</button>}
        </div>
      )}

      {[...floors.entries()].map(([floor, rs]) => (
        <section key={floor} className="floor-area">
          <h3 className="floor-title">{floor}</h3>
          <div className="room-grid">
            {rs.map((r) => {
              const st = roomState(r);
              const guest = r.occupant || r.arriving;
              return (
                <div key={r.id} className={`card room-card ${st}`} role="button" tabIndex={0} aria-label={`Room ${r.name}, ${STATE[st].label}`} onClick={() => open(r)} onKeyDown={(e) => e.key === "Enter" && open(r)}>
                  <div className="row-between">
                    <h3>{r.name}</h3>
                    <span className={`badge ${STATE[st].badge}`}>{STATE[st].label}</span>
                  </div>
                  <span className="muted small">{r.type} · sleeps {r.capacity} · {money(r.rate, cur)}/night</span>
                  {guest && (
                    <span className="room-guest">
                      <strong>{guest.guestName}</strong>
                      <span className="muted small">
                        {r.occupant ? `until ${shortDate(guest.checkOut)}` : `${shortDate(guest.checkIn)} → ${shortDate(guest.checkOut)}`}
                      </span>
                    </span>
                  )}
                  <div className="room-actions" onClick={(e) => e.stopPropagation()}>
                    {r.housekeeping === "DIRTY" && <button className="btn btn-sm" onClick={() => setHousekeeping(r, "CLEAN")}><Icon name="check" /> Mark clean</button>}
                    {r.housekeeping === "OUT_OF_ORDER" && <button className="btn btn-sm" onClick={() => setHousekeeping(r, "CLEAN")}>Back in service</button>}
                    {r.housekeeping === "CLEAN" && !r.occupant && canManage && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setHousekeeping(r, "OUT_OF_ORDER")}>Mark out of order</button>
                    )}
                    {r.housekeeping === "CLEAN" && r.occupant && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setHousekeeping(r, "DIRTY")}>Mark for cleaning</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {managing && <ManageRoomsModal rooms={list} currency={cur} onChanged={rooms.reload} onClose={() => setManaging(false)} />}
      {booking && (
        <NewBookingModal
          room={booking.room}
          walkIn={Boolean(booking.room)}
          onClose={() => setBooking(null)}
          onSaved={(b) => navigate(`/app/bookings/${b.id}`)}
        />
      )}
    </div>
  );
}

// Adds several rooms at once, numbered on from a starting number (101, 102, ...).
export function AddRoomsForm({ existing, onAdded }) {
  const [count, setCount] = useState(4);
  const [start, setStart] = useState(101);
  const [type, setType] = useState("Standard");
  const [rate, setRate] = useState("");
  const [capacity, setCapacity] = useState(2);
  const [busy, setBusy] = useState(false);

  const taken = new Set(existing.map((r) => r.name.toLowerCase()));
  const names = [];
  for (let n = Number(start) || 1; names.length < Math.max(0, Math.min(Number(count) || 0, 50)) && n < (Number(start) || 1) + 500; n++) {
    if (!taken.has(String(n))) names.push(String(n));
  }

  const submit = async (e) => {
    e.preventDefault();
    if (!names.length) return;
    setBusy(true);
    let added = 0;
    for (const name of names) {
      const floor = name.length >= 3 ? name.slice(0, name.length - 2) : "";
      const res = await api("/api/rooms", { method: "POST", body: { name, type, rate, capacity, floor } });
      if (!res.success) {
        toast.error(res.message);
        break;
      }
      added += 1;
    }
    setBusy(false);
    if (added) toast.success(`${added} room${added === 1 ? "" : "s"} added.`);
    onAdded();
  };

  return (
    <form className="add-rooms" onSubmit={submit}>
      <div className="field">
        <label htmlFor="ar-count">How many</label>
        <input id="ar-count" className="input" type="number" min="1" max="50" value={count} onChange={(e) => setCount(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ar-start">First number</label>
        <input id="ar-start" className="input" type="number" min="1" value={start} onChange={(e) => setStart(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ar-type">Type</label>
        <input id="ar-type" className="input" value={type} onChange={(e) => setType(e.target.value)} placeholder="Standard, Deluxe..." />
      </div>
      <div className="field">
        <label htmlFor="ar-rate">Rate per night</label>
        <input id="ar-rate" className="input" type="number" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="ar-cap">Sleeps</label>
        <input id="ar-cap" className="input" type="number" min="1" max="20" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
      </div>
      <button className="btn btn-primary" disabled={busy || !names.length || !(Number(rate) > 0)}>
        <Icon name="plus" /> {busy ? "Adding..." : names.length ? `Add ${names[0]}${names.length > 1 ? `–${names[names.length - 1]}` : ""}` : "Add rooms"}
      </button>
    </form>
  );
}

function ManageRoomsModal({ rooms, currency, onChanged, onClose }) {
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    const res = await api(`/api/rooms/${removing.id}`, { method: "DELETE" });
    setBusy(false);
    setRemoving(null);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onChanged();
  };
  return (
    <Modal title="Edit rooms" size="lg" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
      <div className="stack">
        <AddRoomsForm existing={rooms} onAdded={onChanged} />
        {rooms.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Room</th><th>Type</th><th>Floor</th><th>Sleeps</th><th className="right">Rate</th><th /></tr></thead>
              <tbody>
                {rooms.map((r) =>
                  editing === r.id ? (
                    <EditRoomRow key={r.id} room={r} onDone={() => { setEditing(null); onChanged(); }} onCancel={() => setEditing(null)} />
                  ) : (
                    <tr key={r.id}>
                      <td><strong>{r.name}</strong></td>
                      <td>{r.type}</td>
                      <td>{r.floor || <span className="muted">—</span>}</td>
                      <td>{r.capacity}</td>
                      <td className="right num">{money(r.rate, currency)}</td>
                      <td className="right">
                        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(r.id)} aria-label={`Edit room ${r.name}`}><Icon name="edit" /></button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setRemoving(r)} aria-label={`Remove room ${r.name}`}><Icon name="trash" /></button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {removing && (
        <ConfirmModal
          title={`Remove room ${removing.name}?`}
          message="Past bookings keep their history."
          confirmLabel="Remove room"
          danger
          busy={busy}
          onConfirm={remove}
          onClose={() => setRemoving(null)}
        />
      )}
    </Modal>
  );
}

function EditRoomRow({ room, onDone, onCancel }) {
  const [form, setForm] = useState({ name: room.name, type: room.type, floor: room.floor || "", capacity: room.capacity, rate: room.rate });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    const res = await api(`/api/rooms/${room.id}`, { method: "PATCH", body: form });
    setBusy(false);
    if (!res.success) return toast.error(res.message);
    toast.success(res.message);
    onDone();
  };
  return (
    <tr>
      <td><input className="input" aria-label="Room name" value={form.name} onChange={set("name")} style={{ width: "8rem" }} /></td>
      <td><input className="input" aria-label="Room type" value={form.type} onChange={set("type")} /></td>
      <td><input className="input" aria-label="Floor" value={form.floor} onChange={set("floor")} style={{ width: "6rem" }} /></td>
      <td><input className="input" aria-label="Sleeps" type="number" min="1" max="20" value={form.capacity} onChange={set("capacity")} style={{ width: "7rem" }} /></td>
      <td><input className="input" aria-label="Rate" type="number" min="0" step="0.01" value={form.rate} onChange={set("rate")} style={{ width: "11rem" }} /></td>
      <td className="right">
        <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>Save</button>
        <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </td>
    </tr>
  );
}
