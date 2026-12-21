// In-browser database for VITE_USE_MOCK=true. Lives in localStorage.
// Development only: passwords are stored in plain text here, the real server hashes them.

const DB_KEY = "wbt-pos-mock-db";
const SESSION_KEY = "wbt-pos-mock-session";

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const emptyDb = () => ({
  users: [],
  businesses: [],
  memberships: [],
  categories: [],
  products: [],
  suppliers: [],
  movements: [],
  sales: [],
  tabs: [],
  happyHours: [],
});

export function loadDb() {
  const raw = localStorage.getItem(DB_KEY);
  if (raw) return { ...emptyDb(), ...JSON.parse(raw) }; // older saves lack newer tables
  const db = seed(emptyDb());
  saveDb(db);
  return db;
}

export function saveDb(db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

export function resetDb() {
  localStorage.removeItem(DB_KEY);
  localStorage.removeItem(SESSION_KEY);
}

export function getSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function setSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

// ---------- demo data: demo@wbtpos.com / demo1234 ----------
function seed(db) {
  const now = new Date().toISOString();
  const userId = uid();
  const cashierId = uid();
  const businessId = uid();

  db.users.push(
    { id: userId, fullName: "Demo Owner", email: "demo@wbtpos.com", phone: "0700000000", password: "demo1234", createdAt: now },
    { id: cashierId, fullName: "Jane Cashier", email: "cashier@wbtpos.com", phone: "0711111111", password: "demo1234", createdAt: now },
  );
  db.businesses.push({
    id: businessId,
    name: "Demo Mart",
    type: "SHOP",
    currency: "KES",
    taxRate: 0,
    phone: "0700000000",
    address: "Moi Avenue, Nairobi",
    receiptFooter: "Thank you for shopping with us!",
    modules: ["sales", "products", "inventory", "suppliers", "staff", "reports"],
    setupStep: "done",
    setupCompleted: true,
    receiptCounter: 0,
    ownerId: userId,
    createdAt: now,
  });
  db.memberships.push(
    { id: uid(), userId, businessId, role: "OWNER", active: true, createdAt: now },
    { id: uid(), userId: cashierId, businessId, role: "CASHIER", active: true, createdAt: now },
  );

  const cats = {};
  ["Groceries", "Beverages", "Household", "Snacks"].forEach((name) => {
    const id = uid();
    cats[name] = id;
    db.categories.push({ id, businessId, name, createdAt: now });
  });

  db.suppliers.push({ id: uid(), businessId, name: "Bidco Distributors", phone: "0722000000", email: "orders@bidco.example", notes: "Delivers Tuesdays", createdAt: now });

  const products = [
    ["Unga Maize Flour 2kg", "Groceries", 210, 180, 40, 10, "pcs", "6161100000011"],
    ["Sugar 1kg", "Groceries", 160, 140, 9, 10, "pcs", "6161100000028"],
    ["Rice Pishori 1kg", "Groceries", 220, 185, 25, 8, "pcs", "6161100000035"],
    ["Cooking Oil 1L", "Groceries", 340, 300, 6, 6, "pcs", "6161100000042"],
    ["Milk 500ml", "Beverages", 65, 52, 30, 20, "pcs", "6161100000059"],
    ["Soda 500ml", "Beverages", 80, 60, 48, 24, "pcs", "6161100000066"],
    ["Mineral Water 1L", "Beverages", 70, 45, 0, 12, "pcs", "6161100000073"],
    ["Bar Soap", "Household", 120, 95, 22, 10, "pcs", "6161100000080"],
    ["Tissue Paper 4-pack", "Household", 180, 150, 14, 6, "pack", "6161100000097"],
    ["Bread 400g", "Snacks", 65, 55, 12, 15, "pcs", "6161100000103"],
    ["Crisps 100g", "Snacks", 100, 70, 35, 10, "pcs", "6161100000110"],
    ["Eggs (tray)", "Groceries", 450, 390, 8, 4, "tray", "6161100000127"],
  ];
  const productIds = products.map(([name, cat, price, cost, stock, reorder, unit, barcode]) => {
    const id = uid();
    db.products.push({
      id, businessId, categoryId: cats[cat], name, sku: "", barcode, price, cost,
      stockQty: stock, reorderLevel: reorder, unit, trackStock: true, active: true, createdAt: now,
    });
    return id;
  });

  // 14 days of sales so the recommendations have something to work with.
  let counter = 0;
  let r = 7;
  const rand = () => {
    r = (r * 9301 + 49297) % 233280;
    return r / 233280;
  };
  for (let day = 13; day >= 0; day--) {
    const salesToday = 4 + Math.floor(rand() * 5);
    const times = Array.from({ length: salesToday }, () => {
      const when = new Date();
      when.setDate(when.getDate() - day);
      when.setHours(8 + Math.floor(rand() * 11), Math.floor(rand() * 60), 0, 0);
      return when;
    })
      .filter((w) => w <= new Date())
      .sort((a, b) => a - b);
    for (const when of times) {
      const lines = 1 + Math.floor(rand() * 3);
      const items = [];
      for (let l = 0; l < lines; l++) {
        const idx = Math.floor(rand() * productIds.length);
        const p = db.products.find((x) => x.id === productIds[idx]);
        if (items.some((i) => i.productId === p.id)) continue;
        const qty = 1 + Math.floor(rand() * 2);
        items.push({ id: uid(), productId: p.id, name: p.name, unitPrice: p.price, unitCost: p.cost, qty, lineTotal: p.price * qty });
      }
      const subtotal = items.reduce((a, i) => a + i.lineTotal, 0);
      counter += 1;
      const methodRoll = rand();
      const method = methodRoll < 0.5 ? "MPESA" : methodRoll < 0.85 ? "CASH" : "CARD";
      const saleId = uid();
      db.sales.push({
        id: saleId, businessId, receiptNo: counter, cashierId: rand() < 0.5 ? userId : cashierId,
        subtotal, discount: 0, tax: 0, total: subtotal, amountPaid: subtotal, change: 0,
        status: "COMPLETED", customerName: "", items,
        payments: [{ id: uid(), method, amount: subtotal, reference: method === "MPESA" ? `QX${counter}A7` : "" }],
        createdAt: when.toISOString(), refundedAt: null,
      });
      items.forEach((i) =>
        db.movements.push({
          id: uid(), businessId, productId: i.productId, userId, type: "SALE", qty: -i.qty,
          supplierId: null, note: `Receipt #${counter}`, createdAt: when.toISOString(),
        }),
      );
    }
  }
  db.businesses[0].receiptCounter = counter;
  seedLounge(db, userId, cashierId);
  return db;
}

// Second demo business for the same owner: a bar with happy hour and open tabs.
function seedLounge(db, ownerId, staffId) {
  const now = new Date().toISOString();
  const businessId = uid();
  db.businesses.push({
    id: businessId, name: "Demo Lounge", type: "CLUB", currency: "KES", taxRate: 0, phone: "0700000001",
    address: "Westlands, Nairobi", receiptFooter: "Cheers! Drink responsibly.",
    modules: ["sales", "products", "inventory", "suppliers", "staff", "reports", "tabs", "happyHour"],
    setupStep: "done", setupCompleted: true, receiptCounter: 0, ownerId, createdAt: now,
  });
  db.memberships.push(
    { id: uid(), userId: ownerId, businessId, role: "OWNER", active: true, createdAt: now },
    { id: uid(), userId: staffId, businessId, role: "CASHIER", active: true, createdAt: now },
  );
  const cats = {};
  ["Beer", "Spirits", "Soft drinks"].forEach((name) => {
    cats[name] = uid();
    db.categories.push({ id: cats[name], businessId, name, createdAt: now });
  });
  const drinks = [
    ["Tusker Lager 500ml", "Beer", 300, 190, 96, 24, "bottle"],
    ["Guinness 500ml", "Beer", 350, 230, 48, 24, "bottle"],
    ["White Cap 500ml", "Beer", 300, 190, 60, 24, "bottle"],
    ["Jameson (tot)", "Spirits", 400, 180, 70, 20, "tot"],
    ["Gilbey's Gin (tot)", "Spirits", 250, 90, 80, 20, "tot"],
    ["Coca-Cola 300ml", "Soft drinks", 100, 45, 40, 12, "bottle"],
    ["Water 500ml", "Soft drinks", 80, 30, 36, 12, "bottle"],
  ];
  const ids = drinks.map(([name, cat, price, cost, stockQty, reorderLevel, unit]) => {
    const id = uid();
    db.products.push({ id, businessId, categoryId: cats[cat], name, sku: "", barcode: "", price, cost, stockQty, reorderLevel, unit, trackStock: true, active: true, createdAt: now });
    return id;
  });
  db.happyHours.push({
    id: uid(), businessId, name: "Happy hour", percentOff: 20, days: [1, 2, 3, 4, 5], startTime: "17:00", endTime: "19:00",
    categoryIds: [cats.Beer], active: true, createdAt: now,
  });
  const openedAt = new Date(Date.now() - 45 * 60000).toISOString();
  // drinks on the open tab have already been poured
  [[0, 3], [3, 2]].forEach(([idx, qty]) => {
    const p = db.products.find((x) => x.id === ids[idx]);
    p.stockQty -= qty;
    db.movements.push({ id: uid(), businessId, productId: p.id, userId: staffId, type: "SALE", qty: -qty, supplierId: null, note: "Tab: Table 4", createdAt: openedAt });
  });
  db.tabs.push({
    id: uid(), businessId, name: "Table 4", note: "", status: "OPEN", openedById: staffId, closedById: null, saleId: null,
    openedAt, closedAt: null,
    items: [
      { id: uid(), productId: ids[0], name: drinks[0][0], unitPrice: 300, qty: 3, priceNote: "", addedById: staffId, createdAt: openedAt, lastAddedAt: openedAt },
      { id: uid(), productId: ids[3], name: drinks[3][0], unitPrice: 400, qty: 2, priceNote: "", addedById: staffId, createdAt: openedAt, lastAddedAt: openedAt },
    ],
  });
}
