// Mock of the Express API. Same paths, same { success, message, data } contract.
import { loadDb, saveDb, getSession, setSession, uid, round2 } from "./db.js";
import { BUSINESS_TYPES, MODULES } from "../config/businessTypes.js";
import { isRuleActive, priceFor } from "../utils/pricing.js";

const LATENCY = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ok = (data = null, message = "") => ({ success: true, message, data, status: 200 });
const fail = (status, message) => ({ success: false, message, data: null, status });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const httpError = (status, message) => new HttpError(status, message);

// ---------- helpers ----------
const publicUser = (u) => ({ id: u.id, fullName: u.fullName, email: u.email, phone: u.phone });
const publicBusiness = (b) => {
  const { receiptCounter, orderCounter, bookingCounter, ...rest } = b;
  return rest;
};

function requireUser(ctx) {
  if (!ctx.session?.userId) throw httpError(401, "Please sign in.");
  const user = ctx.db.users.find((u) => u.id === ctx.session.userId);
  if (!user) throw httpError(401, "Please sign in.");
  return user;
}

function requireBusiness(ctx, roles) {
  const user = requireUser(ctx);
  const { businessId } = ctx.session;
  if (!businessId) throw httpError(400, "Choose a business first.");
  const membership = ctx.db.memberships.find(
    (m) => m.userId === user.id && m.businessId === businessId && m.active,
  );
  if (!membership) throw httpError(403, "You no longer have access to this business.");
  if (roles && !roles.includes(membership.role)) {
    throw httpError(403, "You don't have permission to do that.");
  }
  const business = ctx.db.businesses.find((b) => b.id === businessId);
  return { user, business, role: membership.role, membership };
}

function requireModule(business, key) {
  if (MODULES[key]?.required) return;
  if (!business.modules.includes(key)) {
    throw httpError(403, `The ${MODULES[key]?.label || key} module is turned off for this business.`);
  }
}

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

// ---------- smart low-stock recommendations ----------
const WINDOW_DAYS = 14;

export function buildRecommendations(db, businessId) {
  const since = Date.now() - WINDOW_DAYS * 86400000;
  const sold = {};
  db.movements
    .filter((m) => m.businessId === businessId && m.type === "SALE" && new Date(m.createdAt).getTime() >= since)
    .forEach((m) => {
      sold[m.productId] = (sold[m.productId] || 0) + Math.abs(m.qty);
    });
  db.movements
    .filter((m) => m.businessId === businessId && m.type === "REFUND" && new Date(m.createdAt).getTime() >= since)
    .forEach((m) => {
      sold[m.productId] = Math.max(0, (sold[m.productId] || 0) - Math.abs(m.qty));
    });

  const rank = { out: 0, critical: 1, low: 2, ok: 3 };
  return db.products
    .filter((p) => p.businessId === businessId && p.active && p.trackStock)
    .map((p) => {
      const avgDaily = (sold[p.id] || 0) / WINDOW_DAYS;
      const daysLeft = avgDaily > 0 ? p.stockQty / avgDaily : null;
      let status = "ok";
      if (p.stockQty <= 0) status = "out";
      else if (p.stockQty <= p.reorderLevel || (daysLeft !== null && daysLeft <= 3)) status = "critical";
      else if (daysLeft !== null && daysLeft <= 7) status = "low";
      const byVelocity = Math.ceil(avgDaily * WINDOW_DAYS - p.stockQty);
      const byLevel = p.reorderLevel * 2 - p.stockQty;
      const suggestedReorder = status === "ok" ? 0 : Math.max(byVelocity, byLevel, 0);
      return {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        stockQty: p.stockQty,
        reorderLevel: p.reorderLevel,
        avgDaily: round2(avgDaily),
        daysLeft: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
        status,
        suggestedReorder,
      };
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
}

function activeRules(db, business) {
  if (!business.modules.includes("happyHour")) return [];
  return (db.happyHours || []).filter((r) => r.businessId === business.id && r.active);
}

function withCategory(db, p) {
  const cat = db.categories.find((c) => c.id === p.categoryId);
  const business = db.businesses.find((b) => b.id === p.businessId);
  const { price: effectivePrice, happyHour } = priceFor(p, activeRules(db, business));
  return { ...p, categoryName: cat ? cat.name : null, effectivePrice, happyHour };
}

function saleSummary(db, s) {
  const cashier = db.users.find((u) => u.id === s.cashierId);
  return {
    id: s.id,
    receiptNo: s.receiptNo,
    createdAt: s.createdAt,
    cashierId: s.cashierId,
    cashierName: cashier ? cashier.fullName : "Unknown",
    customerName: s.customerName,
    total: s.total,
    status: s.status,
    itemCount: s.items.reduce((a, i) => a + i.qty, 0),
    methods: [...new Set(s.payments.map((p) => p.method))],
  };
}

function saleDetail(db, s) {
  return { ...s, ...saleSummary(db, s), items: s.items, payments: s.payments };
}

function setupChecklist(db, business) {
  const bid = business.id;
  return [
    { key: "details", label: "Add business contact details", done: Boolean(business.phone || business.address), to: "/app/settings" },
    { key: "categories", label: "Create product categories", done: db.categories.some((c) => c.businessId === bid), to: "/app/products" },
    { key: "products", label: "Add your first products", done: db.products.some((p) => p.businessId === bid), to: "/app/products" },
    { key: "staff", label: "Invite your staff", done: db.memberships.filter((m) => m.businessId === bid).length > 1, to: "/app/staff", module: "staff" },
    { key: "sale", label: "Make your first sale", done: db.sales.some((s) => s.businessId === bid), to: "/app/sell" },
  ].filter((i) => !i.module || business.modules.includes(i.module));
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const regex = new RegExp(
    `^${pattern.replace(/:(\w+)/g, (_, k) => {
      keys.push(k);
      return "([^/]+)";
    })}$`,
  );
  routes.push({ method, regex, keys, handler });
};

// auth
route("POST", "/api/auth/register", ({ db, body }) => {
  const fullName = (body.fullName || "").trim();
  const email = (body.email || "").trim().toLowerCase();
  const phone = (body.phone || "").trim();
  const password = body.password || "";
  if (!fullName || !email || !password) throw httpError(400, "Name, email and password are required.");
  if (password.length < 6) throw httpError(400, "Password must be at least 6 characters.");
  if (db.users.some((u) => u.email === email)) throw httpError(409, "An account with that email already exists.");
  const user = { id: uid(), fullName, email, phone, password, createdAt: new Date().toISOString() };
  db.users.push(user);
  setSession({ userId: user.id });
  return ok({ user: publicUser(user), businesses: [] }, "Account created.");
});

route("POST", "/api/auth/login", ({ db, body }) => {
  const email = (body.email || "").trim().toLowerCase();
  const user = db.users.find((u) => u.email === email);
  if (!user || user.password !== body.password) throw httpError(400, "Wrong email or password.");
  setSession({ userId: user.id });
  return ok({ user: publicUser(user), businesses: myBusinesses(db, user.id) }, "Welcome back!");
});

route("POST", "/api/auth/logout", () => {
  setSession(null);
  return ok(null, "Signed out.");
});

route("GET", "/api/auth/me", (ctx) => {
  const user = requireUser(ctx);
  let business = null;
  let role = null;
  if (ctx.session.businessId) {
    const m = ctx.db.memberships.find(
      (x) => x.userId === user.id && x.businessId === ctx.session.businessId && x.active,
    );
    if (m) {
      business = publicBusiness(ctx.db.businesses.find((b) => b.id === m.businessId));
      role = m.role;
    }
  }
  return ok({ user: publicUser(user), business, role });
});

function myBusinesses(db, userId) {
  return db.memberships
    .filter((m) => m.userId === userId && m.active)
    .map((m) => {
      const b = db.businesses.find((x) => x.id === m.businessId);
      return { id: b.id, name: b.name, type: b.type, role: m.role, setupCompleted: b.setupCompleted };
    });
}

route("POST", "/api/auth/switch-business", (ctx) => {
  const user = requireUser(ctx);
  const m = ctx.db.memberships.find(
    (x) => x.userId === user.id && x.businessId === ctx.body.businessId && x.active,
  );
  if (!m) throw httpError(403, "You don't have access to that business.");
  setSession({ userId: user.id, businessId: m.businessId });
  const business = ctx.db.businesses.find((b) => b.id === m.businessId);
  return ok({ business: publicBusiness(business), role: m.role });
});

// businesses
route("GET", "/api/businesses", (ctx) => {
  const user = requireUser(ctx);
  return ok(myBusinesses(ctx.db, user.id));
});

route("POST", "/api/businesses", (ctx) => {
  const user = requireUser(ctx);
  const name = (ctx.body.name || "").trim();
  const type = ctx.body.type;
  if (!name) throw httpError(400, "Give your business a name.");
  if (!BUSINESS_TYPES[type]) throw httpError(400, "Pick a business type.");
  const business = {
    id: uid(),
    name,
    type,
    currency: "KES",
    taxRate: 0,
    phone: "",
    address: "",
    receiptFooter: "Thank you for your business!",
    modules: [...BUSINESS_TYPES[type].modules],
    setupStep: "details",
    setupCompleted: false,
    receiptCounter: 0,
    orderCounter: 0,
    bookingCounter: 0,
    ownerId: user.id,
    createdAt: new Date().toISOString(),
  };
  ctx.db.businesses.push(business);
  ctx.db.memberships.push({ id: uid(), userId: user.id, businessId: business.id, role: "OWNER", active: true, createdAt: business.createdAt });
  setSession({ userId: user.id, businessId: business.id });
  return ok({ business: publicBusiness(business), role: "OWNER" }, "Business created.");
});

route("GET", "/api/businesses/current", (ctx) => {
  const { business } = requireBusiness(ctx);
  return ok(publicBusiness(business));
});

route("PATCH", "/api/businesses/current", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER"]);
  const b = ctx.body;
  if (b.name !== undefined) {
    if (!b.name.trim()) throw httpError(400, "Business name can't be empty.");
    business.name = b.name.trim();
  }
  ["phone", "address", "receiptFooter", "currency"].forEach((k) => {
    if (b[k] !== undefined) business[k] = String(b[k]).trim();
  });
  if (b.taxRate !== undefined) {
    const rate = num(b.taxRate, -1);
    if (rate < 0 || rate > 100) throw httpError(400, "Tax rate must be between 0 and 100.");
    business.taxRate = rate;
  }
  if (Array.isArray(b.modules)) {
    const allowed = b.modules.filter(
      (m) => MODULES[m] && !MODULES[m].comingSoon && (!MODULES[m].requires || b.modules.includes(MODULES[m].requires)),
    );
    const required = Object.keys(MODULES).filter((k) => MODULES[k].required);
    business.modules = [...new Set([...required, ...allowed])];
  }
  return ok(publicBusiness(business), "Settings saved.");
});

route("PATCH", "/api/businesses/current/setup", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER"]);
  if (ctx.body.setupStep) business.setupStep = ctx.body.setupStep;
  if (ctx.body.setupCompleted !== undefined) business.setupCompleted = Boolean(ctx.body.setupCompleted);
  return ok(publicBusiness(business));
});

