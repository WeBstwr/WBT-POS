import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { saleDetail } from "../utils/serialize.js";
import { loadRules, priceFor } from "../utils/pricing.js";
import { insertSale, settle, totals } from "../utils/sales.js";

// A cashier may take back only their own items, and only shortly after adding them.
const CASHIER_EDIT_MINUTES = 10;
const STATUSES = ["OPEN", "CLOSED", "VOID"];

const TAB_INCLUDE = {
  openedBy: { select: { fullName: true } },
  closedBy: { select: { fullName: true } },
  sale: { select: { receiptNo: true } },
  items: { include: { addedBy: { select: { fullName: true } } }, orderBy: { createdAt: "asc" } },
};

const itemTotal = (i) => round2(Number(i.unitPrice) * i.qty);

function tabSummary(t) {
  return {
    id: t.id,
    name: t.name,
    note: t.note,
    status: t.status,
    openedAt: t.openedAt,
    closedAt: t.closedAt,
    openedByName: t.openedBy?.fullName || "Unknown",
    closedByName: t.closedBy?.fullName || null,
    itemCount: t.items.reduce((a, i) => a + i.qty, 0),
    total: round2(t.items.reduce((a, i) => a + itemTotal(i), 0)),
    saleId: t.saleId,
    receiptNo: t.sale?.receiptNo ?? null,
  };
}

function tabDetail(t) {
  return {
    ...tabSummary(t),
    items: t.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      name: i.name,
      unitPrice: Number(i.unitPrice),
      qty: i.qty,
      lineTotal: itemTotal(i),
      priceNote: i.priceNote,
      addedById: i.addedById,
      addedByName: i.addedBy?.fullName || "Unknown",
      createdAt: i.createdAt,
      lastAddedAt: i.lastAddedAt,
    })),
  };
}

class TabError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Runs fn inside a transaction holding a row lock on the tab, so adds, closes and voids
// on the same tab happen one at a time.
async function withOpenTab(req, fn) {
  try {
    return await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw`SELECT id FROM tabs WHERE id = ${req.params.id} AND "businessId" = ${req.business.id} FOR UPDATE`;
      if (locked.length === 0) throw new TabError(404, "Tab not found.");
      const tab = await tx.tab.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (tab.status !== "OPEN") throw new TabError(400, "This tab is already closed.");
      return fn(tx, tab);
    });
  } catch (e) {
    if (e instanceof TabError) throw httpError(e.status, e.message);
    throw e;
  }
}

async function takeStock(tx, req, product, qty, note) {
  if (!product.trackStock) return;
  const r = await tx.product.updateMany({
    where: { id: product.id, stockQty: { gte: qty } },
    data: { stockQty: { decrement: qty } },
  });
  if (r.count === 0) {
    const fresh = await tx.product.findUnique({ where: { id: product.id } });
    throw new TabError(
      400,
      fresh.stockQty <= 0 ? `${product.name} is out of stock.` : `Only ${fresh.stockQty} ${product.unit} of ${product.name} left in stock.`,
    );
  }
  await tx.stockMovement.create({
    data: { businessId: req.business.id, productId: product.id, userId: req.user.id, type: "SALE", qty: -qty, note },
  });
}

async function returnStock(tx, req, product, qty, note) {
  if (!product || !product.trackStock || qty <= 0) return;
  await tx.product.update({ where: { id: product.id }, data: { stockQty: { increment: qty } } });
  await tx.stockMovement.create({
    data: { businessId: req.business.id, productId: product.id, userId: req.user.id, type: "REFUND", qty, note },
  });
}

const loadDetail = async (id) => tabDetail(await prisma.tab.findUnique({ where: { id }, include: TAB_INCLUDE }));

export const list = handle(async (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : "OPEN";
  const tabs = await prisma.tab.findMany({
    where: { businessId: req.business.id, status },
    include: TAB_INCLUDE,
    orderBy: status === "OPEN" ? { openedAt: "asc" } : { closedAt: "desc" },
    take: 200,
  });
  ok(res, tabs.map(tabSummary));
});

export const getOne = handle(async (req, res) => {
  const t = await prisma.tab.findFirst({ where: { id: req.params.id, businessId: req.business.id }, include: TAB_INCLUDE });
  if (!t) throw httpError(404, "Tab not found.");
  ok(res, tabDetail(t));
});

export const open = handle(async (req, res) => {
  const name = str(req.body.name);
  if (!name) throw httpError(400, "Give the tab a name, like a table number or the customer's name.");
  const clash = await prisma.tab.findFirst({
    where: { businessId: req.business.id, status: "OPEN", name: { equals: name, mode: "insensitive" } },
  });
  if (clash) throw httpError(409, `A tab called "${name}" is already open.`);
  const t = await prisma.tab.create({
    data: { businessId: req.business.id, name, note: str(req.body.note), openedById: req.user.id },
    include: TAB_INCLUDE,
  });
  ok(res, tabDetail(t), `Tab "${name}" opened.`);
});

