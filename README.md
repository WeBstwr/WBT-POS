# WBT POS

A multi-tenant point of sale for shops, bars, restaurants and hotels. Sign up, create a business,
pick its type, and a guided setup switches on the modules it needs. On top of a traditional
register, WBT POS watches sales and flags what's running low and how much to reorder.

Design and roadmap: [PLAN.md](PLAN.md).

**Stack:** React + Vite (JavaScript), native CSS, Zustand, plain `fetch` · Express + Node.js ·
PostgreSQL 16 + Prisma · JWT in an httpOnly cookie.

```
POS/
  client/    React app        → http://localhost:5173
  server/    Express API      → http://localhost:8001
  scripts/   database setup helpers
```

---

## 1. Create the database (one time)

WBT POS uses its **own** login and database, so nothing else on your PostgreSQL is touched:

| | |
|---|---|
| Login (role) | `wbt_pos` |
| Password | `4321` |
| Database | `wbt_pos` |
| Server | `localhost`, port `5432` |

### Option A: pgAdmin (recommended)

1. Open **pgAdmin 4** and expand **Servers → PostgreSQL 16**. Enter the `postgres` password
   when asked (the one you chose when installing PostgreSQL).
2. Right-click **PostgreSQL 16 → Query Tool**.
3. Paste and run (▶ or F5) **this line on its own**:
   ```sql
   CREATE ROLE wbt_pos LOGIN PASSWORD '4321';
   ```
4. Clear the editor, then run **this line on its own** (PostgreSQL won't create a database
   together with other statements):
   ```sql
   CREATE DATABASE wbt_pos OWNER wbt_pos;
   ```
5. Right-click **Databases → Refresh**. You should see `wbt_pos`.

The same SQL is saved in [scripts/create-db.sql](scripts/create-db.sql).

> If step 3 says `role "wbt_pos" already exists`, run
> `ALTER ROLE wbt_pos WITH LOGIN PASSWORD '4321';` instead and carry on.

### Option B: you don't know the `postgres` password

Use the helper script. It briefly allows password-free local logins for `postgres`, creates the
login and database above, then **always restores** your original `pg_hba.conf` (a backup is kept
next to it as `pg_hba.conf.wbtbak`). It never deletes anything.

1. Start menu → type **PowerShell** → right-click → **Run as administrator** → Yes.
2. Run:
   ```powershell
   cd path\to\POS\scripts
   powershell -ExecutionPolicy Bypass -File .\create-db.ps1
   Get-Content .\create-db.log
   ```
   The log should end with `restored pg_hba.conf`, with no `ERROR` lines above it.

### Check it works

In any terminal:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -h localhost -U wbt_pos -d wbt_pos -c "select 'connected';"
```

Password `4321` → it prints `connected`.

---

## 2. Install and set up (one time)

In a terminal at the `POS` folder:

```bash
npm run install:all   # installs root, server and client packages
npm run db:setup      # creates the tables, then loads the demo shop, bar, restaurant and hotel
```

`db:setup` uses `prisma migrate deploy`, which only adds tables. It never resets or drops a
database.

**Updating to a newer version?** Run `npm run db:setup` again. It applies only the new
migrations and adds any missing demo business, leaving your data alone.

Then switch the app from demo mode to the real API: open `client/.env` and set

```
VITE_USE_MOCK=false
```

---

## 3. Run

```bash
npm run dev
```

This starts both at once (stop with **Ctrl + C**):

- App: **http://localhost:5173**
- API: http://localhost:8001

### Demo logins

| Role | Email | Password |
|---|---|---|
| Owner | `demo@wbtpos.com` | `demo1234` |
| Cashier | `cashier@wbtpos.com` | `demo1234` |

The demo owner has four businesses to pick from:

- **Demo Mart** (shop): 14 days of sales history and low-stock alerts.
- **Demo Lounge** (bar): open tabs and a weekday happy hour (20% off beer, 17:00–19:00), with
  an open tab for Table 4.
- **Demo Bistro** (restaurant): tables inside and on the terrace, a kitchen screen, and two orders
  in progress (T2 has mains cooking, T6 has starters ready to serve).
- **Demo Inn** (hotel): eight rooms on three floors, two guests in house (one leaving today), one
  arrival due today and a reservation later in the week. Room 104 needs cleaning and 203 is out
  of order.

Or click **Get started** to sign up and create your own business.

---

## 4. Looking at the data

- **Prisma Studio** (browse and edit tables in the browser): `npm run db:studio` → http://localhost:5555
- **pgAdmin:** Servers → PostgreSQL 16 → Databases → `wbt_pos` → Schemas → public → Tables.
  Right-click a table → **View/Edit Data → All Rows**.

Main tables: `users`, `businesses`, `memberships` (staff and roles), `products`, `categories`,
`suppliers`, `sales`, `sale_items`, `payments`, `stock_movements`, `tabs`, `tab_items`,
`happy_hours`, `dining_tables`, `orders`, `order_items`, `rooms`, `bookings`, `booking_charges`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `password authentication failed for user "wbt_pos"` | Step 1 isn't done, or the password differs. Re-run the `ALTER ROLE` line above. |
| `Can't reach database server at localhost:5432` | PostgreSQL isn't running. Win + R → `services.msc` → **postgresql-x64-16** → Start. |
| `EADDRINUSE :8001` or `:5173` | An old copy is still running. Close the other terminal, or restart VS Code. |
| App says "Can't reach the server" | Run `npm run dev` from the `POS` folder, not from `client/`. |
| Want the frontend without a database | Set `VITE_USE_MOCK=true` in `client/.env`. Data then lives in the browser; reset it under Settings. |

The server reads `server/.env` (template: `server/.env.example`). It holds `DATABASE_URL`,
`JWT_SECRET`, `PORT` and `CLIENT_ORIGIN`, and is excluded from git.
