// Single source of truth for business types and modules.
// The server keeps a mirror of this in server/utils/businessTypes.js.

export const MODULES = {
  sales: { label: "Sales & register", description: "Sell, take payments, print receipts.", core: true, required: true },
  products: { label: "Products", description: "Your catalogue, prices and categories.", core: true, required: true },
  inventory: { label: "Inventory", description: "Stock levels, restocking and low-stock alerts.", core: true },
  suppliers: { label: "Suppliers", description: "Who you buy from, linked to restocks.", core: true },
  staff: { label: "Staff accounts", description: "Logins for managers and cashiers.", core: true },
  reports: { label: "Reports", description: "Revenue, best sellers, payment methods.", core: true },
  tabs: { label: "Open tabs", description: "Run a customer's bill through the night and close it later." },
  happyHour: { label: "Happy hour pricing", description: "Automatic discounts on set days and times." },
  tables: { label: "Tables & orders", description: "Floor plan, orders per table or takeaway, split bills." },
  kitchen: { label: "Kitchen screen", description: "Orders go to a kitchen display that marks dishes ready.", requires: "tables" },
  rooms: { label: "Rooms", description: "Room board, rates and housekeeping status." },
  bookings: { label: "Bookings & guests", description: "Reservations, check-in and check-out, charges to the room.", requires: "rooms" },
};

const CORE = ["sales", "products", "inventory", "suppliers", "staff", "reports"];

export const BUSINESS_TYPES = {
  SHOP: {
    label: "Shop / Retail",
    icon: "store",
    tagline: "Supermarkets, minimarts, hardware, boutiques, pharmacies.",
    modules: [...CORE],
    extraModules: [],
    categories: ["Groceries", "Beverages", "Household", "Personal care", "Snacks"],
    units: ["pcs", "kg", "litre", "pack"],
  },
  CLUB: {
    label: "Club / Bar",
    icon: "glass",
    tagline: "Bars, lounges, night clubs, pubs.",
    modules: [...CORE, "tabs", "happyHour"],
    extraModules: [],
    categories: ["Beer", "Spirits", "Wine", "Soft drinks", "Snacks"],
    units: ["bottle", "tot", "glass", "pcs"],
  },
  RESTAURANT: {
    label: "Restaurant / Café",
    icon: "utensils",
    tagline: "Restaurants, cafés, fast food, eateries.",
    modules: [...CORE, "tables", "kitchen"],
    extraModules: ["happyHour"],
    categories: ["Starters", "Mains", "Desserts", "Drinks"],
    units: ["plate", "pcs", "cup", "glass"],
  },
  HOTEL: {
    label: "Hotel / Lodging",
    icon: "bed",
    tagline: "Hotels, guest houses, Airbnbs, lodges.",
    modules: [...CORE, "rooms", "bookings"],
    extraModules: ["tables", "kitchen"],
    categories: ["Restaurant", "Bar", "Laundry", "Room service"],
    units: ["pcs", "night", "plate", "bottle"],
  },
};

export const CURRENCIES = ["KES", "UGX", "TZS", "RWF", "USD", "EUR", "GBP", "NGN", "ZAR"];

export const SETUP_STEPS = [
  { key: "details", label: "Business details" },
  { key: "money", label: "Currency & tax" },
  { key: "modules", label: "Modules" },
  { key: "categories", label: "Categories" },
  { key: "products", label: "First products" },
  { key: "rooms", label: "Rooms", module: "rooms" },
  { key: "tables", label: "Tables", module: "tables" },
  { key: "happyHour", label: "Happy hour", module: "happyHour" },
  { key: "staff", label: "Staff", module: "staff" },
  { key: "done", label: "Done" },
];

export const ROLES = {
  OWNER: "Owner",
  MANAGER: "Manager",
  CASHIER: "Cashier",
};

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const PAYMENT_METHODS = {
  CASH: "Cash",
  MPESA: "M-Pesa",
  CARD: "Card",
};

// A module whose `requires` module is off can't be switched on.
export const missingRequirement = (key, selected) => {
  const need = MODULES[key]?.requires;
  return need && !selected.has(need) ? MODULES[need].label : null;
};

export const typeInfo = (type) => BUSINESS_TYPES[type] || BUSINESS_TYPES.SHOP;
export const hasModule = (business, key) =>
  Boolean(business?.modules?.includes(key)) || Boolean(MODULES[key]?.required);
