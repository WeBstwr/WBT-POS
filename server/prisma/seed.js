// Demo data: owner demo@wbtpos.com / demo1234, cashier cashier@wbtpos.com / demo1234.
// Safe to re-run: each demo business is created only if it isn't there yet.
import { config } from "dotenv";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";

config();
const prisma = new PrismaClient();

async function demoUser(email, fullName, phone) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  const password = await bcrypt.hash("demo1234", 10);
  return prisma.user.create({ data: { fullName, email, phone, password } });
}

async function main() {
  const owner = await demoUser("demo@wbtpos.com", "Demo Owner", "0700000000");
  const cashier = await demoUser("cashier@wbtpos.com", "Jane Cashier", "0711111111");
  const has = async (name) => Boolean(await prisma.business.findFirst({ where: { ownerId: owner.id, name } }));

  if (await has("Demo Mart")) console.log("Demo Mart already present, skipping.");
  else await seedMart(owner, cashier);
  if (await has("Demo Lounge")) console.log("Demo Lounge already present, skipping.");
  else await seedLounge(owner, cashier);
}

async function seedMart(owner, cashier) {

  const business = await prisma.business.create({
    data: {
      name: "Demo Mart",
      type: "SHOP",
      phone: "0700000000",
      address: "Moi Avenue, Nairobi",
      receiptFooter: "Thank you for shopping with us!",
      modules: ["sales", "products", "inventory", "suppliers", "staff", "reports"],
      setupStep: "done",
      setupCompleted: true,
      ownerId: owner.id,
      memberships: {
        create: [
          { userId: owner.id, role: "OWNER" },
          { userId: cashier.id, role: "CASHIER" },
        ],
      },
    },
  });
  const bid = business.id;

  const cats = {};
  for (const name of ["Groceries", "Beverages", "Household", "Snacks"]) {
    cats[name] = (await prisma.category.create({ data: { businessId: bid, name } })).id;
  }
  await prisma.supplier.create({
    data: { businessId: bid, name: "Bidco Distributors", phone: "0722000000", email: "orders@bidco.example", notes: "Delivers Tuesdays" },
  });

  const rows = [
    ["Unga Maize Flour 2kg", "Groceries", 210, 180, 40, 10, "pcs", "6161100000011"],
    ["Sugar 1kg", "Groceries", 160, 140, 9, 10, "pcs", "6161100000028"],
    ["Rice Pishori 1kg", "Groceries", 220, 185, 25, 8, "pcs", "6161100000035"],
    ["Cooking Oil 1L", "Groceries", 340, 300, 6, 6, "pcs", "6161100000042"],
    ["Milk 500ml", "Beverages", 65, 52, 30, 20, "pcs", "6161100000059"],
    ["Soda 500ml", "Beverages", 80, 60, 48, 24, "pcs", "6161100000066"],
    ["Mineral Water 1L", "Beverages", 70, 45, 0, 12, "pcs", "6161100000073"],
    ["Bar Soap", "Household", 120, 95, 22, 10, "pcs", "6161100000080"],
    ["Tissue Paper 4-pack", "Household", 180, 150, 14, 6, "pack", "6161100000097"],
    ["Bread 400g", "Snacks", 65, 55, 12, 15, "pcs", "6161100000103"],
    ["Crisps 100g", "Snacks", 100, 70, 35, 10, "pcs", "6161100000110"],
    ["Eggs (tray)", "Groceries", 450, 390, 8, 4, "tray", "6161100000127"],
  ];
  const products = [];
  for (const [name, cat, price, cost, stockQty, reorderLevel, unit, barcode] of rows) {
    products.push(
      await prisma.product.create({
        data: { businessId: bid, categoryId: cats[cat], name, price, cost, stockQty, reorderLevel, unit, barcode },
      }),
    );
  }

  // 14 days of history (deterministic pseudo-random)
  let r = 7;
  const rand = () => {
    r = (r * 9301 + 49297) % 233280;
    return r / 233280;
  };
  let counter = 0;
  for (let day = 13; day >= 0; day--) {
    const count = 4 + Math.floor(rand() * 5);
    const times = Array.from({ length: count }, () => {
      const t = new Date();
      t.setDate(t.getDate() - day);
      t.setHours(8 + Math.floor(rand() * 11), Math.floor(rand() * 60), 0, 0);
      return t;
    })
      .filter((t) => t <= new Date())
      .sort((a, b) => a - b);

    for (const when of times) {
      const lines = [];
      const n = 1 + Math.floor(rand() * 3);
      for (let l = 0; l < n; l++) {
        const p = products[Math.floor(rand() * products.length)];
        if (lines.some((x) => x.p.id === p.id)) continue;
        lines.push({ p, qty: 1 + Math.floor(rand() * 2) });
      }
      const subtotal = lines.reduce((a, x) => a + Number(x.p.price) * x.qty, 0);
      const roll = rand();
      const method = roll < 0.5 ? "MPESA" : roll < 0.85 ? "CASH" : "CARD";
      counter += 1;
      await prisma.sale.create({
        data: {
          businessId: bid,
          receiptNo: counter,
          cashierId: rand() < 0.5 ? owner.id : cashier.id,
          subtotal,
          total: subtotal,
          amountPaid: subtotal,
          createdAt: when,
          items: {
            create: lines.map((x) => ({
              productId: x.p.id,
              name: x.p.name,
              unitPrice: x.p.price,
              unitCost: x.p.cost,
              qty: x.qty,
              lineTotal: Number(x.p.price) * x.qty,
            })),
          },
          payments: { create: [{ method, amount: subtotal, reference: method === "MPESA" ? `QX${counter}A7` : "" }] },
        },
      });
      await prisma.stockMovement.createMany({
        data: lines.map((x) => ({
          businessId: bid,
          productId: x.p.id,
          userId: owner.id,
          type: "SALE",
          qty: -x.qty,
          note: `Receipt #${counter}`,
          createdAt: when,
        })),
      });
    }
  }
  await prisma.business.update({ where: { id: bid }, data: { receiptCounter: counter } });
  console.log(`Seeded Demo Mart with ${products.length} products and ${counter} sales.`);
}

