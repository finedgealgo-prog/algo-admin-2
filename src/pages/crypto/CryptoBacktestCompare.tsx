// CryptoBacktestCompare.tsx
// Compare tab: runs FinEdge strategies and CryptoX strategies over the same dates, shows each
// side, both combined, and which side is better on every statistic. Strategies run with their
// saved qty / run days; no slippage or charges (the same default as the other two tabs).
import { useEffect, useMemo, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { useTheme } from "../../context/ThemeContext";
import { authFetch } from "../../utils/authGuard";
import BacktestDateRange from "./BacktestDateRange";
import {
  addTrade,
  computeStats,
  rawToTrades,
  sortedPeriods,
  type Period,
  type Periods,
  type RawTrade,
  type Stats,
} from "./CryptoBacktest";
import type { Weekdays } from "./cryptoBacktestTypes";

const ALGO2_API_BASE = (
  (import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010"
).replace(/\/+$/, "");
const DATA_URL = `${ALGO2_API_BASE}/crypto/backtest/data`;

type Data = {
  results: { item_id: string; results: { trade_wise_results: RawTrade[] } }[];
  config?: { usd_inr_rate?: number; items: { item_id: string; checked: boolean; multiplier: number; weekdays: Partial<Weekdays> }[] };
  first_date?: string | null;
  last_date?: string | null;
};

async function getData(params: Record<string, string>): Promise<Data> {
  const res = await authFetch(`${DATA_URL}?${new URLSearchParams(params)}`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.detail || `HTTP ${res.status}`);
  return body as Data;
}

/** Adds every counted trade of one dataset into `periods` (₹) and returns how many. */
function addData(periods: Periods, data: Data, rate: number) {
  const cfg = new Map((data.config?.items ?? []).map((c) => [c.item_id, c]));
  let count = 0;
  let strategies = 0;
  data.results.forEach((r) => {
    const c = cfg.get(r.item_id);
    const qty = c?.multiplier ?? 1;
    if (c?.checked === false || qty <= 0) return;
    strategies += 1;
    rawToTrades(r.results.trade_wise_results || []).forEach((t) => {
      if (c?.weekdays?.[t.weekday] === false) return;
      addTrade(periods, t, t.pnlUsd * qty * rate);
      count += 1;
    });
  });
  return { count, strategies };
}

type Side = { stats: Stats; list: Period[]; strategies: number };

function buildSide(datasets: Data[], rate: number): Side {
  const periods: Periods = {};
  let count = 0;
  let strategies = 0;
  datasets.forEach((d) => {
    const added = addData(periods, d, rate);
    count += added.count;
    strategies += added.strategies;
  });
  const list = sortedPeriods(periods);
  return { stats: computeStats(list, count), list, strategies };
}

const money = (v: number) => `₹ ${Math.round(v).toLocaleString("en-IN")}`;
const ratio = (v: number | null) => (v == null ? "—" : v.toFixed(2));

type Metric = {
  label: string;
  help: string;
  value: (s: Stats) => number | null;
  show: (v: number | null) => string;
  /** which direction wins */
  better: "high" | "low";
  /** grows with the quantity traded, so it is left out of the overall score */
  sizeBased?: boolean;
};

const METRICS: Metric[] = [
  { label: "Return / Max Drawdown", help: "Profit earned for each rupee of the biggest fall", value: (s) => s.returnToMdd, show: ratio, better: "high" },
  { label: "Win %", help: "Share of days that ended in profit", value: (s) => s.winPct, show: (v) => `${ratio(v)}%`, better: "high" },
  { label: "Reward to Risk", help: "Average winning day compared with average losing day", value: (s) => s.rewardToRisk, show: ratio, better: "high" },
  { label: "Expectancy Ratio", help: "Expected result per day for each rupee risked", value: (s) => s.expectancyRatio, show: ratio, better: "high" },
  { label: "Longest Losing Streak", help: "Losing days in a row", value: (s) => s.maxLs, show: (v) => `${v ?? 0} days`, better: "low" },
  { label: "Longest Time Without New High", help: "Trading days spent recovering", value: (s) => s.dd.maxRun, show: (v) => `${v ?? 0} days`, better: "low" },
  { label: "Total Profit", help: "Depends on quantity", value: (s) => s.total, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Average Profit per Day", help: "Depends on quantity", value: (s) => s.avg, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Max Drawdown", help: "Biggest fall from a high. Depends on quantity", value: (s) => s.dd.mdd, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Worst Day", help: "Depends on quantity", value: (s) => s.maxLoss, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
];

function winner(m: Metric, a: Stats, b: Stats): "own" | "cryptox" | "tie" {
  const x = m.value(a);
  const y = m.value(b);
  if (x == null || y == null || Math.abs(x - y) < 0.005) return "tie";
  return (m.better === "high" ? x > y : x < y) ? "own" : "cryptox";
}

const NAMES = { own: "FinEdge", cryptox: "CryptoX", combined: "Combined" };
const COLORS = ["#05a4bf", "#f59e0b", "#22c55e"];
const cardCls = "rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]";
const thCls = "bg-surface-alt px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-body";

export default function CryptoBacktestCompare() {
  // dates both datasets have
  const [range, setRange] = useState<{ first: string; last: string; selected: number; total: number } | null>(null);
  const [result, setResult] = useState<{ own: Side; cryptox: Side; combined: Side; start: string; end: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { theme } = useTheme();

  useEffect(() => {
    Promise.all([getData({ include_trades: "false", source: "own" }), getData({ include_trades: "false", source: "cryptox" })])
      .then(([a, b]) => {
        if (!a.first_date || !a.last_date) throw new Error("No FinEdge backtest data yet.");
        if (!b.first_date || !b.last_date) throw new Error("No CryptoX data yet. It is imported automatically; please check again later.");
        const first = a.first_date > b.first_date ? a.first_date : b.first_date;
        const last = a.last_date < b.last_date ? a.last_date : b.last_date;
        if (first > last) throw new Error("The two datasets have no dates in common.");
        const items = [...(a.config?.items ?? []), ...(b.config?.items ?? [])];
        const selected = items.filter((i) => i.checked !== false && i.multiplier > 0).length;
        setRange({ first, last, selected, total: items.length });
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const run = async (start: string, end: string) => {
    setLoading(true);
    setError("");
    try {
      const [a, b] = await Promise.all(
        ["own", "cryptox"].map((source) => getData({ start_date: start, end_date: end, source })),
      );
      const rate = a.config?.usd_inr_rate || 85;
      setResult({ own: buildSide([a], rate), cryptox: buildSide([b], rate), combined: buildSide([a, b], rate), start, end });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const score = useMemo(() => {
    if (!result) return null;
    const wins = { own: 0, cryptox: 0, tie: 0 };
    METRICS.filter((m) => !m.sizeBased).forEach((m) => (wins[winner(m, result.own.stats, result.cryptox.stats)] += 1));
    return wins;
  }, [result]);

  const chart = useMemo(() => {
    if (!result) return null;
    const days = result.combined.list.map((p) => p.date);
    const series = (["own", "cryptox", "combined"] as const).map((key) => {
      const byDay = new Map(result[key].list.map((p) => [p.date, p.pnl]));
      let total = 0;
      return { name: NAMES[key], data: days.map((d) => Math.round((total += byDay.get(d) ?? 0))) };
    });
    const options: ApexOptions = {
      chart: { type: "line", toolbar: { show: false }, animations: { enabled: false }, foreColor: theme === "dark" ? "#9fb4b8" : "#3d4857" },
      colors: COLORS,
      stroke: { width: 2.5 },
      xaxis: { categories: days, tickAmount: 10, labels: { rotate: 0, hideOverlappingLabels: true }, tooltip: { enabled: false } },
      yaxis: { labels: { formatter: (v) => Math.round(v).toLocaleString("en-IN") } },
      tooltip: { theme: theme === "dark" ? "dark" : "light", y: { formatter: (v) => money(v) } },
      legend: { position: "top" },
    };
    return { series, options };
  }, [result, theme]);

  return (
    <div className="space-y-5 pb-28 font-body text-body">
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-[13px] text-red-500">{error}</div>}
      {!result && !error && (
        <div className={`${cardCls} py-16 text-center text-[14px] text-muted`}>
          {loading ? "Comparing…" : range ? "Choose the dates below and press Backtest to compare." : "Loading…"}
        </div>
      )}

      {result && score && chart && (
        <>
          <div className={cardCls}>
            <h2 className="font-heading text-lg font-bold text-heading">
              {score.own === score.cryptox
                ? "Both are even on the quality stats"
                : `${score.own > score.cryptox ? NAMES.own : NAMES.cryptox} is ahead on the quality stats`}
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              FinEdge wins {score.own}, CryptoX wins {score.cryptox}
              {score.tie ? `, ${score.tie} tied` : ""} · {result.start} to {result.end} · without charges and slippage
            </p>
          </div>

          <div className={`${cardCls} overflow-x-auto`}>
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr>
                  <th className={`${thCls} rounded-l-xl`}>Statistic</th>
                  <th className={thCls}>FinEdge ({result.own.strategies})</th>
                  <th className={thCls}>CryptoX ({result.cryptox.strategies})</th>
                  <th className={thCls}>Combined ({result.combined.strategies})</th>
                  <th className={`${thCls} rounded-r-xl`}>Best</th>
                </tr>
              </thead>
              <tbody>
                {METRICS.map((m) => {
                  const best = winner(m, result.own.stats, result.cryptox.stats);
                  return (
                    <tr key={m.label} className="border-b border-border">
                      <td className="px-3 py-3">
                        <div className="font-semibold text-heading">{m.label}</div>
                        <div className="text-[11.5px] text-muted">{m.help}</div>
                      </td>
                      {(["own", "cryptox", "combined"] as const).map((key) => (
                        <td key={key} className={`px-3 py-3 ${best === key ? "font-bold text-emerald-600 dark:text-emerald-400" : ""}`}>
                          {m.show(m.value(result[key].stats))}
                        </td>
                      ))}
                      <td className="px-3 py-3 font-semibold text-heading">{best === "tie" ? "Even" : NAMES[best]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 text-[12px] text-muted">
              The two sets trade different quantities, so rupee figures are not a like-for-like comparison and are left out of
              the score. Backtest results are hypothetical and do not guarantee future returns.
            </p>
          </div>

          <div className={cardCls}>
            <h3 className="mb-2 font-heading text-[15px] font-bold text-heading">Cumulative PnL</h3>
            <Chart options={chart.options} series={chart.series} type="line" height={360} />
          </div>
        </>
      )}

      {range && (
        <BacktestDateRange
          min={range.first}
          max={range.last}
          loading={loading}
          selected={range.selected}
          total={range.total}
          onRun={run}
        />
      )}
    </div>
  );
}
