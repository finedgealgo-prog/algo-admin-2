// rebalanceSchedule.ts
// ────────────────────
// When a portfolio is next due for rebalancing. Same rules as the backtest engine
// (backtest_engine.generate_rebalance_dates):
//   monthly     day N of every month
//   bi-monthly  day N + 7 of every month
//   quarterly   day N of Jan / Apr / Jul / Oct
//   weekly      weekday N (1 = Monday … 5 = Friday)
//   bi-weekly   weekday N, every other week counted from when the portfolio was created
// A weekend or market holiday moves to the next trading day (or the previous one, if so set).

type Schedule = { frequency: string; day: string | number; alternative?: string; createdAt?: string };

const DAY_MS = 86_400_000;
const atMidnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const daysBetween = (from: Date, to: Date) => Math.round((atMidnight(to).getTime() - atMidnight(from).getTime()) / DAY_MS);

/** The next rebalance date on or after `today`, or null when the portfolio has no usable schedule. */
export function nextRebalanceDate({ frequency, day, alternative, createdAt }: Schedule, holidays: ReadonlySet<string>, today: Date) {
  const freq = String(frequency || "").trim().toLowerCase();
  const n = Number(day);
  if (!Number.isInteger(n) || n < 1) return null;

  const start = atMidnight(today);
  const targets: Date[] = [];
  if (freq === "weekly" || freq === "bi-weekly") {
    if (n > 5) return null;
    const created = createdAt ? atMidnight(new Date(createdAt)) : start;
    const anchor = new Date(created);
    anchor.setDate(anchor.getDate() + ((n - anchor.getDay() + 7) % 7));
    const step = freq === "weekly" ? 7 : 14;
    const first = Math.floor(daysBetween(anchor, start) / step) - 1;
    for (let i = first; i < first + 5; i += 1) targets.push(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + i * step));
  } else if (freq === "monthly" || freq === "bi-monthly" || freq === "quarterly") {
    const dayOfMonth = freq === "bi-monthly" ? n + 7 : n;
    for (let offset = -1; offset <= 8; offset += 1) {
      const month = new Date(start.getFullYear(), start.getMonth() + offset, 1);
      if (freq === "quarterly" && month.getMonth() % 3 !== 0) continue;
      targets.push(new Date(month.getFullYear(), month.getMonth(), dayOfMonth));
    }
  } else {
    return null;
  }

  const step = alternative === "previous_day" ? -1 : 1;
  for (const target of targets) {
    const date = new Date(target);
    while (date.getDay() === 0 || date.getDay() === 6 || holidays.has(ymd(date))) date.setDate(date.getDate() + step);
    if (date >= start) return date;
  }
  return null;
}
