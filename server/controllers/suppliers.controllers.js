import prisma from "../utils/prisma.js";
import { handle, httpError, ok, str } from "../utils/http.js";

function readBody(body, isNew) {
  const d = {};
  ["name", "phone", "email", "notes"].forEach((k) => {
    if (body[k] !== undefined) d[k] = str(body[k]);
  });
  if ((isNew || d.name !== undefined) && !d.name) throw httpError(400, "Supplier name is required.");
  return d;
}

async function findOwn(req) {
  const s = await prisma.supplier.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!s) throw httpError(404, "Supplier not found.");
  return s;
}

export const list = handle(async (req, res) => {
  ok(res, await prisma.supplier.findMany({ where: { businessId: req.business.id }, orderBy: { name: "asc" } }));
});

export const create = handle(async (req, res) => {
  const s = await prisma.supplier.create({ data: { ...readBody(req.body, true), businessId: req.business.id } });
  ok(res, s, "Supplier added.");
});

export const update = handle(async (req, res) => {
  const s = await findOwn(req);
  ok(res, await prisma.supplier.update({ where: { id: s.id }, data: readBody(req.body, false) }), "Supplier updated.");
});

export const remove = handle(async (req, res) => {
  const s = await findOwn(req);
  await prisma.supplier.delete({ where: { id: s.id } }); // movements keep qty, supplierId set null
  ok(res, null, "Supplier deleted.");
});
