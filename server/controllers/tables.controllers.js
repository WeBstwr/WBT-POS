import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, str } from "../utils/http.js";
import { TxError, inTransaction } from "../utils/stock.js";
import { ORDER_SUMMARY_INCLUDE, orderSummary } from "./orders.controllers.js";

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

const tableRow = (t, order = null) => ({
  id: t.id,
  businessId: t.businessId,
  name: t.name,
  seats: t.seats,
  area: t.area,
  createdAt: t.createdAt,
  order: order ? orderSummary(order) : null,
});

function readTable(body, existing = {}) {
  const name = body.name !== undefined ? str(body.name) : existing.name;
  if (!name) throw httpError(400, "Give the table a name, like T1 or Table 1.");
  const seats = body.seats !== undefined ? Math.floor(num(body.seats, 0)) : existing.seats ?? 4;
  if (seats < 1 || seats > 50) throw httpError(400, "Seats must be between 1 and 50.");
  const area = body.area !== undefined ? str(body.area) : existing.area || "";
  return { name, seats, area };
}

async function assertFreeName(businessId, name, exceptId) {
  const clash = await prisma.diningTable.findFirst({
    where: { businessId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
  });
  if (clash) throw httpError(409, `There is already a table called "${name}".`);
}

async function findTable(req) {
  const t = await prisma.diningTable.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!t) throw httpError(404, "Table not found.");
  return t;
}

const openOrderOn = (tableId) =>
  prisma.order.findFirst({ where: { tableId, status: "OPEN" }, include: ORDER_SUMMARY_INCLUDE });

// Every table with its open order, if any, for the floor plan.
export const list = handle(async (req, res) => {
  const [tables, open] = await Promise.all([
    prisma.diningTable.findMany({ where: { businessId: req.business.id } }),
    prisma.order.findMany({
      where: { businessId: req.business.id, status: "OPEN", tableId: { not: null } },
      include: ORDER_SUMMARY_INCLUDE,
    }),
  ]);
  ok(res, tables.sort(byName).map((t) => tableRow(t, open.find((o) => o.tableId === t.id))));
});

export const create = handle(async (req, res) => {
  const data = readTable(req.body);
  await assertFreeName(req.business.id, data.name);
  const t = await prisma.diningTable.create({ data: { businessId: req.business.id, ...data } });
  ok(res, tableRow(t), `${t.name} added.`);
});

export const update = handle(async (req, res) => {
  const existing = await findTable(req);
  const data = readTable(req.body, existing);
  await assertFreeName(req.business.id, data.name, existing.id);
  const t = await prisma.diningTable.update({ where: { id: existing.id }, data });
  // the open order shows the table's current name
  await prisma.order.updateMany({ where: { tableId: t.id, status: "OPEN" }, data: { label: t.name } });
  ok(res, tableRow(t, await openOrderOn(t.id)), "Table saved.");
});

// Past orders keep their label; their tableId is cleared by the foreign key.
// Locks the table row, as opening an order does, so nobody seats guests at it mid-delete.
export const remove = handle(async (req, res) => {
  const t = await findTable(req);
  await inTransaction(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM dining_tables WHERE id = ${t.id} FOR UPDATE`;
    const open = await tx.order.findFirst({ where: { tableId: t.id, status: "OPEN" } });
    if (open) throw new TxError(400, `${t.name} has an open order. Close or move it first.`);
    await tx.diningTable.delete({ where: { id: t.id } });
  });
  ok(res, null, `${t.name} removed.`);
});
