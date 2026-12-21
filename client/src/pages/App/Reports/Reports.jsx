import { useState } from "react";
import Icon from "../../../components/Icon/Icon.jsx";
import { BarList, ColumnChart, StatTile } from "../../../components/Charts/Charts.jsx";
import useBusinessStore from "../../../store/businessStore.js";
import { api } from "../../../utils/api.js";
import { useAsync } from "../../../utils/useAsync.js";
import { dateOnly, isoDay, money, number } from "../../../utils/format.js";
import { PAYMENT_METHODS } from "../../../config/businessTypes.js";
import "./reports.css";

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDay(d);
};
const PRESETS = [
  ["Today", 0],
  ["7 days", 6],
  ["30 days", 29],
  ["90 days", 89],
];

export default function Reports() {
  const business = useBusinessStore((s) => s.business);
  const cur = business.currency;
  const [from, setFrom] = useState(daysAgo(6));
  const [to, setTo] = useState(isoDay());
  const [asTable, setAsTable] = useState(false);
  const { data, loading, error } = useAsync(() => api("/api/reports/summary", { query: { from, to } }), [from, to]);
  const fmt = (v) => money(v, cur);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p>How the business is doing over the period you pick.</p>
        </div>
      </div>

      <div className="row wrap" style={{ marginBottom: "2rem" }}>
        <div className="tabs">
          {PRESETS.map(([label, n]) => (
            <button key={label} className={`tab ${from === daysAgo(n) && to === isoDay() ? "active" : ""}`} onClick={() => { setFrom(daysAgo(n)); setTo(isoDay()); }}>
              {label}
            </button>
          ))}
        </div>
        <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={{ width: "auto" }} aria-label="From" />
        <span className="muted">to</span>
        <input className="input" type="date" value={to} min={from} max={isoDay()} onChange={(e) => setTo(e.target.value)} style={{ width: "auto" }} aria-label="To" />
      </div>

      {error && <div className="form-error">{error}</div>}
      {loading && !data && <div className="loading-block"><div className="spinner" /></div>}

      {data && (
        <div className={`stack ${loading ? "refetching" : ""}`}>
          <div className="grid grid-4">
            <StatTile icon="wallet" label="Revenue" value={fmt(data.totals.revenue)} />
            <StatTile icon="receipt" label="Sales" value={number(data.totals.sales)} />
            <StatTile icon="chart" label="Average sale" value={fmt(data.totals.avgSale)} />
            <StatTile icon="trendUp" label="Gross profit" value={fmt(data.totals.grossProfit)} />
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h3>Revenue by day</h3>
                <span className="muted small">Completed sales, {dateOnly(data.from)} to {dateOnly(data.to)}</span>
              </div>
              <button className="btn btn-sm" onClick={() => setAsTable((v) => !v)}>
                <Icon name={asTable ? "chart" : "menu"} /> {asTable ? "Chart" : "Table"}
              </button>
            </div>
            <div className="card-body">
              {asTable ? (
                <div className="table-wrap" style={{ maxHeight: "32rem", overflowY: "auto" }}>
                  <table className="table">
                    <thead><tr><th>Date</th><th className="right">Sales</th><th className="right">Revenue</th></tr></thead>
                    <tbody>
                      {data.byDay.map((d) => (
                        <tr key={d.date}><td>{dateOnly(d.date)}</td><td className="right num">{d.sales}</td><td className="right num">{fmt(d.revenue)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ColumnChart
                  ariaLabel="Revenue by day"
                  formatValue={fmt}
                  data={data.byDay.map((d) => ({
                    key: d.date,
                    label: new Date(d.date).toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" }),
                    short: dateOnly(d.date),
                    value: d.revenue,
                    detail: `${d.sales} sale${d.sales === 1 ? "" : "s"}`,
                  }))}
                />
              )}
            </div>
          </div>

          <div className="report-grid">
            <div className="card">
              <div className="card-head"><h3>Payment methods</h3></div>
              <div className="card-body">
                <BarList
                  formatValue={fmt}
                  data={data.byMethod.map((m) => ({ key: m.method, label: PAYMENT_METHODS[m.method], value: m.amount }))}
                />
                <div className="report-notes">
                  <span>Discounts given <strong className="num">{fmt(data.totals.discounts)}</strong></span>
                  {data.totals.tax > 0 && <span>Tax collected <strong className="num">{fmt(data.totals.tax)}</strong></span>}
                  <span>Refunds <strong className="num">{data.totals.refunds} · {fmt(data.totals.refundedAmount)}</strong></span>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head"><h3>Sales by staff</h3></div>
              {data.byCashier.length === 0 ? (
                <div className="empty"><p>No sales in this period.</p></div>
              ) : (
                <table className="table">
                  <thead><tr><th>Name</th><th className="right">Sales</th><th className="right">Revenue</th></tr></thead>
                  <tbody>
                    {data.byCashier.map((c) => (
                      <tr key={c.cashierId}><td>{c.name}</td><td className="right num">{c.sales}</td><td className="right num">{fmt(c.revenue)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Best sellers</h3><span className="muted small">By revenue</span></div>
            {data.topProducts.length === 0 ? (
              <div className="empty"><p>No sales in this period.</p></div>
            ) : (
              <table className="table">
                <thead><tr><th>#</th><th>Product</th><th className="right">Units sold</th><th className="right">Revenue</th></tr></thead>
                <tbody>
                  {data.topProducts.map((p, i) => (
                    <tr key={p.productId || p.name}><td className="muted">{i + 1}</td><td><strong>{p.name}</strong></td><td className="right num">{number(p.qty)}</td><td className="right num">{fmt(p.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
