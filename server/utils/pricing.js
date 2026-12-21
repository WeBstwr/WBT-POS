// Happy-hour pricing. Mirror of client/src/utils/pricing.js: keep the two in step.
// rule: { id, name, percentOff, days: [0-6, Sun=0], startTime "HH:MM", endTime "HH:MM", categoryIds: [], active }

const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};

// Is the rule running at `now`? Handles windows that cross midnight (e.g. 22:00-02:00):
// the part after midnight belongs to the day the window started.
export function isRuleActive(rule, now = new Date()) {
  if (!rule.active) return false;
  const start = toMin(rule.startTime);
  const end = toMin(rule.endTime);
  const t = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  const yesterday = (today + 6) % 7;
  if (start === end) return rule.days.includes(today); // all day
  if (start < end) return rule.days.includes(today) && t >= start && t < end;
  return (rule.days.includes(today) && t >= start) || (rule.days.includes(yesterday) && t < end);
}

const appliesTo = (rule, product) =>
  !rule.categoryIds?.length || (product.categoryId && rule.categoryIds.includes(product.categoryId));

// Best (lowest) price for a product right now, plus the rule that gave it.
export function priceFor(product, rules, now = new Date()) {
  const base = Number(product.price);
  let best = null;
  for (const r of rules) {
    if (!isRuleActive(r, now) || !appliesTo(r, product)) continue;
    const price = Math.round(base * (100 - Number(r.percentOff))) / 100;
    if (!best || price < best.price) best = { price, rule: r };
  }
  if (!best || best.price >= base) return { price: base, happyHour: null };
  return {
    price: best.price,
    happyHour: { id: best.rule.id, name: best.rule.name, percentOff: Number(best.rule.percentOff), startTime: best.rule.startTime, endTime: best.rule.endTime },
  };
}

// Switched-on rules for a business, or none when the module is off.
export async function loadRules(prisma, business) {
  if (!business.modules.includes("happyHour")) return [];
  const rules = await prisma.happyHour.findMany({ where: { businessId: business.id, active: true } });
  return rules.map((r) => ({ ...r, percentOff: Number(r.percentOff) }));
}
