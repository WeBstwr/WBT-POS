import prisma from "../utils/prisma.js";
import { handle, httpError, ok, str } from "../utils/http.js";

async function findOwn(req) {
  const cat = await prisma.category.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!cat) throw httpError(404, "Category not found.");
  return cat;
}

async function assertUnique(businessId, name, exceptId) {
  const clash = await prisma.category.findFirst({
    where: { businessId, name: { equals: name, mode: "insensitive" }, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (clash) throw httpError(409, `"${name}" already exists.`);
}

export const list = handle(async (req, res) => {
  const cats = await prisma.category.findMany({
    where: { businessId: req.business.id },
    include: { _count: { select: { products: { where: { active: true } } } } },
    orderBy: { name: "asc" },
  });
  ok(res, cats.map(({ _count, ...c }) => ({ ...c, productCount: _count.products })));
});

export const create = handle(async (req, res) => {
  const name = str(req.body.name);
  if (!name) throw httpError(400, "Category name is required.");
  await assertUnique(req.business.id, name);
  const cat = await prisma.category.create({ data: { businessId: req.business.id, name } });
  ok(res, { ...cat, productCount: 0 }, "Category added.");
});

export const rename = handle(async (req, res) => {
  const cat = await findOwn(req);
  const name = str(req.body.name);
  if (!name) throw httpError(400, "Category name is required.");
  await assertUnique(req.business.id, name, cat.id);
  ok(res, await prisma.category.update({ where: { id: cat.id }, data: { name } }), "Category renamed.");
});

export const remove = handle(async (req, res) => {
  const cat = await findOwn(req);
  await prisma.category.delete({ where: { id: cat.id } }); // products keep existing, categoryId set null
  ok(res, null, "Category deleted.");
});