// categories
route("GET", "/api/categories", (ctx) => {
  const { business } = requireBusiness(ctx);
  const list = ctx.db.categories
    .filter((c) => c.businessId === business.id)
    .map((c) => ({
      ...c,
      productCount: ctx.db.products.filter((p) => p.categoryId === c.id && p.active).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return ok(list);
});

route("POST", "/api/categories", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const name = (ctx.body.name || "").trim();
  if (!name) throw httpError(400, "Category name is required.");
  if (ctx.db.categories.some((c) => c.businessId === business.id && c.name.toLowerCase() === name.toLowerCase())) {
    throw httpError(409, `"${name}" already exists.`);
  }
  const cat = { id: uid(), businessId: business.id, name, createdAt: new Date().toISOString() };
  ctx.db.categories.push(cat);
  return ok({ ...cat, productCount: 0 }, "Category added.");
});

route("PATCH", "/api/categories/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const cat = ctx.db.categories.find((c) => c.id === ctx.params.id && c.businessId === business.id);
  if (!cat) throw httpError(404, "Category not found.");
  const name = (ctx.body.name || "").trim();
  if (!name) throw httpError(400, "Category name is required.");
  cat.name = name;
  return ok(cat, "Category renamed.");
});

route("DELETE", "/api/categories/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const idx = ctx.db.categories.findIndex((c) => c.id === ctx.params.id && c.businessId === business.id);
  if (idx === -1) throw httpError(404, "Category not found.");
  ctx.db.products.forEach((p) => {
    if (p.categoryId === ctx.params.id) p.categoryId = null;
  });
  ctx.db.categories.splice(idx, 1);
  return ok(null, "Category deleted.");
});

// products
route("GET", "/api/products", (ctx) => {
  const { business } = requireBusiness(ctx);
  const search = (ctx.query.search || "").toLowerCase();
  const { categoryId } = ctx.query;
  const includeInactive = ctx.query.includeInactive === "true";
  const list = ctx.db.products
    .filter((p) => p.businessId === business.id)
    .filter((p) => includeInactive || p.active)
    .filter((p) => !categoryId || p.categoryId === categoryId)
    .filter(
      (p) =>
        !search ||
        p.name.toLowerCase().includes(search) ||
        (p.sku || "").toLowerCase() === search ||
        (p.barcode || "") === search,
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => withCategory(ctx.db, p));
  return ok(list);
});

function readProductBody(body, existing = {}) {
  const p = { ...existing };
  if (body.name !== undefined) p.name = String(body.name).trim();
  if (body.categoryId !== undefined) p.categoryId = body.categoryId || null;
  if (body.sku !== undefined) p.sku = String(body.sku).trim();
  if (body.barcode !== undefined) p.barcode = String(body.barcode).trim();
  if (body.unit !== undefined) p.unit = String(body.unit).trim() || "pcs";
  if (body.price !== undefined) p.price = round2(num(body.price, -1));
  if (body.cost !== undefined) p.cost = round2(num(body.cost, 0));
  if (body.reorderLevel !== undefined) p.reorderLevel = Math.max(0, Math.floor(num(body.reorderLevel)));
  if (body.trackStock !== undefined) p.trackStock = Boolean(body.trackStock);
  if (body.active !== undefined) p.active = Boolean(body.active);
  if (!p.name) throw httpError(400, "Product name is required.");
  if (!(p.price >= 0)) throw httpError(400, "Price must be 0 or more.");
  if (p.cost < 0) throw httpError(400, "Cost can't be negative.");
  return p;
}

route("POST", "/api/products", (ctx) => {
  const { business, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const p = readProductBody(ctx.body, {
    id: uid(), businessId: business.id, categoryId: null, sku: "", barcode: "", unit: "pcs",
    cost: 0, reorderLevel: 5, trackStock: true, active: true, stockQty: 0, createdAt: new Date().toISOString(),
  });
  if (p.barcode && ctx.db.products.some((x) => x.businessId === business.id && x.barcode === p.barcode)) {
    throw httpError(409, "Another product already uses that barcode.");
  }
  const opening = Math.max(0, Math.floor(num(ctx.body.stockQty)));
  p.stockQty = opening;
  ctx.db.products.push(p);
  if (opening > 0) {
    ctx.db.movements.push({
      id: uid(), businessId: business.id, productId: p.id, userId: user.id, type: "ADJUSTMENT",
      qty: opening, supplierId: null, note: "Opening stock", createdAt: new Date().toISOString(),
    });
  }
  return ok(withCategory(ctx.db, p), "Product added.");
});

route("PATCH", "/api/products/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const idx = ctx.db.products.findIndex((p) => p.id === ctx.params.id && p.businessId === business.id);
  if (idx === -1) throw httpError(404, "Product not found.");
  const updated = readProductBody(ctx.body, ctx.db.products[idx]);
  if (
    updated.barcode &&
    ctx.db.products.some((x) => x.businessId === business.id && x.barcode === updated.barcode && x.id !== updated.id)
  ) {
    throw httpError(409, "Another product already uses that barcode.");
  }
  ctx.db.products[idx] = updated;
  return ok(withCategory(ctx.db, updated), "Product updated.");
});

route("DELETE", "/api/products/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const p = ctx.db.products.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!p) throw httpError(404, "Product not found.");
  p.active = false;
  return ok(null, "Product archived.");
});

// inventory
route("GET", "/api/inventory/recommendations", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "inventory");
  return ok(buildRecommendations(ctx.db, business.id));
});

route("POST", "/api/inventory/restock", (ctx) => {
  const { business, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "inventory");
  const p = ctx.db.products.find((x) => x.id === ctx.body.productId && x.businessId === business.id);
  if (!p) throw httpError(404, "Product not found.");
  const qty = Math.floor(num(ctx.body.qty));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  if (ctx.body.cost !== undefined && ctx.body.cost !== "" && num(ctx.body.cost, -1) >= 0) p.cost = round2(num(ctx.body.cost));
  p.stockQty += qty;
  ctx.db.movements.push({
    id: uid(), businessId: business.id, productId: p.id, userId: user.id, type: "RESTOCK", qty,
    supplierId: ctx.body.supplierId || null, note: (ctx.body.note || "").trim(), createdAt: new Date().toISOString(),
  });
  return ok(withCategory(ctx.db, p), `Added ${qty} ${p.unit} of ${p.name}.`);
});

route("POST", "/api/inventory/adjust", (ctx) => {
  const { business, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "inventory");
  const p = ctx.db.products.find((x) => x.id === ctx.body.productId && x.businessId === business.id);
  if (!p) throw httpError(404, "Product not found.");
  const newQty = Math.floor(num(ctx.body.newQty, -1));
  if (newQty < 0) throw httpError(400, "Counted quantity must be 0 or more.");
  const diff = newQty - p.stockQty;
  if (diff === 0) return ok(withCategory(ctx.db, p), "No change: stock already matches.");
  p.stockQty = newQty;
  ctx.db.movements.push({
    id: uid(), businessId: business.id, productId: p.id, userId: user.id, type: "ADJUSTMENT", qty: diff,
    supplierId: null, note: (ctx.body.note || "").trim() || "Stock count", createdAt: new Date().toISOString(),
  });
  return ok(withCategory(ctx.db, p), "Stock updated.");
});

route("GET", "/api/inventory/movements", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "inventory");
  const list = ctx.db.movements
    .filter((m) => m.businessId === business.id)
    .filter((m) => !ctx.query.productId || m.productId === ctx.query.productId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 200)
    .map((m) => ({
      ...m,
      productName: ctx.db.products.find((p) => p.id === m.productId)?.name || "Deleted product",
      userName: ctx.db.users.find((u) => u.id === m.userId)?.fullName || "Unknown",
      supplierName: ctx.db.suppliers.find((s) => s.id === m.supplierId)?.name || null,
    }));
  return ok(list);
});

// suppliers
route("GET", "/api/suppliers", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "suppliers");
  return ok(
    ctx.db.suppliers.filter((s) => s.businessId === business.id).sort((a, b) => a.name.localeCompare(b.name)),
  );
});

function readSupplier(body, existing = {}) {
  const s = { ...existing };
  ["name", "phone", "email", "notes"].forEach((k) => {
    if (body[k] !== undefined) s[k] = String(body[k]).trim();
  });
  if (!s.name) throw httpError(400, "Supplier name is required.");
  return s;
}

route("POST", "/api/suppliers", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "suppliers");
  const s = readSupplier(ctx.body, { id: uid(), businessId: business.id, phone: "", email: "", notes: "", createdAt: new Date().toISOString() });
  ctx.db.suppliers.push(s);
  return ok(s, "Supplier added.");
});

route("PATCH", "/api/suppliers/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const idx = ctx.db.suppliers.findIndex((s) => s.id === ctx.params.id && s.businessId === business.id);
  if (idx === -1) throw httpError(404, "Supplier not found.");
  ctx.db.suppliers[idx] = readSupplier(ctx.body, ctx.db.suppliers[idx]);
  return ok(ctx.db.suppliers[idx], "Supplier updated.");
});

route("DELETE", "/api/suppliers/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const idx = ctx.db.suppliers.findIndex((s) => s.id === ctx.params.id && s.businessId === business.id);
  if (idx === -1) throw httpError(404, "Supplier not found.");
  ctx.db.movements.forEach((m) => {
    if (m.supplierId === ctx.params.id) m.supplierId = null;
  });
  ctx.db.suppliers.splice(idx, 1);
  return ok(null, "Supplier deleted.");
});

// sales
route("GET", "/api/sales", (ctx) => {
  const { business, user, role } = requireBusiness(ctx);
  const { from, to, status, cashierId } = ctx.query;
  const fromT = from ? startOfDay(from).getTime() : 0;
  const toT = to ? startOfDay(to).getTime() + 86400000 : Infinity;
  const list = ctx.db.sales
    .filter((s) => s.businessId === business.id)
    .filter((s) => role !== "CASHIER" || s.cashierId === user.id)
    .filter((s) => !cashierId || s.cashierId === cashierId)
    .filter((s) => !status || s.status === status)
    .filter((s) => {
      const t = new Date(s.createdAt).getTime();
      return t >= fromT && t < toT;
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 500)
    .map((s) => saleSummary(ctx.db, s));
  return ok(list);
});

route("GET", "/api/sales/:id", (ctx) => {
  const { business, user, role } = requireBusiness(ctx);
  const s = ctx.db.sales.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!s || (role === "CASHIER" && s.cashierId !== user.id)) throw httpError(404, "Sale not found.");
  return ok(saleDetail(ctx.db, s));
});

