const nf2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 12,480.50 — every money figure in the app uses this one format */
export const money = (v: number) => nf2.format(v);
export const money0 = (v: number) => nf0.format(v);
/** +12.00 / −8.50 / 0.00, with a true minus sign */
export const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + nf2.format(Math.abs(v));
export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

const RIYADH = "Asia/Riyadh";
export const timeOf = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: RIYADH }).format(ms);
export const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
export const rangeLabel = (from: string, to: string) => {
  if (from === to) return dayLabel(from, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sameMonth = from.slice(0, 7) === to.slice(0, 7), sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${dayLabel(from, sameMonth ? { day: "numeric" } : { day: "numeric", month: "short", year: sameYear ? undefined : "numeric" })} – ${dayLabel(to, { day: "numeric", month: "short", year: "numeric" })}`;
};

export function countdown(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export const SHIFT_LABEL = { morning: "Morning", night: "Night", day: "Whole day" } as const;
export const SHIFT_DUE = { morning: "Fill your X report", night: "Fill your Z report by 2 AM" } as const;

/** "2 h ago", "Yesterday 14:05", "3 Dec" */
export function lastSeen(ms: number | null) {
  if (!ms) return "Never";
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: RIYADH }).format(ms);
}
