# WBT POS — Build Plan

A multi-tenant point of sale. Anyone signs up, creates a business, picks its type
(shop, club/bar, restaurant, hotel), names it, and a guided setup switches on the
modules that business needs. The register is traditional; on top of it the system
watches stock and tells you what is running low and how much to reorder.

## Stack

| Layer | Choice |
|---|---|
| Client | React + Vite (JavaScript), React Router, Zustand, native CSS, plain `fetch` |
| Server | Node.js + Express (ES modules), JWT in an `access_token` httpOnly cookie, bcrypt |
| Database | PostgreSQL 16 via Prisma — database `wbt_pos`, user `postgres`, password `4321` |

The structure follows the Quiz-Application reference: `client/` and `server/`, components and
pages each in their own folder with a lowercase CSS file, Zustand stores in `store/`,
`routes/ → controllers/ → middlewares/` on the server, and every API response shaped
`{ success, message, data }`.

## Phases

1. **Core + Shop** (done)
2. **Club / Bar** (done): open tabs, happy-hour pricing, stock by bottle/shot (a product's unit)
3. **Restaurant** (done): tables, kitchen screen, bill splitting
4. Hotel: rooms, bookings, check-in/out, charges posted to a room

The data model and module registry support all four types from day one. Any type can be
chosen. The core modules work for every type, and type-specific modules from later phases show
as "coming soon".

## Build order

1. **Frontend first**, against a mock API (`VITE_USE_MOCK=true`). The mock implements the same
   endpoints and response shapes as the real server, so the UI can be built and tested
   end to end with no backend.
2. Test every screen in a real browser (Chrome, automated), then fix what fails.
3. **Backend**: Prisma schema, migrations, then routes and controllers matching the mock contract.
4. Switch the client to the real API (`VITE_USE_MOCK=false`) and test the full flow again.

## Design system (`client/src/assets/globals.css`)

- Fonts: **Space Grotesk** (headings, numbers), **Manrope** (body), from Google Fonts.
- `html { font-size: 62.5% }`, so `1.6rem = 16px`, as in the reference.
- Colors (CSS variables in `:root`):
  - `--ink #14213D` deep navy: sidebar, headings
  - `--primary #0F766E` teal: primary actions
  - `--accent #F59E0B` amber: highlights, warnings
  - `--danger #DC2626`, `--success #16A34A`
  - `--bg #F5F6F8`, `--surface #FFFFFF`, `--border #E3E6EB`, `--text #1F2937`, `--muted #6B7280`
- Shared utility classes: `.btn` (variants), `.card`, `.input`, `.badge`, `.table`, `.modal`, `.grid`.

## Data model (Prisma)

- **User**: id, fullName, email (unique), phone, password (bcrypt hash)
- **Business**: id, name, type (`SHOP|CLUB|RESTAURANT|HOTEL`), currency (default `KES`), taxRate,
  phone, address, receiptFooter, modules (string[]), setupStep, setupCompleted, receiptCounter, ownerId
- **Membership** (staff): userId + businessId (unique pair), role (`OWNER|MANAGER|CASHIER`), active
- **Category**: businessId, name
- **Product**: businessId, categoryId?, name, sku?, barcode?, price, cost, stockQty, reorderLevel,
  unit, trackStock, active
- **Supplier**: businessId, name, phone, email, notes
- **StockMovement**: businessId, productId, userId, type (`SALE|RESTOCK|ADJUSTMENT|REFUND`), qty (±),
  supplierId?, note
- **Sale**: businessId, receiptNo, cashierId, subtotal, discount, tax, total, status
  (`COMPLETED|REFUNDED`), customerName?
- **SaleItem**: saleId, productId, name, unitPrice, qty, lineTotal
- **Payment**: saleId, method (`CASH|MPESA|CARD`), amount, reference?
- **Tab** (phase 2): businessId, name, note, status (`OPEN|CLOSED|VOID`), openedById, closedById?,
  saleId? (unique, set when closed), openedAt, closedAt?
- **TabItem**: tabId, productId, name, unitPrice (locked when added), qty, priceNote, addedById,
  createdAt, lastAddedAt
- **HappyHour**: businessId, name, percentOff, days (int[], Sunday = 0), startTime, endTime
  (`HH:MM`), categoryIds (empty = all products), active
- **DiningTable** (phase 3): businessId, name, seats, area
- **Order**: businessId, number (per business, from `Business.orderCounter`), tableId? (empty for
  takeaway), label (the table's name, kept for history), guests, note, status (`OPEN|CLOSED|VOID`),
  openedById, closedById?, openedAt, closedAt?; `Sale.orderId` links each payment's sale
- **OrderItem**: orderId, productId, name, unitPrice (locked when added), qty, paidQty, note (for
  the kitchen), priceNote, status (`PENDING|COOKING|READY|SERVED`), round, addedById, sentAt,
  readyAt, servedAt

Every tenant-owned table has `businessId`, and every query filters by it.

## Auth and tenancy

- `POST /api/auth/register` and `/login` set a JWT cookie holding `{ userId }`.
- After login the user picks or creates a business. `POST /api/auth/switch-business` re-issues
  the token with `{ userId, businessId, role }`.
- Middleware: `verifyToken`, `requireBusiness`, `requireRole(...roles)`, `requireModule(key)`.
- Role permissions:
  - **Owner**: everything.
  - **Manager**: everything except business settings and managing other managers or owners.
  - **Cashier**: dashboard, sell, and their own sales history.

## Modules and the guided setup

`client/src/config/businessTypes.js` (mirrored on the server) defines each type's label, icon,
description, suggested modules and setup steps.

- Core modules (every type): `sales`, `products`, `inventory`, `suppliers`, `staff`, `reports`
- Type modules: club → `tabs`, `happyHour`; restaurant → `tables`, `kitchen` (needs `tables`),
  with `happyHour` optional; hotel → `rooms`, `bookings` (coming soon).

Setup wizard, where every step is skippable and editable later in Settings:
**Business details → Currency & tax → Modules → Categories → First products → Tables → Happy hour → Staff → Done.**
A step tied to a module (Tables, Happy hour, Staff) only shows when that module is on.
Unfinished steps stay as a checklist on the dashboard.

## Club / Bar (phase 2)

**Happy hour.** A rule takes a percentage off on chosen days between two times, for chosen
categories or everything. A window can run past midnight (22:00–02:00 belongs to the day it
started), and equal start and end times mean all day. When several rules match, the lowest
price wins. `server/utils/pricing.js` and `client/src/utils/pricing.js` hold the same logic.
The server always decides the price: the register shows `effectivePrice` from
`GET /products`, and checkout recalculates it rather than trusting the client.

**Tabs.** A running bill for a table or a customer.
- Adding a drink takes it out of stock at once (a `SALE` movement), because it has been poured.
  Its price is locked at that moment, so a drink ordered during happy hour stays cheap.
- Tapping the same drink again (same price, same staff member) adds to the existing line.
- Lowering a quantity puts stock back (a `REFUND` movement). A cashier may only take back
  items they added themselves in the last 10 minutes; anything else needs a manager.
- **Close & pay** turns the tab into one sale with the usual split payments and discount. No
  stock moves at closing, because it already did.
- **Void** (owner or manager, reason required in the UI) puts everything back into stock and
  records no sale.
- Every change to a tab runs in a transaction that locks the tab's row, so two tills can't
  close the same tab twice, and stock decrements are conditional so parallel adds never oversell.
- The register's **Put on a tab** moves the cart onto a new or open tab.

## Restaurant (phase 3)

**Tables.** Owners and managers add tables with seats and an area ("Add T1–T8" in one go). The
floor plan shows each table free, busy, or with dishes ready, and refreshes itself. Takeaway
orders have no table.

**Orders.** Tap a free table to seat guests, then tap dishes.
- New items wait as **not sent**: anyone can change the quantity or add a note for the kitchen.
- **Send to kitchen** sends them as one round (one kitchen ticket) and takes them out of stock.
  Without the kitchen module the button reads **Confirm order** and items are served at once.
- Once sent, an item's note is fixed. Only an owner or manager can remove it (stock goes back),
  and never below what's already paid.
- An order can move to another free table, and change guests or note.
- **Void** (owner or manager) works only before any payment and returns sent items to stock.

**Kitchen screen.** Tickets oldest first, each with its age (amber after 15 minutes, red after
25). Tap a dish when it's done, or **All ready**; finished tickets move to **Ready to serve**
until the waiter or the kitchen marks them served. The waiter also sees ready dishes on the
order and on the floor plan.

**Paying.** Each payment is its own sale and receipt, linked to the order:
- **Whole bill**: everything not yet paid (all items must have been sent).
- **By item**: pick what one guest is paying for.
- **Split evenly**: one sale with a payment row per guest, each by any method.
The order closes by itself once every item is paid. Every change runs in a transaction that
locks the order's row, so two tills can't take the same payment twice; seating guests locks the
table's row, so two waiters can't open the same table.

## Smart low-stock recommendations

For every tracked product:
- `avgDaily` = units sold in the last 14 days ÷ 14
- `daysLeft` = stockQty ÷ avgDaily (∞ if it has had no sales)
- Status:
  - **out**: stock is 0
  - **critical**: stock ≤ reorderLevel or daysLeft ≤ 3
  - **low**: daysLeft ≤ 7
  - otherwise **ok**
- `suggestedReorder` = max(ceil(avgDaily × 14 − stockQty), reorderLevel × 2 − stockQty), at least 0
- Shown on the dashboard and on the Inventory page, sorted by urgency, with a one-click "Restock".

## API (all under `/api`)

| Area | Endpoints |
|---|---|
| auth | `POST register`, `POST login`, `POST logout`, `GET me`, `POST switch-business` |
| businesses | `GET /` (mine), `POST /`, `GET /current`, `PATCH /current`, `PATCH /current/setup` |
| categories | `GET`, `POST`, `PATCH /:id`, `DELETE /:id` |
| products | `GET` (search, category), `POST`, `PATCH /:id`, `DELETE /:id` (soft) |
| inventory | `GET /recommendations`, `POST /restock`, `POST /adjust`, `GET /movements` |
| suppliers | `GET`, `POST`, `PATCH /:id`, `DELETE /:id` |
| sales | `GET` (filters), `GET /:id`, `POST` (checkout), `POST /:id/refund` |
| staff | `GET`, `POST`, `PATCH /:id`, `DELETE /:id` |
| reports | `GET /summary?from&to` (totals, by payment method, by day, top products, by cashier) |
| dashboard | `GET /` (today's stats, recent sales, recommendations, setup checklist, open tabs, open orders, running happy hours) |
| tabs | `GET ?status=OPEN\|CLOSED\|VOID`, `POST`, `GET /:id`, `POST /:id/items`, `PATCH /:id/items/:itemId`, `POST /:id/close`, `POST /:id/void` |
| happy-hours | `GET`, `POST`, `PATCH /:id`, `DELETE /:id` (owner and manager change them) |
| tables | `GET` (with each table's open order), `POST`, `PATCH /:id`, `DELETE /:id` (owner and manager change them) |
| orders | `GET ?status=`, `POST`, `GET /:id`, `PATCH /:id` (guests, note, move), `POST /:id/items`, `PATCH /:id/items/:itemId`, `POST /:id/send`, `POST /:id/status`, `POST /:id/pay`, `POST /:id/void` |
| kitchen | `GET /` (tickets: one per order and round) |

## Screens

- **Public**: Landing `/`, Sign up `/signup`, Sign in `/signin`
- **Onboarding**:
  - `/businesses`: pick a business or create a new one
  - `/businesses/new`: pick the type and name it
  - `/setup`: the guided wizard
- **App** (sidebar layout):
  - `/app`: Dashboard
  - `/app/sell`: register with product grid, search/barcode, cart, discount, split-payment
    checkout and printable receipt
  - `/app/sales`: history, receipt view, refund
  - `/app/products`: products and categories
  - `/app/inventory`: levels, recommendations, restock/adjust, movements
  - `/app/suppliers`, `/app/staff`, `/app/reports`, `/app/settings`
  - `/app/tabs`, `/app/tabs/:id`: open, closed and voided tabs; one tab with the drink picker
  - `/app/happy-hour`: happy-hour rules
  - `/app/tables`: floor plan, takeaway orders, paid and voided orders, table editing
  - `/app/orders/:id`: one order with the dish picker, rounds, payment and split bill
  - `/app/kitchen`: kitchen display

## Folder layout

```
POS/
  client/src/
    assets/globals.css
    components/  (Sidebar, Topbar, Modal, Receipt, ProtectedRoute, ...)
    pages/       (Landing, Auth/SignIn, Auth/SignUp, Onboarding/*, App/*)
    store/       (userStore, businessStore, cartStore)
    config/      (businessTypes.js)
    utils/       (config.js, api.js, format.js)
    mock/        (mock API used while VITE_USE_MOCK=true)
  server/
    index.js, routes/, controllers/, middlewares/, utils/, prisma/schema.prisma
```