// Validates payments against a total. Returns { pays, paid, change }.
function settle(total, payments) {
  const pays = (payments || [])
    .map((p) => ({ method: p.method, amount: round2(num(p.amount)), reference: (p.reference || "").trim() }))
    .filter((p) => p.amount > 0);
  if (pays.length === 0) throw httpError(400, "Add a payment.");
  if (pays.some((p) => !["CASH", "MPESA", "CARD"].includes(p.method))) throw httpError(400, "Unknown payment method.");
  const paid = round2(pays.reduce((a, p) => a + p.amount, 0));
  if (paid < total) throw httpError(400, "Payments don't cover the total.");
  const change = round2(paid - total);
  const cashPaid = pays.filter((p) => p.method === "CASH").reduce((a, p) => a + p.amount, 0);
  if (change > 0 && change > cashPaid) throw httpError(400, "Only cash payments can be more than the total.");
  return { pays, paid, change };
}

// lines: [{ productId, name, unitPrice, unitCost, qty }]
function createSale(ctx, { business, user, lines, discount, payments, customerName, tabId = null, orderId = null, bookingId = null }) {
  const subtotal = round2(lines.reduce((a, l) => a + l.unitPrice * l.qty, 0));
  const disc = round2(num(discount));
  if (disc < 0 || disc > subtotal) throw httpError(400, "Discount can't be more than the subtotal.");
  const tax = round2(((subtotal - disc) * (business.taxRate || 0)) / 100);
  const total = round2(subtotal - disc + tax);
  const { pays, paid, change } = settle(total, payments);

  business.receiptCounter += 1;
  const sale = {
    id: uid(),
    businessId: business.id,
    receiptNo: business.receiptCounter,
    cashierId: user.id,
    subtotal,
    discount: disc,
    tax,
    total,
    amountPaid: paid,
    change,
    status: "COMPLETED",
    customerName: String(customerName || "").trim(),
    tabId,
    orderId,
    bookingId,
    items: lines.map((l) => ({ id: uid(), ...l, lineTotal: round2(l.unitPrice * l.qty) })),
    payments: pays.map((p) => ({ id: uid(), ...p })),
    createdAt: new Date().toISOString(),
    refundedAt: null,
  };
  ctx.db.sales.push(sale);
  return sale;
}

function takeStock(ctx, { business, user, product, qty, note }) {
  if (!product.trackStock) return;
  if (qty > product.stockQty) {
    throw httpError(400, product.stockQty <= 0 ? `${product.name} is out of stock.` : `Only ${product.stockQty} ${product.unit} of ${product.name} left in stock.`);
  }
  product.stockQty -= qty;
  ctx.db.movements.push({
    id: uid(), businessId: business.id, productId: product.id, userId: user.id, type: "SALE",
    qty: -qty, supplierId: null, note, createdAt: new Date().toISOString(),
  });
}

function returnStock(ctx, { business, user, product, qty, note }) {
  if (!product || !product.trackStock) return;
  product.stockQty += qty;
  ctx.db.movements.push({
    id: uid(), businessId: business.id, productId: product.id, userId: user.id, type: "REFUND",
    qty, supplierId: null, note, createdAt: new Date().toISOString(),
  });
}

route("POST", "/api/sales", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  const { items = [], payments = [], discount = 0, customerName = "" } = ctx.body;
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, "The cart is empty.");
  const rules = activeRules(ctx.db, business);

  const lines = items.map((i) => {
    const p = ctx.db.products.find((x) => x.id === i.productId && x.businessId === business.id && x.active);
    if (!p) throw httpError(400, "A product in the cart no longer exists.");
    const qty = Math.floor(num(i.qty));
    if (qty <= 0) throw httpError(400, `Quantity for ${p.name} must be at least 1.`);
    if (p.trackStock && qty > p.stockQty) {
      throw httpError(400, `Only ${p.stockQty} ${p.unit} of ${p.name} left in stock.`);
    }
    return { product: p, qty };
  });

  const sale = createSale(ctx, {
    business, user, discount, payments, customerName,
    lines: lines.map((l) => ({
      productId: l.product.id,
      name: l.product.name,
      unitPrice: priceFor(l.product, rules).price,
      unitCost: l.product.cost,
      qty: l.qty,
    })),
  });
  lines.forEach((l) => takeStock(ctx, { business, user, product: l.product, qty: l.qty, note: `Receipt #${sale.receiptNo}` }));
  return ok(saleDetail(ctx.db, sale), "Sale completed.");
});

route("POST", "/api/sales/:id/refund", (ctx) => {
  const { business, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const s = ctx.db.sales.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!s) throw httpError(404, "Sale not found.");
  if (s.status === "REFUNDED") throw httpError(400, "This sale was already refunded.");
  const now = new Date().toISOString();
  s.status = "REFUNDED";
  s.refundedAt = now;
  s.items.forEach((i) => {
    const p = ctx.db.products.find((x) => x.id === i.productId);
    if (p && p.trackStock) {
      p.stockQty += i.qty;
      ctx.db.movements.push({
        id: uid(), businessId: business.id, productId: p.id, userId: user.id, type: "REFUND",
        qty: i.qty, supplierId: null, note: `Refund of receipt #${s.receiptNo}`, createdAt: now,
      });
    }
  });
  return ok(saleDetail(ctx.db, s), `Receipt #${s.receiptNo} refunded and stock returned.`);
});

// staff
function staffRow(db, m) {
  const u = db.users.find((x) => x.id === m.userId);
  return { id: m.id, userId: u.id, fullName: u.fullName, email: u.email, phone: u.phone, role: m.role, active: m.active, createdAt: m.createdAt };
}

route("GET", "/api/staff", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "staff");
  const order = { OWNER: 0, MANAGER: 1, CASHIER: 2 };
  return ok(
    ctx.db.memberships
      .filter((m) => m.businessId === business.id)
      .map((m) => staffRow(ctx.db, m))
      .sort((a, b) => order[a.role] - order[b.role] || a.fullName.localeCompare(b.fullName)),
  );
});

function assertCanAssign(actorRole, targetRole) {
  if (!["MANAGER", "CASHIER"].includes(targetRole)) throw httpError(400, "Role must be Manager or Cashier.");
  if (actorRole === "MANAGER" && targetRole !== "CASHIER") throw httpError(403, "Managers can only add cashiers.");
}

route("POST", "/api/staff", (ctx) => {
  const { business, role } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "staff");
  const fullName = (ctx.body.fullName || "").trim();
  const email = (ctx.body.email || "").trim().toLowerCase();
  const phone = (ctx.body.phone || "").trim();
  const newRole = ctx.body.role || "CASHIER";
  assertCanAssign(role, newRole);
  if (!email) throw httpError(400, "Email is required.");
  let user = ctx.db.users.find((u) => u.email === email);
  if (user) {
    if (ctx.db.memberships.some((m) => m.userId === user.id && m.businessId === business.id)) {
      throw httpError(409, "That person is already on your staff.");
    }
  } else {
    if (!fullName) throw httpError(400, "Full name is required.");
    if (!ctx.body.password || ctx.body.password.length < 6) throw httpError(400, "Set a password of at least 6 characters.");
    user = { id: uid(), fullName, email, phone, password: ctx.body.password, createdAt: new Date().toISOString() };
    ctx.db.users.push(user);
  }
  const m = { id: uid(), userId: user.id, businessId: business.id, role: newRole, active: true, createdAt: new Date().toISOString() };
  ctx.db.memberships.push(m);
  return ok(staffRow(ctx.db, m), `${user.fullName} added as ${newRole.toLowerCase()}.`);
});

route("PATCH", "/api/staff/:id", (ctx) => {
  const { business, role, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const m = ctx.db.memberships.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!m) throw httpError(404, "Staff member not found.");
  if (m.role === "OWNER") throw httpError(403, "The owner's account can't be changed here.");
  if (m.userId === user.id) throw httpError(403, "You can't change your own access.");
  if (role === "MANAGER" && m.role !== "CASHIER") throw httpError(403, "Managers can only manage cashiers.");
  if (ctx.body.role !== undefined) {
    assertCanAssign(role, ctx.body.role);
    m.role = ctx.body.role;
  }
  if (ctx.body.active !== undefined) m.active = Boolean(ctx.body.active);
  return ok(staffRow(ctx.db, m), "Staff member updated.");
});

