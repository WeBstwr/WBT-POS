const STOCK = {
  out: ["badge-danger", "Out of stock"],
  critical: ["badge-danger", "Critical"],
  low: ["badge-warning", "Running low"],
  ok: ["badge-success", "Healthy"],
};

export function StockStatus({ status }) {
  const [cls, label] = STOCK[status] || STOCK.ok;
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function SaleStatus({ status }) {
  return status === "REFUNDED" ? (
    <span className="badge badge-danger">Refunded</span>
  ) : (
    <span className="badge badge-success">Completed</span>
  );
}

const ROLE_CLS = { OWNER: "badge-ink", MANAGER: "badge-info", CASHIER: "badge-primary" };
const ROLE_LABEL = { OWNER: "Owner", MANAGER: "Manager", CASHIER: "Cashier" };
export function RoleBadge({ role }) {
  return <span className={`badge ${ROLE_CLS[role] || ""}`}>{ROLE_LABEL[role] || role}</span>;
}
