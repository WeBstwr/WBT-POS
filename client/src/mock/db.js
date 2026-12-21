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
  diningTables: [],
  orders: [],
  rooms: [],
  bookings: [],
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
  seedBistro(db, userId, cashierId);
  seedInn(db, userId, cashierId);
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

// Third demo business: a restaurant with tables, a kitchen and orders in progress.
function seedBistro(db, ownerId, staffId) {
  const now = Date.now();
  const iso = (minsAgo) => new Date(now - minsAgo * 60000).toISOString();
  const businessId = uid();
  db.businesses.push({
    id: businessId, name: "Demo Bistro", type: "RESTAURANT", currency: "KES", taxRate: 0, phone: "0700000002",
    address: "Kilimani, Nairobi", receiptFooter: "Thank you for dining with us!",
    modules: ["sales", "products", "inventory", "suppliers", "staff", "reports", "tables", "kitchen"],
    setupStep: "done", setupCompleted: true, receiptCounter: 0, orderCounter: 2, ownerId, createdAt: iso(0),
  });
  db.memberships.push(
    { id: uid(), userId: ownerId, businessId, role: "OWNER", active: true, createdAt: iso(0) },
    { id: uid(), userId: staffId, businessId, role: "CASHIER", active: true, createdAt: iso(0) },
  );
  const cats = {};
  ["Starters", "Mains", "Desserts", "Drinks"].forEach((name) => {
    cats[name] = uid();
    db.categories.push({ id: cats[name], businessId, name, createdAt: iso(0) });
  });
  // Dishes are cooked to order, so only drinks track stock.
  const menu = [
    ["Samosa (3 pcs)", "Starters", 250, 90, false, "plate"],
    ["Chicken wings", "Starters", 550, 230, false, "plate"],
    ["Nyama choma (500g)", "Mains", 1200, 600, false, "plate"],
    ["Tilapia & ugali", "Mains", 950, 420, false, "plate"],
    ["Beef burger & fries", "Mains", 850, 380, false, "plate"],
    ["Vegetable curry", "Mains", 700, 250, false, "plate"],
    ["Chocolate cake", "Desserts", 400, 150, false, "pcs"],
    ["Passion juice", "Drinks", 250, 80, true, "glass"],
    ["Soda 300ml", "Drinks", 100, 45, true, "pcs"],
    ["Water 500ml", "Drinks", 80, 30, true, "pcs"],
  ];
  const ids = menu.map(([name, cat, price, cost, trackStock, unit]) => {
    const id = uid();
    db.products.push({
      id, businessId, categoryId: cats[cat], name, sku: "", barcode: "", price, cost,
      stockQty: trackStock ? 40 : 0, reorderLevel: trackStock ? 10 : 0, unit, trackStock, active: true, createdAt: iso(0),
    });
    return id;
  });
  const tableIds = {};
  [["T1", 2, "Inside"], ["T2", 4, "Inside"], ["T3", 4, "Inside"], ["T4", 6, "Inside"], ["T5", 2, "Terrace"], ["T6", 4, "Terrace"], ["T7", 8, "Terrace"]]
    .forEach(([name, seats, area]) => {
      tableIds[name] = uid();
      db.diningTables.push({ id: tableIds[name], businessId, name, seats, area, createdAt: iso(0) });
    });

  const item = (idx, qty, status, round, minsAgo, note = "") => {
    const [name, , price, , trackStock] = menu[idx];
    if (trackStock) {
      const p = db.products.find((x) => x.id === ids[idx]);
      p.stockQty -= qty;
      db.movements.push({ id: uid(), businessId, productId: p.id, userId: staffId, type: "SALE", qty: -qty, supplierId: null, note: "Order seed", createdAt: iso(minsAgo) });
    }
    return {
      id: uid(), productId: ids[idx], name, unitPrice: price, qty, paidQty: 0, note, priceNote: "", status, round,
      addedById: staffId, createdAt: iso(minsAgo), sentAt: iso(minsAgo),
      readyAt: status === "READY" || status === "SERVED" ? iso(minsAgo - 8) : null,
      servedAt: status === "SERVED" ? iso(minsAgo - 10) : null,
    };
  };
  // T2: drinks served, mains cooking. T6: starters ready to go out.
  db.orders.push(
    {
      id: uid(), businessId, number: 1, tableId: tableIds.T2, label: "T2", guests: 3, note: "", status: "OPEN",
      openedById: staffId, closedById: null, openedAt: iso(35), closedAt: null,
      items: [item(7, 2, "SERVED", 1, 32), item(8, 1, "SERVED", 1, 32), item(2, 1, "COOKING", 2, 12), item(3, 2, "COOKING", 2, 12, "One without chilli")],
    },
    {
      id: uid(), businessId, number: 2, tableId: tableIds.T6, label: "T6", guests: 2, note: "Birthday", status: "OPEN",
      openedById: staffId, closedById: null, openedAt: iso(15), closedAt: null,
      items: [item(1, 1, "READY", 1, 13), item(0, 1, "READY", 1, 13)],
    },
  );
}

