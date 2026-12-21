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
  const { receiptCounter, ...rest } = b;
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
    const allowed = b.modules.filter((m) => MODULES[m] && !MODULES[m].comingSoon);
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
function createSale(ctx, { business, user, lines, discount, payments, customerName, tabId = null }) {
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
      prod[i.productId] = prod[i.productId] || { productId: i.productId, name: i.name, qty: 0, revenue: 0 };
      prod[i.productId].qty += i.qty;
      prod[i.productId].revenue = round2(prod[i.productId].revenue + i.lineTotal);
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