route("DELETE", "/api/staff/:id", (ctx) => {
  const { business, role, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  const idx = ctx.db.memberships.findIndex((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (idx === -1) throw httpError(404, "Staff member not found.");
  const m = ctx.db.memberships[idx];
  if (m.role === "OWNER") throw httpError(403, "The owner can't be removed.");
  if (m.userId === user.id) throw httpError(403, "You can't remove yourself.");
  if (role === "MANAGER" && m.role !== "CASHIER") throw httpError(403, "Managers can only manage cashiers.");
  ctx.db.memberships.splice(idx, 1);
  return ok(null, "Staff member removed.");
});

// reports
route("GET", "/api/reports/summary", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "reports");
  const from = ctx.query.from ? startOfDay(ctx.query.from) : startOfDay(Date.now() - 6 * 86400000);
  const to = ctx.query.to ? startOfDay(ctx.query.to) : startOfDay(new Date());
  const toEnd = to.getTime() + 86400000;
  const inRange = ctx.db.sales.filter((s) => {
    const t = new Date(s.createdAt).getTime();
    return s.businessId === business.id && t >= from.getTime() && t < toEnd;
  });
  const done = inRange.filter((s) => s.status === "COMPLETED");
  const refunded = inRange.filter((s) => s.status === "REFUNDED");

  const revenue = round2(done.reduce((a, s) => a + s.total, 0));
  const cost = round2(done.reduce((a, s) => a + s.items.reduce((b, i) => b + (i.unitCost || 0) * i.qty, 0), 0));
  const netSales = round2(done.reduce((a, s) => a + s.subtotal - s.discount, 0));

  const byMethod = { CASH: 0, MPESA: 0, CARD: 0 };
  done.forEach((s) => {
    // attribute change back out of cash so methods sum to revenue
    let change = s.change || 0;
    s.payments.forEach((p) => {
      let amt = p.amount;
      if (p.method === "CASH" && change > 0) {
        const take = Math.min(change, amt);
        amt -= take;
        change -= take;
      }
      byMethod[p.method] = round2(byMethod[p.method] + amt);
    });
  });

  const days = [];
  for (let d = new Date(from); d.getTime() < toEnd; d.setDate(d.getDate() + 1)) {
    days.push({ date: dayKey(d), revenue: 0, sales: 0 });
  }
  done.forEach((s) => {
    const row = days.find((x) => x.date === dayKey(s.createdAt));
    if (row) {
      row.revenue = round2(row.revenue + s.total);
      row.sales += 1;
    }
  });

  const prod = {};
  done.forEach((s) =>
    s.items.forEach((i) => {
      const key = i.productId || `name:${i.name}`;
      prod[key] = prod[key] || { productId: key, name: i.name, qty: 0, revenue: 0 };
      prod[key].qty += i.qty;
      prod[key].revenue = round2(prod[key].revenue + i.lineTotal);
    }),
  );

  const cash = {};
  done.forEach((s) => {
    const u = ctx.db.users.find((x) => x.id === s.cashierId);
    cash[s.cashierId] = cash[s.cashierId] || { cashierId: s.cashierId, name: u?.fullName || "Unknown", sales: 0, revenue: 0 };
    cash[s.cashierId].sales += 1;
    cash[s.cashierId].revenue = round2(cash[s.cashierId].revenue + s.total);
  });

  return ok({
    from: dayKey(from),
    to: dayKey(to),
    totals: {
      revenue,
      sales: done.length,
      items: done.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
      avgSale: done.length ? round2(revenue / done.length) : 0,
      grossProfit: round2(netSales - cost),
      discounts: round2(done.reduce((a, s) => a + s.discount, 0)),
      tax: round2(done.reduce((a, s) => a + s.tax, 0)),
      refunds: refunded.length,
      refundedAmount: round2(refunded.reduce((a, s) => a + s.total, 0)),
    },
    byMethod: Object.entries(byMethod).map(([method, amount]) => ({ method, amount })),
    byDay: days,
    topProducts: Object.values(prod).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    byCashier: Object.values(cash).sort((a, b) => b.revenue - a.revenue),
  });
});

// ---------- happy hour ----------
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function readRule(db, businessId, body, existing = {}) {
  const r = { ...existing };
  if (body.name !== undefined) r.name = String(body.name).trim();
  if (body.percentOff !== undefined) r.percentOff = round2(num(body.percentOff, -1));
  if (body.days !== undefined) r.days = [...new Set((Array.isArray(body.days) ? body.days : []).map(Number))].filter((d) => d >= 0 && d <= 6).sort();
  if (body.startTime !== undefined) r.startTime = String(body.startTime);
  if (body.endTime !== undefined) r.endTime = String(body.endTime);
  if (body.categoryIds !== undefined) {
    r.categoryIds = (Array.isArray(body.categoryIds) ? body.categoryIds : []).filter((id) =>
      db.categories.some((c) => c.id === id && c.businessId === businessId),
    );
  }
  if (body.active !== undefined) r.active = Boolean(body.active);
  if (!r.name) throw httpError(400, "Give the happy hour a name.");
  if (!(r.percentOff > 0 && r.percentOff < 100)) throw httpError(400, "Discount must be between 1% and 99%.");
  if (!r.days?.length) throw httpError(400, "Pick at least one day.");
  if (!TIME_RE.test(r.startTime) || !TIME_RE.test(r.endTime)) throw httpError(400, "Times must look like 17:00.");
  return r;
}

const ruleRow = (db, r) => ({
  ...r,
  activeNow: isRuleActive(r),
  categoryNames: r.categoryIds.map((id) => db.categories.find((c) => c.id === id)?.name).filter(Boolean),
});

route("GET", "/api/happy-hours", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "happyHour");
  return ok(
    ctx.db.happyHours
      .filter((r) => r.businessId === business.id)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((r) => ruleRow(ctx.db, r)),
  );
});

route("POST", "/api/happy-hours", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "happyHour");
  const r = readRule(ctx.db, business.id, ctx.body, {
    id: uid(), businessId: business.id, categoryIds: [], active: true, createdAt: new Date().toISOString(),
  });
  ctx.db.happyHours.push(r);
  return ok(ruleRow(ctx.db, r), "Happy hour saved.");
});

route("PATCH", "/api/happy-hours/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "happyHour");
  const idx = ctx.db.happyHours.findIndex((r) => r.id === ctx.params.id && r.businessId === business.id);
  if (idx === -1) throw httpError(404, "Happy hour not found.");
  ctx.db.happyHours[idx] = readRule(ctx.db, business.id, ctx.body, ctx.db.happyHours[idx]);
  return ok(ruleRow(ctx.db, ctx.db.happyHours[idx]), "Happy hour updated.");
});

route("DELETE", "/api/happy-hours/:id", (ctx) => {
  const { business } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "happyHour");
  const idx = ctx.db.happyHours.findIndex((r) => r.id === ctx.params.id && r.businessId === business.id);
  if (idx === -1) throw httpError(404, "Happy hour not found.");
  ctx.db.happyHours.splice(idx, 1);
  return ok(null, "Happy hour deleted.");
});

// ---------- tabs ----------
const CASHIER_EDIT_MINUTES = 10;

const tabTotal = (t) => round2(t.items.reduce((a, i) => a + i.unitPrice * i.qty, 0));
const userName = (db, id) => db.users.find((u) => u.id === id)?.fullName || "Unknown";

function tabSummary(db, t) {
  const sale = t.saleId ? db.sales.find((s) => s.id === t.saleId) : null;
  return {
    id: t.id,
    name: t.name,
    note: t.note,
    status: t.status,
    openedAt: t.openedAt,
    closedAt: t.closedAt,
    openedByName: userName(db, t.openedById),
    closedByName: t.closedById ? userName(db, t.closedById) : null,
    itemCount: t.items.reduce((a, i) => a + i.qty, 0),
    total: tabTotal(t),
    saleId: t.saleId,
    receiptNo: sale ? sale.receiptNo : null,
  };
}

function tabDetail(db, t) {
  return {
    ...tabSummary(db, t),
    items: t.items.map((i) => ({ ...i, lineTotal: round2(i.unitPrice * i.qty), addedByName: userName(db, i.addedById) })),
  };
}

function findTab(ctx, business, { open } = {}) {
  const t = ctx.db.tabs.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!t) throw httpError(404, "Tab not found.");
  if (open && t.status !== "OPEN") throw httpError(400, "This tab is already closed.");
  return t;
}

route("GET", "/api/tabs", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tabs");
  const status = ["OPEN", "CLOSED", "VOID"].includes(ctx.query.status) ? ctx.query.status : "OPEN";
  return ok(
    ctx.db.tabs
      .filter((t) => t.businessId === business.id && t.status === status)
      .sort((a, b) => (status === "OPEN" ? new Date(a.openedAt) - new Date(b.openedAt) : new Date(b.closedAt) - new Date(a.closedAt)))
      .slice(0, 200)
      .map((t) => tabSummary(ctx.db, t)),
  );
});

route("POST", "/api/tabs", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tabs");
  const name = String(ctx.body.name || "").trim();
  if (!name) throw httpError(400, "Give the tab a name, like a table number or the customer's name.");
  if (ctx.db.tabs.some((t) => t.businessId === business.id && t.status === "OPEN" && t.name.toLowerCase() === name.toLowerCase())) {
    throw httpError(409, `A tab called "${name}" is already open.`);
  }
  const t = {
    id: uid(), businessId: business.id, name, note: String(ctx.body.note || "").trim(), status: "OPEN",
    openedById: user.id, closedById: null, saleId: null, items: [], openedAt: new Date().toISOString(), closedAt: null,
  };
  ctx.db.tabs.push(t);
  return ok(tabDetail(ctx.db, t), `Tab "${name}" opened.`);
});

route("GET", "/api/tabs/:id", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tabs");
  return ok(tabDetail(ctx.db, findTab(ctx, business)));
});

route("POST", "/api/tabs/:id/items", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tabs");
  const t = findTab(ctx, business, { open: true });
  const p = ctx.db.products.find((x) => x.id === ctx.body.productId && x.businessId === business.id && x.active);
  if (!p) throw httpError(400, "That product doesn't exist.");
  const qty = Math.floor(num(ctx.body.qty, 1));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  const { price, happyHour } = priceFor(p, activeRules(ctx.db, business));
  takeStock(ctx, { business, user, product: p, qty, note: `Tab: ${t.name}` });
  const now = new Date().toISOString();
  const same = t.items.find((i) => i.productId === p.id && i.unitPrice === price && i.addedById === user.id);
  if (same) {
    same.qty += qty;
    same.lastAddedAt = now;
  } else {
    t.items.push({
      id: uid(), productId: p.id, name: p.name, unitPrice: price, qty,
      priceNote: happyHour ? `${happyHour.name} −${happyHour.percentOff}%` : "",
      addedById: user.id, createdAt: now, lastAddedAt: now,
    });
  }
  return ok(tabDetail(ctx.db, t), `${p.name} added to ${t.name}.`);
});

route("PATCH", "/api/tabs/:id/items/:itemId", (ctx) => {
  const { business, user, role } = requireBusiness(ctx);
  requireModule(business, "tabs");
  const t = findTab(ctx, business, { open: true });
  const item = t.items.find((i) => i.id === ctx.params.itemId);
  if (!item) throw httpError(404, "That item isn't on this tab.");
  const qty = Math.floor(num(ctx.body.qty, -1));
  if (qty < 0) throw httpError(400, "Quantity can't be negative.");
  const p = ctx.db.products.find((x) => x.id === item.productId);
  const diff = qty - item.qty;
  if (diff > 0) {
    if (!p || !p.active) throw httpError(400, "That product is no longer sold.");
    takeStock(ctx, { business, user, product: p, qty: diff, note: `Tab: ${t.name}` });
  } else if (diff < 0) {
    if (role === "CASHIER") {
      const fresh = Date.now() - new Date(item.lastAddedAt).getTime() <= CASHIER_EDIT_MINUTES * 60000;
      if (item.addedById !== user.id || !fresh) {
        throw httpError(403, `Only a manager can remove items added more than ${CASHIER_EDIT_MINUTES} minutes ago or by someone else.`);
      }
    }
    returnStock(ctx, { business, user, product: p, qty: -diff, note: `Removed from tab: ${t.name}` });
  }
  if (qty === 0) t.items = t.items.filter((i) => i.id !== item.id);
  else item.qty = qty;
  return ok(tabDetail(ctx.db, t), qty === 0 ? `${item.name} removed.` : "Tab updated.");
});

route("POST", "/api/tabs/:id/close", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tabs");
  const t = findTab(ctx, business, { open: true });
  if (t.items.length === 0) throw httpError(400, "This tab is empty. Void it instead.");
  const merged = {};
  t.items.forEach((i) => {
    const key = `${i.productId}|${i.unitPrice}`;
    const p = ctx.db.products.find((x) => x.id === i.productId);
    merged[key] = merged[key] || { productId: i.productId, name: i.name, unitPrice: i.unitPrice, unitCost: p?.cost || 0, qty: 0 };
    merged[key].qty += i.qty;
  });
  const sale = createSale(ctx, {
    business, user, lines: Object.values(merged), discount: ctx.body.discount, payments: ctx.body.payments,
    customerName: t.name, tabId: t.id,
  });
  t.status = "CLOSED";
  t.closedAt = sale.createdAt;
  t.closedById = user.id;
  t.saleId = sale.id;
  return ok({ tab: tabSummary(ctx.db, t), sale: saleDetail(ctx.db, sale) }, `Tab "${t.name}" closed.`);
});

