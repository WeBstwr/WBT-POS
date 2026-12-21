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
import { since } from "../Tables/Tables.jsx";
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

// Which dashboard a business gets: its type decides, as long as that type's main module is on.
function dashboardKind(business) {
  const on = (m) => business.modules.includes(m);
  if (business.type === "HOTEL" && on("rooms")) return "hotel";
  if (business.type === "RESTAURANT" && on("tables")) return "restaurant";
  if (business.type === "CLUB" && on("tabs")) return "bar";
  return "shop";
}

const MAIN_ACTION = {
  shop: { to: "/app/sell", icon: "cart", label: "Start selling" },
  bar: { to: "/app/tabs", icon: "glass", label: "Open a tab" },
  restaurant: { to: "/app/tables", icon: "table", label: "Seat a table" },
  hotel: { to: "/app/bookings?new=1", icon: "plus", label: "New booking" },
};

// The live list each type cares about most (open tabs, open orders, today's guests).
const LIVE_LIST = {
  bar: () => api("/api/tabs?status=OPEN"),
  restaurant: () => api("/api/orders?status=OPEN"),
  hotel: async () => {
    const [arrivals, departures] = await Promise.all([api("/api/bookings?view=arrivals"), api("/api/bookings?view=departures")]);
    if (!arrivals.success) return arrivals;
    return { success: true, data: { arrivals: arrivals.data, departures: departures.success ? departures.data : [] } };
  },
  shop: async () => ({ success: true, data: null }),
};

const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export default function Dashboard() {
  const { business, role } = useBusinessStore();
  const user = useUserStore((s) => s.user);
  const kind = dashboardKind(business);
  const { data, loading, error, reload } = useAsync(() => api("/api/dashboard"), [business.id]);
  const live = useAsync(LIVE_LIST[kind], [business.id, kind]);
  const [restock, setRestock] = useState(null);
  const cur = business.currency;
  const action = MAIN_ACTION[kind];
  const showStock = role !== "CASHIER" && business.modules.includes("inventory");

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
        <Link to={action.to} className="btn btn-primary btn-lg">
          <Icon name={action.icon} /> {action.label}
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

          {kind === "hotel" && data.hotel?.dirty > 0 && (
            <Link to="/app/rooms" className="hh-banner">
              <Icon name="bed" />
              <span><strong>{plural(data.hotel.dirty, "room")} to clean</strong> before the next guests arrive</span>
            </Link>
          )}

          {data.openOrders?.ready > 0 && (
            <Link to="/app/tables" className="hh-banner">
              <Icon name="flame" />
              <span><strong>{plural(data.openOrders.ready, "dish", "dishes")} ready</strong> at the pass · waiting to be served</span>
            </Link>
          )}

          <div className="grid grid-4">
            <Tiles kind={kind} data={data} delta={delta} currency={cur} />
          </div>

          <div className="dash-grid">
            {kind === "hotel" && <GuestsPanel title="Arriving today" icon="key" rows={live.data?.arrivals} loading={live.loading} empty="No more arrivals today." currency={cur} />}
            {kind === "hotel" && <GuestsPanel title="Leaving today" icon="door" rows={live.data?.departures} loading={live.loading} empty="Nobody else is due to leave today." currency={cur} leaving />}
            {kind === "restaurant" && <OrdersPanel rows={live.data} loading={live.loading} currency={cur} />}
            {kind === "bar" && <TabsPanel rows={live.data} loading={live.loading} currency={cur} />}

            {kind !== "hotel" && showStock && (
              <StockPanel data={data} onRestock={setRestock} />
            )}

            {(kind === "shop" || !showStock) && kind !== "hotel" && <RecentSales sales={data.recentSales} currency={cur} />}
          </div>
          {kind === "hotel" && <RecentSales sales={data.recentSales} currency={cur} title="Recent payments" />}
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

function Tiles({ kind, data, delta, currency }) {
  const revenue = <StatTile icon="wallet" label="Revenue today" value={money(data.today.revenue, currency)} delta={delta} deltaLabel="vs yesterday" />;
  if (kind === "hotel" && data.hotel) {
    const h = data.hotel;
    return (
      <>
        <Link to="/app/rooms" className="tile-link">
          <StatTile icon="bed" label={`Rooms occupied${h.rooms ? ` · ${Math.round((h.occupied / h.rooms) * 100)}%` : ""}`} value={`${h.occupied} / ${h.rooms}`} />
        </Link>
        <Link to="/app/bookings" className="tile-link"><StatTile icon="key" label="Arriving today" value={number(h.arrivals)} /></Link>
        <Link to="/app/bookings" className="tile-link"><StatTile icon="door" label="Leaving today" value={number(h.departures)} /></Link>
        {revenue}
      </>
    );
  }
  if (kind === "restaurant" && data.openOrders) {
    const o = data.openOrders;
    return (
      <>
        {revenue}
        <Link to="/app/tables" className="tile-link">
          <StatTile icon="table" label={`Open orders · ${o.count}`} value={money(o.due, currency)} />
        </Link>
        <Link to="/app/kitchen" className="tile-link"><StatTile icon="flame" label="Dishes cooking" value={number(o.cooking)} /></Link>
        <StatTile icon="chart" label="Average bill" value={money(data.today.avgSale, currency)} />
      </>
    );
  }
  if (kind === "bar" && data.openTabs) {
    const t = data.openTabs;
    return (
      <>
        {revenue}
        <Link to="/app/tabs" className="tile-link">
          <StatTile icon="glass" label={`Open tabs · ${t.count}`} value={money(t.total, currency)} />
        </Link>
        <StatTile icon="package" label="Drinks sold today" value={number(data.today.items)} />
        <StatTile icon="chart" label="Average sale" value={money(data.today.avgSale, currency)} />
      </>
    );
  }
  return (
    <>
      {revenue}
      <StatTile icon="receipt" label="Sales today" value={number(data.today.sales)} />
      <StatTile icon="chart" label="Average sale" value={money(data.today.avgSale, currency)} />
      <StatTile icon="package" label="Items sold" value={number(data.today.items)} />
    </>
  );
}

function Panel({ title, icon, link, linkLabel, children }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>{icon && <Icon name={icon} size="1.8rem" />} {title}</h3>
        {link && <Link to={link} className="small">{linkLabel} →</Link>}
      </div>
      {children}
    </div>
  );
}

