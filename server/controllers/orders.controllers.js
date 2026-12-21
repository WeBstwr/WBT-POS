import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { saleDetail } from "../utils/serialize.js";
import { loadRules, priceFor } from "../utils/pricing.js";
import { insertSale, settle, totals } from "../utils/sales.js";
import { TxError, inTransaction, returnStock, takeStock } from "../utils/stock.js";

// Restaurant orders. Items wait as PENDING until "send"; stock leaves then, and the kitchen
// moves them COOKING -> READY -> SERVED. The bill can be paid in parts (each part one Sale);
// the order closes by itself once every item is paid.

const MGMT = ["OWNER", "MANAGER"];
const STATUSES = ["OPEN", "CLOSED", "VOID"];
const WHO = { select: { fullName: true } };

export const ORDER_SUMMARY_INCLUDE = {
  openedBy: WHO,
  closedBy: WHO,
  items: { select: { qty: true, paidQty: true, unitPrice: true, status: true } },
};

const ORDER_DETAIL_INCLUDE = {
  openedBy: WHO,
  closedBy: WHO,
  items: { include: { addedBy: WHO }, orderBy: { createdAt: "asc" } },
  sales: { select: { id: true, receiptNo: true, total: true, status: true, createdAt: true }, orderBy: { createdAt: "asc" } },
};

export function orderSummary(o) {
  const count = (status) => o.items.filter((i) => i.status === status).reduce((a, i) => a + i.qty, 0);
  const total = round2(o.items.reduce((a, i) => a + Number(i.unitPrice) * i.qty, 0));
  const paid = round2(o.items.reduce((a, i) => a + Number(i.unitPrice) * i.paidQty, 0));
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
    waiterName: o.openedBy?.fullName || "Unknown",
    closedByName: o.closedBy?.fullName || null,
    itemCount: o.items.reduce((a, i) => a + i.qty, 0),
    total,
    paid,
    due: round2(total - paid),
    pendingCount: count("PENDING"),
    cookingCount: count("COOKING"),
    readyCount: count("READY"),
  };
}

function orderDetail(o) {
  return {
    ...orderSummary(o),
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      name: i.name,
      unitPrice: Number(i.unitPrice),
      qty: i.qty,
      paidQty: i.paidQty,
      lineTotal: round2(Number(i.unitPrice) * i.qty),
      note: i.note,
      priceNote: i.priceNote,
      status: i.status,
      round: i.round,
      addedById: i.addedById,
      addedByName: i.addedBy?.fullName || "Unknown",
      createdAt: i.createdAt,
      sentAt: i.sentAt,
      readyAt: i.readyAt,
      servedAt: i.servedAt,
    })),
    receipts: o.sales.map((s) => ({ id: s.id, receiptNo: s.receiptNo, total: Number(s.total), status: s.status, createdAt: s.createdAt })),
  };
}

const loadDetail = async (id) => orderDetail(await prisma.order.findUnique({ where: { id }, include: ORDER_DETAIL_INCLUDE }));

// Runs fn in a transaction holding a row lock on the order, so two tills can't pay
// or change the same order at the same moment.
function withOpenOrder(req, fn) {
  return inTransaction(prisma, async (tx) => {
    const locked = await tx.$queryRaw`SELECT id FROM orders WHERE id = ${req.params.id} AND "businessId" = ${req.business.id} FOR UPDATE`;
    if (locked.length === 0) throw new TxError(404, "Order not found.");
    const order = await tx.order.findUnique({ where: { id: req.params.id }, include: { items: { orderBy: { createdAt: "asc" } } } });
    if (order.status !== "OPEN") throw new TxError(400, "This order is already closed.");
    return fn(tx, order);
  });
}

// Locks a table row and checks nobody is seated at it.
async function lockFreeTable(tx, req, tableId) {
  const locked = await tx.$queryRaw`SELECT id FROM dining_tables WHERE id = ${tableId} AND "businessId" = ${req.business.id} FOR UPDATE`;
  if (locked.length === 0) throw new TxError(400, "That table doesn't exist.");
  const table = await tx.diningTable.findUnique({ where: { id: tableId } });
  const busy = await tx.order.findFirst({ where: { tableId, status: "OPEN" } });
  if (busy) throw new TxError(409, `${table.name} already has an open order.`);
  return table;
}

async function closeIfSettled(tx, req, orderId) {
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { qty: true, paidQty: true } });
  if (items.length === 0 || items.some((i) => i.paidQty < i.qty)) return false;
  await tx.order.update({ where: { id: orderId }, data: { status: "CLOSED", closedAt: new Date(), closedById: req.user.id } });
  return true;
}