route("POST", "/api/tabs/:id/void", (ctx) => {
  const { business, user } = requireBusiness(ctx, ["OWNER", "MANAGER"]);
  requireModule(business, "tabs");
  const t = findTab(ctx, business, { open: true });
  t.items.forEach((i) => {
    const p = ctx.db.products.find((x) => x.id === i.productId);
    returnStock(ctx, { business, user, product: p, qty: i.qty, note: `Voided tab: ${t.name}` });
  });
  t.status = "VOID";
  t.closedAt = new Date().toISOString();
  t.closedById = user.id;
  t.note = [t.note, String(ctx.body.reason || "").trim()].filter(Boolean).join(" · ");
  return ok(tabSummary(ctx.db, t), `Tab "${t.name}" voided and stock returned.`);
});


// ---------- tables & orders (restaurant) ----------
const MGMT = ["OWNER", "MANAGER"];
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
const itemValue = (i) => round2(i.unitPrice * i.qty);

function orderSummary(db, o) {
  const count = (status) => o.items.filter((i) => i.status === status).reduce((a, i) => a + i.qty, 0);
  const total = round2(o.items.reduce((a, i) => a + itemValue(i), 0));
  const paid = round2(o.items.reduce((a, i) => a + i.unitPrice * i.paidQty, 0));
  return {
    id: o.id,
    number: o.number,
    tableId: o.tableId,
    label: o.label,
    guests: o.guests,
    note: o.note,
    status: o.status,
    openedAt: o.openedAt,
    closedAt: o.closedAt,
    waiterName: userName(db, o.openedById),
    closedByName: o.closedById ? userName(db, o.closedById) : null,
    itemCount: o.items.reduce((a, i) => a + i.qty, 0),
    total,
    paid,
    due: round2(total - paid),
    pendingCount: count("PENDING"),
    cookingCount: count("COOKING"),
    readyCount: count("READY"),
  };
}

function orderDetail(db, o) {
  return {
    ...orderSummary(db, o),
    items: o.items.map((i) => ({ ...i, lineTotal: itemValue(i), addedByName: userName(db, i.addedById) })),
    receipts: db.sales
      .filter((s) => s.orderId === o.id)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .map((s) => ({ id: s.id, receiptNo: s.receiptNo, total: s.total, status: s.status, createdAt: s.createdAt })),
  };
}

function findOrder(ctx, business, id = ctx.params.id) {
  const o = ctx.db.orders.find((x) => x.id === id && x.businessId === business.id);
  if (!o) throw httpError(404, "Order not found.");
  if (o.status !== "OPEN") throw httpError(400, "This order is already closed.");
  return o;
}

// An order closes by itself once every item on it is paid.
function closeIfSettled(o, user) {
  if (o.items.length > 0 && o.items.every((i) => i.paidQty >= i.qty)) {
    o.status = "CLOSED";
    o.closedAt = new Date().toISOString();
    o.closedById = user.id;
  }
}

function tableBody(body, existing = {}) {
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) throw httpError(400, "Give the table a name, like T1 or Table 1.");
  const seats = body.seats !== undefined ? Math.floor(num(body.seats, 0)) : existing.seats ?? 4;
  if (seats < 1 || seats > 50) throw httpError(400, "Seats must be between 1 and 50.");
  const area = body.area !== undefined ? String(body.area).trim() : existing.area || "";
  return { name, seats, area };
}

function assertTableName(db, business, name, exceptId) {
  if (db.diningTables.some((t) => t.businessId === business.id && t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())) {
    throw httpError(409, `There is already a table called "${name}".`);
  }
}

const openOrderOn = (db, tableId) => db.orders.find((o) => o.tableId === tableId && o.status === "OPEN");

route("GET", "/api/tables", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tables");
  return ok(
    ctx.db.diningTables
      .filter((t) => t.businessId === business.id)
      .sort(byName)
      .map((t) => {
        const o = openOrderOn(ctx.db, t.id);
        return { ...t, order: o ? orderSummary(ctx.db, o) : null };
      }),
  );
});

route("POST", "/api/tables", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "tables");
  const data = tableBody(ctx.body);
  assertTableName(ctx.db, business, data.name);
  const t = { id: uid(), businessId: business.id, ...data, createdAt: new Date().toISOString() };
  ctx.db.diningTables.push(t);
  return ok({ ...t, order: null }, `${t.name} added.`);
});

route("PATCH", "/api/tables/:id", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "tables");
  const t = ctx.db.diningTables.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!t) throw httpError(404, "Table not found.");
  const data = tableBody(ctx.body, t);
  assertTableName(ctx.db, business, data.name, t.id);
  Object.assign(t, data);
  const o = openOrderOn(ctx.db, t.id);
  if (o) o.label = t.name;
  return ok({ ...t, order: o ? orderSummary(ctx.db, o) : null }, "Table saved.");
});

route("DELETE", "/api/tables/:id", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "tables");
  const t = ctx.db.diningTables.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!t) throw httpError(404, "Table not found.");
  if (openOrderOn(ctx.db, t.id)) throw httpError(400, `${t.name} has an open order. Close or move it first.`);
  ctx.db.diningTables = ctx.db.diningTables.filter((x) => x.id !== t.id);
  ctx.db.orders.forEach((o) => {
    if (o.tableId === t.id) o.tableId = null;
  });
  return ok(null, `${t.name} removed.`);
});

route("GET", "/api/orders", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tables");
  const status = ["OPEN", "CLOSED", "VOID"].includes(ctx.query.status) ? ctx.query.status : "OPEN";
  return ok(
    ctx.db.orders
      .filter((o) => o.businessId === business.id && o.status === status)
      .sort((a, b) => (status === "OPEN" ? new Date(a.openedAt) - new Date(b.openedAt) : new Date(b.closedAt) - new Date(a.closedAt)))
      .slice(0, 200)
      .map((o) => orderSummary(ctx.db, o)),
  );
});

route("POST", "/api/orders", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tables");
  const guests = Math.floor(num(ctx.body.guests, 1));
  if (guests < 1 || guests > 100) throw httpError(400, "Guests must be between 1 and 100.");
  let table = null;
  if (ctx.body.tableId) {
    table = ctx.db.diningTables.find((t) => t.id === ctx.body.tableId && t.businessId === business.id);
    if (!table) throw httpError(400, "That table doesn't exist.");
    if (openOrderOn(ctx.db, table.id)) throw httpError(409, `${table.name} already has an open order.`);
  }
  business.orderCounter = (business.orderCounter || 0) + 1;
  const number = business.orderCounter;
  const o = {
    id: uid(), businessId: business.id, number, tableId: table ? table.id : null,
    label: table ? table.name : String(ctx.body.label || "").trim() || `Takeaway #${number}`,
    guests, note: String(ctx.body.note || "").trim(), status: "OPEN",
    openedById: user.id, closedById: null, openedAt: new Date().toISOString(), closedAt: null, items: [],
  };
  ctx.db.orders.push(o);
  return ok(orderDetail(ctx.db, o), `Order #${number} opened for ${o.label}.`);
});

route("GET", "/api/orders/:id", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = ctx.db.orders.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!o) throw httpError(404, "Order not found.");
  return ok(orderDetail(ctx.db, o));
});

route("PATCH", "/api/orders/:id", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  const b = ctx.body;
  if (b.guests !== undefined) {
    const guests = Math.floor(num(b.guests, 0));
    if (guests < 1 || guests > 100) throw httpError(400, "Guests must be between 1 and 100.");
    o.guests = guests;
  }
  if (b.note !== undefined) o.note = String(b.note).trim();
  let message = "Order updated.";
  if (b.tableId && b.tableId !== o.tableId) {
    const table = ctx.db.diningTables.find((t) => t.id === b.tableId && t.businessId === business.id);
    if (!table) throw httpError(400, "That table doesn't exist.");
    if (openOrderOn(ctx.db, table.id)) throw httpError(409, `${table.name} already has an open order.`);
    message = `Moved from ${o.label} to ${table.name}.`;
    o.tableId = table.id;
    o.label = table.name;
  }
  return ok(orderDetail(ctx.db, o), message);
});

// Items wait as PENDING until "send"; stock leaves when they are sent.
route("POST", "/api/orders/:id/items", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  const p = ctx.db.products.find((x) => x.id === ctx.body.productId && x.businessId === business.id && x.active);
  if (!p) throw httpError(400, "That product doesn't exist.");
  const qty = Math.floor(num(ctx.body.qty, 1));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  const note = String(ctx.body.note || "").trim();
  const { price, happyHour } = priceFor(p, activeRules(ctx.db, business));
  const same = o.items.find(
    (i) => i.status === "PENDING" && i.productId === p.id && i.unitPrice === price && i.note === note && i.addedById === user.id,
  );
  if (same) same.qty += qty;
  else {
    o.items.push({
      id: uid(), productId: p.id, name: p.name, unitPrice: price, qty, paidQty: 0, note,
      priceNote: happyHour ? `${happyHour.name} −${happyHour.percentOff}%` : "",
      status: "PENDING", round: null, addedById: user.id, createdAt: new Date().toISOString(),
      sentAt: null, readyAt: null, servedAt: null,
    });
  }
  return ok(orderDetail(ctx.db, o), `${p.name} added.`);
});

route("PATCH", "/api/orders/:id/items/:itemId", (ctx) => {
  const { business, user, role } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  const item = o.items.find((i) => i.id === ctx.params.itemId);
  if (!item) throw httpError(404, "That item isn't on this order.");
  const b = ctx.body;
  const qty = b.qty === undefined ? item.qty : Math.floor(num(b.qty, -1));
  if (qty < 0) throw httpError(400, "Quantity can't be negative.");

  if (item.status === "PENDING") {
    if (b.note !== undefined) item.note = String(b.note).trim();
    if (qty === 0) o.items = o.items.filter((i) => i.id !== item.id);
    else item.qty = qty;
    return ok(orderDetail(ctx.db, o), qty === 0 ? `${item.name} removed.` : "Order updated.");
  }

  if (b.note !== undefined && String(b.note).trim() !== item.note) throw httpError(400, "This item has gone to the kitchen, so its note can't change.");
  if (qty > item.qty) throw httpError(400, "This item has gone to the kitchen. Add it again so the kitchen sees the new one.");
  if (qty === item.qty) return ok(orderDetail(ctx.db, o), "Order updated.");
  if (!MGMT.includes(role)) throw httpError(403, "Only a manager can remove items that were already sent.");
  if (qty < item.paidQty) throw httpError(400, `${item.paidQty} of these are already paid.`);
  const p = ctx.db.products.find((x) => x.id === item.productId);
  returnStock(ctx, { business, user, product: p, qty: item.qty - qty, note: `Removed from order #${o.number}` });
  if (qty === 0) o.items = o.items.filter((i) => i.id !== item.id);
  else item.qty = qty;
  closeIfSettled(o, user);
  return ok(orderDetail(ctx.db, o), qty === 0 ? `${item.name} removed.` : "Order updated.");
});

