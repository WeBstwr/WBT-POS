import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { product as serialize } from "../utils/serialize.js";
import { loadRules } from "../utils/pricing.js";

const INCLUDE = { category: { select: { name: true } } };

function readBody(body, isNew) {
  const d = {};
  if (body.name !== undefined || isNew) d.name = str(body.name);
  if (body.categoryId !== undefined) d.categoryId = body.categoryId || null;
  if (body.sku !== undefined) d.sku = str(body.sku);
  if (body.barcode !== undefined) d.barcode = str(body.barcode);
  if (body.unit !== undefined) d.unit = str(body.unit) || "pcs";
  if (body.price !== undefined || isNew) d.price = round2(num(body.price, -1));
  if (body.cost !== undefined) d.cost = round2(num(body.cost, 0));
  if (body.reorderLevel !== undefined) d.reorderLevel = Math.max(0, Math.floor(num(body.reorderLevel)));
  if (body.trackStock !== undefined) d.trackStock = Boolean(body.trackStock);
  if (body.active !== undefined) d.active = Boolean(body.active);
  if (d.name !== undefined && !d.name) throw httpError(400, "Product name is required.");
  if (d.price !== undefined && !(d.price >= 0)) throw httpError(400, "Price must be 0 or more.");
  if (d.cost !== undefined && d.cost < 0) throw httpError(400, "Cost can't be negative.");
  return d;
}

async function checkRefs(businessId, d, exceptId) {
  if (d.categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: d.categoryId, businessId } });
    if (!cat) throw httpError(400, "That category doesn't exist.");
  }
  if (d.barcode) {
    const clash = await prisma.product.findFirst({
      where: { businessId, barcode: d.barcode, NOT: exceptId ? { id: exceptId } : undefined },
    });
    if (clash) throw httpError(409, "Another product already uses that barcode.");
  }
}

export const list = handle(async (req, res) => {
  const search = str(req.query.search);
  const where = { businessId: req.business.id };
  if (req.query.includeInactive !== "true") where.active = true;
  if (req.query.categoryId) where.categoryId = req.query.categoryId;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { sku: { equals: search, mode: "insensitive" } },
      { barcode: search },
    ];
  }
  const [list, rules] = await Promise.all([
    prisma.product.findMany({ where, include: INCLUDE, orderBy: { name: "asc" } }),
    loadRules(prisma, req.business),
  ]);
  ok(res, list.map((p) => serialize(p, rules)));
});

export const create = handle(async (req, res) => {
  const d = readBody(req.body, true);
  await checkRefs(req.business.id, d);
  const opening = Math.max(0, Math.floor(num(req.body.stockQty)));
  const p = await prisma.$transaction(async (tx) => {
    const created = await tx.product.create({
      data: { ...d, businessId: req.business.id, stockQty: opening },
      include: INCLUDE,
    });
    if (opening > 0) {
      await tx.stockMovement.create({
        data: { businessId: req.business.id, productId: created.id, userId: req.user.id, type: "ADJUSTMENT", qty: opening, note: "Opening stock" },
      });
    }
    return created;
  });
  ok(res, serialize(p), "Product added.");
});

export const update = handle(async (req, res) => {
  const existing = await prisma.product.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!existing) throw httpError(404, "Product not found.");
  const d = readBody(req.body, false);
  await checkRefs(req.business.id, d, existing.id);
  const p = await prisma.product.update({ where: { id: existing.id }, data: d, include: INCLUDE });
  ok(res, serialize(p), "Product updated.");
});

export const archive = handle(async (req, res) => {
  const existing = await prisma.product.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!existing) throw httpError(404, "Product not found.");
  await prisma.product.update({ where: { id: existing.id }, data: { active: false } });
  ok(res, null, "Product archived.");
});
