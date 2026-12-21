// Demo data: owner demo@wbtpos.com / demo1234, cashier cashier@wbtpos.com / demo1234.
// Safe to re-run: it skips if the demo owner already exists.
import { config } from "dotenv";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";

config();
const prisma = new PrismaClient();

async function main() {
  if (await prisma.user.findUnique({ where: { email: "demo@wbtpos.com" } })) {
    console.log("Demo data already present, skipping.");
    return;
  }
  const password = await bcrypt.hash("demo1234", 10);
  const owner = await prisma.user.create({ data: { fullName: "Demo Owner", email: "demo@wbtpos.com", phone: "0700000000", password } });
  const cashier = await prisma.user.create({ data: { fullName: "Jane Cashier", email: "cashier@wbtpos.com", phone: "0711111111", password } });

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

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