// A bar with a happy hour and one open tab.
async function seedLounge(owner, cashier) {
  const business = await prisma.business.create({
    data: {
      name: "Demo Lounge",
      type: "CLUB",
      phone: "0700000001",
      address: "Westlands, Nairobi",
      receiptFooter: "Cheers! Drink responsibly.",
      modules: ["sales", "products", "inventory", "suppliers", "staff", "reports", "tabs", "happyHour"],
      setupStep: "done",
      setupCompleted: true,
      ownerId: owner.id,
      memberships: {
        create: [
          { userId: owner.id, role: "OWNER" },
          { userId: cashier.id, role: "CASHIER" },
        ],
      },
    },
  });
  const bid = business.id;
  const cats = {};
  for (const name of ["Beer", "Spirits", "Soft drinks"]) {
    cats[name] = (await prisma.category.create({ data: { businessId: bid, name } })).id;
  }
  const drinks = [
    ["Tusker Lager 500ml", "Beer", 300, 190, 96, 24, "bottle"],
    ["Guinness 500ml", "Beer", 350, 230, 48, 24, "bottle"],
    ["White Cap 500ml", "Beer", 300, 190, 60, 24, "bottle"],
    ["Jameson (tot)", "Spirits", 400, 180, 70, 20, "tot"],
    ["Gilbey's Gin (tot)", "Spirits", 250, 90, 80, 20, "tot"],
    ["Coca-Cola 300ml", "Soft drinks", 100, 45, 40, 12, "bottle"],
    ["Water 500ml", "Soft drinks", 80, 30, 36, 12, "bottle"],
  ];
  const products = [];
  for (const [name, cat, price, cost, stockQty, reorderLevel, unit] of drinks) {
    products.push(
      await prisma.product.create({
        data: { businessId: bid, categoryId: cats[cat], name, price, cost, stockQty, reorderLevel, unit },
      }),
    );
  }
  await prisma.happyHour.create({
    data: {
      businessId: bid, name: "Happy hour", percentOff: 20, days: [1, 2, 3, 4, 5],
      startTime: "17:00", endTime: "19:00", categoryIds: [cats.Beer],
    },
  });

  // drinks on the open tab have already been poured
  const openedAt = new Date(Date.now() - 45 * 60000);
  const poured = [[products[0], 3], [products[3], 2]];
  for (const [p, qty] of poured) {
    await prisma.product.update({ where: { id: p.id }, data: { stockQty: { decrement: qty } } });
    await prisma.stockMovement.create({
      data: { businessId: bid, productId: p.id, userId: cashier.id, type: "SALE", qty: -qty, note: "Tab: Table 4", createdAt: openedAt },
    });
  }
  await prisma.tab.create({
    data: {
      businessId: bid,
      name: "Table 4",
      openedById: cashier.id,
      openedAt,
      items: {
        create: poured.map(([p, qty]) => ({
          productId: p.id, name: p.name, unitPrice: p.price, qty, addedById: cashier.id, createdAt: openedAt, lastAddedAt: openedAt,
        })),
      },
    },
  });
  console.log(`Seeded Demo Lounge with ${products.length} drinks, a happy hour and an open tab.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