route("POST", "/api/orders/:id/send", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  const pending = o.items.filter((i) => i.status === "PENDING");
  if (pending.length === 0) throw httpError(400, "Nothing new to send.");
  const kitchen = business.modules.includes("kitchen");
  const round = Math.max(0, ...o.items.map((i) => i.round || 0)) + 1;
  const now = new Date().toISOString();
  pending.forEach((i) => {
    const p = ctx.db.products.find((x) => x.id === i.productId && x.active);
    if (!p) throw httpError(400, `${i.name} is no longer sold. Remove it first.`);
    takeStock(ctx, { business, user, product: p, qty: i.qty, note: `Order #${o.number} (${o.label})` });
    i.status = kitchen ? "COOKING" : "SERVED";
    i.round = round;
    i.sentAt = now;
    if (!kitchen) i.servedAt = now;
  });
  const count = pending.reduce((a, i) => a + i.qty, 0);
  return ok(orderDetail(ctx.db, o), kitchen ? `${count} item(s) sent to the kitchen.` : `${count} item(s) confirmed.`);
});

// Kitchen and waiters move items along: COOKING -> READY -> SERVED (and back a step by mistake).
route("POST", "/api/orders/:id/status", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  const status = ctx.body.status;
  if (!["COOKING", "READY", "SERVED"].includes(status)) throw httpError(400, "Unknown status.");
  const ids = Array.isArray(ctx.body.itemIds) ? ctx.body.itemIds : [];
  const items = o.items.filter((i) => ids.includes(i.id));
  if (items.length === 0 || items.length !== ids.length) throw httpError(404, "Those items aren't on this order.");
  if (items.some((i) => i.status === "PENDING")) throw httpError(400, "Send these items to the kitchen first.");
  const now = new Date().toISOString();
  items.forEach((i) => {
    i.status = status;
    i.readyAt = status === "COOKING" ? null : i.readyAt || now;
    i.servedAt = status === "SERVED" ? now : null;
  });
  const label = { COOKING: "Back to cooking.", READY: "Marked ready.", SERVED: "Marked served." }[status];
  return ok(orderDetail(ctx.db, o), label);
});

// Pay the whole bill, or just some items (one guest paying their share).
route("POST", "/api/orders/:id/pay", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  let picks;
  if (Array.isArray(ctx.body.items)) {
    picks = ctx.body.items.map((r) => {
      const item = o.items.find((i) => i.id === r.id);
      if (!item) throw httpError(400, "An item you picked isn't on this order.");
      if (item.status === "PENDING") throw httpError(400, `${item.name} hasn't been sent yet, so it can't be paid.`);
      const qty = Math.floor(num(r.qty));
      if (qty < 1 || qty > item.qty - item.paidQty) throw httpError(400, `Only ${item.qty - item.paidQty} of ${item.name} left to pay.`);
      return { item, qty };
    });
    if (new Set(picks.map((p) => p.item.id)).size !== picks.length) throw httpError(400, "Pick each item once.");
  } else {
    const pending = o.items.filter((i) => i.status === "PENDING").length;
    if (pending) throw httpError(400, `Send or remove the ${pending} item(s) not sent yet before taking the full bill.`);
    picks = o.items.filter((i) => i.qty > i.paidQty).map((item) => ({ item, qty: item.qty - item.paidQty }));
  }
  if (picks.length === 0) throw httpError(400, "There is nothing left to pay on this order.");

  const merged = {};
  picks.forEach(({ item, qty }) => {
    const key = `${item.productId}|${item.unitPrice}`;
    const p = ctx.db.products.find((x) => x.id === item.productId);
    merged[key] = merged[key] || { productId: item.productId, name: item.name, unitPrice: item.unitPrice, unitCost: p?.cost || 0, qty: 0 };
    merged[key].qty += qty;
  });
  const sale = createSale(ctx, {
    business, user, lines: Object.values(merged), discount: ctx.body.discount, payments: ctx.body.payments,
    customerName: `${o.label} · order #${o.number}`, orderId: o.id,
  });
  picks.forEach(({ item, qty }) => {
    item.paidQty += qty;
  });
  closeIfSettled(o, user);
  const message = o.status === "CLOSED" ? `Order #${o.number} paid in full.` : `Receipt #${sale.receiptNo} paid. The rest of the bill is still open.`;
  return ok({ order: orderDetail(ctx.db, o), sale: saleDetail(ctx.db, sale) }, message);
});

route("POST", "/api/orders/:id/void", (ctx) => {
  const { business, user } = requireBusiness(ctx, MGMT);
  requireModule(business, "tables");
  const o = findOrder(ctx, business);
  if (o.items.some((i) => i.paidQty > 0)) {
    throw httpError(400, "Part of this bill is already paid, so it can't be voided. Remove the unpaid items instead.");
  }
  o.items.filter((i) => i.status !== "PENDING").forEach((i) => {
    const p = ctx.db.products.find((x) => x.id === i.productId);
    returnStock(ctx, { business, user, product: p, qty: i.qty, note: `Voided order #${o.number}` });
  });
  o.status = "VOID";
  o.closedAt = new Date().toISOString();
  o.closedById = user.id;
  o.note = [o.note, String(ctx.body.reason || "").trim()].filter(Boolean).join(" · ");
  return ok(orderSummary(ctx.db, o), `Order #${o.number} voided and stock returned.`);
});


// ---------- rooms & bookings (hotel) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACTIVE = ["RESERVED", "CHECKED_IN"];
const HOUSEKEEPING = ["CLEAN", "DIRTY", "OUT_OF_ORDER"];
const dayNum = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
const fromDayNum = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const todayKey = () => dayKey(new Date());
// a real calendar date: "2026-02-30" would otherwise roll over into March
const isDay = (d) => typeof d === "string" && DATE_RE.test(d) && fromDayNum(dayNum(d)) === d;
const nightsOf = (b) => dayNum(b.checkOut) - dayNum(b.checkIn);
const prettyDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function bookingSummary(db, b) {
  const charged = round2(b.charges.reduce((a, c) => a + c.unitPrice * c.qty, 0));
  const paid = round2(b.charges.reduce((a, c) => a + c.unitPrice * c.paidQty, 0));
  // before check-in nothing is posted yet: show what the stay will cost
  const total = b.status === "RESERVED" ? round2(nightsOf(b) * b.rate) : charged;
  const room = db.rooms.find((r) => r.id === b.roomId);
  return {
    id: b.id, number: b.number, roomId: b.roomId, roomName: b.roomName, roomType: room ? room.type : "",
    guestName: b.guestName, guestPhone: b.guestPhone, guestIdNo: b.guestIdNo, adults: b.adults,
    checkIn: b.checkIn, checkOut: b.checkOut, nights: nightsOf(b), rate: b.rate, status: b.status, note: b.note,
    createdAt: b.createdAt, checkedInAt: b.checkedInAt, checkedOutAt: b.checkedOutAt, cancelledAt: b.cancelledAt,
    total, paid, balance: round2(total - paid),
  };
}

function bookingDetail(db, b) {
  return {
    ...bookingSummary(db, b),
    createdByName: userName(db, b.createdById),
    charges: b.charges.map((c) => ({ ...c, lineTotal: round2(c.unitPrice * c.qty), addedByName: userName(db, c.addedById) })),
    receipts: db.sales
      .filter((x) => x.bookingId === b.id)
      .sort((a, c) => new Date(a.createdAt) - new Date(c.createdAt))
      .map((x) => ({ id: x.id, receiptNo: x.receiptNo, total: x.total, status: x.status, createdAt: x.createdAt })),
  };
}

function findBooking(ctx, business, statuses) {
  const b = ctx.db.bookings.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!b) throw httpError(404, "Booking not found.");
  if (statuses && !statuses.includes(b.status)) {
    const why = { RESERVED: "hasn't checked in yet", CHECKED_IN: "is already checked in", CHECKED_OUT: "has already checked out", CANCELLED: "was cancelled" };
    throw httpError(400, `This booking ${why[b.status]}.`);
  }
  return b;
}

function readDates(checkIn, checkOut) {
  if (!isDay(checkIn) || !isDay(checkOut)) throw httpError(400, "Pick arrival and departure dates.");
  const n = dayNum(checkOut) - dayNum(checkIn);
  if (n < 1) throw httpError(400, "Departure must be at least one night after arrival.");
  if (n > 365) throw httpError(400, "A booking can be at most 365 nights.");
  return n;
}

function assertRoomFree(db, room, checkIn, checkOut, exceptId) {
  const clash = db.bookings.find(
    (b) => b.roomId === room.id && b.id !== exceptId && ACTIVE.includes(b.status) && b.checkIn < checkOut && checkIn < b.checkOut,
  );
  if (clash) throw httpError(409, `Room ${room.name} is already booked from ${prettyDate(clash.checkIn)} to ${prettyDate(clash.checkOut)} (${clash.guestName}).`);
}

function roomChargeOf(b) {
  return b.charges.find((c) => c.kind === "ROOM");
}

function checkIn(ctx, business, user, b) {
  const room = ctx.db.rooms.find((r) => r.id === b.roomId);
  if (!room) throw httpError(400, "This booking's room was removed. Pick another room first.");
  if (b.checkIn > todayKey()) throw httpError(400, `This booking starts on ${prettyDate(b.checkIn)}.`);
  if (room.housekeeping === "OUT_OF_ORDER") throw httpError(400, `Room ${room.name} is out of order.`);
  if (room.housekeeping === "DIRTY") throw httpError(400, `Room ${room.name} still needs cleaning. Mark it clean first.`);
  if (ctx.db.bookings.some((x) => x.roomId === room.id && x.status === "CHECKED_IN")) throw httpError(409, `Someone is still checked in to Room ${room.name}.`);
  const now = new Date().toISOString();
  b.status = "CHECKED_IN";
  b.checkedInAt = now;
  b.charges.push({
    id: uid(), kind: "ROOM", productId: null, description: `Room ${room.name}`, unitPrice: b.rate, qty: nightsOf(b), paidQty: 0,
    addedById: user.id, createdAt: now,
  });
}

function roomRow(db, r) {
  const occ = db.bookings.find((b) => b.roomId === r.id && b.status === "CHECKED_IN");
  const arr = db.bookings
    .filter((b) => b.roomId === r.id && b.status === "RESERVED" && b.checkIn <= todayKey())
    .sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1))[0];
  const pick = (b) => (b ? { bookingId: b.id, number: b.number, guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut } : null);
  return { ...r, occupant: pick(occ), arriving: pick(arr) };
}

