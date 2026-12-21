import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../../components/Icon/Icon.jsx";
import { StatTile } from "../../../components/Charts/Charts.jsx";
import { SaleStatus, StockStatus } from "../../../components/StatusBadge/StatusBadge.jsx";
import { RestockModal } from "../../../components/StockModals/StockModals.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import useUserStore from "../../../store/userStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateTime, money, number } from "../../../utils/format.js";
import { PAYMENT_METHODS } from "../../../config/businessTypes.js";
import "../../../components/ProductPicker/productPicker.css";
import "./dashboard.css";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function stockLine(r) {
  const rate = `${number(r.avgDaily, 1)} ${r.unit}/day`;
  if (r.stockQty <= 0) return r.avgDaily > 0 ? `None left · sells about ${rate}` : "None left";
  if (r.daysLeft === null) return `${r.stockQty} ${r.unit} left · at or below reorder level`;
  const days = Math.round(r.daysLeft);
  return `${r.stockQty} ${r.unit} left · ${days < 1 ? "less than a day" : `about ${days} day${days === 1 ? "" : "s"}`} at ${rate}`;
}

export default function Dashboard() {
  const { business, role } = useBusinessStore();
  const user = useUserStore((s) => s.user);
  const { data, loading, error, reload } = useAsync(() => api("/api/dashboard"), [business.id]);
  const [restock, setRestock] = useState(null);
  const cur = business.currency;

  const delta =
    data && data.yesterdayRevenue > 0
      ? ((data.today.revenue - data.yesterdayRevenue) / data.yesterdayRevenue) * 100
      : null;
  const pending = data?.setup?.checklist.filter((c) => !c.done) || [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greeting()}, {user.fullName.split(" ")[0]}</h1>
          <p>
            {new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" })}
            {role === "CASHIER" && " · showing your sales"}
          </p>
        </div>
        <Link to="/app/sell" className="btn btn-primary btn-lg">
          <Icon name="cart" /> Start selling
        </Link>
      </div>

      {loading && !data && <div className="loading-block"><div className="spinner" /></div>}
      {error && <div className="form-error">{error}</div>}

      {data && (
        <div className="stack">
          {pending.length > 0 && (
            <div className="card setup-card">
              <div>
                <h3>Finish setting up {business.name}</h3>
                <p className="muted small">
                  {data.setup.checklist.length - pending.length} of {data.setup.checklist.length} done
                </p>
                <div className="meter" aria-hidden="true">
                  <span style={{ width: `${((data.setup.checklist.length - pending.length) / data.setup.checklist.length) * 100}%` }} />
                </div>
              </div>
              <ul className="checklist">
                {data.setup.checklist.map((c) => (
                  <li key={c.key} className={c.done ? "done" : ""}>
                    <span className="check-dot">{c.done && <Icon name="check" strokeWidth={3} />}</span>
                    {c.done ? <span>{c.label}</span> : <Link to={c.to}>{c.label}</Link>}
                  </li>
                ))}
              </ul>
              {!business.setupCompleted && (
                <Link to="/setup" className="btn btn-sm">Open setup guide</Link>
              )}
            </div>
          )}

          {data.happyHourNow?.length > 0 && (
            <div className="hh-banner">
              <Icon name="clock" />
              {data.happyHourNow.map((h) => (
                <span key={h.name}><strong>{h.name}</strong> is on · {h.percentOff}% off {h.startTime === h.endTime ? "all day" : `until ${h.endTime}`}</span>
              ))}
            </div>
          )}

          {data.hotel && data.hotel.arrivals + data.hotel.departures + data.hotel.dirty > 0 && (
            <Link to="/app/bookings" className="hh-banner">
              <Icon name="calendar" />
              <span>
                <strong>Today:</strong> {data.hotel.arrivals} arrival{data.hotel.arrivals === 1 ? "" : "s"} to check in ·{" "}
                {data.hotel.departures} departure{data.hotel.departures === 1 ? "" : "s"} · {data.hotel.dirty} room{data.hotel.dirty === 1 ? "" : "s"} to clean
              </span>
            </Link>
          )}

          {data.openOrders?.ready > 0 && (
            <Link to="/app/tables" className="hh-banner">
              <Icon name="flame" />
              <span><strong>{data.openOrders.ready} dish{data.openOrders.ready === 1 ? "" : "es"} ready</strong> at the pass · waiting to be served</span>
            </Link>
          )}

          <div className="grid grid-4">
            <StatTile icon="wallet" label="Revenue today" value={money(data.today.revenue, cur)} delta={delta} deltaLabel="vs yesterday" />
            <StatTile icon="receipt" label="Sales today" value={number(data.today.sales)} />
            <StatTile icon="chart" label="Average sale" value={money(data.today.avgSale, cur)} />
            {data.hotel ? (
              <Link to="/app/rooms" className="tile-link">
                <StatTile icon="bed" label="Rooms occupied" value={`${data.hotel.occupied} / ${data.hotel.rooms}`} />
              </Link>
            ) : data.openOrders ? (
              <Link to="/app/tables" className="tile-link">
                <StatTile icon="table" label={`Open orders · ${data.openOrders.count}`} value={money(data.openOrders.due, cur)} />
              </Link>
            ) : data.openTabs ? (
              <Link to="/app/tabs" className="tile-link">
                <StatTile icon="glass" label={`Open tabs · ${data.openTabs.count}`} value={money(data.openTabs.total, cur)} />
              </Link>
            ) : (
              <StatTile icon="package" label="Items sold" value={number(data.today.items)} />
            )}
          </div>

          <div className="dash-grid">
            {role !== "CASHIER" && business.modules.includes("inventory") && (
              <div className="card">
                <div className="card-head">
                  <h3><Icon name="sparkle" size="1.8rem" /> Running low</h3>
                  <Link to="/app/inventory" className="small">See all{data.alertCount > 6 ? ` ${data.alertCount}` : ""} →</Link>
                </div>
                {data.recommendations.length === 0 ? (
                  <div className="empty">
                    <Icon name="check" />
                    <h3>Stock looks healthy</h3>
                    <p>
                      {data.productCount === 0
                        ? "Add products and make sales. We'll warn you before anything runs out."
                        : "Nothing is close to running out at the current sales rate."}
                    </p>
                  </div>
                ) : (
                  <ul className="rec-list">
                    {data.recommendations.map((r) => (
                      <li key={r.productId}>
                        <div className="rec-main">
                          <strong>{r.name}</strong>
                          <span className="muted small">{stockLine(r)}</span>
                        </div>
                        <StockStatus status={r.status} />
                        <button className="btn btn-sm" onClick={() => setRestock(r)}>
                          Restock {r.suggestedReorder > 0 && `+${r.suggestedReorder}`}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="card">
              <div className="card-head">
                <h3>Recent sales</h3>
                <Link to="/app/sales" className="small">All sales →</Link>
              </div>
              {data.recentSales.length === 0 ? (
                <div className="empty">
                  <Icon name="receipt" />
                  <h3>No sales yet</h3>
                  <p>Your sales will show up here as you ring them up.</p>
                </div>
              ) : (
                <table className="table">
                  <tbody>
                    {data.recentSales.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>#{s.receiptNo}</strong>
                          <div className="muted small">{dateTime(s.createdAt)}</div>
                        </td>
                        <td className="small muted hide-sm">{s.methods.map((m) => PAYMENT_METHODS[m]).join(" + ")}</td>
                        <td><SaleStatus status={s.status} /></td>
                        <td className="right num"><strong>{money(s.total, cur)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {restock && (
        <RestockModal
          product={restock}
          suggested={restock.suggestedReorder}
          onClose={() => setRestock(null)}
          onDone={reload}
        />
      )}
    </div>
  );
}
