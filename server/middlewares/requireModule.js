import { MODULES } from "../utils/businessTypes.js";

const LABELS = {
  inventory: "Inventory",
  suppliers: "Suppliers",
  staff: "Staff accounts",
  reports: "Reports",
  tabs: "Tabs",
  happyHour: "Happy hour",
  tables: "Tables & orders",
  kitchen: "Kitchen screen",
  rooms: "Rooms",
  bookings: "Bookings & guests",
};

// Blocks a route when its module is switched off for the current business.
const requireModule = (key) => (req, res, next) => {
  if (MODULES[key]?.required || req.business.modules.includes(key)) return next();
  return res.status(403).json({
    success: false,
    message: `The ${LABELS[key] || key} module is turned off for this business.`,
  });
};

export default requireModule;
