import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, parseDay, str } from "../utils/http.js";
import { SALE_INCLUDE, saleDetail, saleSummary } from "../utils/serialize.js";
import { loadRules, priceFor } from "../utils/pricing.js";
import { insertSale, settle, totals } from "../utils/sales.js";

class StockError extends Error {}

export const list = handle(async (req, res) => {
  const where = { businessId: req.business.id };
  if (req.role === "CASHIER") where.cashierId = req.user.id;
  else if (req.query.cashierId) where.cashierId = req.query.cashierId;
  if (req.query.status) where.status = req.query.status === "REFUNDED" ? "REFUNDED" : "COMPLETED";
  const from = parseDay(req.query.from);
  const to = parseDay(req.query.to);
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lt = new Date(to.getTime() + 86400000);
  }
  const sales = await prisma.sale.findMany({ where, include: SALE_INCLUDE, orderBy: { createdAt: "desc" }, take: 500 });
  ok(res, sales.map(saleSummary));
});

export const getOne = handle(async (req, res) => {
  const s = await prisma.sale.findFirst({
    where: { id: req.params.id, businessId: req.business.id },
    include: SALE_INCLUDE,
  });
  if (!s || (req.role === "CASHIER" && s.cashierId !== req.user.id)) throw httpError(404, "Sale not found.");
  ok(res, saleDetail(s));
});

export const checkout = handle(async (req, res) => {
  const business = req.business;
  const { items = [], payments = [], discount = 0, customerName = "" } = req.body;
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, "The cart is empty.");

  // merge duplicate lines, then load products
  const wanted = new Map();
  items.forEach((i) => {
    const qty = Math.floor(num(i.qty));
    wanted.set(str(i.productId), (wanted.get(str(i.productId)) || 0) + qty);
  });
  const [products, rules] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: [...wanted.keys()] }, businessId: business.id, active: true } }),
    loadRules(prisma, business),
  ]);
  const lines = [...wanted.entries()].map(([id, qty]) => {
    const p = products.find((x) => x.id === id);
    if (!p) throw httpError(400, "A product in the cart no longer exists.");
    if (qty <= 0) throw httpError(400, `Quantity for ${p.name} must be at least 1.`);
    if (p.trackStock && qty > p.stockQty) throw httpError(400, `Only ${p.stockQty} ${p.unit} of ${p.name} left in stock.`);
    // the price is decided here, by the server, at the moment of sale (happy hour included)
    return { p, productId: p.id, name: p.name, qty, unitPrice: priceFor(p, rules).price, unitCost: Number(p.cost) };
  });

  const sums = totals(business, lines, discount);
  const payment = settle(sums.total, payments);

  try {
    const sale = await prisma.$transaction(async (tx) => {
      // conditional decrement: never sells stock that a parallel sale just took
      for (const l of lines) {
        if (!l.p.trackStock) continue;
        const r = await tx.product.updateMany({
          where: { id: l.p.id, stockQty: { gte: l.qty } },
          data: { stockQty: { decrement: l.qty } },
        });
        if (r.count === 0) throw new StockError(`${l.p.name} just ran out of stock. Refresh and try again.`);
      }
      const created = await insertSale(tx, { business, userId: req.user.id, lines, sums, payment, customerName });
      const tracked = lines.filter((l) => l.p.trackStock);
      if (tracked.length) {
        await tx.stockMovement.createMany({
          data: tracked.map((l) => ({
            businessId: business.id,
            productId: l.p.id,
            userId: req.user.id,
            type: "SALE",
            qty: -l.qty,
            note: `Receipt #${created.receiptNo}`,
          })),
        });
      }
      return created;
    });
    ok(res, saleDetail(sale), "Sale completed.");
  } catch (e) {
    if (e instanceof StockError) throw httpError(409, e.message);
    throw e;
  }
});

export const refund = handle(async (req, res) => {
  const s = await prisma.sale.findFirst({
    where: { id: req.params.id, businessId: req.business.id },
    include: { items: { include: { product: true } } },
  });
  if (!s) throw httpError(404, "Sale not found.");
  if (s.status === "REFUNDED") throw httpError(400, "This sale was already refunded.");

  const updated = await prisma.$transaction(async (tx) => {
    // flip status first and only if still COMPLETED, so a double click can't refund twice
    const flipped = await tx.sale.updateMany({
      where: { id: s.id, status: "COMPLETED" },
      data: { status: "REFUNDED", refundedAt: new Date() },
    });
    if (flipped.count === 0) throw httpError(400, "This sale was already refunded.");
    for (const i of s.items) {
      if (!i.product?.trackStock) continue; // room nights and other charges have no product
      await tx.product.update({ where: { id: i.productId }, data: { stockQty: { increment: i.qty } } });
      await tx.stockMovement.create({
        data: {
          businessId: req.business.id,
          productId: i.productId,
          userId: req.user.id,
          type: "REFUND",
          qty: i.qty,
          note: `Refund of receipt #${s.receiptNo}`,
        },
      });
    }
    return tx.sale.findUnique({ where: { id: s.id }, include: SALE_INCLUDE });
  });
  ok(res, saleDetail(updated), `Receipt #${s.receiptNo} refunded and stock returned.`);
});