function readGuests(v) {
  const guests = Math.floor(num(v, 0));
  if (guests < 1 || guests > 100) throw httpError(400, "Guests must be between 1 and 100.");
  return guests;
}

export const list = handle(async (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : "OPEN";
  const orders = await prisma.order.findMany({
    where: { businessId: req.business.id, status },
    include: ORDER_SUMMARY_INCLUDE,
    orderBy: status === "OPEN" ? { openedAt: "asc" } : { closedAt: "desc" },
    take: 200,
  });
  ok(res, orders.map(orderSummary));
});

export const getOne = handle(async (req, res) => {
  const o = await prisma.order.findFirst({ where: { id: req.params.id, businessId: req.business.id }, include: ORDER_DETAIL_INCLUDE });
  if (!o) throw httpError(404, "Order not found.");
  ok(res, orderDetail(o));
});

// Seat guests at a table, or start a takeaway (no table).
export const open = handle(async (req, res) => {
  const guests = readGuests(req.body.guests ?? 1);
  const tableId = str(req.body.tableId);
  const created = await inTransaction(prisma, async (tx) => {
    const table = tableId ? await lockFreeTable(tx, req, tableId) : null;
    const { orderCounter: number } = await tx.business.update({
      where: { id: req.business.id },
      data: { orderCounter: { increment: 1 } },
      select: { orderCounter: true },
    });
    return tx.order.create({
      data: {
        businessId: req.business.id,
        number,
        tableId: table ? table.id : null,
        label: table ? table.name : str(req.body.label) || `Takeaway #${number}`,
        guests,
        note: str(req.body.note),
        openedById: req.user.id,
      },
    });
  });
  ok(res, await loadDetail(created.id), `Order #${created.number} opened for ${created.label}.`);
});

// Guests, note, or move to another free table.
export const update = handle(async (req, res) => {
  const b = req.body;
  const guests = b.guests !== undefined ? readGuests(b.guests) : undefined;
  let message = "Order updated.";
  await withOpenOrder(req, async (tx, order) => {
    const data = {};
    if (guests !== undefined) data.guests = guests;
    if (b.note !== undefined) data.note = str(b.note);
    const target = str(b.tableId);
    if (target && target !== order.tableId) {
      const table = await lockFreeTable(tx, req, target);
      message = `Moved from ${order.label} to ${table.name}.`;
      data.tableId = table.id;
      data.label = table.name;
    }
    await tx.order.update({ where: { id: order.id }, data });
  });
  ok(res, await loadDetail(req.params.id), message);
});

export const addItem = handle(async (req, res) => {
  const qty = Math.floor(num(req.body.qty, 1));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  const note = str(req.body.note);
  const product = await prisma.product.findFirst({
    where: { id: str(req.body.productId), businessId: req.business.id, active: true },
  });
  if (!product) throw httpError(400, "That product doesn't exist.");
  const { price, happyHour } = priceFor(product, await loadRules(prisma, req.business));

  await withOpenOrder(req, async (tx, order) => {
    const same = order.items.find(
      (i) =>
        i.status === "PENDING" && i.productId === product.id && Number(i.unitPrice) === price && i.note === note && i.addedById === req.user.id,
    );
    if (same) {
      await tx.orderItem.update({ where: { id: same.id }, data: { qty: { increment: qty } } });
    } else {
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          productId: product.id,
          name: product.name,
          unitPrice: price,
          qty,
          note,
          priceNote: happyHour ? `${happyHour.name} −${happyHour.percentOff}%` : "",
          addedById: req.user.id,
        },
      });
    }
  });
  ok(res, await loadDetail(req.params.id), `${product.name} added.`);
});

// Unsent items: anyone may change qty or note. Sent items: only a manager may lower the qty
// (stock goes back), never below what's already paid.
export const setItem = handle(async (req, res) => {
  const b = req.body;
  let removed = null;
  await withOpenOrder(req, async (tx, order) => {
    const item = order.items.find((i) => i.id === req.params.itemId);
    if (!item) throw new TxError(404, "That item isn't on this order.");
    const qty = b.qty === undefined ? item.qty : Math.floor(num(b.qty, -1));
    if (qty < 0) throw new TxError(400, "Quantity can't be negative.");

    if (item.status === "PENDING") {
      if (qty === 0) {
        await tx.orderItem.delete({ where: { id: item.id } });
        removed = item.name;
      } else {
        await tx.orderItem.update({ where: { id: item.id }, data: { qty, ...(b.note !== undefined ? { note: str(b.note) } : {}) } });
      }
      return;
    }

    if (b.note !== undefined && str(b.note) !== item.note) {
      throw new TxError(400, "This item has gone to the kitchen, so its note can't change.");
    }
    if (qty > item.qty) throw new TxError(400, "This item has gone to the kitchen. Add it again so the kitchen sees the new one.");
    if (qty === item.qty) return;
    if (!MGMT.includes(req.role)) throw new TxError(403, "Only a manager can remove items that were already sent.");
    if (qty < item.paidQty) throw new TxError(400, `${item.paidQty} of these are already paid.`);
    const product = await tx.product.findUnique({ where: { id: item.productId } });
    await returnStock(tx, req, product, item.qty - qty, `Removed from order #${order.number}`);
    if (qty === 0) {
      await tx.orderItem.delete({ where: { id: item.id } });
      removed = item.name;
    } else {
      await tx.orderItem.update({ where: { id: item.id }, data: { qty } });
    }
    await closeIfSettled(tx, req, order.id);
  });
  ok(res, await loadDetail(req.params.id), removed ? `${removed} removed.` : "Order updated.");
});

