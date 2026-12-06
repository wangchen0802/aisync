/** Posting slots. Pure: no database, so it can be tested. */

/** Offset (ms) of a time zone at a given instant: local wall clock minus UTC. */
export function tzOffset(tz: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall-clock date and time in a zone ("2026-12-07", "08:30", "America/Los_Angeles"). */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes settle DST edges.
  let t = guess - tzOffset(tz, new Date(guess));
  t = guess - tzOffset(tz, new Date(t));
  return new Date(t);
}

/** "YYYY-MM-DD" of an instant in a zone. */
export function localDate(at: Date, tz: string): string {
  return new Date(at.getTime() + tzOffset(tz, at)).toISOString().slice(0, 10);
}

export type SlotRules = { tz: string; slots: string[]; daily_cap: number; min_gap_minutes: number };

/**
 * First slot at or after `earliest` that keeps the channel under its daily cap and at least min_gap away from every
 * post already taken. With no slots configured, any time works (earliest, then pushed by the gap).
 */
export function nextSlot(earliest: Date, rules: SlotRules, taken: Date[], horizonDays = 21): Date | null {
  const gap = Math.max(0, rules.min_gap_minutes) * 60_000;
  const cap = Math.max(1, rules.daily_cap);
  const clear = (t: Date) => taken.every((x) => Math.abs(x.getTime() - t.getTime()) >= gap);
  const dayCount = (t: Date) => {
    const day = localDate(t, rules.tz);
    return taken.filter((x) => localDate(x, rules.tz) === day).length;
  };
  const slots = [...new Set(rules.slots.filter((s) => /^\d{1,2}:\d{2}$/.test(s)))].sort((a, b) => a.padStart(5, "0").localeCompare(b.padStart(5, "0")));
  if (!slots.length) {
    let t = new Date(earliest);
    for (let i = 0; i < 500; i++) {
      if (dayCount(t) < cap && clear(t)) return t;
      const blocking = taken.filter((x) => Math.abs(x.getTime() - t.getTime()) < gap).map((x) => x.getTime() + gap);
      t = new Date(blocking.length ? Math.max(...blocking) : t.getTime() + 3600_000);
    }
    return null;
  }
  const start = localDate(earliest, rules.tz);
  for (let i = 0; i <= horizonDays; i++) {
    const day = new Date(Date.parse(start + "T12:00:00Z") + i * 86400_000).toISOString().slice(0, 10);
    for (const s of slots) {
      const t = zonedToUtc(day, s, rules.tz);
      if (t < earliest) continue;
      if (dayCount(t) >= cap) break;
      if (clear(t)) return t;
    }
  }
  return null;
}

export function fmtLocal(iso: string | null | undefined, tz = "Asia/Shanghai") {
  if (!iso) return "—";
  const d = new Date(iso);
  const t = new Date(d.getTime() + tzOffset(tz, d)).toISOString();
  return `${t.slice(5, 10)} ${t.slice(11, 16)}`;
}