function readRoom(body, existing = {}) {
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) throw httpError(400, "Give the room a name or number, like 101.");
  const rate = body.rate !== undefined ? round2(num(body.rate, -1)) : existing.rate;
  if (!(rate > 0)) throw httpError(400, "Set a nightly rate above zero.");
  const capacity = body.capacity !== undefined ? Math.floor(num(body.capacity, 0)) : existing.capacity ?? 2;
  if (capacity < 1 || capacity > 20) throw httpError(400, "A room sleeps between 1 and 20 guests.");
  const type = body.type !== undefined ? String(body.type).trim() || "Standard" : existing.type || "Standard";
  const floor = body.floor !== undefined ? String(body.floor).trim() : existing.floor || "";
  return { name, rate, capacity, type, floor };
}

function assertRoomName(db, business, name, exceptId) {
  if (db.rooms.some((r) => r.businessId === business.id && r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase())) {
    throw httpError(409, `There is already a room called "${name}".`);
  }
}

route("GET", "/api/rooms", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "rooms");
  return ok(ctx.db.rooms.filter((r) => r.businessId === business.id).sort(byName).map((r) => roomRow(ctx.db, r)));
});

route("POST", "/api/rooms", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "rooms");
  const data = readRoom(ctx.body);
  assertRoomName(ctx.db, business, data.name);
  const r = { id: uid(), businessId: business.id, ...data, housekeeping: "CLEAN", createdAt: new Date().toISOString() };
  ctx.db.rooms.push(r);
  return ok(roomRow(ctx.db, r), `Room ${r.name} added.`);
});

route("PATCH", "/api/rooms/:id", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "rooms");
  const r = ctx.db.rooms.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!r) throw httpError(404, "Room not found.");
  const data = readRoom(ctx.body, r);
  assertRoomName(ctx.db, business, data.name, r.id);
  Object.assign(r, data);
  ctx.db.bookings.filter((b) => b.roomId === r.id && ACTIVE.includes(b.status)).forEach((b) => {
    b.roomName = r.name;
  });
  return ok(roomRow(ctx.db, r), "Room saved.");
});

route("PATCH", "/api/rooms/:id/housekeeping", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "rooms");
  const r = ctx.db.rooms.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!r) throw httpError(404, "Room not found.");
  const status = ctx.body.status;
  if (!HOUSEKEEPING.includes(status)) throw httpError(400, "Unknown room status.");
  if (status === "OUT_OF_ORDER" && ctx.db.bookings.some((b) => b.roomId === r.id && b.status === "CHECKED_IN")) {
    throw httpError(400, `A guest is staying in Room ${r.name}. Move them out first.`);
  }
  r.housekeeping = status;
  const label = { CLEAN: "is clean", DIRTY: "needs cleaning", OUT_OF_ORDER: "is out of order" }[status];
  return ok(roomRow(ctx.db, r), `Room ${r.name} ${label}.`);
});

route("DELETE", "/api/rooms/:id", (ctx) => {
  const { business } = requireBusiness(ctx, MGMT);
  requireModule(business, "rooms");
  const r = ctx.db.rooms.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!r) throw httpError(404, "Room not found.");
  if (ctx.db.bookings.some((b) => b.roomId === r.id && ACTIVE.includes(b.status))) {
    throw httpError(400, `Room ${r.name} has current or upcoming bookings. Move or cancel them first.`);
  }
  ctx.db.rooms = ctx.db.rooms.filter((x) => x.id !== r.id);
  ctx.db.bookings.forEach((b) => {
    if (b.roomId === r.id) b.roomId = null;
  });
  return ok(null, `Room ${r.name} removed.`);
});

route("GET", "/api/bookings", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const t = todayKey();
  const mine = ctx.db.bookings.filter((b) => b.businessId === business.id);
  const byIn = (a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : a.number - b.number);
  const byOut = (a, b) => (a.checkOut < b.checkOut ? -1 : 1);
  const views = {
    arrivals: () => mine.filter((b) => b.status === "RESERVED" && b.checkIn <= t).sort(byIn),
    inhouse: () => mine.filter((b) => b.status === "CHECKED_IN").sort(byOut),
    departures: () => mine.filter((b) => b.status === "CHECKED_IN" && b.checkOut <= t).sort(byOut),
    upcoming: () => mine.filter((b) => b.status === "RESERVED" && b.checkIn > t).sort(byIn),
    past: () =>
      mine
        .filter((b) => !ACTIVE.includes(b.status))
        .sort((a, b) => new Date(b.checkedOutAt || b.cancelledAt) - new Date(a.checkedOutAt || a.cancelledAt))
        .slice(0, 200),
  };
  const list = (views[ctx.query.view] || (() => mine.filter((b) => ACTIVE.includes(b.status)).sort(byIn)))();
  return ok(list.map((b) => bookingSummary(ctx.db, b)));
});

// Rooms down the side, days across: what's booked when.
route("GET", "/api/bookings/calendar", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const from = isDay(ctx.query.from) ? ctx.query.from : todayKey();
  const days = Math.min(Math.max(Math.floor(num(ctx.query.days, 14)), 1), 62);
  const to = fromDayNum(dayNum(from) + days);
  return ok({
    from,
    days,
    rooms: ctx.db.rooms.filter((r) => r.businessId === business.id).sort(byName).map((r) => ({ id: r.id, name: r.name, type: r.type, housekeeping: r.housekeeping })),
    bookings: ctx.db.bookings
      .filter((b) => b.businessId === business.id && b.status !== "CANCELLED" && b.checkIn < to && from < b.checkOut)
      .map((b) => bookingSummary(ctx.db, b)),
  });
});

route("POST", "/api/bookings", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = ctx.body;
  const room = ctx.db.rooms.find((r) => r.id === b.roomId && r.businessId === business.id);
  if (!room) throw httpError(400, "Pick a room.");
  const guestName = String(b.guestName || "").trim();
  if (!guestName) throw httpError(400, "Enter the guest's name.");
  readDates(b.checkIn, b.checkOut);
  if (b.checkIn < todayKey()) throw httpError(400, "Arrival can't be in the past.");
  const adults = Math.floor(num(b.adults, 1));
  if (adults < 1) throw httpError(400, "At least one guest.");
  if (adults > room.capacity) throw httpError(400, `Room ${room.name} sleeps ${room.capacity}.`);
  const rate = b.rate === undefined || b.rate === "" ? room.rate : round2(num(b.rate, -1));
  if (rate < 0) throw httpError(400, "The nightly rate can't be negative.");
  if (room.housekeeping === "OUT_OF_ORDER") throw httpError(400, `Room ${room.name} is out of order.`);
  assertRoomFree(ctx.db, room, b.checkIn, b.checkOut);
  business.bookingCounter = (business.bookingCounter || 0) + 1;
  const booking = {
    id: uid(), businessId: business.id, number: business.bookingCounter, roomId: room.id, roomName: room.name,
    guestName, guestPhone: String(b.guestPhone || "").trim(), guestIdNo: String(b.guestIdNo || "").trim(), adults,
    checkIn: b.checkIn, checkOut: b.checkOut, rate, status: "RESERVED", note: String(b.note || "").trim(),
    createdById: user.id, createdAt: new Date().toISOString(), checkedInAt: null, checkedOutAt: null, cancelledAt: null, charges: [],
  };
  ctx.db.bookings.push(booking);
  if (b.checkInNow) checkIn(ctx, business, user, booking);
  return ok(bookingDetail(ctx.db, booking), b.checkInNow ? `${guestName} checked in to Room ${room.name}.` : `Booking #${booking.number} saved for ${guestName}.`);
});

route("GET", "/api/bookings/:id", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "bookings");
  return ok(bookingDetail(ctx.db, findBooking(ctx, business)));
});

route("PATCH", "/api/bookings/:id", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const bk = findBooking(ctx, business, ACTIVE);
  const b = ctx.body;
  const reserved = bk.status === "RESERVED";
  if (!reserved && ((b.roomId && b.roomId !== bk.roomId) || (b.checkIn && b.checkIn !== bk.checkIn) || (b.rate !== undefined && Number(b.rate) !== bk.rate))) {
    throw httpError(400, "The guest is checked in: only the departure date can change.");
  }
  const roomId = b.roomId || bk.roomId;
  const room = ctx.db.rooms.find((r) => r.id === roomId && r.businessId === business.id);
  if (!room) throw httpError(400, "Pick a room.");
  const checkInDate = b.checkIn || bk.checkIn;
  const checkOutDate = b.checkOut || bk.checkOut;
  const nights = readDates(checkInDate, checkOutDate);
  if (reserved && b.checkIn && b.checkIn !== bk.checkIn && b.checkIn < todayKey()) throw httpError(400, "Arrival can't be in the past.");
  const adults = b.adults !== undefined ? Math.floor(num(b.adults, 0)) : bk.adults;
  if (adults < 1) throw httpError(400, "At least one guest.");
  if (adults > room.capacity) throw httpError(400, `Room ${room.name} sleeps ${room.capacity}.`);
  if (b.guestName !== undefined && !String(b.guestName).trim()) throw httpError(400, "Enter the guest's name.");
  assertRoomFree(ctx.db, room, checkInDate, checkOutDate, bk.id);
  const charge = roomChargeOf(bk);
  if (charge && nights < charge.paidQty) throw httpError(400, `${charge.paidQty} nights are already paid.`);
  if (reserved && room.housekeeping === "OUT_OF_ORDER" && room.id !== bk.roomId) throw httpError(400, `Room ${room.name} is out of order.`);
  if (reserved && b.rate !== undefined && b.rate !== "") {
    const rate = round2(num(b.rate, -1));
    if (rate < 0) throw httpError(400, "The nightly rate can't be negative.");
    bk.rate = rate;
  }
  Object.assign(bk, { roomId: room.id, roomName: room.name, checkIn: checkInDate, checkOut: checkOutDate, adults });
  ["guestName", "guestPhone", "guestIdNo", "note"].forEach((k) => {
    if (b[k] !== undefined) bk[k] = String(b[k]).trim();
  });
  if (charge) charge.qty = nights;
  return ok(bookingDetail(ctx.db, bk), "Booking saved.");
});

route("POST", "/api/bookings/:id/check-in", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = findBooking(ctx, business, ["RESERVED"]);
  checkIn(ctx, business, user, b);
  return ok(bookingDetail(ctx.db, b), `${b.guestName} checked in to Room ${b.roomName}.`);
});

route("POST", "/api/bookings/:id/cancel", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = findBooking(ctx, business, ["RESERVED"]);
  b.status = "CANCELLED";
  b.cancelledAt = new Date().toISOString();
  b.note = [b.note, String(ctx.body.reason || "").trim()].filter(Boolean).join(" · ");
  return ok(bookingDetail(ctx.db, b), `Booking #${b.number} cancelled.`);
});

