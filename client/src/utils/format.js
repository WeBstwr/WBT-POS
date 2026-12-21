export function money(amount, currency = "KES") {
  const value = Number(amount) || 0;
  try {
    return new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function number(value, digits = 0) {
  return new Intl.NumberFormat("en-KE", {
    maximumFractionDigits: digits,
  }).format(Number(value) || 0);
}

export function dateTime(value) {
  return new Date(value).toLocaleString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function dateOnly(value) {
  return new Date(value).toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
  });
}

// yyyy-mm-dd in local time, for <input type="date">
export function isoDay(date = new Date()) {
  const d = new Date(date);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

export function initials(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}
