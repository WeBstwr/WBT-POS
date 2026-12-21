import { useEffect, useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { toast } from "../../../store/toastStore.js";
import { usePolling } from "../Tables/Tables.jsx";
import "../Tables/tables.css";

const LATE_MIN = 15;
const VERY_LATE_MIN = 25;

const minutesSince = (iso, now) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));

// What the kitchen sees: one ticket per order and send round, oldest first.
// Tap a dish when it's done; "All ready" bumps the ticket to the pass.
export default function Kitchen() {
  const business = useBusinessStore((s) => s.business);
  const tickets = useAsync(() => api("/api/kitchen"), [business.id]);
  const [busy, setBusy] = useState(null);
  const [now, setNow] = useState(Date.now());

  usePolling(tickets.reload, 10000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const move = async (ticket, items, status) => {
    setBusy(ticket.key);
    const res = await api(`/api/orders/${ticket.orderId}/status`, {
      method: "POST",
      body: { itemIds: items.map((i) => i.id), status },
    });
    setBusy(null);
    if (!res.success) toast.error(res.message);
    tickets.reload();
  };

  const list = tickets.data || [];
  const cooking = list.filter((t) => !t.ready);
  const ready = list.filter((t) => t.ready);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Kitchen</h1>
          <p>New orders appear here by themselves. Tap a dish when it's done, then hand the ticket to the waiter.</p>
        </div>
        <button className="btn" onClick={tickets.reload}><Icon name="refund" /> Refresh</button>
      </div>

      {tickets.loading && !tickets.data && <div className="loading-block"><div className="spinner" /></div>}
      {tickets.error && <div className="form-error">{tickets.error}</div>}

      {tickets.data && (
        <div className="kitchen">
          <section className="kitchen-col" aria-label="Cooking">
            <h2><Icon name="flame" /> Cooking <span className="badge">{cooking.length}</span></h2>
            {cooking.length === 0 ? (
              <div className="card empty"><Icon name="check" /><p>Nothing waiting. Nice work.</p></div>
            ) : (
              <div className="ticket-grid">
                {cooking.map((t) => (
                  <Ticket key={t.key} ticket={t} now={now} busy={busy === t.key} onMove={move} />
                ))}
              </div>
            )}
          </section>
          <section className="kitchen-col" aria-label="Ready to serve">
            <h2><Icon name="check" /> Ready to serve <span className="badge badge-warning">{ready.length}</span></h2>
            {ready.length === 0 ? (
              <div className="card empty"><p>Finished tickets wait here until they're served.</p></div>
            ) : (
              <div className="stack">
                {ready.map((t) => (
                  <Ticket key={t.key} ticket={t} now={now} busy={busy === t.key} onMove={move} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Ticket({ ticket: t, now, busy, onMove }) {
  const age = minutesSince(t.sentAt, now);
  const tone = t.ready ? "done" : age >= VERY_LATE_MIN ? "very-late" : age >= LATE_MIN ? "late" : "";
  const cooking = t.items.filter((i) => i.status === "COOKING");
  return (
    <article className={`card ticket ${tone}`} aria-label={`${t.label} order ${t.orderNumber} round ${t.round}`}>
      <div className="ticket-head">
        <div>
          <h3>{t.label}</h3>
          <span className="muted small">#{t.orderNumber}{t.round > 1 ? ` · round ${t.round}` : ""} · {t.guests} guest{t.guests === 1 ? "" : "s"} · {t.waiterName}</span>
        </div>
        <span className="ticket-age num">{age} min</span>
      </div>
      <div className="ticket-items">
        {t.items.map((i) => (
          <button
            key={i.id}
            className={`ticket-item ${i.status === "READY" ? "is-ready" : ""}`}
            disabled={busy}
            onClick={() => onMove(t, [i], i.status === "READY" ? "COOKING" : "READY")}
            aria-label={`${i.qty} ${i.name}, ${i.status === "READY" ? "ready, tap to undo" : "tap when ready"}`}
          >
            <span className="tq num">{i.qty}×</span>
            <span>
              <span className="ti-name">{i.name}</span>
              {i.note && <span className="small item-note" style={{ display: "block" }}>“{i.note}”</span>}
            </span>
            {i.status === "READY" ? <Icon name="check" /> : <span />}
          </button>
        ))}
      </div>
      <div className="ticket-foot">
        {t.ready ? (
          <button className="btn btn-primary" disabled={busy} onClick={() => onMove(t, t.items, "SERVED")}>Served</button>
        ) : (
          <button className="btn btn-accent" disabled={busy} onClick={() => onMove(t, cooking, "READY")}>All ready</button>
        )}
      </div>
    </article>
  );
}