// Post drinks, meals or a custom charge (laundry, minibar) to a checked-in guest's bill.
route("POST", "/api/bookings/:id/charges", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = ctx.db.bookings.find((x) => x.id === ctx.params.id && x.businessId === business.id);
  if (!b) throw httpError(404, "Booking not found.");
  if (b.status !== "CHECKED_IN") throw httpError(400, "Charges can only go on a guest who is checked in.");
  const now = new Date().toISOString();
  const added = [];
  if (Array.isArray(ctx.body.items)) {
    if (ctx.body.items.length === 0) throw httpError(400, "Nothing to charge.");
    const rules = activeRules(ctx.db, business);
    ctx.body.items.forEach((i) => {
      const p = ctx.db.products.find((x) => x.id === i.productId && x.businessId === business.id && x.active);
      if (!p) throw httpError(400, "A product you picked no longer exists.");
      const qty = Math.floor(num(i.qty, 1));
      if (qty < 1) throw httpError(400, `Quantity for ${p.name} must be at least 1.`);
      takeStock(ctx, { business, user, product: p, qty, note: `Room ${b.roomName} (booking #${b.number})` });
      added.push({ id: uid(), kind: "ITEM", productId: p.id, description: p.name, unitPrice: priceFor(p, rules).price, qty, paidQty: 0, addedById: user.id, createdAt: now });
    });
  } else {
    const description = String(ctx.body.description || "").trim();
    if (!description) throw httpError(400, "Describe the charge, like Laundry.");
    const amount = round2(num(ctx.body.amount, 0));
    if (!(amount > 0)) throw httpError(400, "Enter an amount above zero.");
    const qty = Math.floor(num(ctx.body.qty, 1));
    if (qty < 1) throw httpError(400, "Quantity must be at least 1.");
    added.push({ id: uid(), kind: "OTHER", productId: null, description, unitPrice: amount, qty, paidQty: 0, addedById: user.id, createdAt: now });
  }
  b.charges.push(...added);
  const total = round2(added.reduce((a, c) => a + c.unitPrice * c.qty, 0));
  return ok(bookingDetail(ctx.db, b), `${added.length === 1 ? added[0].description : `${added.length} items`} charged to Room ${b.roomName} (${total.toFixed(2)}).`);
});

route("DELETE", "/api/bookings/:id/charges/:chargeId", (ctx) => {
  const { business, user } = requireBusiness(ctx, MGMT);
  requireModule(business, "bookings");
  const b = findBooking(ctx, business, ["CHECKED_IN"]);
  const c = b.charges.find((x) => x.id === ctx.params.chargeId);
  if (!c) throw httpError(404, "That charge isn't on this bill.");
  if (c.kind === "ROOM") throw httpError(400, "Change the departure date to change room nights.");
  if (c.paidQty > 0) throw httpError(400, "This charge is already paid. Refund the receipt instead.");
  const p = c.productId ? ctx.db.products.find((x) => x.id === c.productId) : null;
  returnStock(ctx, { business, user, product: p, qty: c.qty, note: `Removed from room ${b.roomName}` });
  b.charges = b.charges.filter((x) => x.id !== c.id);
  return ok(bookingDetail(ctx.db, b), `${c.description} removed.`);
});

// Settles everything on the bill so far: one sale, split payments allowed.
route("POST", "/api/bookings/:id/pay", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = findBooking(ctx, business, ["CHECKED_IN"]);
  const unpaid = b.charges.filter((c) => c.qty > c.paidQty);
  if (unpaid.length === 0) throw httpError(400, "Nothing is due on this bill.");
  const lines = unpaid.map((c) => {
    const p = c.productId ? ctx.db.products.find((x) => x.id === c.productId) : null;
    const name = c.kind === "ROOM" ? `${c.description} · ${c.qty - c.paidQty} night${c.qty - c.paidQty === 1 ? "" : "s"}` : c.description;
    return { productId: c.productId, name, unitPrice: c.unitPrice, unitCost: p?.cost || 0, qty: c.qty - c.paidQty };
  });
  const sale = createSale(ctx, {
    business, user, lines, discount: ctx.body.discount, payments: ctx.body.payments,
    customerName: `${b.guestName} · Room ${b.roomName}`, bookingId: b.id,
  });
  unpaid.forEach((c) => {
    c.paidQty = c.qty;
  });
  return ok({ booking: bookingDetail(ctx.db, b), sale: saleDetail(ctx.db, sale) }, `Bill settled · receipt #${sale.receiptNo}.`);
});

route("POST", "/api/bookings/:id/check-out", (ctx) => {
  const { business, user } = requireBusiness(ctx);
  requireModule(business, "bookings");
  const b = findBooking(ctx, business, ["CHECKED_IN"]);
  const { balance } = bookingSummary(ctx.db, b);
  if (balance > 0) throw httpError(400, `Settle the bill first: ${balance.toFixed(2)} is still due.`);
  b.status = "CHECKED_OUT";
  b.checkedOutAt = new Date().toISOString();
  b.checkedOutById = user.id;
  const room = ctx.db.rooms.find((r) => r.id === b.roomId);
  if (room && room.housekeeping === "CLEAN") room.housekeeping = "DIRTY";
  return ok(bookingDetail(ctx.db, b), `${b.guestName} checked out of Room ${b.roomName}. The room is marked for cleaning.`);
});

// The kitchen screen: one ticket per order and send round, oldest first.
route("GET", "/api/kitchen", (ctx) => {
  const { business } = requireBusiness(ctx);
  requireModule(business, "kitchen");
  const tickets = [];
  ctx.db.orders
    .filter((o) => o.businessId === business.id && o.status === "OPEN")
    .forEach((o) => {
      const rounds = {};
      o.items
        .filter((i) => i.status === "COOKING" || i.status === "READY")
        .forEach((i) => {
          rounds[i.round] = rounds[i.round] || [];
          rounds[i.round].push(i);
        });
      Object.entries(rounds).forEach(([round, items]) => {
        tickets.push({
          key: `${o.id}:${round}`,
          orderId: o.id,
          orderNumber: o.number,
          label: o.label,
          guests: o.guests,
          round: Number(round),
          sentAt: items.map((i) => i.sentAt).sort()[0],
          waiterName: userName(ctx.db, o.openedById),
          ready: items.every((i) => i.status === "READY"),
          items: items.map((i) => ({ id: i.id, name: i.name, qty: i.qty, note: i.note, status: i.status })),
        });
      });
    });
  return ok(tickets.sort((a, b) => new Date(a.sentAt) - new Date(b.sentAt)));
});

// dashboard
route("GET", "/api/dashboard", (ctx) => {
  const { business, user, role } = requireBusiness(ctx);
  const today = startOfDay(new Date()).getTime();
  const yesterday = today - 86400000;
  const mine = (s) => role !== "CASHIER" || s.cashierId === user.id;
  const sales = ctx.db.sales.filter((s) => s.businessId === business.id && s.status === "COMPLETED" && mine(s));
  const todays = sales.filter((s) => new Date(s.createdAt).getTime() >= today);
  const yest = sales.filter((s) => {
    const t = new Date(s.createdAt).getTime();
    return t >= yesterday && t < today;
  });
  const revenue = round2(todays.reduce((a, s) => a + s.total, 0));
  const recs = role === "CASHIER" || !business.modules.includes("inventory")
    ? []
    : buildRecommendations(ctx.db, business.id);
  return ok({
    today: {
      revenue,
      sales: todays.length,
      items: todays.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
      avgSale: todays.length ? round2(revenue / todays.length) : 0,
    },
    yesterdayRevenue: round2(yest.reduce((a, s) => a + s.total, 0)),
    recentSales: ctx.db.sales
      .filter((s) => s.businessId === business.id && mine(s))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 6)
      .map((s) => saleSummary(ctx.db, s)),
    recommendations: recs.filter((r) => r.status !== "ok").slice(0, 6),
    alertCount: recs.filter((r) => r.status !== "ok").length,
    productCount: ctx.db.products.filter((p) => p.businessId === business.id && p.active).length,
    openTabs: business.modules.includes("tabs")
      ? (() => {
          const open = ctx.db.tabs.filter((t) => t.businessId === business.id && t.status === "OPEN");
          return { count: open.length, total: round2(open.reduce((a, t) => a + tabTotal(t), 0)) };
        })()
      : null,
    openOrders: business.modules.includes("tables")
      ? (() => {
          const open = ctx.db.orders.filter((o) => o.businessId === business.id && o.status === "OPEN").map((o) => orderSummary(ctx.db, o));
          return {
            count: open.length,
            due: round2(open.reduce((a, o) => a + o.due, 0)),
            cooking: open.reduce((a, o) => a + o.cookingCount, 0),
            ready: open.reduce((a, o) => a + o.readyCount, 0),
          };
        })()
      : null,
    hotel: business.modules.includes("rooms")
      ? (() => {
          const t = todayKey();
          const rooms = ctx.db.rooms.filter((r) => r.businessId === business.id);
          const bks = ctx.db.bookings.filter((b) => b.businessId === business.id);
          return {
            rooms: rooms.length,
            occupied: bks.filter((b) => b.status === "CHECKED_IN").length,
            arrivals: bks.filter((b) => b.status === "RESERVED" && b.checkIn <= t).length,
            departures: bks.filter((b) => b.status === "CHECKED_IN" && b.checkOut <= t).length,
            dirty: rooms.filter((r) => r.housekeeping === "DIRTY").length,
          };
        })()
      : null,
    happyHourNow: activeRules(ctx.db, business).filter((r) => isRuleActive(r)).map((r) => ({ name: r.name, percentOff: r.percentOff, startTime: r.startTime, endTime: r.endTime })),
    setup: role === "OWNER" ? { completed: business.setupCompleted, checklist: setupChecklist(ctx.db, business) } : null,
  });
});

// ---------- dispatcher ----------
export async function mockRequest(method, url, body) {
  await sleep(LATENCY);
  const [path, qs = ""] = url.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs));
  const match = routes
    .map((r) => ({ r, m: r.method === method ? path.match(r.regex) : null }))
    .find((x) => x.m);
  if (!match) return fail(404, `No route for ${method} ${path}`);

  const params = {};
  match.r.keys.forEach((k, i) => {
    params[k] = decodeURIComponent(match.m[i + 1]);
  });
  const db = loadDb();
  try {
    const result = match.r.handler({ db, body: body || {}, params, query, session: getSession() });
    saveDb(db);
    return JSON.parse(JSON.stringify(result));
  } catch (err) {
    if (err instanceof HttpError) {
      if (err.status === 401) window.dispatchEvent(new Event("wbt:unauthorized"));
      return fail(err.status, err.message);
    }
    console.error(err);
    return fail(500, "Something went wrong.");
  }
}
