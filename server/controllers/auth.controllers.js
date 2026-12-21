import bcrypt from "bcrypt";
import prisma from "../utils/prisma.js";
import { handle, httpError, ok, str } from "../utils/http.js";
import { publicBusiness, publicUser } from "../utils/serialize.js";
import { clearAuthCookie, setAuthCookie } from "../utils/token.js";

export async function myBusinesses(userId) {
  const list = await prisma.membership.findMany({
    where: { userId, active: true },
    include: { business: true },
    orderBy: { createdAt: "asc" },
  });
  return list.map((m) => ({
    id: m.business.id,
    name: m.business.name,
    type: m.business.type,
    role: m.role,
    setupCompleted: m.business.setupCompleted,
  }));
}

export const register = handle(async (req, res) => {
  const fullName = str(req.body.fullName);
  const email = str(req.body.email).toLowerCase();
  const phone = str(req.body.phone);
  const password = req.body.password || "";
  if (!fullName || !email || !password) throw httpError(400, "Name, email and password are required.");
  if (password.length < 6) throw httpError(400, "Password must be at least 6 characters.");
  if (await prisma.user.findUnique({ where: { email } })) {
    throw httpError(409, "An account with that email already exists.");
  }
  const user = await prisma.user.create({
    data: { fullName, email, phone, password: await bcrypt.hash(password, 10) },
  });
  setAuthCookie(res, { userId: user.id });
  ok(res, { user: publicUser(user), businesses: [] }, "Account created.");
});

export const login = handle(async (req, res) => {
  const email = str(req.body.email).toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(req.body.password || "", user.password))) {
    throw httpError(400, "Wrong email or password.");
  }
  setAuthCookie(res, { userId: user.id });
  ok(res, { user: publicUser(user), businesses: await myBusinesses(user.id) }, "Welcome back!");
});

export const logout = handle(async (req, res) => {
  clearAuthCookie(res);
  ok(res, null, "Signed out.");
});

export const me = handle(async (req, res) => {
  let business = null;
  let role = null;
  if (req.session.businessId) {
    const m = await prisma.membership.findUnique({
      where: { userId_businessId: { userId: req.user.id, businessId: req.session.businessId } },
      include: { business: true },
    });
    if (m?.active) {
      business = publicBusiness(m.business);
      role = m.role;
    }
  }
  ok(res, { user: publicUser(req.user), business, role });
});

export const switchBusiness = handle(async (req, res) => {
  const businessId = str(req.body.businessId);
  const m = businessId
    ? await prisma.membership.findUnique({
        where: { userId_businessId: { userId: req.user.id, businessId } },
        include: { business: true },
      })
    : null;
  if (!m || !m.active) throw httpError(403, "You don't have access to that business.");
  setAuthCookie(res, { userId: req.user.id, businessId });
  ok(res, { business: publicBusiness(m.business), role: m.role });
});
