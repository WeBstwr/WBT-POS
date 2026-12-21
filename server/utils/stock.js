// Stock moves inside a transaction, shared by tabs and restaurant orders.
import { httpError } from "./http.js";

// Thrown inside a transaction to abort it; the caller turns it into an HTTP error.
export class TxError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Conditional decrement, so two tills can never sell the same last bottle.
export async function takeStock(tx, req, product, qty, note) {
  if (!product.trackStock) return;
  const r = await tx.product.updateMany({
    where: { id: product.id, stockQty: { gte: qty } },
    data: { stockQty: { decrement: qty } },
  });
  if (r.count === 0) {
    const fresh = await tx.product.findUnique({ where: { id: product.id } });
    throw new TxError(
      400,
      fresh.stockQty <= 0 ? `${product.name} is out of stock.` : `Only ${fresh.stockQty} ${product.unit} of ${product.name} left in stock.`,
    );
  }
  await tx.stockMovement.create({
    data: { businessId: req.business.id, productId: product.id, userId: req.user.id, type: "SALE", qty: -qty, note },
  });
}

export async function returnStock(tx, req, product, qty, note) {
  if (!product || !product.trackStock || qty <= 0) return;
  await tx.product.update({ where: { id: product.id }, data: { stockQty: { increment: qty } } });
  await tx.stockMovement.create({
    data: { businessId: req.business.id, productId: product.id, userId: req.user.id, type: "REFUND", qty, note },
  });
}

// Runs fn in a transaction and turns a TxError into the matching HTTP error.
export async function inTransaction(prisma, fn) {
  try {
    return await prisma.$transaction(fn);
  } catch (e) {
    if (e instanceof TxError) throw httpError(e.status, e.message);
    throw e;
  }
}
