// BacktestDatePicker.tsx
// Themed date picker for the Crypto → Strategy Backtest bottom bar. The whole field is a
// button: clicking anywhere on it opens a calendar popover (above the field, since the bar
// is fixed to the bottom). Days outside [min, max] are disabled; the chosen Start→End
// range is highlighted. Clicking the month title switches to a month/year grid.
// Dates are ISO strings (YYYY-MM-DD) handled in UTC so timezone never shifts a day.
import { useEffect, useMemo, useRef, useState } from "react";

type Props = {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  min: string;
  max: string;
  /** the other end of the range, for highlighting */
  rangeStart?: string;
  rangeEnd?: string;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m: m - 1, d };
};
const todayIso = () => new Date().toISOString().slice(0, 10);

/** "02 Dec 2025 · Tue" */
function pretty(s: string) {
  if (!s) return "Select date";
  const { y, m, d } = parts(s);
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay();
  return `${pad(d)} ${MONTHS[m]} ${y}`.concat(
    ` · ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dow]}`,
  );
}

const CalIcon = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-[18px] w-[18px]"
  >
    <rect x="3" y="4.5" width="18" height="16" rx="3" />
    <path d="M3 9.5h18M8 3v3M16 3v3" />
  </svg>
);
const Chevron = ({ dir }: { dir: "l" | "r" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4"
  >
    <path d={dir === "l" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
  </svg>
);

export default function BacktestDatePicker({
  label,
  value,
  onChange,
  min,
  max,
  rangeStart,
  rangeEnd,
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"days" | "months">("days");
  const start = parts(value || max || todayIso());
  const [view, setView] = useState({ y: start.y, m: start.m });
  const ref = useRef<HTMLDivElement | null>(null);

  // re-centre on the selected date each time it opens
  const openPicker = () => {
    const p = parts(value || max || todayIso());
    setView({ y: p.y, m: p.m });
    setMode("days");
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const minP = min ? parts(min) : null;
  const maxP = max ? parts(max) : null;
  const monthKey = (y: number, m: number) => y * 12 + m;
  const canPrev = !minP || monthKey(view.y, view.m) > monthKey(minP.y, minP.m);
  const canNext = !maxP || monthKey(view.y, view.m) < monthKey(maxP.y, maxP.m);
  const shift = (delta: number) =>
    setView((v) => {
      const k = monthKey(v.y, v.m) + delta;
      return { y: Math.floor(k / 12), m: k % 12 };
    });

  // 6×7 grid, Monday first
  const cells = useMemo(() => {
    const first = new Date(Date.UTC(view.y, view.m, 1));
    const lead = (first.getUTCDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(Date.UTC(view.y, view.m, 1 - lead + i));
      return {
        iso: d.toISOString().slice(0, 10),
        day: d.getUTCDate(),
        inMonth: d.getUTCMonth() === view.m,
      };
    });
  }, [view]);

  const years = useMemo(() => {
    const a = minP?.y ?? start.y - 2;
    const b = maxP?.y ?? start.y + 1;
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }, [minP?.y, maxP?.y, start.y]);

  const today = todayIso();
  const pick = (d: string) => {
    onChange(d);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
        {label}
      </div>
      <button
        type="button"
        onClick={openPicker}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`group flex h-11 w-[210px] items-center gap-2.5 rounded-xl border bg-card px-3 text-left transition ${
          open
            ? "border-primary ring-4 ring-primary/15"
            : "border-border hover:border-primary/60 hover:bg-primary/[0.03]"
        }`}
      >
        <span
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition ${
            open
              ? "bg-primary text-white"
              : "bg-primary/10 text-primary group-hover:bg-primary/15"
          }`}
        >
          {CalIcon}
        </span>
        <span
          className={`truncate text-[14px] font-semibold tabular-nums ${value ? "text-heading" : "text-muted"}`}
        >
          {pretty(value)}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`${label} calendar`}
          className="topmenu-card desktop-submenu-pop absolute bottom-full left-0 z-50 mb-3 w-[300px] p-3.5"
        >
          {/* header */}
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              disabled={mode === "days" ? !canPrev : view.y <= years[0]}
              onClick={() =>
                mode === "days"
                  ? shift(-1)
                  : setView((v) => ({ ...v, y: v.y - 1 }))
              }
              className="grid h-8 w-8 place-items-center rounded-lg text-body transition hover:bg-primary/10 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
              aria-label="Previous"
            >
              <Chevron dir="l" />
            </button>
            <button
              type="button"
              onClick={() => setMode((m) => (m === "days" ? "months" : "days"))}
              className="rounded-lg px-3 py-1 font-heading text-[15px] font-bold text-heading transition hover:bg-primary/10 hover:text-primary"
            >
              {mode === "days" ? `${MONTHS_FULL[view.m]} ${view.y}` : view.y}
              <span className="ml-1 text-[11px] text-muted">▾</span>
            </button>
            <button
              type="button"
              disabled={
                mode === "days" ? !canNext : view.y >= years[years.length - 1]
              }
              onClick={() =>
                mode === "days"
                  ? shift(1)
                  : setView((v) => ({ ...v, y: v.y + 1 }))
              }
              className="grid h-8 w-8 place-items-center rounded-lg text-body transition hover:bg-primary/10 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
              aria-label="Next"
            >
              <Chevron dir="r" />
            </button>
          </div>

          {mode === "days" ? (
            <>
              <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-bold uppercase text-muted">
                {DOW.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {cells.map((c) => {
                  const disabled =
                    (!!min && c.iso < min) || (!!max && c.iso > max);
                  const selected = c.iso === value;
                  const lo = rangeStart || "";
                  const hi = rangeEnd || "";
                  const inRange = !!lo && !!hi && c.iso > lo && c.iso < hi;
                  const edge = c.iso === lo || c.iso === hi;
                  return (
                    <div
                      key={c.iso}
                      className={`flex justify-center ${inRange ? "bg-primary/10" : ""} ${
                        c.iso === lo && hi > lo
                          ? "rounded-l-full bg-gradient-to-r from-transparent from-50% to-primary/10 to-50%"
                          : ""
                      } ${c.iso === hi && hi > lo ? "rounded-r-full bg-gradient-to-l from-transparent from-50% to-primary/10 to-50%" : ""}`}
                    >
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => pick(c.iso)}
                        className={`relative h-9 w-9 rounded-full text-[13px] tabular-nums transition ${
                          selected
                            ? "bg-primary font-bold text-white shadow-[0_4px_12px_rgba(var(--nx-primary-rgb),0.45)]"
                            : edge
                              ? "bg-primary/20 font-bold text-primary"
                              : disabled
                                ? "cursor-not-allowed text-muted/35"
                                : c.inMonth
                                  ? "font-medium text-heading hover:bg-primary/15 hover:text-primary"
                                  : "text-muted/70 hover:bg-primary/10"
                        }`}
                      >
                        {c.day}
                        {c.iso === today && !selected && (
                          <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-primary" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 py-1">
              {MONTHS.map((name, m) => {
                const k = monthKey(view.y, m);
                const disabled =
                  (!!minP && k < monthKey(minP.y, minP.m)) ||
                  (!!maxP && k > monthKey(maxP.y, maxP.m));
                const current =
                  view.y === parts(value || "0-1-1").y &&
                  m === parts(value || "0-1-1").m;
                return (
                  <button
                    key={name}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setView({ y: view.y, m });
                      setMode("days");
                    }}
                    className={`h-11 rounded-xl text-[13px] font-semibold transition ${
                      current
                        ? "bg-primary text-white"
                        : disabled
                          ? "cursor-not-allowed text-muted/35"
                          : "text-heading hover:bg-primary/10 hover:text-primary"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}

          {/* footer shortcuts */}
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[12px] font-semibold">
            <button
              type="button"
              disabled={!min}
              onClick={() => min && pick(min)}
              className="rounded-md px-2 py-1 text-primary transition hover:bg-primary/10 disabled:opacity-40"
            >
              First day
            </button>
            <span className="text-muted">
              {min && max
                ? `${pretty(min).slice(0, 11)} – ${pretty(max).slice(0, 11)}`
                : ""}
            </span>
            <button
              type="button"
              disabled={!max}
              onClick={() => max && pick(max)}
              className="rounded-md px-2 py-1 text-primary transition hover:bg-primary/10 disabled:opacity-40"
            >
              Last day
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
