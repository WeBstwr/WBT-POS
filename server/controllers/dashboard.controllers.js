import prisma from "../utils/prisma.js";
import { handle, ok, round2, startOfDay } from "../utils/http.js";
import { SALE_INCLUDE, saleSummary } from "../utils/serialize.js";
import { buildRecommendations } from "../utils/recommendations.js";
import { isRuleActive, loadRules } from "../utils/pricing.js";
import { openOrdersStats } from "./orders.controllers.js";
import { hotelStats } from "./rooms.controllers.js";

async function openTabs(business) {
  if (!business.modules.includes("tabs")) return null;
  const items = await prisma.tabItem.findMany({
    where: { tab: { businessId: business.id, status: "OPEN" } },
    select: { unitPrice: true, qty: true },
  });
  const count = await prisma.tab.count({ where: { businessId: business.id, status: "OPEN" } });
  return { count, total: round2(items.reduce((a, i) => a + Number(i.unitPrice) * i.qty, 0)) };
}

async function setupChecklist(business) {
  const bid = business.id;
  const [cats, products, members, sales] = await Promise.all([
    prisma.category.count({ where: { businessId: bid } }),
    prisma.product.count({ where: { businessId: bid } }),
    prisma.membership.count({ where: { businessId: bid } }),
    prisma.sale.count({ where: { businessId: bid } }),
  ]);
  return [
    { key: "details", label: "Add business contact details", done: Boolean(business.phone || business.address), to: "/app/settings" },
    { key: "categories", label: "Create product categories", done: cats > 0, to: "/app/products" },
    { key: "products", label: "Add your first products", done: products > 0, to: "/app/products" },
    { key: "staff", label: "Invite your staff", done: members > 1, to: "/app/staff", module: "staff" },
    { key: "sale", label: "Make your first sale", done: sales > 0, to: "/app/sell" },
  ].filter((i) => !i.module || business.modules.includes(i.module));
}

export const overview = handle(async (req, res) => {
  const business = req.business;
  const today = startOfDay(new Date());
  const yesterday = new Date(today.getTime() - 86400000);
  const base = { businessId: business.id };
  if (req.role === "CASHIER") base.cashierId = req.user.id;

  const [todays, yest, recent, productCount] = await Promise.all([
    prisma.sale.findMany({ where: { ...base, status: "COMPLETED", createdAt: { gte: today } }, include: { items: true } }),
    prisma.sale.aggregate({ where: { ...base, status: "COMPLETED", createdAt: { gte: yesterday, lt: today } }, _sum: { total: true } }),
    prisma.sale.findMany({ where: base, include: SALE_INCLUDE, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.product.count({ where: { businessId: business.id, active: true } }),
  ]);

  const revenue = round2(todays.reduce((a, s) => a + Number(s.total), 0));
  const recs =
    req.role === "CASHIER" || !business.modules.includes("inventory") ? [] : await buildRecommendations(business.id);
  const alerts = recs.filter((r) => r.status !== "ok");
  const rules = await loadRules(prisma, business);

  ok(res, {
    today: {
      revenue,
      sales: todays.length,
      items: todays.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
      avgSale: todays.length ? round2(revenue / todays.length) : 0,
    },
    yesterdayRevenue: round2(Number(yest._sum.total || 0)),
    recentSales: recent.map(saleSummary),
    recommendations: alerts.slice(0, 6),
    alertCount: alerts.length,
    productCount,
    openTabs: await openTabs(business),
    openOrders: await openOrdersStats(business),
    hotel: await hotelStats(business),
    happyHourNow: rules
      .filter((r) => isRuleActive(r))
      .map((r) => ({ name: r.name, percentOff: r.percentOff, startTime: r.startTime, endTime: r.endTime })),
    setup: req.role === "OWNER" ? { completed: business.setupCompleted, checklist: await setupChecklist(business) } : null,
  });
});
