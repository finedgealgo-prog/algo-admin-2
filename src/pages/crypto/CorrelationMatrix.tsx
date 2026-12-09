// CorrelationMatrix.tsx
// ─────────────────────
// AlgoTest-style Correlation Matrix of the strategies of a backtest: Pearson correlation of the daily
// PnL (by exit date, a day without a trade counts as 0). -999 = that strategy had no trades.
// Tabs: all days, or one weekday at a time (only the trades entered on that weekday).
import { memo, useMemo, useState } from "react";
import { WEEKDAYS, type Weekday } from "./cryptoBacktestTypes";

type Row = { id: string; name: string; checked: boolean; days: Weekday[] };
export type DaySeries = Record<string, Map<string, number>>;

/** Centred daily-PnL vector of a strategy over `dates` (plus its norm), so each pair is one dot product. */
function vectorOf(m: Map<string, number> | undefined, dates: string[]) {
  const n = dates.length;
  const v = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    v[i] = m?.get(dates[i]) ?? 0;
    sum += v[i];
  }
  const mean = n ? sum / n : 0;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    v[i] -= mean;
    sq += v[i] * v[i];
  }
  return { v, norm: Math.sqrt(sq) };
}

// above this many strategies the matrix (n² cells) would freeze the page: ask for a smaller set
const MAX_SHOWN = 60;

// Colours read off AlgoTest's own matrix: positives run from a soft blue-grey at 0 to navy at 1
// (0.11 → #a3abc9, 0.6 → #6372aa, 1 → #2c3f8f); every negative is a strong crimson that deepens
// towards -1 (-0.09 → #a8002a, -0.33 → #8f0023).
function cellColor(v: number) {
  const t = Math.min(1, Math.abs(v));
  const lerp = (from: number[], to: number[]) => `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * t)).join(", ")})`;
  return v >= 0 ? lerp([178, 184, 208], [44, 63, 143]) : lerp([172, 0, 42], [120, 0, 28]);
}

const LEGEND = [1, 0.8, 0.6, 0.4, 0.2, 0, -0.2, -0.4, -0.6, -0.8, -1];
// AlgoTest's colour bar, top (1) to bottom (-1)
const BAR = "linear-gradient(to bottom, #2b3f8c 0%, #34509f 10%, #4a86cf 30%, #3ea3ee 40%, #cfe6fa 45%, #ffffff 50%, #fbe3da 55%, #ee9d86 70%, #d4594a 80%, #bf1239 90%, #a50026 100%)";

