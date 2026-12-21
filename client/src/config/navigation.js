// Sidebar items. `roles` limits who sees it, `module` hides it when switched off.
export const NAV_ITEMS = [
  { to: "/app", label: "Dashboard", icon: "dashboard", roles: ["OWNER", "MANAGER", "CASHIER"], end: true },
  { to: "/app/sell", label: "Sell", icon: "cart", roles: ["OWNER", "MANAGER", "CASHIER"], module: "sales" },
  { to: "/app/tabs", label: "Tabs", icon: "glass", roles: ["OWNER", "MANAGER", "CASHIER"], module: "tabs" },
  { to: "/app/tables", label: "Tables", icon: "table", roles: ["OWNER", "MANAGER", "CASHIER"], module: "tables" },
  { to: "/app/kitchen", label: "Kitchen", icon: "flame", roles: ["OWNER", "MANAGER", "CASHIER"], module: "kitchen" },
  { to: "/app/rooms", label: "Rooms", icon: "bed", roles: ["OWNER", "MANAGER", "CASHIER"], module: "rooms" },
  { to: "/app/bookings", label: "Bookings", icon: "calendar", roles: ["OWNER", "MANAGER", "CASHIER"], module: "bookings" },
  { to: "/app/sales", label: "Sales", icon: "receipt", roles: ["OWNER", "MANAGER", "CASHIER"], module: "sales" },
  { to: "/app/products", label: "Products", icon: "box", roles: ["OWNER", "MANAGER"], module: "products" },
  { to: "/app/happy-hour", label: "Happy hour", icon: "clock", roles: ["OWNER", "MANAGER"], module: "happyHour" },
  { to: "/app/inventory", label: "Inventory", icon: "layers", roles: ["OWNER", "MANAGER"], module: "inventory" },
  { to: "/app/suppliers", label: "Suppliers", icon: "truck", roles: ["OWNER", "MANAGER"], module: "suppliers" },
  { to: "/app/staff", label: "Staff", icon: "users", roles: ["OWNER", "MANAGER"], module: "staff" },
  { to: "/app/reports", label: "Reports", icon: "chart", roles: ["OWNER", "MANAGER"], module: "reports" },
  { to: "/app/settings", label: "Settings", icon: "settings", roles: ["OWNER"] },
];
