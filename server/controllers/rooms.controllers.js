import prisma from "../utils/prisma.js";
import { dayKey, handle, httpError, num, ok, round2, str } from "../utils/http.js";
import { TxError, inTransaction } from "../utils/stock.js";

// Hotel rooms: the board shows who's in each room and who's due today; housekeeping
// marks rooms clean, dirty or out of order. Bookings live in bookings.controllers.js.

const HOUSEKEEPING = ["CLEAN", "DIRTY", "OUT_OF_ORDER"];
const ACTIVE = ["RESERVED", "CHECKED_IN"];

// "101" before "102" before "1001", whatever order they were added in.
export const byRoomName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

// Locks a room row for the rest of the transaction, so two tills can't book or
// change the same room at the same moment.
export async function lockRoom(tx, req, roomId, message = "Pick a room.") {
  const locked = await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${roomId} AND "businessId" = ${req.business.id} FOR UPDATE`;
  if (locked.length === 0) throw new TxError(400, message);
  return tx.room.findUnique({ where: { id: roomId } });
}

const pick = (b) => (b ? { bookingId: b.id, number: b.number, guestName: b.guestName, checkIn: b.checkIn, checkOut: b.checkOut } : null);

export function roomBase(r) {
  return {
    id: r.id,
    businessId: r.businessId,
    name: r.name,
    type: r.type,
    rate: Number(r.rate),
    capacity: r.capacity,
    floor: r.floor,
    housekeeping: r.housekeeping,
    createdAt: r.createdAt,
  };
}

// The room plus who's staying and who's due to arrive (on or before today).
function roomRow(r, bookings) {
  const today = dayKey(new Date());
  const mine = bookings.filter((b) => b.roomId === r.id);
  const occupant = mine.find((b) => b.status === "CHECKED_IN");
  const arriving = mine
    .filter((b) => b.status === "RESERVED" && b.checkIn <= today)
    .sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1))[0];
  return { ...roomBase(r), occupant: pick(occupant), arriving: pick(arriving) };
}

async function loadRow(id) {
  const r = await prisma.room.findUnique({ where: { id } });
  const bookings = await prisma.booking.findMany({ where: { roomId: id, status: { in: ACTIVE } } });
  return roomRow(r, bookings);
}

function readRoom(body, existing = {}) {
  const name = body.name !== undefined ? str(body.name) : existing.name;
  if (!name) throw httpError(400, "Give the room a name or number, like 101.");
  if (name.length > 40) throw httpError(400, "Keep the room name under 40 characters.");
  const rate = body.rate !== undefined ? round2(num(body.rate, -1)) : Number(existing.rate);
  if (!(rate > 0)) throw httpError(400, "Set a nightly rate above zero.");
  const capacity = body.capacity !== undefined ? Math.floor(num(body.capacity, 0)) : existing.capacity ?? 2;
  if (capacity < 1 || capacity > 20) throw httpError(400, "A room sleeps between 1 and 20 guests.");
  const type = body.type !== undefined ? str(body.type) || "Standard" : existing.type || "Standard";
  const floor = body.floor !== undefined ? str(body.floor) : existing.floor || "";
  return { name, rate, capacity, type, floor };
}

async function assertRoomName(db, businessId, name, exceptId) {
  const clash = await db.room.findFirst({
    where: { businessId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (clash) throw new TxError(409, `There is already a room called "${name}".`);
}

export const list = handle(async (req, res) => {
  const [rooms, bookings] = await Promise.all([
    prisma.room.findMany({ where: { businessId: req.business.id } }),
    prisma.booking.findMany({ where: { businessId: req.business.id, status: { in: ACTIVE } } }),
  ]);
  ok(res, rooms.sort(byRoomName).map((r) => roomRow(r, bookings)));
});

export const create = handle(async (req, res) => {
  const data = readRoom(req.body);
  const room = await inTransaction(prisma, async (tx) => {
    // the business row lock keeps two "add room 101" clicks from both getting through
    await tx.$queryRaw`SELECT id FROM businesses WHERE id = ${req.business.id} FOR UPDATE`;
    await assertRoomName(tx, req.business.id, data.name);
    return tx.room.create({ data: { businessId: req.business.id, ...data } });
  });
  ok(res, await loadRow(room.id), `Room ${room.name} added.`);
});

export const update = handle(async (req, res) => {
  const room = await inTransaction(prisma, async (tx) => {
    // locks go booking -> room -> business everywhere, so requests can't deadlock
    await tx.$queryRaw`SELECT id FROM bookings WHERE "roomId" = ${req.params.id} AND status IN ('RESERVED', 'CHECKED_IN') FOR UPDATE`;
    const existing = await lockRoom(tx, req, req.params.id, "Room not found.");
    await tx.$queryRaw`SELECT id FROM businesses WHERE id = ${req.business.id} FOR UPDATE`;
    const data = readRoom(req.body, existing);
    await assertRoomName(tx, req.business.id, data.name, existing.id);
    // current and upcoming stays show the new name; finished ones keep the old one
    await tx.booking.updateMany({ where: { roomId: existing.id, status: { in: ACTIVE } }, data: { roomName: data.name } });
    return tx.room.update({ where: { id: existing.id }, data });
  });
  ok(res, await loadRow(room.id), "Room saved.");
});

export const setHousekeeping = handle(async (req, res) => {
  const status = req.body.status;
  if (!HOUSEKEEPING.includes(status)) throw httpError(400, "Unknown room status.");
  const room = await inTransaction(prisma, async (tx) => {
    const r = await lockRoom(tx, req, req.params.id, "Room not found.");
    if (status === "OUT_OF_ORDER") {
      const staying = await tx.booking.findFirst({ where: { roomId: r.id, status: "CHECKED_IN" } });
      if (staying) throw new TxError(400, `A guest is staying in Room ${r.name}. Move them out first.`);
    }
    return tx.room.update({ where: { id: r.id }, data: { housekeeping: status } });
  });
  const label = { CLEAN: "is clean", DIRTY: "needs cleaning", OUT_OF_ORDER: "is out of order" }[status];
  ok(res, await loadRow(room.id), `Room ${room.name} ${label}.`);
});

// Only when nothing current or upcoming uses it; past bookings keep the room's name.
export const remove = handle(async (req, res) => {
  const name = await inTransaction(prisma, async (tx) => {
    const r = await lockRoom(tx, req, req.params.id, "Room not found.");
    const busy = await tx.booking.findFirst({ where: { roomId: r.id, status: { in: ACTIVE } } });
    if (busy) throw new TxError(400, `Room ${r.name} has current or upcoming bookings. Move or cancel them first.`);
    await tx.room.delete({ where: { id: r.id } });
    return r.name;
  });
  ok(res, null, `Room ${name} removed.`);
});

// For the dashboard: occupancy and what the front desk has to do today.
export async function hotelStats(business) {
  if (!business.modules.includes("rooms")) return null;
  const today = dayKey(new Date());
  const [rooms, dirty, bookings] = await Promise.all([
    prisma.room.count({ where: { businessId: business.id } }),
    prisma.room.count({ where: { businessId: business.id, housekeeping: "DIRTY" } }),
    prisma.booking.findMany({
      where: { businessId: business.id, status: { in: ACTIVE } },
      select: { status: true, checkIn: true, checkOut: true },
    }),
  ]);
  return {
    rooms,
    occupied: bookings.filter((b) => b.status === "CHECKED_IN").length,
    arrivals: bookings.filter((b) => b.status === "RESERVED" && b.checkIn <= today).length,
    departures: bookings.filter((b) => b.status === "CHECKED_IN" && b.checkOut <= today).length,
    dirty,
  };
}
