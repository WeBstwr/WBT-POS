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
  tables: { comingSoon: true },
  kitchen: { comingSoon: true },
  rooms: { comingSoon: true },
  bookings: { comingSoon: true },
};

const CORE = ["sales", "products", "inventory", "suppliers", "staff", "reports"];

export const BUSINESS_TYPES = {
  SHOP: { modules: [...CORE] },
  CLUB: { modules: [...CORE, "tabs", "happyHour"] },
  RESTAURANT: { modules: [...CORE] },
  HOTEL: { modules: [...CORE] },
};

export const REQUIRED_MODULES = Object.keys(MODULES).filter((k) => MODULES[k].required);

export function cleanModules(list) {
  const allowed = (Array.isArray(list) ? list : []).filter((m) => MODULES[m] && !MODULES[m].comingSoon);
  return [...new Set([...REQUIRED_MODULES, ...allowed])];
}
