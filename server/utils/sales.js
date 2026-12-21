// Shared by the register checkout, tabs, restaurant orders and hotel bills.
import { httpError, num, round2, str } from "./http.js";
import { SALE_INCLUDE } from "./serialize.js";

const METHODS = ["CASH", "MPESA", "CARD"];

// lines: [{ productId, name, unitPrice, unitCost, qty }]; productId is null for room nights and other charges
export function totals(business, lines, discount) {
  const subtotal = round2(lines.reduce((a, l) => a + l.unitPrice * l.qty, 0));
  const disc = round2(num(discount));
  if (disc < 0 || disc > subtotal) throw httpError(400, "Discount can't be more than the subtotal.");
  const tax = round2(((subtotal - disc) * Number(business.taxRate)) / 100);
  return { subtotal, discount: disc, tax, total: round2(subtotal - disc + tax) };
}

// Checks payments cover the total; only cash may go over (that's the change).
export function settle(total, payments) {
  const pays = (Array.isArray(payments) ? payments : [])
    .map((p) => ({ method: p.method, amount: round2(num(p.amount)), reference: str(p.reference) }))
    .filter((p) => p.amount > 0);
  if (pays.length === 0) throw httpError(400, "Add a payment.");
  if (pays.some((p) => !METHODS.includes(p.method))) throw httpError(400, "Unknown payment method.");
  const paid = round2(pays.reduce((a, p) => a + p.amount, 0));
  if (paid < total) throw httpError(400, "Payments don't cover the total.");
  const change = round2(paid - total);
  const cashPaid = pays.filter((p) => p.method === "CASH").reduce((a, p) => a + p.amount, 0);
  if (change > 0 && change > cashPaid) throw httpError(400, "Only cash payments can be more than the total.");
  return { pays, paid, change };
}

// Inside a transaction: takes the next receipt number and writes the sale. Stock is the caller's job.
export async function insertSale(tx, { business, userId, lines, sums, payment, customerName, orderId = null, bookingId = null }) {
  const { receiptCounter } = await tx.business.update({
    where: { id: business.id },
    data: { receiptCounter: { increment: 1 } },
    select: { receiptCounter: true },
  });
  return tx.sale.create({
    data: {
      businessId: business.id,
      receiptNo: receiptCounter,
      cashierId: userId,
      subtotal: sums.subtotal,
      discount: sums.discount,
      tax: sums.tax,
      total: sums.total,
      amountPaid: payment.paid,
      change: payment.change,
      customerName: str(customerName),
      orderId,
      bookingId,
      items: {
        create: lines.map((l) => ({
          productId: l.productId,
          name: l.name,
          unitPrice: l.unitPrice,
          unitCost: l.unitCost,
          qty: l.qty,
          lineTotal: round2(l.unitPrice * l.qty),
        })),
      },
      payments: { create: payment.pays },
    },
    include: SALE_INCLUDE,
  });
}