// Fourth demo business: a hotel with guests in, an arrival today and one leaving today.
function seedInn(db, ownerId, staffId) {
  const nowIso = new Date().toISOString();
  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const businessId = uid();
  db.businesses.push({
    id: businessId, name: "Demo Inn", type: "HOTEL", currency: "KES", taxRate: 0, phone: "0700000003",
    address: "Nyali, Mombasa", receiptFooter: "Karibu tena! We hope you enjoyed your stay.",
    modules: ["sales", "products", "inventory", "suppliers", "staff", "reports", "rooms", "bookings"],
    setupStep: "done", setupCompleted: true, receiptCounter: 0, orderCounter: 0, bookingCounter: 4, ownerId, createdAt: nowIso,
  });
  db.memberships.push(
    { id: uid(), userId: ownerId, businessId, role: "OWNER", active: true, createdAt: nowIso },
    { id: uid(), userId: staffId, businessId, role: "CASHIER", active: true, createdAt: nowIso },
  );
  const cats = {};
  ["Restaurant", "Bar", "Laundry", "Services"].forEach((name) => {
    cats[name] = uid();
    db.categories.push({ id: cats[name], businessId, name, createdAt: nowIso });
  });
  const items = [
    ["Breakfast buffet", "Restaurant", 1200, 500, false, "plate"],
    ["Club sandwich", "Restaurant", 900, 350, false, "plate"],
    ["Tusker Lager 500ml", "Bar", 350, 190, true, "bottle"],
    ["Soda 300ml", "Bar", 150, 45, true, "pcs"],
    ["Laundry (per item)", "Laundry", 200, 50, false, "pcs"],
    ["Airport transfer", "Services", 3000, 1500, false, "trip"],
  ];
  const ids = items.map(([name, cat, price, cost, trackStock, unit]) => {
    const id = uid();
    db.products.push({
      id, businessId, categoryId: cats[cat], name, sku: "", barcode: "", price, cost,
      stockQty: trackStock ? 48 : 0, reorderLevel: trackStock ? 12 : 0, unit, trackStock, active: true, createdAt: nowIso,
    });
    return id;
  });
  const room = {};
  [["101", "Standard", 4500, 2, "1"], ["102", "Standard", 4500, 2, "1"], ["103", "Standard", 4500, 2, "1"], ["104", "Standard", 4500, 2, "1"],
    ["201", "Deluxe", 7500, 3, "2"], ["202", "Deluxe", 7500, 3, "2"], ["203", "Deluxe", 7500, 3, "2"], ["301", "Suite", 12000, 4, "3"]]
    .forEach(([name, type, rate, capacity, floor]) => {
      room[name] = { id: uid(), businessId, name, type, rate, capacity, floor, housekeeping: "CLEAN", createdAt: nowIso };
      db.rooms.push(room[name]);
    });
  room["104"].housekeeping = "DIRTY";
  room["203"].housekeeping = "OUT_OF_ORDER";

  const booking = (number, r, guestName, guestPhone, adults, inOff, outOff, status) => ({
    id: uid(), businessId, number, roomId: r.id, roomName: r.name, guestName, guestPhone, guestIdNo: "", adults,
    checkIn: day(inOff), checkOut: day(outOff), rate: r.rate, status, note: "", createdById: staffId, createdAt: nowIso,
    checkedInAt: status === "CHECKED_IN" ? nowIso : null, checkedOutAt: null, cancelledAt: null, charges: [],
  });
  const roomCharge = (b) => ({
    id: uid(), kind: "ROOM", productId: null, description: `Room ${b.roomName}`, unitPrice: b.rate,
    qty: (Date.UTC(...b.checkOut.split("-").map((x, i) => (i === 1 ? x - 1 : +x))) - Date.UTC(...b.checkIn.split("-").map((x, i) => (i === 1 ? x - 1 : +x)))) / 86400000,
    paidQty: 0, addedById: staffId, createdAt: nowIso,
  });
  const itemCharge = (idx, qty) => {
    const [name, , price, , trackStock] = items[idx];
    if (trackStock) {
      const p = db.products.find((x) => x.id === ids[idx]);
      p.stockQty -= qty;
      db.movements.push({ id: uid(), businessId, productId: p.id, userId: staffId, type: "SALE", qty: -qty, supplierId: null, note: "Room charge", createdAt: nowIso });
    }
    return { id: uid(), kind: "ITEM", productId: ids[idx], description: name, unitPrice: price, qty, paidQty: 0, addedById: staffId, createdAt: nowIso };
  };

  const amina = booking(1, room["102"], "Amina Hassan", "0722123456", 2, -1, 2, "CHECKED_IN");
  amina.charges.push(roomCharge(amina), itemCharge(0, 2), itemCharge(2, 3));
  const david = booking(2, room["103"], "David Kim", "0733987654", 1, -2, 0, "CHECKED_IN");
  david.charges.push(roomCharge(david), itemCharge(5, 1));
  const peter = booking(3, room["201"], "Peter Otieno", "0711222333", 2, 0, 2, "RESERVED");
  const grace = booking(4, room["301"], "Grace Mwangi", "0700555666", 3, 3, 7, "RESERVED");
  grace.note = "Anniversary: flowers in the room";
  db.bookings.push(amina, david, peter, grace);
}