// Stock leaves when the drink is poured; the price is locked at that moment.
export const addItem = handle(async (req, res) => {
  const qty = Math.floor(num(req.body.qty, 1));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  const product = await prisma.product.findFirst({
    where: { id: str(req.body.productId), businessId: req.business.id, active: true },
  });
  if (!product) throw httpError(400, "That product doesn't exist.");
  const { price, happyHour } = priceFor(product, await loadRules(prisma, req.business));

  await withOpenTab(req, async (tx, tab) => {
    await takeStock(tx, req, product, qty, `Tab: ${tab.name}`);
    const same = tab.items.find(
      (i) => i.productId === product.id && Number(i.unitPrice) === price && i.addedById === req.user.id,
    );
    if (same) {
      await tx.tabItem.update({ where: { id: same.id }, data: { qty: { increment: qty }, lastAddedAt: new Date() } });
    } else {
      await tx.tabItem.create({
        data: {
          tabId: tab.id,
          productId: product.id,
          name: product.name,
          unitPrice: price,
          qty,
          priceNote: happyHour ? `${happyHour.name} −${happyHour.percentOff}%` : "",
          addedById: req.user.id,
        },
      });
    }
  });
  const detail = await loadDetail(req.params.id);
  ok(res, detail, `${product.name} added to ${detail.name}.`);
});

export const setItemQty = handle(async (req, res) => {
  const qty = Math.floor(num(req.body.qty, -1));
  if (qty < 0) throw httpError(400, "Quantity can't be negative.");
  let removedName = null;

  await withOpenTab(req, async (tx, tab) => {
    const item = tab.items.find((i) => i.id === req.params.itemId);
    if (!item) throw new TabError(404, "That item isn't on this tab.");
    const product = await tx.product.findUnique({ where: { id: item.productId } });
    const diff = qty - item.qty;
    if (diff > 0) {
      if (!product || !product.active) throw new TabError(400, "That product is no longer sold.");
      await takeStock(tx, req, product, diff, `Tab: ${tab.name}`);
    } else if (diff < 0) {
      if (req.role === "CASHIER") {
        const fresh = Date.now() - new Date(item.lastAddedAt).getTime() <= CASHIER_EDIT_MINUTES * 60000;
        if (item.addedById !== req.user.id || !fresh) {
          throw new TabError(
            403,
            `Only a manager can remove items added more than ${CASHIER_EDIT_MINUTES} minutes ago or by someone else.`,
          );
        }
      }
      await returnStock(tx, req, product, -diff, `Removed from tab: ${tab.name}`);
    }
    if (qty === 0) {
      await tx.tabItem.delete({ where: { id: item.id } });
      removedName = item.name;
    } else if (diff !== 0) {
      await tx.tabItem.update({ where: { id: item.id }, data: { qty } });
    }
  });
  ok(res, await loadDetail(req.params.id), removedName ? `${removedName} removed.` : "Tab updated.");
});

// Turns the tab into one sale. Stock already left when items were added, so none is taken here.
export const close = handle(async (req, res) => {
  const business = req.business;
  const sale = await withOpenTab(req, async (tx, tab) => {
    if (tab.items.length === 0) throw new TabError(400, "This tab is empty. Void it instead.");
    const products = await tx.product.findMany({
      where: { id: { in: [...new Set(tab.items.map((i) => i.productId))] } },
      select: { id: true, cost: true },
    });
    const merged = new Map();
    for (const i of tab.items) {
      const unitPrice = Number(i.unitPrice);
      const key = `${i.productId}|${unitPrice}`;
      if (!merged.has(key)) {
        const cost = products.find((p) => p.id === i.productId)?.cost ?? 0;
        merged.set(key, { productId: i.productId, name: i.name, unitPrice, unitCost: Number(cost), qty: 0 });
      }
      merged.get(key).qty += i.qty;
    }
    const lines = [...merged.values()];
    const sums = totals(business, lines, req.body.discount);
    const payment = settle(sums.total, req.body.payments);
    const created = await insertSale(tx, { business, userId: req.user.id, lines, sums, payment, customerName: tab.name });
    await tx.tab.update({
      where: { id: tab.id },
      data: { status: "CLOSED", closedAt: created.createdAt, closedById: req.user.id, saleId: created.id },
    });
    return created;
  });
  const t = await prisma.tab.findUnique({ where: { id: req.params.id }, include: TAB_INCLUDE });
  ok(res, { tab: tabSummary(t), sale: saleDetail(sale) }, `Tab "${t.name}" closed.`);
});

export const voidTab = handle(async (req, res) => {
  const reason = str(req.body.reason);
  await withOpenTab(req, async (tx, tab) => {
    const products = await tx.product.findMany({ where: { id: { in: tab.items.map((i) => i.productId) } } });
    for (const i of tab.items) {
      await returnStock(tx, req, products.find((p) => p.id === i.productId), i.qty, `Voided tab: ${tab.name}`);
    }
    await tx.tab.update({
      where: { id: tab.id },
      data: {
        status: "VOID",
        closedAt: new Date(),
        closedById: req.user.id,
        note: [tab.note, reason].filter(Boolean).join(" · "),
      },
    });
  });
  const t = await prisma.tab.findUnique({ where: { id: req.params.id }, include: TAB_INCLUDE });
  ok(res, tabSummary(t), `Tab "${t.name}" voided and stock returned.`);
});
