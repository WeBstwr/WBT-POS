// Mirror of client/src/config/businessTypes.js (the parts the server enforces).
export const MODULES = {
  sales: { required: true },
  products: { required: true },
  inventory: {},
  suppliers: {},
  staff: {},
  reports: {},
  tabs: {},
  happyHour: {},
  tables: {},
  kitchen: { requires: "tables" },
  rooms: {},
  bookings: { requires: "rooms" },
};

const CORE = ["sales", "products", "inventory", "suppliers", "staff", "reports"];

export const BUSINESS_TYPES = {
  SHOP: { modules: [...CORE] },
  CLUB: { modules: [...CORE, "tabs", "happyHour"] },
  RESTAURANT: { modules: [...CORE, "tables", "kitchen"] },
  HOTEL: { modules: [...CORE, "rooms", "bookings"] },
};

export const REQUIRED_MODULES = Object.keys(MODULES).filter((k) => MODULES[k].required);

// Drops unknown and coming-soon modules, and any whose required module isn't on (kitchen needs tables, bookings need rooms).
export function cleanModules(list) {
  const given = Array.isArray(list) ? list : [];
  const allowed = given.filter(
    (m) => MODULES[m] && !MODULES[m].comingSoon && (!MODULES[m].requires || given.includes(MODULES[m].requires)),
  );
  return [...new Set([...REQUIRED_MODULES, ...allowed])];
}