function Empty({ icon, title, text }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

const Loading = () => <div className="loading-block"><div className="spinner" /></div>;

function StockPanel({ data, onRestock }) {
  return (
    <Panel title="Running low" icon="sparkle" link="/app/inventory" linkLabel={`See all${data.alertCount > 6 ? ` ${data.alertCount}` : ""}`}>
      {data.recommendations.length === 0 ? (
        <Empty
          icon="check"
          title="Stock looks healthy"
          text={data.productCount === 0 ? "Add products and make sales. We'll warn you before anything runs out." : "Nothing is close to running out at the current sales rate."}
        />
      ) : (
        <ul className="rec-list">
          {data.recommendations.map((r) => (
            <li key={r.productId}>
              <div className="rec-main">
                <strong>{r.name}</strong>
                <span className="muted small">{stockLine(r)}</span>
              </div>
              <StockStatus status={r.status} />
              <button className="btn btn-sm" onClick={() => onRestock(r)}>
                Restock {r.suggestedReorder > 0 && `+${r.suggestedReorder}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecentSales({ sales, currency, title = "Recent sales" }) {
  return (
    <Panel title={title} link="/app/sales" linkLabel="All sales">
      {sales.length === 0 ? (
        <Empty icon="receipt" title="No sales yet" text="Your sales will show up here as you ring them up." />
      ) : (
        <table className="table">
          <tbody>
            {sales.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>#{s.receiptNo}</strong>
                  <div className="muted small">{dateTime(s.createdAt)}</div>
                </td>
                <td className="small muted hide-sm">{s.customerName || s.methods.map((m) => PAYMENT_METHODS[m]).join(" + ")}</td>
                <td><SaleStatus status={s.status} /></td>
                <td className="right num"><strong>{money(s.total, currency)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function GuestsPanel({ title, icon, rows, loading, empty, currency, leaving = false }) {
  return (
    <Panel title={title} icon={icon} link="/app/bookings" linkLabel="All bookings">
      {loading && !rows ? (
        <Loading />
      ) : !rows || rows.length === 0 ? (
        <Empty icon={icon} title={empty} text={leaving ? "Guests due to check out show here with what they still owe." : "Guests due today show here, ready to check in."} />
      ) : (
        <ul className="rec-list">
          {rows.map((b) => (
            <li key={b.id}>
              <span className="room-chip">{b.roomName}</span>
              <div className="rec-main">
                <strong>{b.guestName}</strong>
                <span className="muted small">{plural(b.nights, "night")} · {plural(b.adults, "guest")}{b.note ? ` · ${b.note}` : ""}</span>
              </div>
              {leaving && <span className={`num small ${b.balance > 0 ? "text-warning" : "muted"}`}>{b.balance > 0 ? `${money(b.balance, currency)} due` : "Paid"}</span>}
              <Link to={`/app/bookings/${b.id}`} className="btn btn-sm">{leaving ? "Check out" : "Check in"}</Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function OrdersPanel({ rows, loading, currency }) {
  return (
    <Panel title="Open orders" icon="table" link="/app/tables" linkLabel="Floor plan">
      {loading && !rows ? (
        <Loading />
      ) : !rows || rows.length === 0 ? (
        <Empty icon="table" title="No open orders" text="Seat a table or start a takeaway and it shows up here." />
      ) : (
        <ul className="rec-list">
          {rows.slice(0, 6).map((o) => (
            <li key={o.id}>
              <span className="room-chip">{o.label}</span>
              <div className="rec-main">
                <strong>{plural(o.guests, "guest")} · {o.waiterName}</strong>
                <span className="muted small">Seated {since(o.openedAt)} ago · {plural(o.itemCount, "item")}</span>
              </div>
              {o.readyCount > 0 ? <span className="badge badge-success">Ready</span> : o.cookingCount > 0 ? <span className="badge badge-warning">Cooking</span> : null}
              <span className="num"><strong>{money(o.due, currency)}</strong></span>
              <Link to={`/app/orders/${o.id}`} className="btn btn-sm">Open</Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TabsPanel({ rows, loading, currency }) {
  return (
    <Panel title="Open tabs" icon="glass" link="/app/tabs" linkLabel="All tabs">
      {loading && !rows ? (
        <Loading />
      ) : !rows || rows.length === 0 ? (
        <Empty icon="glass" title="No open tabs" text="Open a tab for a table or a regular and it shows up here." />
      ) : (
        <ul className="rec-list">
          {rows.slice(0, 6).map((t) => (
            <li key={t.id}>
              <div className="rec-main">
                <strong>{t.name}</strong>
                <span className="muted small">{plural(t.itemCount, "drink")} · open {since(t.openedAt)} · {t.openedByName}</span>
              </div>
              <span className="num"><strong>{money(t.total, currency)}</strong></span>
              <Link to={`/app/tabs/${t.id}`} className="btn btn-sm">Open</Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
