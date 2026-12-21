import prisma from "../utils/prisma.js";
import { handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { isRuleActive } from "../utils/pricing.js";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Validates a create/patch body merged over the existing rule.
async function readRule(businessId, body, existing = {}) {
  const r = {
    name: existing.name,
    percentOff: existing.percentOff === undefined ? undefined : Number(existing.percentOff),
    days: existing.days,
    startTime: existing.startTime,
    endTime: existing.endTime,
    categoryIds: existing.categoryIds || [],
    active: existing.active ?? true,
  };
  if (body.name !== undefined) r.name = str(body.name);
  if (body.percentOff !== undefined) r.percentOff = round2(num(body.percentOff, -1));
  if (body.days !== undefined) {
    r.days = [...new Set((Array.isArray(body.days) ? body.days : []).map(Number))]
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort();
  }
  if (body.startTime !== undefined) r.startTime = str(body.startTime);
  if (body.endTime !== undefined) r.endTime = str(body.endTime);
  if (body.categoryIds !== undefined) {
    const ids = (Array.isArray(body.categoryIds) ? body.categoryIds : []).map(String);
    const found = ids.length
      ? await prisma.category.findMany({ where: { businessId, id: { in: ids } }, select: { id: true } })
      : [];
    r.categoryIds = found.map((c) => c.id);
  }
  if (body.active !== undefined) r.active = Boolean(body.active);
  if (!r.name) throw httpError(400, "Give the happy hour a name.");
  if (!(r.percentOff > 0 && r.percentOff < 100)) throw httpError(400, "Discount must be between 1% and 99%.");
  if (!r.days?.length) throw httpError(400, "Pick at least one day.");
  if (!TIME_RE.test(r.startTime || "") || !TIME_RE.test(r.endTime || "")) throw httpError(400, "Times must look like 17:00.");
  return r;
}

async function rows(businessId, rules) {
  const cats = await prisma.category.findMany({ where: { businessId }, select: { id: true, name: true } });
  return rules.map((r) => {
    const rule = { ...r, percentOff: Number(r.percentOff) };
    return {
      ...rule,
      activeNow: isRuleActive(rule),
      categoryNames: r.categoryIds.map((id) => cats.find((c) => c.id === id)?.name).filter(Boolean),
    };
  });
}

async function findRule(req) {
  const r = await prisma.happyHour.findFirst({ where: { id: req.params.id, businessId: req.business.id } });
  if (!r) throw httpError(404, "Happy hour not found.");
  return r;
}

export const list = handle(async (req, res) => {
  const rules = await prisma.happyHour.findMany({ where: { businessId: req.business.id }, orderBy: { startTime: "asc" } });
  ok(res, await rows(req.business.id, rules));
});

export const create = handle(async (req, res) => {
  const data = await readRule(req.business.id, req.body);
  const r = await prisma.happyHour.create({ data: { ...data, businessId: req.business.id } });
  ok(res, (await rows(req.business.id, [r]))[0], "Happy hour saved.");
});

export const update = handle(async (req, res) => {
  const existing = await findRule(req);
  const data = await readRule(req.business.id, req.body, existing);
  const r = await prisma.happyHour.update({ where: { id: existing.id }, data });
  ok(res, (await rows(req.business.id, [r]))[0], "Happy hour updated.");
});

export const remove = handle(async (req, res) => {
  const existing = await findRule(req);
  await prisma.happyHour.delete({ where: { id: existing.id } });
  ok(res, null, "Happy hour deleted.");
});
