import prisma from "../utils/prisma.js";
import { dayKey, handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { saleDetail } from "../utils/serialize.js";
import { loadRules, priceFor } from "../utils/pricing.js";
import { insertSale, settle, totals } from "../utils/sales.js";
import { TxError, inTransaction, returnStock, takeStock } from "../utils/stock.js";
import { byRoomName, lockRoom } from "./rooms.controllers.js";

// Hotel bookings. A booking is RESERVED until check-in, which posts the room nights to the
// bill. Meals, drinks and other charges go on the bill while the guest is CHECKED_IN.
// Paying settles everything due as one Sale; check-out needs a zero balance and leaves the
// room marked for cleaning. Dates are "YYYY-MM-DD" strings: a stay is whole nights.

const ACTIVE = ["RESERVED", "CHECKED_IN"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WHO = { select: { fullName: true } };

const today = () => dayKey(new Date());
const dayNum = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
const fromDayNum = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
// a real calendar date: "2026-02-30" would otherwise roll over into March
const isDay = (d) => typeof d === "string" && DATE_RE.test(d) && fromDayNum(dayNum(d)) === d;
const nightsOf = (b) => dayNum(b.checkOut) - dayNum(b.checkIn);
const prettyDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const SUMMARY_INCLUDE = {
  room: { select: { type: true } },
  charges: { select: { unitPrice: true, qty: true, paidQty: true } },
};

const DETAIL_INCLUDE = {
  room: { select: { type: true } },
  createdBy: WHO,
  charges: { include: { addedBy: WHO }, orderBy: { createdAt: "asc" } },
  sales: { select: { id: true, receiptNo: true, total: true, status: true, createdAt: true }, orderBy: { createdAt: "asc" } },
};

export function bookingSummary(b) {
  const charged = round2(b.charges.reduce((a, c) => a + Number(c.unitPrice) * c.qty, 0));
  const paid = round2(b.charges.reduce((a, c) => a + Number(c.unitPrice) * c.paidQty, 0));
  // before check-in nothing is posted yet: show what the stay will cost
  const total = b.status === "RESERVED" ? round2(nightsOf(b) * Number(b.rate)) : charged;
  return {
    id: b.id,
    number: b.number,
    roomId: b.roomId,
    roomName: b.roomName,
    roomType: b.room ? b.room.type : "",
    guestName: b.guestName,
    guestPhone: b.guestPhone,
    guestIdNo: b.guestIdNo,
    adults: b.adults,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    nights: nightsOf(b),
    rate: Number(b.rate),
    status: b.status,
    note: b.note,
    createdAt: b.createdAt,
    checkedInAt: b.checkedInAt,
    checkedOutAt: b.checkedOutAt,
    cancelledAt: b.cancelledAt,
    total,
    paid,
    balance: round2(total - paid),
  };
}

function bookingDetail(b) {
  return {
    ...bookingSummary(b),
    createdByName: b.createdBy?.fullName || "Unknown",
    charges: b.charges.map((c) => ({
      id: c.id,
      kind: c.kind,
      productId: c.productId,
      description: c.description,
      unitPrice: Number(c.unitPrice),
      qty: c.qty,
      paidQty: c.paidQty,
      lineTotal: round2(Number(c.unitPrice) * c.qty),
      addedById: c.addedById,
      addedByName: c.addedBy?.fullName || "Unknown",
      createdAt: c.createdAt,
    })),
    receipts: b.sales.map((s) => ({ id: s.id, receiptNo: s.receiptNo, total: Number(s.total), status: s.status, createdAt: s.createdAt })),
  };
}

const loadDetail = async (id) => bookingDetail(await prisma.booking.findUnique({ where: { id }, include: DETAIL_INCLUDE }));

const WHY = {
  RESERVED: "hasn't checked in yet",
  CHECKED_IN: "is already checked in",
  CHECKED_OUT: "has already checked out",
  CANCELLED: "was cancelled",
};

// Runs fn in a transaction holding a row lock on the booking. Locks are always taken
// booking -> room -> business (receipt and booking counters), so requests can't deadlock.
function withBooking(req, statuses, fn) {
  return inTransaction(prisma, async (tx) => {
    const locked = await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${req.params.id} AND "businessId" = ${req.business.id} FOR UPDATE`;
    if (locked.length === 0) throw new TxError(404, "Booking not found.");
    const booking = await tx.booking.findUnique({ where: { id: req.params.id }, include: { charges: { orderBy: { createdAt: "asc" } } } });
    if (statuses && !statuses.includes(booking.status)) throw new TxError(400, `This booking ${WHY[booking.status]}.`);
    return fn(tx, booking);
  });
}

function readDates(checkIn, checkOut) {
  if (!isDay(checkIn) || !isDay(checkOut)) throw httpError(400, "Pick arrival and departure dates.");
  const n = dayNum(checkOut) - dayNum(checkIn);
  if (n < 1) throw httpError(400, "Departure must be at least one night after arrival.");
  if (n > 365) throw httpError(400, "A booking can be at most 365 nights.");
  return n;
}

function readAdults(v) {
  const adults = Math.floor(num(v, 0));
  if (adults < 1) throw httpError(400, "At least one guest.");
  return adults;
}

// Call with the room locked, so nobody books it in between.
async function assertRoomFree(tx, room, checkIn, checkOut, exceptId) {
  const clash = await tx.booking.findFirst({
    where: {
      roomId: room.id,
      status: { in: ACTIVE },
      checkIn: { lt: checkOut },
      checkOut: { gt: checkIn },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  if (clash) {
    throw new TxError(409, `Room ${room.name} is already booked from ${prettyDate(clash.checkIn)} to ${prettyDate(clash.checkOut)} (${clash.guestName}).`);
  }
}

// Inside withBooking: locks the room, checks it's ready, and posts the room nights.
async function checkIn(tx, req, booking) {
  if (!booking.roomId) throw new TxError(400, "This booking's room was removed. Pick another room first.");
  const room = await lockRoom(tx, req, booking.roomId, "This booking's room was removed. Pick another room first.");
  if (booking.checkIn > today()) throw new TxError(400, `This booking starts on ${prettyDate(booking.checkIn)}.`);
  if (room.housekeeping === "OUT_OF_ORDER") throw new TxError(400, `Room ${room.name} is out of order.`);
  if (room.housekeeping === "DIRTY") throw new TxError(400, `Room ${room.name} still needs cleaning. Mark it clean first.`);
  const staying = await tx.booking.findFirst({ where: { roomId: room.id, status: "CHECKED_IN", id: { not: booking.id } } });
  if (staying) throw new TxError(409, `Someone is still checked in to Room ${room.name}.`);
  await tx.booking.update({ where: { id: booking.id }, data: { status: "CHECKED_IN", checkedInAt: new Date() } });
  await tx.bookingCharge.create({
    data: {
      bookingId: booking.id,
      kind: "ROOM",
      description: `Room ${room.name}`,
      unitPrice: booking.rate,
      qty: nightsOf(booking),
      addedById: req.user.id,
    },
  });
}

const VIEWS = {
  arrivals: (t) => ({ where: { status: "RESERVED", checkIn: { lte: t } }, orderBy: [{ checkIn: "asc" }, { number: "asc" }] }),
  inhouse: () => ({ where: { status: "CHECKED_IN" }, orderBy: [{ checkOut: "asc" }, { number: "asc" }] }),
  departures: (t) => ({ where: { status: "CHECKED_IN", checkOut: { lte: t } }, orderBy: [{ checkOut: "asc" }, { number: "asc" }] }),
  upcoming: (t) => ({ where: { status: "RESERVED", checkIn: { gt: t } }, orderBy: [{ checkIn: "asc" }, { number: "asc" }] }),
  past: () => ({ where: { status: { in: ["CHECKED_OUT", "CANCELLED"] } }, orderBy: { number: "desc" }, take: 200 }),
};

export const list = handle(async (req, res) => {
  const view = VIEWS[req.query.view] || (() => ({ where: { status: { in: ACTIVE } }, orderBy: [{ checkIn: "asc" }, { number: "asc" }] }));
  const q = view(today());
  let rows = await prisma.booking.findMany({ ...q, where: { ...q.where, businessId: req.business.id }, include: SUMMARY_INCLUDE });
  if (req.query.view === "past") {
    const ended = (b) => new Date(b.checkedOutAt || b.cancelledAt || b.createdAt);
    rows = rows.sort((a, b) => ended(b) - ended(a));
  }
  ok(res, rows.map(bookingSummary));
});

// Rooms down the side, days across: what's booked when.
export const calendar = handle(async (req, res) => {
  const from = isDay(req.query.from) ? req.query.from : today();
  const days = Math.min(Math.max(Math.floor(num(req.query.days, 14)), 1), 62);
  const to = fromDayNum(dayNum(from) + days);
  const [rooms, bookings] = await Promise.all([
    prisma.room.findMany({ where: { businessId: req.business.id }, select: { id: true, name: true, type: true, housekeeping: true } }),
    prisma.booking.findMany({
      where: { businessId: req.business.id, status: { not: "CANCELLED" }, checkIn: { lt: to }, checkOut: { gt: from } },
      include: SUMMARY_INCLUDE,
    }),
  ]);
  ok(res, { from, days, rooms: rooms.sort(byRoomName), bookings: bookings.map(bookingSummary) });
});

export const getOne = handle(async (req, res) => {
  const b = await prisma.booking.findFirst({ where: { id: req.params.id, businessId: req.business.id }, include: DETAIL_INCLUDE });
  if (!b) throw httpError(404, "Booking not found.");
  ok(res, bookingDetail(b));
});

export const create = handle(async (req, res) => {
  const b = req.body;
  const roomId = str(b.roomId);
  if (!roomId) throw httpError(400, "Pick a room.");
  const guestName = str(b.guestName);
  if (!guestName) throw httpError(400, "Enter the guest's name.");
  readDates(b.checkIn, b.checkOut);
  if (b.checkIn < today()) throw httpError(400, "Arrival can't be in the past.");
  const adults = readAdults(b.adults ?? 1);
  const customRate = b.rate !== undefined && b.rate !== null && b.rate !== "";
  const rate = customRate ? round2(num(b.rate, -1)) : null;
  if (customRate && rate < 0) throw httpError(400, "The nightly rate can't be negative.");

  const created = await inTransaction(prisma, async (tx) => {
    const room = await lockRoom(tx, req, roomId);
    if (adults > room.capacity) throw new TxError(400, `Room ${room.name} sleeps ${room.capacity}.`);
    if (room.housekeeping === "OUT_OF_ORDER") throw new TxError(400, `Room ${room.name} is out of order.`);
    await assertRoomFree(tx, room, b.checkIn, b.checkOut);
    const { bookingCounter: number } = await tx.business.update({
      where: { id: req.business.id },
      data: { bookingCounter: { increment: 1 } },
      select: { bookingCounter: true },
    });
    const booking = await tx.booking.create({
      data: {
        businessId: req.business.id,
        number,
        roomId: room.id,
        roomName: room.name,
        guestName,
        guestPhone: str(b.guestPhone),
        guestIdNo: str(b.guestIdNo),
        adults,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        rate: customRate ? rate : room.rate,
        note: str(b.note),
        createdById: req.user.id,
      },
    });
    if (b.checkInNow) await checkIn(tx, req, booking);
    return { booking, room };
  });
  const { booking, room } = created;
  ok(
    res,
    await loadDetail(booking.id),
    b.checkInNow ? `${guestName} checked in to Room ${room.name}.` : `Booking #${booking.number} saved for ${guestName}.`,
  );
});

// Before check-in anything can change. Once checked in, only the departure date (the room
// nights follow it, never below what's already paid) and the guest's details.
export const update = handle(async (req, res) => {
  const b = req.body;
  await withBooking(req, ACTIVE, async (tx, bk) => {
    const reserved = bk.status === "RESERVED";
    const roomId = str(b.roomId) || bk.roomId;
    const checkInDate = b.checkIn || bk.checkIn;
    const checkOutDate = b.checkOut || bk.checkOut;
    const rateChanged = b.rate !== undefined && b.rate !== "" && round2(num(b.rate, -1)) !== Number(bk.rate);
    if (!reserved && (roomId !== bk.roomId || checkInDate !== bk.checkIn || rateChanged)) {
      throw new TxError(400, "The guest is checked in: only the departure date can change.");
    }
    if (!roomId) throw new TxError(400, "Pick a room.");
    const nights = readDates(checkInDate, checkOutDate);
    if (reserved && checkInDate !== bk.checkIn && checkInDate < today()) throw new TxError(400, "Arrival can't be in the past.");
    const adults = b.adults !== undefined ? readAdults(b.adults) : bk.adults;
    if (b.guestName !== undefined && !str(b.guestName)) throw new TxError(400, "Enter the guest's name.");
    let rate = Number(bk.rate);
    if (reserved && rateChanged) {
      rate = round2(num(b.rate, -1));
      if (rate < 0) throw new TxError(400, "The nightly rate can't be negative.");
    }

    const room = await lockRoom(tx, req, roomId);
    if (adults > room.capacity) throw new TxError(400, `Room ${room.name} sleeps ${room.capacity}.`);
    if (reserved && room.id !== bk.roomId && room.housekeeping === "OUT_OF_ORDER") throw new TxError(400, `Room ${room.name} is out of order.`);
    await assertRoomFree(tx, room, checkInDate, checkOutDate, bk.id);
    const charge = bk.charges.find((c) => c.kind === "ROOM");
    if (charge && nights < charge.paidQty) throw new TxError(400, `${plural(charge.paidQty, "night")} are already paid.`);

    const data = { roomId: room.id, roomName: room.name, checkIn: checkInDate, checkOut: checkOutDate, adults, rate };
    for (const k of ["guestName", "guestPhone", "guestIdNo", "note"]) if (b[k] !== undefined) data[k] = str(b[k]);
    await tx.booking.update({ where: { id: bk.id }, data });
    if (charge && charge.qty !== nights) await tx.bookingCharge.update({ where: { id: charge.id }, data: { qty: nights } });
  });
  ok(res, await loadDetail(req.params.id), "Booking saved.");
});

export const checkInBooking = handle(async (req, res) => {
  await withBooking(req, ["RESERVED"], (tx, bk) => checkIn(tx, req, bk));
  const detail = await loadDetail(req.params.id);
  ok(res, detail, `${detail.guestName} checked in to Room ${detail.roomName}.`);
});

export const cancel = handle(async (req, res) => {
  const reason = str(req.body.reason);
  await withBooking(req, ["RESERVED"], (tx, bk) =>
    tx.booking.update({
      where: { id: bk.id },
      data: { status: "CANCELLED", cancelledAt: new Date(), note: [bk.note, reason].filter(Boolean).join(" · ") },
    }),
  );
  const detail = await loadDetail(req.params.id);
  ok(res, detail, `Booking #${detail.number} cancelled.`);
});

// Post meals and drinks from the menu ({ items: [{ productId, qty }] }) or a custom charge
// ({ description, amount, qty }) to a checked-in guest's bill. Menu items take stock now.
export const addCharges = handle(async (req, res) => {
  const body = req.body;
  const menu = Array.isArray(body.items);
  let wanted = [];
  let other = null;
  if (menu) {
    if (body.items.length === 0) throw httpError(400, "Nothing to charge.");
    if (body.items.length > 100) throw httpError(400, "Charge at most 100 different items at a time.");
    wanted = body.items.map((i) => ({ productId: str(i.productId), qty: Math.floor(num(i.qty, 1)) }));
  } else {
    const description = str(body.description);
    if (!description) throw httpError(400, "Describe the charge, like Laundry.");
    const amount = round2(num(body.amount, 0));
    if (!(amount > 0)) throw httpError(400, "Enter an amount above zero.");
    const qty = Math.floor(num(body.qty, 1));
    if (qty < 1) throw httpError(400, "Quantity must be at least 1.");
    other = { description, amount, qty };
  }
  const rules = menu ? await loadRules(prisma, req.business) : [];

  const added = await withBooking(req, null, async (tx, bk) => {
    if (bk.status !== "CHECKED_IN") throw new TxError(400, "Charges can only go on a guest who is checked in.");
    const note = `Room ${bk.roomName} (booking #${bk.number})`;
    const rows = [];
    if (other) {
      rows.push({ kind: "OTHER", productId: null, description: other.description, unitPrice: other.amount, qty: other.qty });
    } else {
      const products = await tx.product.findMany({
        where: { id: { in: wanted.map((w) => w.productId) }, businessId: req.business.id, active: true },
      });
      for (const w of wanted) {
        const p = products.find((x) => x.id === w.productId);
        if (!p) throw new TxError(400, "A product you picked no longer exists.");
        if (w.qty < 1) throw new TxError(400, `Quantity for ${p.name} must be at least 1.`);
        await takeStock(tx, req, p, w.qty, note);
        rows.push({ kind: "ITEM", productId: p.id, description: p.name, unitPrice: priceFor(p, rules).price, qty: w.qty });
      }
    }
    for (const r of rows) await tx.bookingCharge.create({ data: { ...r, bookingId: bk.id, addedById: req.user.id } });
    return { rows, roomName: bk.roomName };
  });
  const total = round2(added.rows.reduce((a, r) => a + r.unitPrice * r.qty, 0));
  const what = added.rows.length === 1 ? added.rows[0].description : `${added.rows.length} items`;
  ok(res, await loadDetail(req.params.id), `${what} charged to Room ${added.roomName} (${total.toFixed(2)}).`);
});

// Owner/manager only: unpaid charges come off the bill and stock goes back.
export const removeCharge = handle(async (req, res) => {
  const description = await withBooking(req, ["CHECKED_IN"], async (tx, bk) => {
    const c = bk.charges.find((x) => x.id === req.params.chargeId);
    if (!c) throw new TxError(404, "That charge isn't on this bill.");
    if (c.kind === "ROOM") throw new TxError(400, "Change the departure date to change room nights.");
    if (c.paidQty > 0) throw new TxError(400, "This charge is already paid. Refund the receipt instead.");
    if (c.productId) {
      const p = await tx.product.findUnique({ where: { id: c.productId } });
      await returnStock(tx, req, p, c.qty, `Removed from room ${bk.roomName}`);
    }
    await tx.bookingCharge.delete({ where: { id: c.id } });
    return c.description;
  });
  ok(res, await loadDetail(req.params.id), `${description} removed.`);
});

// Settles everything due so far as one sale (split payments allowed).
export const pay = handle(async (req, res) => {
  const business = req.business;
  const sale = await withBooking(req, ["CHECKED_IN"], async (tx, bk) => {
    const unpaid = bk.charges.filter((c) => c.qty > c.paidQty);
    if (unpaid.length === 0) throw new TxError(400, "Nothing is due on this bill.");
    const ids = unpaid.map((c) => c.productId).filter(Boolean);
    const costs = ids.length ? await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, cost: true } }) : [];
    const lines = unpaid.map((c) => {
      const qty = c.qty - c.paidQty;
      return {
        productId: c.productId,
        name: c.kind === "ROOM" ? `${c.description} · ${plural(qty, "night")}` : c.description,
        unitPrice: Number(c.unitPrice),
        unitCost: Number(costs.find((x) => x.id === c.productId)?.cost ?? 0),
        qty,
      };
    });
    const sums = totals(business, lines, req.body.discount);
    const payment = settle(sums.total, req.body.payments);
    const created = await insertSale(tx, {
      business,
      userId: req.user.id,
      lines,
      sums,
      payment,
      customerName: `${bk.guestName} · Room ${bk.roomName}`,
      bookingId: bk.id,
    });
    for (const c of unpaid) await tx.bookingCharge.update({ where: { id: c.id }, data: { paidQty: c.qty } });
    return created;
  });
  ok(res, { booking: await loadDetail(req.params.id), sale: saleDetail(sale) }, `Bill settled · receipt #${sale.receiptNo}.`);
});

export const checkOut = handle(async (req, res) => {
  await withBooking(req, ["CHECKED_IN"], async (tx, bk) => {
    const due = round2(bk.charges.reduce((a, c) => a + Number(c.unitPrice) * (c.qty - c.paidQty), 0));
    if (due > 0) throw new TxError(400, `Settle the bill first: ${due.toFixed(2)} is still due.`);
    await tx.booking.update({
      where: { id: bk.id },
      data: { status: "CHECKED_OUT", checkedOutAt: new Date(), checkedOutById: req.user.id },
    });
    if (bk.roomId) {
      const room = await lockRoom(tx, req, bk.roomId);
      if (room.housekeeping === "CLEAN") await tx.room.update({ where: { id: room.id }, data: { housekeeping: "DIRTY" } });
    }
  });
  const detail = await loadDetail(req.params.id);
  ok(res, detail, `${detail.guestName} checked out of Room ${detail.roomName}. The room is marked for cleaning.`);
});
