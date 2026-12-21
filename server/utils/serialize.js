import { priceFor } from "./pricing.js";

// Prisma returns Decimal objects for money; the API speaks plain numbers.
const n = (v) => (v === null || v === undefined ? v : Number(v));

export const publicUser = (u) => ({ id: u.id, fullName: u.fullName, email: u.email, phone: u.phone });

export const publicBusiness = (b) => ({
  id: b.id,
  name: b.name,
  type: b.type,
  currency: b.currency,
  taxRate: n(b.taxRate),
  phone: b.phone,
  address: b.address,
  receiptFooter: b.receiptFooter,
  modules: b.modules,
  setupStep: b.setupStep,
  setupCompleted: b.setupCompleted,
  ownerId: b.ownerId,
  createdAt: b.createdAt,
});

// rules: switched-on happy hours (see loadRules) so the register shows the price right now.
export const product = (p, rules = []) => {
  const { price: effectivePrice, happyHour } = priceFor(p, rules);
  return { ...productBase(p), effectivePrice, happyHour };
};

const productBase = (p) => ({
  id: p.id,
  businessId: p.businessId,
  categoryId: p.categoryId,
  categoryName: p.category ? p.category.name : null,
  name: p.name,
  sku: p.sku,
  barcode: p.barcode,
  price: n(p.price),
  cost: n(p.cost),
  stockQty: p.stockQty,
  reorderLevel: p.reorderLevel,
  unit: p.unit,
  trackStock: p.trackStock,
  active: p.active,
  createdAt: p.createdAt,
});

export const saleSummary = (s) => ({
  id: s.id,
  receiptNo: s.receiptNo,
  createdAt: s.createdAt,
  cashierId: s.cashierId,
  cashierName: s.cashier ? s.cashier.fullName : "Unknown",
  customerName: s.customerName,
  total: n(s.total),
  status: s.status,
  itemCount: (s.items || []).reduce((a, i) => a + i.qty, 0),
  methods: [...new Set((s.payments || []).map((p) => p.method))],
});

export const saleDetail = (s) => ({
  ...saleSummary(s),
  businessId: s.businessId,
  subtotal: n(s.subtotal),
  discount: n(s.discount),
  tax: n(s.tax),
  amountPaid: n(s.amountPaid),
  change: n(s.change),
  refundedAt: s.refundedAt,
  items: s.items.map((i) => ({
    id: i.id,
    productId: i.productId,
    name: i.name,
    unitPrice: n(i.unitPrice),
    unitCost: n(i.unitCost),
    qty: i.qty,
    lineTotal: n(i.lineTotal),
  })),
  payments: s.payments.map((p) => ({ id: p.id, method: p.method, amount: n(p.amount), reference: p.reference })),
});

export const SALE_INCLUDE = { cashier: { select: { fullName: true } }, items: true, payments: true };
