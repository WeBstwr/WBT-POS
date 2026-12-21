import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, str } from "../utils/http.js";
import { publicBusiness } from "../utils/serialize.js";
import { BUSINESS_TYPES, cleanModules } from "../utils/businessTypes.js";
import { setAuthCookie } from "../utils/token.js";
import { myBusinesses } from "./auth.controllers.js";

export const listMine = handle(async (req, res) => {
  ok(res, await myBusinesses(req.user.id));
});

export const create = handle(async (req, res) => {
  const name = str(req.body.name);
  const type = req.body.type;
  if (!name) throw httpError(400, "Give your business a name.");
  if (!BUSINESS_TYPES[type]) throw httpError(400, "Pick a business type.");
  const business = await prisma.business.create({
    data: {
      name,
      type,
      modules: [...BUSINESS_TYPES[type].modules],
      ownerId: req.user.id,
      memberships: { create: { userId: req.user.id, role: "OWNER" } },
    },
  });
  setAuthCookie(res, { userId: req.user.id, businessId: business.id });
  ok(res, { business: publicBusiness(business), role: "OWNER" }, "Business created.");
});

export const getCurrent = handle(async (req, res) => {
  ok(res, publicBusiness(req.business));
});

export const updateCurrent = handle(async (req, res) => {
  const b = req.body;
  const data = {};
  if (b.name !== undefined) {
    if (!str(b.name)) throw httpError(400, "Business name can't be empty.");
    data.name = str(b.name);
  }
  ["phone", "address", "receiptFooter", "currency"].forEach((k) => {
    if (b[k] !== undefined) data[k] = str(b[k]);
  });
  if (b.taxRate !== undefined) {
    const rate = num(b.taxRate, -1);
    if (rate < 0 || rate > 100) throw httpError(400, "Tax rate must be between 0 and 100.");
    data.taxRate = rate;
  }
  if (Array.isArray(b.modules)) data.modules = cleanModules(b.modules);
  const business = await prisma.business.update({ where: { id: req.business.id }, data });
  ok(res, publicBusiness(business), "Settings saved.");
});

export const updateSetup = handle(async (req, res) => {
  const data = {};
  if (req.body.setupStep) data.setupStep = str(req.body.setupStep);
  if (req.body.setupCompleted !== undefined) data.setupCompleted = Boolean(req.body.setupCompleted);
  const business = await prisma.business.update({ where: { id: req.business.id }, data });
  ok(res, publicBusiness(business));
});
