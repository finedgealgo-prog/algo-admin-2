// BacktestDateRange.tsx
// Start / End date pickers + Backtest button for Crypto → Strategy Backtest. Nothing runs
// until the button is pressed; then the range is sent to
// GET /crypto/backtest/data?start_date&end_date (inclusive, by trade entry date), so only
// that slice of the stored AlgoTest data is loaded and every chart / stat is computed.
// The presets (1M, 3M …) only fill the two dates.
import { useEffect, useState } from "react";
import BacktestDatePicker from "./BacktestDatePicker";

type Props = {
  /** full stored range (calendar limits), YYYY-MM-DD */
  min: string;
  max: string;
  loading: boolean;
  /** ticked strategies / all strategies, shown next to the button */
  selected: number;
  total: number;
  onRun: (start: string, end: string) => void;
};

const PRESETS: { label: string; months: number | null }[] = [
  { label: "1M", months: 1 },
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "All", months: null },
];

/** The same day `months` back from `last` (1Y from 12 Dec 2026 = 12 Dec 2025), clamped to `first`. */
function monthsBack(last: string, months: number, first: string) {
  const d = new Date(`${last}T00:00:00Z`);
  if (!last || Number.isNaN(d.getTime())) return first; // no stored data yet
  d.setUTCMonth(d.getUTCMonth() - months);
  const iso = d.toISOString().slice(0, 10);
  return iso < first ? first : iso;
}

export default function BacktestDateRange({
  min,
  max,
  loading,
  selected,
  total,
  onRun,
}: Props) {
  // default: the last year (the 1Y preset), up to the last stored day
  const [from, setFrom] = useState(() => (min && max ? monthsBack(max, 12, min) : ""));
  const [to, setTo] = useState(max);
  useEffect(() => setFrom((f) => f || (min && max ? monthsBack(max, 12, min) : "")), [min, max]);
  useEffect(() => setTo((t) => t || max), [max]);

  const valid = !!from && !!to && from <= to && from >= min && to <= max;
  const activePreset = PRESETS.find((p) =>
    p.months == null
      ? from === min && to === max
      : to === max && from === monthsBack(max, p.months, min),
  )?.label;

  const rangeError =
    from && to && from > to
      ? "Start date must be on or before End date."
      : from && to && (from < min || to > max)
        ? `Data is available from ${min} to ${max}.`
        : "";

  // Fixed to the bottom of the viewport so the Backtest button is always reachable.
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="flex flex-wrap items-end gap-4 px-4 py-3 md:px-6">
        <BacktestDatePicker
          label="Start date"
          value={from}
          onChange={setFrom}
          min={min}
          max={to || max}
          rangeStart={from}
          rangeEnd={to}
        />
        <span className="hidden pb-3 text-muted sm:inline">→</span>
        <BacktestDatePicker
          label="End date"
          value={to}
          onChange={setTo}
          min={from || min}
          max={max}
          rangeStart={from}
          rangeEnd={to}
        />
        <div className="inline-flex h-11 items-center rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={loading}
              onClick={() => {
                setFrom(
                  p.months == null ? min : monthsBack(max, p.months, min),
                );
                setTo(max);
              }}
              className={`rounded-full px-3 py-1.5 transition ${
                activePreset === p.label
                  ? "bg-primary text-white shadow-sm"
                  : "text-body hover:text-primary"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {rangeError && (
          <span className="pb-3 text-[12px] text-red-500">{rangeError}</span>
        )}
        <div className="ml-auto flex items-center gap-4">
          <span className="hidden text-[13px] text-muted sm:inline">
            <span className="font-semibold text-heading">{selected}</span> of{" "}
            {total} strategies selected
          </span>
          <button
            type="button"
            disabled={!valid || loading || selected === 0}
            onClick={() => onRun(from, to)}
            className="nx-btn nx-btn-primary h-11 min-w-[150px] px-7 text-[15px] font-bold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                Running…
              </span>
            ) : (
              "Backtest"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