// Sends every unsent item as one round (one kitchen ticket). Without the kitchen module
// items go straight to SERVED.
export const send = handle(async (req, res) => {
  const kitchen = req.business.modules.includes("kitchen");
  const count = await withOpenOrder(req, async (tx, order) => {
    const pending = order.items.filter((i) => i.status === "PENDING");
    if (pending.length === 0) throw new TxError(400, "Nothing new to send.");
    const round = Math.max(0, ...order.items.map((i) => i.round || 0)) + 1;
    const now = new Date();
    for (const i of pending) {
      const product = await tx.product.findFirst({ where: { id: i.productId, active: true } });
      if (!product) throw new TxError(400, `${i.name} is no longer sold. Remove it first.`);
      await takeStock(tx, req, product, i.qty, `Order #${order.number} (${order.label})`);
      await tx.orderItem.update({
        where: { id: i.id },
        data: { status: kitchen ? "COOKING" : "SERVED", round, sentAt: now, servedAt: kitchen ? null : now },
      });
    }
    return pending.reduce((a, i) => a + i.qty, 0);
  });
  ok(res, await loadDetail(req.params.id), kitchen ? `${count} item(s) sent to the kitchen.` : `${count} item(s) confirmed.`);
});

const STATUS_MESSAGE = { COOKING: "Back to cooking.", READY: "Marked ready.", SERVED: "Marked served." };

// The kitchen marks dishes ready, waiters mark them served (or undo a step).
export const setStatus = handle(async (req, res) => {
  const status = req.body.status;
  if (!STATUS_MESSAGE[status]) throw httpError(400, "Unknown status.");
  const ids = Array.isArray(req.body.itemIds) ? req.body.itemIds.map(String) : [];
  await withOpenOrder(req, async (tx, order) => {
    const items = order.items.filter((i) => ids.includes(i.id));
    if (items.length === 0 || items.length !== new Set(ids).size) throw new TxError(404, "Those items aren't on this order.");
    if (items.some((i) => i.status === "PENDING")) throw new TxError(400, "Send these items to the kitchen first.");
    const now = new Date();
    for (const i of items) {
      await tx.orderItem.update({
        where: { id: i.id },
        data: {
          status,
          readyAt: status === "COOKING" ? null : i.readyAt || now,
          servedAt: status === "SERVED" ? now : null,
        },
      });
    }
  });
  ok(res, await loadDetail(req.params.id), STATUS_MESSAGE[status]);
});

