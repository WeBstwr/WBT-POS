import prisma from "../utils/prisma.js";
import { dayKey, handle, ok, parseDay, round2, startOfDay } from "../utils/http.js";

export const summary = handle(async (req, res) => {
  const from = parseDay(req.query.from) || startOfDay(Date.now() - 6 * 86400000);
  const to = parseDay(req.query.to) || startOfDay(new Date());
  const toEnd = new Date(to.getTime() + 86400000);

  const sales = await prisma.sale.findMany({
    where: { businessId: req.business.id, createdAt: { gte: from, lt: toEnd } },
    include: { items: true, payments: true, cashier: { select: { fullName: true } } },
  });
  const done = sales.filter((s) => s.status === "COMPLETED");
  const refunded = sales.filter((s) => s.status === "REFUNDED");
  const N = Number;

  const revenue = round2(done.reduce((a, s) => a + N(s.total), 0));
  const netSales = round2(done.reduce((a, s) => a + N(s.subtotal) - N(s.discount), 0));
  const cost = round2(done.reduce((a, s) => a + s.items.reduce((b, i) => b + N(i.unitCost) * i.qty, 0), 0));

  // change is handed back out of cash, so methods add up to revenue
  const byMethod = { CASH: 0, MPESA: 0, CARD: 0 };
  done.forEach((s) => {
    let change = N(s.change);
    s.payments.forEach((p) => {
      let amt = N(p.amount);
      if (p.method === "CASH" && change > 0) {
        const take = Math.min(change, amt);
        amt -= take;
        change -= take;
      }
      byMethod[p.method] = round2(byMethod[p.method] + amt);
    });
  });

  const days = [];
  for (let d = new Date(from); d < toEnd; d.setDate(d.getDate() + 1)) days.push({ date: dayKey(d), revenue: 0, sales: 0 });
  const dayIndex = Object.fromEntries(days.map((d, i) => [d.date, i]));
  done.forEach((s) => {
    const i = dayIndex[dayKey(s.createdAt)];
    if (i !== undefined) {
      days[i].revenue = round2(days[i].revenue + N(s.total));
      days[i].sales += 1;
    }
  });

  const prod = {};
  const cash = {};
  done.forEach((s) => {
    s.items.forEach((i) => {
      const key = i.productId || `name:${i.name}`; // lines without a product (room nights) group by name
      prod[key] = prod[key] || { productId: i.productId, name: i.name, qty: 0, revenue: 0 };
      prod[key].qty += i.qty;
      prod[key].revenue = round2(prod[key].revenue + N(i.lineTotal));
    });
    cash[s.cashierId] = cash[s.cashierId] || { cashierId: s.cashierId, name: s.cashier?.fullName || "Unknown", sales: 0, revenue: 0 };
    cash[s.cashierId].sales += 1;
    cash[s.cashierId].revenue = round2(cash[s.cashierId].revenue + N(s.total));
  });

  ok(res, {
    from: dayKey(from),
    to: dayKey(to),
    totals: {
      revenue,
      sales: done.length,
      items: done.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
      avgSale: done.length ? round2(revenue / done.length) : 0,
      grossProfit: round2(netSales - cost),
      discounts: round2(done.reduce((a, s) => a + N(s.discount), 0)),
      tax: round2(done.reduce((a, s) => a + N(s.tax), 0)),
      refunds: refunded.length,
      refundedAmount: round2(refunded.reduce((a, s) => a + N(s.total), 0)),
    },
    byMethod: Object.entries(byMethod).map(([method, amount]) => ({ method, amount })),
    byDay: days,
    topProducts: Object.values(prod).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    byCashier: Object.values(cash).sort((a, b) => b.revenue - a.revenue),
  });
});
