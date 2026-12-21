import bcrypt from "bcrypt";
import prisma from "../utils/prisma.js";
import { handle, httpError, ok, str } from "../utils/http.js";

const ORDER = { OWNER: 0, MANAGER: 1, CASHIER: 2 };

const row = (m) => ({
  id: m.id,
  userId: m.user.id,
  fullName: m.user.fullName,
  email: m.user.email,
  phone: m.user.phone,
  role: m.role,
  active: m.active,
  createdAt: m.createdAt,
});

function assertCanAssign(actorRole, targetRole) {
  if (!["MANAGER", "CASHIER"].includes(targetRole)) throw httpError(400, "Role must be Manager or Cashier.");
  if (actorRole === "MANAGER" && targetRole !== "CASHIER") throw httpError(403, "Managers can only add cashiers.");
}

// Loads a membership the current user is allowed to change.
async function findManageable(req) {
  const m = await prisma.membership.findFirst({
    where: { id: req.params.id, businessId: req.business.id },
    include: { user: true },
  });
  if (!m) throw httpError(404, "Staff member not found.");
  if (m.role === "OWNER") throw httpError(403, "The owner's account can't be changed here.");
  if (m.userId === req.user.id) throw httpError(403, "You can't change your own access.");
  if (req.role === "MANAGER" && m.role !== "CASHIER") throw httpError(403, "Managers can only manage cashiers.");
  return m;
}

export const list = handle(async (req, res) => {
  const list = await prisma.membership.findMany({ where: { businessId: req.business.id }, include: { user: true } });
  ok(res, list.map(row).sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.fullName.localeCompare(b.fullName)));
});

export const create = handle(async (req, res) => {
  const fullName = str(req.body.fullName);
  const email = str(req.body.email).toLowerCase();
  const phone = str(req.body.phone);
  const role = req.body.role || "CASHIER";
  assertCanAssign(req.role, role);
  if (!email) throw httpError(400, "Email is required.");

  let user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    const existing = await prisma.membership.findUnique({
      where: { userId_businessId: { userId: user.id, businessId: req.business.id } },
    });
    if (existing) throw httpError(409, "That person is already on your staff.");
  } else {
    if (!fullName) throw httpError(400, "Full name is required.");
    const password = req.body.password || "";
    if (password.length < 6) throw httpError(400, "Set a password of at least 6 characters.");
    user = await prisma.user.create({ data: { fullName, email, phone, password: await bcrypt.hash(password, 10) } });
  }
  const m = await prisma.membership.create({
    data: { userId: user.id, businessId: req.business.id, role },
    include: { user: true },
  });
  ok(res, row(m), `${user.fullName} added as ${role.toLowerCase()}.`);
});

export const update = handle(async (req, res) => {
  const m = await findManageable(req);
  const data = {};
  if (req.body.role !== undefined) {
    assertCanAssign(req.role, req.body.role);
    data.role = req.body.role;
  }
  if (req.body.active !== undefined) data.active = Boolean(req.body.active);
  const u = await prisma.membership.update({ where: { id: m.id }, data, include: { user: true } });
  ok(res, row(u), "Staff member updated.");
});

export const remove = handle(async (req, res) => {
  const m = await findManageable(req);
  await prisma.membership.delete({ where: { id: m.id } });
  ok(res, null, "Staff member removed.");
});
