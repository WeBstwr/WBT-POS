import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { product as serialize } from "../utils/serialize.js";
import { buildRecommendations } from "../utils/recommendations.js";

const INCLUDE = { category: { select: { name: true } } };

async function findProduct(req) {
  const p = await prisma.product.findFirst({ where: { id: str(req.body.productId), businessId: req.business.id } });
  if (!p) throw httpError(404, "Product not found.");
  return p;
}

export const recommendations = handle(async (req, res) => {
  ok(res, await buildRecommendations(req.business.id));
});

export const restock = handle(async (req, res) => {
  const p = await findProduct(req);
  const qty = Math.floor(num(req.body.qty));
  if (qty <= 0) throw httpError(400, "Quantity must be at least 1.");
  let supplierId = req.body.supplierId || null;
  if (supplierId) {
    const s = await prisma.supplier.findFirst({ where: { id: supplierId, businessId: req.business.id } });
    if (!s) throw httpError(400, "That supplier doesn't exist.");
  }
  const data = { stockQty: { increment: qty } };
  if (req.body.cost !== undefined && req.body.cost !== "" && num(req.body.cost, -1) >= 0) data.cost = round2(num(req.body.cost));
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.product.update({ where: { id: p.id }, data, include: INCLUDE });
    await tx.stockMovement.create({
      data: { businessId: req.business.id, productId: p.id, userId: req.user.id, type: "RESTOCK", qty, supplierId, note: str(req.body.note) },
    });
    return u;
  });
  ok(res, serialize(updated), `Added ${qty} ${p.unit} of ${p.name}.`);
});

export const adjust = handle(async (req, res) => {
  const p = await findProduct(req);
  const newQty = Math.floor(num(req.body.newQty, -1));
  if (newQty < 0) throw httpError(400, "Counted quantity must be 0 or more.");
  const diff = newQty - p.stockQty;
  if (diff === 0) {
    const same = await prisma.product.findUnique({ where: { id: p.id }, include: INCLUDE });
    return ok(res, serialize(same), "No change: stock already matches.");
  }
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.product.update({ where: { id: p.id }, data: { stockQty: newQty }, include: INCLUDE });
    await tx.stockMovement.create({
      data: { businessId: req.business.id, productId: p.id, userId: req.user.id, type: "ADJUSTMENT", qty: diff, note: str(req.body.note) || "Stock count" },
    });
    return u;
  });
  ok(res, serialize(updated), "Stock updated.");
});

export const movements = handle(async (req, res) => {
  const list = await prisma.stockMovement.findMany({
    where: { businessId: req.business.id, productId: req.query.productId || undefined },
    include: {
      product: { select: { name: true } },
      user: { select: { fullName: true } },
      supplier: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  ok(
    res,
    list.map(({ product, user, supplier, ...m }) => ({
      ...m,
      productName: product?.name || "Deleted product",
      userName: user?.fullName || "Unknown",
      supplierName: supplier?.name || null,
    })),
  );
});
