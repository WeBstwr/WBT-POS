import useBusinessStore from "../../store/businessStore.js";
import { PAYMENT_METHODS } from "../../config/businessTypes.js";
import { dateTime, money } from "../../utils/format.js";
import "./receipt.css";

export default function Receipt({ sale }) {
  const business = useBusinessStore((s) => s.business);
  const cur = business?.currency;
  return (
    <div className="receipt print-area">
      <div className="receipt-head">
        <h3>{business?.name}</h3>
        {business?.address && <p>{business.address}</p>}
        {business?.phone && <p>Tel: {business.phone}</p>}
      </div>
      <div className="receipt-meta">
        <span>Receipt #{sale.receiptNo}</span>
        <span>{dateTime(sale.createdAt)}</span>
      </div>
      <div className="receipt-meta">
        <span>Served by {sale.cashierName}</span>
        {sale.customerName && <span>Customer: {sale.customerName}</span>}
      </div>
      {sale.status === "REFUNDED" && <div className="receipt-refunded">REFUNDED</div>}
      <table className="receipt-items">
        <tbody>
          {sale.items.map((i) => (
            <tr key={i.id}>
              <td>
                {i.name}
                <small>
                  {i.qty} × {money(i.unitPrice, cur)}
                </small>
              </td>
              <td className="num">{money(i.lineTotal, cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="receipt-totals">
        <Line label="Subtotal" value={money(sale.subtotal, cur)} />
        {sale.discount > 0 && <Line label="Discount" value={`− ${money(sale.discount, cur)}`} />}
        {sale.tax > 0 && <Line label={`Tax (${business?.taxRate}%)`} value={money(sale.tax, cur)} />}
        <Line label="Total" value={money(sale.total, cur)} strong />
        {sale.payments.map((p) => (
          <Line
            key={p.id}
            label={`${PAYMENT_METHODS[p.method]}${p.reference ? ` · ${p.reference}` : ""}`}
            value={money(p.amount, cur)}
          />
        ))}
        {sale.change > 0 && <Line label="Change" value={money(sale.change, cur)} strong />}
      </div>
      {business?.receiptFooter && <p className="receipt-foot">{business.receiptFooter}</p>}
      <p className="receipt-brand">Powered by WBT POS</p>
    </div>
  );
}

function Line({ label, value, strong }) {
  return (
    <div className={`receipt-line ${strong ? "strong" : ""}`}>
      <span>{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}
