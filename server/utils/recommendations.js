import prisma from "./prisma.js";
import { round2 } from "./http.js";

export const WINDOW_DAYS = 14;
const RANK = { out: 0, critical: 1, low: 2, ok: 3 };

// Smart low-stock: velocity over the last 14 days (sales minus refunds),
// days of cover left, a status and a suggested reorder quantity.
export async function buildRecommendations(businessId) {
  const since = new Date(Date.now() - WINDOW_DAYS * 86400000);
  const [products, moves] = await Promise.all([
    prisma.product.findMany({ where: { businessId, active: true, trackStock: true } }),
    prisma.stockMovement.groupBy({
      by: ["productId", "type"],
      where: { businessId, type: { in: ["SALE", "REFUND"] }, createdAt: { gte: since } },
      _sum: { qty: true },
    }),
  ]);

  const sold = {};
  moves.forEach((m) => {
    const q = Math.abs(m._sum.qty || 0);
    sold[m.productId] = (sold[m.productId] || 0) + (m.type === "SALE" ? q : -q);
  });

  return products
    .map((p) => {
      const avgDaily = Math.max(0, sold[p.id] || 0) / WINDOW_DAYS;
      const daysLeft = avgDaily > 0 ? p.stockQty / avgDaily : null;
      let status = "ok";
      if (p.stockQty <= 0) status = "out";
      else if (p.stockQty <= p.reorderLevel || (daysLeft !== null && daysLeft <= 3)) status = "critical";
      else if (daysLeft !== null && daysLeft <= 7) status = "low";
      const byVelocity = Math.ceil(avgDaily * WINDOW_DAYS - p.stockQty);
      const byLevel = p.reorderLevel * 2 - p.stockQty;
      return {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        stockQty: p.stockQty,
        reorderLevel: p.reorderLevel,
        avgDaily: round2(avgDaily),
        daysLeft: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
        status,
        suggestedReorder: status === "ok" ? 0 : Math.max(byVelocity, byLevel, 0),
      };
    })
    .sort((a, b) => RANK[a.status] - RANK[b.status] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
}