function CorrelationMatrix({ rows, seriesOf }: { rows: Row[]; seriesOf: (day: Weekday | null) => DaySeries }) {
  const [openPick, setOpen] = useState<boolean | null>(null);
  // a very long list starts collapsed; the matrix is only built once it is opened
  const open = openPick ?? rows.length <= MAX_SHOWN;
  const [onlyChecked, setOnlyChecked] = useState(false);
  const [picked, setPicked] = useState<Weekday | null>(null);
  // only the weekdays the strategies actually run on (the ones chosen) get a tab
  const days = useMemo(() => WEEKDAYS.filter((d) => rows.some((r) => r.days.includes(d))), [rows]);
  const day = picked && days.includes(picked) ? picked : null;
  const series = useMemo(() => (open ? seriesOf(day) : {}), [open, seriesOf, day]);

  // AlgoTest lists the strategies last-to-first, so strategy 1 is at the bottom-left corner
  // on one weekday, only the strategies that trade on it are listed
  const shown = useMemo(
    () => rows.filter((r) => (!onlyChecked || r.checked) && (!day || (series[r.id]?.size ?? 0) > 0)).slice().reverse(),
    [rows, onlyChecked, day, series],
  );
  const tooMany = shown.length > MAX_SHOWN;
  const matrix = useMemo(() => {
    if (tooMany) return [];
    const dates = Array.from(new Set(shown.flatMap((r) => Array.from(series[r.id]?.keys() ?? [])))).sort();
    const vecs = shown.map((r) => (series[r.id]?.size ? vectorOf(series[r.id], dates) : null));
    return shown.map((_a, i) =>
      shown.map((_b, j) => {
        if (j > i) return 0; // upper triangle is not drawn
        const x = vecs[i];
        const y = vecs[j];
        if (!x || !y) return -999;
        if (i === j) return 1;
        if (!x.norm || !y.norm) return 0;
        let dot = 0;
        for (let k = 0; k < x.v.length; k++) dot += x.v[k] * y.v[k];
        return Math.round((dot / (x.norm * y.norm)) * 100) / 100;
      }),
    );
  }, [shown, series, tooMany]);

  const cell = 76;

  return (
    <div className="nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)] print:hidden">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-heading">Correlation Matrix</h2>
          <p className="text-[13px] text-muted">Identify strategy correlations to optimize diversification and manage portfolio risk.</p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} className="rounded-md border border-primary px-4 py-2 text-[13px] font-semibold text-primary">
          {open ? "Hide" : "Show"}
        </button>
      </div>

      {open && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted">
              Show only checked
              <button
                type="button"
                role="switch"
                aria-checked={onlyChecked}
                onClick={() => setOnlyChecked((v) => !v)}
                className={`relative h-5 w-9 rounded-full transition-colors ${onlyChecked ? "bg-primary" : "bg-border"}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${onlyChecked ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[null, ...days].map((d) => (
                <button
                  key={d ?? "all"}
                  type="button"
                  onClick={() => setPicked(d)}
                  className={`rounded-md border px-3 py-1 text-[12px] font-semibold capitalize ${day === d ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}
                >
                  {d ? d.slice(0, 3) : "All days"}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-2 text-[13px] font-bold text-red-600">* -999 in the Correlation Matrix means one of the strategies didn't have any trades *</p>
          {day && <p className="text-[12px] text-muted">Only trades entered on a {day[0].toUpperCase() + day.slice(1)} are used.</p>}

          {shown.length < 2 ? (
            <p className="mt-4 text-sm text-muted">Select at least two strategies.</p>
          ) : tooMany ? (
            <p className="mt-4 text-sm text-muted">
              {shown.length} strategies are too many to draw as a matrix ({MAX_SHOWN} at most). Turn on "Show only checked", untick the weak ones, or pick a single weekday tab.
            </p>
          ) : (
            <div className="mt-3 flex items-start gap-4 overflow-x-auto pb-2">
              <div>
                <div className="text-[13px] font-semibold text-heading">Correlation</div>
                <div className="mt-2 flex">
                  <div className="mr-2 flex flex-col">
                    {shown.map((r) => (
                      <div key={r.id} title={r.name} style={{ height: cell }} className="flex w-[220px] items-center justify-end text-right text-[11px] text-heading">
                        <span className="min-w-0 truncate">{r.name}</span>
                      </div>
                    ))}
                  </div>
                  <div>
                    {shown.map((a, i) => (
                      <div key={a.id} className="flex" style={{ height: cell }}>
                        {shown.map((b, j) =>
                          j > i ? (
                            <div key={b.id} style={{ width: cell }} />
                          ) : (
                            <div
                              key={b.id}
                              title={`${a.name} × ${b.name}: ${matrix[i][j]}`}
                              style={{ width: cell, background: matrix[i][j] === -999 ? "#9ca3af" : cellColor(matrix[i][j]) }}
                              className="flex items-center justify-center border border-white text-[12px] font-bold text-white dark:border-card"
                            >
                              {matrix[i][j]}
                            </div>
                          ),
                        )}
                      </div>
                    ))}
                    <div className="flex" style={{ height: 130 }}>
                      {shown.map((b) => (
                        <div key={b.id} style={{ width: cell }} className="relative">
                          <span title={b.name} className="absolute right-[40%] top-2 w-[130px] origin-top-right -rotate-45 truncate text-right text-[11px] text-heading">{b.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="ml-auto hidden shrink-0 sm:block" style={{ width: 70 }}>
                <div className="h-[260px] w-4 rounded" style={{ background: BAR }} />
                <div className="-mt-[260px] ml-6 flex h-[260px] flex-col justify-between text-[10px] text-muted">
                  {LEGEND.map((l) => <span key={l}>{l}</span>)}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default memo(CorrelationMatrix);