// Pay the whole bill (no items given) or chosen items, e.g. one guest's share.
export const pay = handle(async (req, res) => {
  const business = req.business;
  let closed = false;
  const sale = await withOpenOrder(req, async (tx, order) => {
    let picks;
    if (Array.isArray(req.body.items)) {
      picks = req.body.items.map((r) => {
        const item = order.items.find((i) => i.id === str(r.id));
        if (!item) throw new TxError(400, "An item you picked isn't on this order.");
        if (item.status === "PENDING") throw new TxError(400, `${item.name} hasn't been sent yet, so it can't be paid.`);
        const qty = Math.floor(num(r.qty));
        if (qty < 1 || qty > item.qty - item.paidQty) throw new TxError(400, `Only ${item.qty - item.paidQty} of ${item.name} left to pay.`);
        return { item, qty };
      });
      if (new Set(picks.map((p) => p.item.id)).size !== picks.length) throw new TxError(400, "Pick each item once.");
    } else {
      const pending = order.items.filter((i) => i.status === "PENDING").length;
      if (pending) throw new TxError(400, `Send or remove the ${pending} item(s) not sent yet before taking the full bill.`);
      picks = order.items.filter((i) => i.qty > i.paidQty).map((item) => ({ item, qty: item.qty - item.paidQty }));
    }
    if (picks.length === 0) throw new TxError(400, "There is nothing left to pay on this order.");

    const costs = await tx.product.findMany({
      where: { id: { in: [...new Set(picks.map((p) => p.item.productId))] } },
      select: { id: true, cost: true },
    });
    const merged = new Map();
    for (const { item, qty } of picks) {
      const unitPrice = Number(item.unitPrice);
      const key = `${item.productId}|${unitPrice}`;
      if (!merged.has(key)) {
        const cost = costs.find((c) => c.id === item.productId)?.cost ?? 0;
        merged.set(key, { productId: item.productId, name: item.name, unitPrice, unitCost: Number(cost), qty: 0 });
      }
      merged.get(key).qty += qty;
    }
    const lines = [...merged.values()];
    const sums = totals(business, lines, req.body.discount);
    const payment = settle(sums.total, req.body.payments);
    const created = await insertSale(tx, {
      business,
      userId: req.user.id,
      lines,
      sums,
      payment,
      customerName: `${order.label} · order #${order.number}`,
      orderId: order.id,
    });
    for (const { item, qty } of picks) {
      await tx.orderItem.update({ where: { id: item.id }, data: { paidQty: { increment: qty } } });
    }
    closed = await closeIfSettled(tx, req, order.id);
    return created;
  });
  const detail = await loadDetail(req.params.id);
  ok(
    res,
    { order: detail, sale: saleDetail(sale) },
    closed ? `Order #${detail.number} paid in full.` : `Receipt #${sale.receiptNo} paid. The rest of the bill is still open.`,
  );
});

// Owner/manager only, and only before any payment: sent items go back into stock.
export const voidOrder = handle(async (req, res) => {
  const reason = str(req.body.reason);
  await withOpenOrder(req, async (tx, order) => {
    if (order.items.some((i) => i.paidQty > 0)) {
      throw new TxError(400, "Part of this bill is already paid, so it can't be voided. Remove the unpaid items instead.");
    }
    const sent = order.items.filter((i) => i.status !== "PENDING");
    const products = await tx.product.findMany({ where: { id: { in: sent.map((i) => i.productId) } } });
    for (const i of sent) {
      await returnStock(tx, req, products.find((p) => p.id === i.productId), i.qty, `Voided order #${order.number}`);
    }
    await tx.order.update({
      where: { id: order.id },
      data: { status: "VOID", closedAt: new Date(), closedById: req.user.id, note: [order.note, reason].filter(Boolean).join(" · ") },
    });
  });
  const o = await prisma.order.findUnique({ where: { id: req.params.id }, include: ORDER_SUMMARY_INCLUDE });
  ok(res, orderSummary(o), `Order #${o.number} voided and stock returned.`);
});

// The kitchen screen: one ticket per order and send round, oldest first.
export const kitchen = handle(async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { businessId: req.business.id, status: "OPEN", items: { some: { status: { in: ["COOKING", "READY"] } } } },
    include: {
      openedBy: WHO,
      items: { where: { status: { in: ["COOKING", "READY"] } }, orderBy: { createdAt: "asc" } },
    },
  });
  const tickets = [];
  for (const o of orders) {
    const rounds = new Map();
    for (const i of o.items) {
      if (!rounds.has(i.round)) rounds.set(i.round, []);
      rounds.get(i.round).push(i);
    }
    for (const [round, items] of rounds) {
      tickets.push({
        key: `${o.id}:${round}`,
        orderId: o.id,
        orderNumber: o.number,
        label: o.label,
        guests: o.guests,
        round,
        sentAt: items.reduce((min, i) => (i.sentAt < min ? i.sentAt : min), items[0].sentAt),
        waiterName: o.openedBy?.fullName || "Unknown",
        ready: items.every((i) => i.status === "READY"),
        items: items.map((i) => ({ id: i.id, name: i.name, qty: i.qty, note: i.note, status: i.status })),
      });
    }
  }
  ok(res, tickets.sort((a, b) => new Date(a.sentAt) - new Date(b.sentAt)));
});

// For the dashboard: open orders, what's still due, and what the kitchen is doing.
export async function openOrdersStats(business) {
  if (!business.modules.includes("tables")) return null;
  const orders = await prisma.order.findMany({
    where: { businessId: business.id, status: "OPEN" },
    include: ORDER_SUMMARY_INCLUDE,
  });
  const rows = orders.map(orderSummary);
  return {
    count: rows.length,
    due: round2(rows.reduce((a, o) => a + o.due, 0)),
    cooking: rows.reduce((a, o) => a + o.cookingCount, 0),
    ready: rows.reduce((a, o) => a + o.readyCount, 0),
  };
}
