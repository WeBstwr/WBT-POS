// Calendar dates as "YYYY-MM-DD" strings in local time (bookings are whole nights, not moments).

const pad = (n) => String(n).padStart(2, "0");
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => isoDate(new Date());

const parse = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (iso, n) => {
  const d = parse(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};

// Rounded, so a daylight-saving change in between doesn't make a night 23 hours.
export const nightsBetween = (from, to) => Math.round((parse(to) - parse(from)) / 86400000);

export const shortDate = (iso) => parse(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const weekday = (iso) => parse(iso).toLocaleDateString("en-GB", { weekday: "short" });
