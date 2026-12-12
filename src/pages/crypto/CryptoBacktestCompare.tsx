// CryptoBacktestCompare.tsx
// Compare tab: runs the three strategy sets — FinEdge, Old Strategies and CryptoX — over the same dates, side by side
// (never merged into one), and shows which set is best on every statistic. Strategies run with their
// saved qty / run days; slippage and taxes & charges are off until you set them, and apply to all three sets.
import { Fragment, useEffect, useMemo, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { useTheme } from "../../context/ThemeContext";
import { authFetch } from "../../utils/authGuard";
import BacktestDateRange from "./BacktestDateRange";
import BacktestCharges, { type ChargeTotals, type FeeModel } from "./BacktestCharges";
import {
  addTrade,
  computeStats,
  rawToTrades,
  sortedPeriods,
  tradeChargesUsd,
  type Period,
  type Periods,
  type RawTrade,
  type Stats,
} from "./CryptoBacktest";
import { WEEKDAYS, type Weekdays } from "./cryptoBacktestTypes";

const ALGO2_API_BASE = (
  (import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010"
).replace(/\/+$/, "");
const DATA_URL = `${ALGO2_API_BASE}/crypto/backtest/data`;

type Data = {
  results: { item_id: string; results: { trade_wise_results: RawTrade[] } }[];
  config?: { usd_inr_rate?: number; items: { item_id: string; name?: string; ticker?: string; checked: boolean; multiplier: number; weekdays: Partial<Weekdays> }[] };
  first_date?: string | null;
  last_date?: string | null;
  synced_date?: string | null; // the day the last sync covered (today) — can be after last_date
};

async function getData(params: Record<string, string>): Promise<Data> {
  const res = await authFetch(`${DATA_URL}?${new URLSearchParams(params)}`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.detail || `HTTP ${res.status}`);
  return body as Data;
}

type Costs = { slipPct: number; chargesOn: boolean; model: FeeModel; /** overall multiplier of the whole set, on top of each strategy's own */ setMult: number };

/** Where a set's profit came from, trade by trade (₹, after slippage / charges / multipliers). */
type Breakdown = {
  grossProfit: number;
  grossLoss: number; // negative
  tradeWins: number;
  tradeLosses: number;
  best: number;
  worst: number;
  byWeekday: Record<string, number>;
  byCoin: Record<string, number>;
  byStrategy: Record<string, { name: string; coin: string; total: number; trades: number }>;
};
const newBreakdown = (): Breakdown => ({ grossProfit: 0, grossLoss: 0, tradeWins: 0, tradeLosses: 0, best: 0, worst: 0, byWeekday: {}, byCoin: {}, byStrategy: {} });
const coinOf = (ticker?: string) => (ticker ? ticker.replace(/^DELTA_/, "").replace(/USD.*$/, "") : "") || "Other";

/** Adds every counted trade of one dataset into `periods` (₹) and returns how many. Slippage is charged on both fills of
 *  every leg and, when on, the trading fee + GST — the same way the other tabs do it. */
function addData(periods: Periods, data: Data, rate: number, costs: Costs, charges: ChargeTotals, bd: Breakdown) {
  const cfg = new Map((data.config?.items ?? []).map((c) => [c.item_id, c]));
  const gst = costs.model.gstPct / 100;
  let count = 0;
  let strategies = 0;
  data.results.forEach((r) => {
    const c = cfg.get(r.item_id);
    const ownQty = c?.multiplier ?? 1;
    if (c?.checked === false || ownQty <= 0) return;
    const qty = ownQty * costs.setMult;   // e.g. strategy ×2 inside a set ×3 trades ×6
    if (qty <= 0) return;
    strategies += 1;
    const coin = coinOf(c?.ticker);
    const row = (bd.byStrategy[r.item_id] ??= { name: c?.name || r.item_id, coin, total: 0, trades: 0 });
    rawToTrades(r.results.trade_wise_results || []).forEach((t) => {
      if (c?.weekdays?.[t.weekday] === false) return;
      const [notional, fee] = tradeChargesUsd(t, costs.slipPct, costs.model);
      const chargeUsd = costs.chargesOn ? fee * (1 + gst) : 0;
      const value = (t.pnlUsd - (t.turnoverUsd * costs.slipPct) / 100 - chargeUsd) * qty * rate;
      addTrade(periods, t, value);
      charges.notional += notional * qty * rate;
      charges.tradingFee += fee * qty * rate;
      charges.gst += fee * gst * qty * rate;
      if (value > 0) { bd.grossProfit += value; bd.tradeWins += 1; } else { bd.grossLoss += value; bd.tradeLosses += 1; }
      bd.best = Math.max(bd.best, value);
      bd.worst = Math.min(bd.worst, value);
      bd.byWeekday[t.weekday] = (bd.byWeekday[t.weekday] ?? 0) + value;
      bd.byCoin[coin] = (bd.byCoin[coin] ?? 0) + value;
      row.total += value;
      row.trades += 1;
      count += 1;
    });
  });
  return { count, strategies };
}

type Side = { stats: Stats; list: Period[]; strategies: number; charges: ChargeTotals; bd: Breakdown; rate: number };

function buildSide(datasets: Data[], rate: number, costs: Costs): Side {
  const periods: Periods = {};
  const charges: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
  const bd = newBreakdown();
  let count = 0;
  let strategies = 0;
  datasets.forEach((d) => {
    const added = addData(periods, d, rate, costs, charges, bd);
    count += added.count;
    strategies += added.strategies;
  });
  const list = sortedPeriods(periods);
  return { stats: computeStats(list, count), list, strategies, charges, bd, rate };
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

// The six statistics that decide which set is best overall (the same names the other tabs use). Each one is judged on its
// own: the set with the best value gets the point, so the overall winner is the set with the most points.
// The rupee rows below them depend on the quantity traded, so they are shown for information only.
const METRICS: Metric[] = [
  { label: "Return / Max DD", help: "Profit earned for each rupee of the biggest fall", value: (s) => s.returnToMdd, show: ratio, better: "high" },
  { label: "Reward to Risk Ratio", help: "Average winning period compared with average losing period", value: (s) => s.rewardToRisk, show: ratio, better: "high" },
  { label: "Expectancy Ratio", help: "Expected result per period for each rupee risked", value: (s) => s.expectancyRatio, show: ratio, better: "high" },
  { label: "Max Win Streak (Periods)", help: "Winning periods in a row", value: (s) => s.maxWs, show: (v) => `${v ?? 0}`, better: "high" },
  { label: "Max Losing Streak (Periods)", help: "Losing periods in a row", value: (s) => s.maxLs, show: (v) => `${v ?? 0}`, better: "low" },
  { label: "Max days in any drawdown (Periods)", help: "Longest stretch without a new high — trading days spent recovering", value: (s) => s.dd.maxRun, show: (v) => `${v ?? 0}`, better: "low" },
  { label: "Total Profit", help: "Depends on quantity — not scored", value: (s) => s.total, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Average Profit per Day", help: "Depends on quantity — not scored", value: (s) => s.avg, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Max Drawdown", help: "Biggest fall from a high. Depends on quantity — not scored", value: (s) => s.dd.mdd, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
  { label: "Worst Day", help: "Depends on quantity — not scored", value: (s) => s.maxLoss, show: (v) => money(v ?? 0), better: "high", sizeBased: true },
];

type Key = "own" | "old" | "cryptox";
const KEYS: Key[] = ["own", "old", "cryptox"];

/** The set with the best value for this statistic ("tie" when the top two are the same). */
function winner(m: Metric, stats: Record<Key, Stats>): Key | "tie" {
  const vals = KEYS.map((k) => ({ k, v: m.value(stats[k]) })).filter((x): x is { k: Key; v: number } => x.v != null);
  if (vals.length < 2) return "tie";
  vals.sort((p, q) => (m.better === "high" ? q.v - p.v : p.v - q.v));
  return Math.abs(vals[0].v - vals[1].v) < 0.005 ? "tie" : vals[0].k;
}

/** The set with the worst value for this statistic ("tie" when the bottom two are the same). */
function loser(m: Metric, stats: Record<Key, Stats>): Key | "tie" {
  const vals = KEYS.map((k) => ({ k, v: m.value(stats[k]) })).filter((x): x is { k: Key; v: number } => x.v != null);
  if (vals.length < 3) return "tie";
  vals.sort((p, q) => (m.better === "high" ? p.v - q.v : q.v - p.v));
  return Math.abs(vals[0].v - vals[1].v) < 0.005 ? "tie" : vals[0].k;
}

const NAMES: Record<Key, string> = { own: "FinEdge", old: "Old Strategies", cryptox: "CryptoX" };
const COLORS = ["#05a4bf", "#a855f7", "#f59e0b"];
const SET_COLORS: Record<Key, string> = { own: COLORS[0], old: COLORS[1], cryptox: COLORS[2] };
const cardCls = "rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]";

const MEDAL = ["🥇", "🥈", "🥉"];

const tone = (v: number) => (v > 0 ? "text-emerald-600 dark:text-emerald-400" : v < 0 ? "text-rose-600 dark:text-rose-400" : "text-muted");

/** Rows × the three sets, every value in ₹ coloured green / red, with an optional total row. */
function ProfitTable({ title, hint, rows, total = true }: { title: string; hint?: string; rows: { label: string; v: Record<Key, number> }[]; total?: boolean }) {
  const sum = (k: Key) => rows.reduce((a, r) => a + r.v[k], 0);
  return (
    <div className={cardCls}>
      <h3 className="font-heading text-[15px] font-bold text-heading">{title}</h3>
      {hint && <p className="mb-3 mt-0.5 text-[12px] text-muted">{hint}</p>}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[520px] border-collapse text-[13px]">
          <thead>
            <tr className="bg-surface-alt text-left text-[11.5px] font-bold uppercase tracking-wide text-body">
              <th className="px-4 py-3">&nbsp;</th>
              {KEYS.map((k) => (
                <th key={k} className="px-4 py-3 text-center">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <td className="px-4 py-2.5 font-semibold text-heading">{r.label}</td>
                {KEYS.map((k) => (
                  <td key={k} className={`px-4 py-2.5 text-center tabular-nums ${tone(r.v[k])}`}>{money(r.v[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {total && rows.length > 1 && (
            <tfoot>
              <tr className="border-t-2 border-border bg-surface-alt/60">
                <td className="px-4 py-2.5 font-bold text-heading">Total</td>
                {KEYS.map((k) => (
                  <td key={k} className={`px-4 py-2.5 text-center font-bold tabular-nums ${tone(sum(k))}`}>{money(sum(k))}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** The same statistic, said in plain words — used to explain why a set won. {v} is that set's value. */
const PLAIN: Record<string, { win: (v: string) => string; lose: (v: string) => string }> = {
  "Return / Max DD": {
    win: (v) => `For every ₹1 of its biggest fall it earned ₹${v} — the best payback for the risk taken.`,
    lose: (v) => `Earned only ₹${v} for every ₹1 of its biggest fall.`,
  },
  "Reward to Risk Ratio": {
    win: (v) => `A winning day earns ${v}× what a losing day costs — its wins are big compared with its losses.`,
    lose: (v) => `A winning day earns only ${v}× what a losing day costs.`,
  },
  "Expectancy Ratio": {
    win: (v) => `On a typical day it can expect to make ${v}× the size of an average loss.`,
    lose: (v) => `On a typical day it expects only ${v}× the size of an average loss.`,
  },
  "Max Win Streak (Periods)": {
    win: (v) => `Its longest winning run is ${v} days in a row.`,
    lose: (v) => `Its longest winning run is only ${v} days in a row.`,
  },
  "Max Losing Streak (Periods)": {
    win: (v) => `It never lost more than ${v} day${v === "1" ? "" : "s"} in a row — losses stay short.`,
    lose: (v) => `It lost ${v} days in a row at its worst.`,
  },
  "Max days in any drawdown (Periods)": {
    win: (v) => `It never waited more than ${v} days to make a new high — it recovers quickly.`,
    lose: (v) => `It waited up to ${v} days to make a new high.`,
  },
};

const WHY: Record<string, { icon: string; title: string }> = {
  "Return / Max DD": { icon: "💰", title: "Best payback for the risk taken" },
  "Reward to Risk Ratio": { icon: "⚖️", title: "Wins are bigger than losses" },
  "Expectancy Ratio": { icon: "🎯", title: "Dependable on an ordinary day" },
  "Max Win Streak (Periods)": { icon: "🔥", title: "Long winning runs" },
  "Max Losing Streak (Periods)": { icon: "🛡️", title: "Losing streaks stay short" },
  "Max days in any drawdown (Periods)": { icon: "⏱️", title: "Bounces back quickly" },
};

export default function CryptoBacktestCompare() {
  // dates both datasets have
  const [range, setRange] = useState<{ first: string; last: string; selected: number; total: number } | null>(null);
  const [fetched, setFetched] = useState<{ raw: Record<Key, Data>; start: string; end: string } | null>(null);
  // costs, applied to all three sets and recalculated instantly (no new request)
  const [slipPct, setSlipPct] = useState(0);
  const [chargesOn, setChargesOn] = useState(false);
  // overall multiplier per set: every strategy in it is multiplied by this on top of its own (2 × 3 = 6)
  const [setMults, setSetMults] = useState<Record<Key, number>>({ own: 1, old: 1, cryptox: 1 });
  const [feeModel, setFeeModel] = useState<FeeModel>({ ratePct: 0.01, capPct: 3.5, gstPct: 18 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { theme } = useTheme();

  useEffect(() => {
    Promise.all(KEYS.map((source) => getData({ include_trades: "false", source })))
      .then((all) => {
        all.forEach((d, i) => {
          if (!d.first_date || !d.last_date) throw new Error(`No ${NAMES[KEYS[i]]} backtest data yet.${KEYS[i] === "cryptox" ? " It is imported automatically; please check again later." : ""}`);
        });
        // dates all three sets have; the range ends on the synced day (today), like the other tabs
        const first = all.reduce((m, d) => (d.first_date! > m ? d.first_date! : m), "");
        const last = all.reduce((m, d) => {
          const end = d.synced_date && d.synced_date > d.last_date! ? d.synced_date : d.last_date!;
          return !m || end < m ? end : m;
        }, "");
        if (first > last) throw new Error("The three sets have no dates in common.");
        const items = all.flatMap((d) => d.config?.items ?? []);
        const selected = items.filter((i) => i.checked !== false && i.multiplier > 0).length;
        setRange({ first, last, selected, total: items.length });
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const run = async (start: string, end: string) => {
    setLoading(true);
    setError("");
    try {
      const [a, o, b] = await Promise.all(KEYS.map((source) => getData({ start_date: start, end_date: end, source })));
      setFetched({ raw: { own: a, old: o, cryptox: b }, start, end });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // the three sets with the chosen slippage / charges applied — recalculated instantly when those change
  const result = useMemo(() => {
    if (!fetched) return null;
    const rate = fetched.raw.own.config?.usd_inr_rate || 85;
    const costs = (k: Key): Costs => ({ slipPct, chargesOn, model: feeModel, setMult: setMults[k] });
    return {
      own: buildSide([fetched.raw.own], rate, costs("own")),
      old: buildSide([fetched.raw.old], rate, costs("old")),
      cryptox: buildSide([fetched.raw.cryptox], rate, costs("cryptox")),
      start: fetched.start,
      end: fetched.end,
    };
  }, [fetched, slipPct, chargesOn, feeModel, setMults]);

  const allStats = useMemo(() => (result ? { own: result.own.stats, old: result.old.stats, cryptox: result.cryptox.stats } : null), [result]);

  const chargeTotals = useMemo<ChargeTotals>(() => {
    const t: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
    if (result) KEYS.forEach((k) => { t.notional += result[k].charges.notional; t.tradingFee += result[k].charges.tradingFee; t.gst += result[k].charges.gst; });
    return t;
  }, [result]);

  // Overall rating out of 10 from the six scored statistics: each statistic puts the three sets on a 0–1 scale (best value
  // = 1, worst = 0, all equal = 0.5; for "lower is better" ones the scale is flipped) and the rating is the average × 10.
  // A statistic a set has no value for (e.g. no drawdown yet) is left out of that set's average.
  const score = useMemo(() => {
    if (!result) return null;
    const stats = { own: result.own.stats, old: result.old.stats, cryptox: result.cryptox.stats };
    const wins: Record<Key | "tie", number> = { own: 0, old: 0, cryptox: 0, tie: 0 };
    const parts: Record<Key, number[]> = { own: [], old: [], cryptox: [] };
    const scaled: Record<Key, number[]> = { own: [], old: [], cryptox: [] };   // 0–10 per statistic, for the radar
    METRICS.filter((m) => !m.sizeBased).forEach((m) => {
      wins[winner(m, stats)] += 1;
      const vals = KEYS.map((k) => m.value(stats[k]));
      const present = vals.filter((v): v is number => v != null);
      if (!present.length) { KEYS.forEach((k) => scaled[k].push(0)); return; }
      const lo = Math.min(...present);
      const hi = Math.max(...present);
      KEYS.forEach((k, i) => {
        const v = vals[i];
        if (v == null) { scaled[k].push(0); return; }
        const x = hi === lo ? 0.5 : (v - lo) / (hi - lo);
        const good = m.better === "high" ? x : 1 - x;
        parts[k].push(good);
        scaled[k].push(Math.round(good * 100) / 10);
      });
    });
    const rating = Object.fromEntries(
      KEYS.map((k) => [k, parts[k].length ? Math.round((parts[k].reduce((a, b) => a + b, 0) / parts[k].length) * 100) / 10 : 0]),
    ) as Record<Key, number>;
    const order = [...KEYS].sort((a, b) => rating[b] - rating[a] || wins[b] - wins[a]);
    const tied = rating[order[0]] === rating[order[1]] && wins[order[0]] === wins[order[1]];
    return { wins, rating, best: tied ? null : order[0], order, scaled };
  }, [result]);

  const chart = useMemo(() => {
    if (!result) return null;
    const days = [...new Set(KEYS.flatMap((k) => result[k].list.map((p) => p.date)))].sort();
    const series = KEYS.map((key) => {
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

  // extra detail: strengths / watch-outs per set, month-by-month result, drawdown curve
  const extra = useMemo(() => {
    if (!result || !allStats) return null;
    const scored = METRICS.filter((m) => !m.sizeBased);
    const strengths: Record<Key, string[]> = { own: [], old: [], cryptox: [] };
    const watch: Record<Key, string[]> = { own: [], old: [], cryptox: [] };
    scored.forEach((m) => {
      const w = winner(m, allStats);
      const l = loser(m, allStats);
      if (w !== "tie") strengths[w].push(m.label);
      if (l !== "tie") watch[l].push(m.label);
    });
    const byMonth: Record<Key, Map<string, number>> = { own: new Map(), old: new Map(), cryptox: new Map() };
    KEYS.forEach((k) => result[k].list.forEach((p) => {
      const mo = p.date.slice(0, 7);
      byMonth[k].set(mo, (byMonth[k].get(mo) ?? 0) + p.pnl);
    }));
    const months = [...new Set(KEYS.flatMap((k) => [...byMonth[k].keys()]))].sort();
    const monthWins: Record<Key, number> = { own: 0, old: 0, cryptox: 0 };
    months.forEach((mo) => {
      const v = KEYS.map((k) => byMonth[k].get(mo) ?? 0);
      const top = Math.max(...v);
      if (v.filter((x) => x === top).length === 1) monthWins[KEYS[v.indexOf(top)]] += 1;
    });
    const monthStats = Object.fromEntries(KEYS.map((k) => {
      const vals = months.map((mo) => byMonth[k].get(mo) ?? 0);
      return [k, { positive: vals.filter((x) => x > 0).length, best: vals.length ? Math.max(...vals) : 0, worst: vals.length ? Math.min(...vals) : 0 }];
    })) as Record<Key, { positive: number; best: number; worst: number }>;
    // every fall from a high: how deep, when it started, when (if) a new high was made
    type Fall = { depth: number; from: string; to: string; days: number; recovered: boolean };
    const falls = Object.fromEntries(KEYS.map((k) => {
      const list = result[k].list;
      const out: Fall[] = [];
      let cum = 0;
      let peak = 0;
      let cur: { depth: number; from: string; last: string } | null = null;
      list.forEach((p) => {
        cum += p.pnl;
        if (cum > peak) {
          if (cur) out.push({ depth: cur.depth, from: cur.from, to: p.date, days: Math.round((Date.parse(p.date) - Date.parse(cur.from)) / 86400000), recovered: true });
          cur = null;
          peak = cum;
        } else if (cum < peak) {
          cur = cur ?? { depth: 0, from: p.date, last: p.date };
          cur.depth = Math.min(cur.depth, cum - peak);
          cur.last = p.date;
        }
      });
      const open = cur as { depth: number; from: string; last: string } | null;
      if (open) out.push({ depth: open.depth, from: open.from, to: list[list.length - 1]?.date ?? open.last, days: Math.round((Date.parse(list[list.length - 1]?.date ?? open.last) - Date.parse(open.from)) / 86400000), recovered: false });
      const now = list.length ? cum - peak : 0;
      return [k, { top: [...out].sort((x, y) => x.depth - y.depth).slice(0, 3), now }];
    })) as Record<Key, { top: Fall[]; now: number }>;
    return { strengths, watch, byMonth, months, monthWins, monthStats, falls };
  }, [result, allStats]);

  return (
    <div className="space-y-5 pb-28 font-body text-body">
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-[13px] text-red-500">{error}</div>}
      {range && (
        <div className={`${cardCls} flex flex-wrap items-center justify-between gap-4`}>
          <div>
            <div className="font-heading text-[14px] font-bold text-heading">Multiplier, slippage and charges</div>
            <p className="text-[12px] text-muted">Results update instantly. Slippage and charges apply to all three sets alike.</p>
          </div>
          <div className="w-full rounded-xl border border-border bg-surface-alt/40 p-3">
            <div className="mb-2 text-[12px] font-semibold text-heading">
              Overall multiplier <span className="font-normal text-muted">— multiplies every strategy in that set on top of its own, so a strategy already at ×2 in a set at ×3 trades ×6.</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {KEYS.map((k) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-[13px] font-semibold text-heading">
                  <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />
                  {NAMES[k]}
                  <span className="flex items-center gap-1 font-normal text-muted">
                    ×
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={setMults[k]}
                      onChange={(e) => setSetMults((m) => ({ ...m, [k]: Math.max(0, Number(e.target.value) || 0) }))}
                      className="w-[68px] rounded-lg border border-border bg-card px-2 py-1 text-right text-[13px] text-heading focus:border-primary focus:outline-none"
                      aria-label={`${NAMES[k]} overall multiplier`}
                    />
                  </span>
                </label>
              ))}
              {KEYS.some((k) => setMults[k] !== 1) && (
                <button type="button" onClick={() => setSetMults({ own: 1, old: 1, cryptox: 1 })} className="text-[12px] font-semibold text-primary hover:underline">Reset to ×1</button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 text-[13px] font-semibold text-heading">
              Slippage
              <span className="flex items-center gap-1 font-normal text-muted">
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={slipPct}
                  onChange={(e) => setSlipPct(Math.max(0, Number(e.target.value) || 0))}
                  className="w-[84px] rounded-lg border border-border bg-card px-2 py-1.5 text-right text-[13px] text-heading focus:border-primary focus:outline-none"
                  aria-label="Slippage percent"
                />
                %
              </span>
            </label>
            <BacktestCharges enabled={chargesOn} onToggle={setChargesOn} totals={chargeTotals} model={feeModel} onModelChange={setFeeModel} money={money} />
          </div>
        </div>
      )}
      {!result && !error && (
        <div className={`${cardCls} py-16 text-center text-[14px] text-muted`}>
          {loading ? "Comparing…" : range ? "Choose the dates below and press Backtest to compare." : "Loading…"}
        </div>
      )}

      {result && score && chart && allStats && (
        <>
          <div className={cardCls}>
            <h2 className="font-heading text-lg font-bold text-heading">
              {score.best ? `${NAMES[score.best]} is the best overall` : "No clear winner — the sets are even overall"}
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              Judged on Return / Max DD, Reward to Risk, Expectancy, Max Win Streak, Max Losing Streak and Max days in drawdown ·{" "}
              {result.start} to {result.end} · {KEYS.some((k) => setMults[k] !== 1) ? `multiplier ${KEYS.map((k) => `${NAMES[k]} ×${setMults[k]}`).join(", ")} · ` : ""}{slipPct > 0 ? `slippage ${slipPct}%` : "no slippage"} · {chargesOn ? "with taxes & charges" : "without taxes & charges"}
            </p>
            {(() => {
              const scored = METRICS.filter((m) => !m.sizeBased);
              const leader = score.best;
              // sets ordered best first, for the little "who got what" lines
              const order = score.order;
              const values = (m: Metric) => order.map((k) => ({ k, text: m.show(m.value(allStats[k])) }));
              const wonByLeader = leader ? scored.filter((m) => winner(m, allStats) === leader) : [];
              const lostByLeader = leader ? scored.filter((m) => { const w = winner(m, allStats); return w !== "tie" && w !== leader; }) : [];
              const totals = [...KEYS].sort((a, b) => allStats[b].total - allStats[a].total);
              const profitRank = leader ? totals.indexOf(leader) + 1 : 0;
              const stripe = (m: Metric) => (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] text-muted">
                  {values(m).map(({ k, text }) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />
                      {NAMES[k]}: <b className={k === winner(m, allStats) ? "text-emerald-600 dark:text-emerald-400" : "text-body"}>{text}</b>
                    </span>
                  ))}
                </div>
              );
              if (!leader) {
                return (
                  <div className="mt-4 rounded-xl border border-border bg-surface-alt/40 p-4 text-[13px] text-body">
                    <b className="text-heading">No clear winner.</b> The sets are level on these statistics — look at the table below to see where each one is stronger.
                  </div>
                );
              }
              return (
                <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <div className="font-heading text-[15px] font-bold text-heading">
                    Why {NAMES[leader]} comes out on top <span className="font-normal text-muted">— in plain words</span>
                  </div>
                  <p className="mt-2 rounded-lg bg-card/70 px-3 py-2 text-[13px] text-heading">
                    <b>In one line:</b> {NAMES[leader]} comes first on <b>{wonByLeader.length} of 6</b> checks
                    {wonByLeader.length ? ` — ${wonByLeader.map((m) => (WHY[m.label]?.title ?? m.label).toLowerCase()).join(", ")}` : ""}.
                  </p>
                  <ul className="mt-3 grid gap-3 lg:grid-cols-2">
                    {wonByLeader.map((m) => {
                      const lead = m.value(allStats[leader]);
                      const others = order.filter((k) => k !== leader).map((k) => ({ k, v: m.value(allStats[k]) })).filter((x): x is { k: Key; v: number } => x.v != null);
                      const runner = others.sort((p, q) => (m.better === "high" ? q.v - p.v : p.v - q.v))[0];
                      // "how much better" against the closest rival, in a way anyone can read
                      let edge = "";
                      if (lead != null && runner) {
                        if (m.better === "high" && runner.v > 0 && lead > runner.v) edge = `${(lead / runner.v).toFixed(1)}× better than ${NAMES[runner.k]}`;
                        else if (m.better === "low" && lead > 0 && runner.v > lead) edge = `${(runner.v / lead).toFixed(1)}× shorter than ${NAMES[runner.k]}`;
                        else if (m.better === "low" && lead === 0) edge = `better than ${NAMES[runner.k]} (${m.show(runner.v)})`;
                      }
                      return (
                        <li key={m.label} className="rounded-xl border border-border bg-card p-3.5">
                          <div className="flex items-start gap-2.5">
                            <span className="text-[22px] leading-none" aria-hidden="true">{WHY[m.label]?.icon ?? "✓"}</span>
                            <div className="min-w-0">
                              <div className="font-heading text-[13.5px] font-bold text-heading">{WHY[m.label]?.title ?? m.label}</div>
                              <p className="mt-0.5 text-[12.5px] leading-snug text-body">{PLAIN[m.label]?.win(m.show(lead)) ?? m.label}</p>
                              {edge && <span className="mt-1.5 inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{edge}</span>}
                              {stripe(m)}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                    {/* sits beside the last reason when there is an odd number of them; full width only when it would be alone in its row */}
                    <li className={`rounded-xl border border-border bg-card p-3.5 ${wonByLeader.length % 2 === 0 ? "lg:col-span-2" : ""}`}>
                      <div className="flex items-start gap-2.5">
                        <span className="text-[22px] leading-none" aria-hidden="true">📊</span>
                        <div className="min-w-0">
                          <div className="font-heading text-[13.5px] font-bold text-heading">Profit over these dates</div>
                          <p className="mt-0.5 text-[12.5px] leading-snug text-body">
                            {NAMES[leader]} made <b>{money(allStats[leader].total)}</b>
                            {profitRank === 1 ? " — the most of the three sets." : ` — number ${profitRank} of the three on profit (profit depends on how much each set trades; see the multipliers above).`}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] text-muted">
                            {totals.map((k) => (
                              <span key={k} className="inline-flex items-center gap-1.5">
                                <span className="size-2 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />
                                {NAMES[k]}: <b className={k === totals[0] ? "text-emerald-600 dark:text-emerald-400" : "text-body"}>{money(allStats[k].total)}</b>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </li>
                  </ul>
                  {lostByLeader.length > 0 && (
                    <div className="mt-4 border-t border-emerald-500/20 pt-3">
                      <div className="text-[12px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">Fair to know — where another set is ahead</div>
                      <ul className="mt-1.5 space-y-2">
                        {lostByLeader.map((m) => {
                          const w = winner(m, allStats) as Key;
                          return (
                            <li key={m.label} className="text-[12.5px] text-body">
                              <b className="text-heading">{NAMES[w]}</b> is better on <b>{m.label}</b>
                              {stripe(m)}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                  <p className="mt-3 text-[11.5px] text-muted">
                    This explanation is written from the numbers on this page, in the dates you chose. Change the dates, slippage or charges and it changes with them.
                  </p>
                </div>
              );
            })()}

            <details className="mt-3 rounded-xl border border-border px-4 py-2.5 text-[12.5px] text-body">
              <summary className="cursor-pointer font-semibold text-heading">How is the winner decided? (same rule for every set)</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 leading-relaxed">
                <li>Six quality statistics are compared: Return / Max DD, Reward to Risk, Expectancy, Max Win Streak, Max Losing Streak and Max days in drawdown.</li>
                <li>For each one, the best of the three sets gets 10 points, the worst gets 0, and the others are placed in between by how close they are.</li>
                <li>A set&apos;s rating is the average of its six scores. The highest rating is the best overall. Nothing is adjusted for any particular set.</li>
                <li>Profit is <b>not</b> part of the rating, because the sets trade different quantities. It is shown separately in &ldquo;Overall profit&rdquo; — use the overall multipliers to compare it fairly.</li>
              </ol>
            </details>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {score.order.map((k, pos) => {
                const r = score.rating[k];
                const isBest = score.best === k;
                return (
                  <div key={k} className={`rounded-xl border p-4 ${isBest ? "border-emerald-500/50 bg-emerald-500/5" : "border-border"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading text-[14px] font-bold text-heading"><span aria-hidden="true">{MEDAL[pos]}</span> {NAMES[k]}</span>
                      {isBest && <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10.5px] font-bold uppercase text-white">Best overall</span>}
                    </div>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="font-heading text-3xl font-extrabold tabular-nums text-heading">{r.toFixed(1)}</span>
                      <span className="text-[13px] text-muted">/ 10</span>
                    </div>
                    <div className="mt-1 text-[18px] leading-none tracking-wide text-amber-500" aria-label={`${(r / 2).toFixed(1)} out of 5 stars`}>
                      {"★".repeat(Math.round(r / 2))}
                      <span className="text-border">{"★".repeat(5 - Math.round(r / 2))}</span>
                    </div>
                    <div className="mt-1.5 text-[12px] text-muted">Best on {score.wins[k]} of 6 statistics</div>
                    {extra && (
                      <div className="mt-3 space-y-2 border-t border-border pt-3 text-[12px] leading-snug">
                        <p><span className="font-bold text-emerald-600 dark:text-emerald-400">✓ Strong on:</span>{" "}<span className="text-body">{extra.strengths[k].length ? extra.strengths[k].join(", ") : "none of the six"}</span></p>
                        <p><span className="font-bold text-rose-600 dark:text-rose-400">! Weakest on:</span>{" "}<span className="text-body">{extra.watch[k].length ? extra.watch[k].join(", ") : "nothing — never last"}</span></p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className={cardCls}>
            <h3 className="font-heading text-[15px] font-bold text-heading">Overall profit</h3>
            <p className="mb-3 mt-0.5 text-[12px] text-muted">
              What each set earned over {result.start} to {result.end}, after the slippage, charges and multipliers you set above.
            </p>
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              {KEYS.map((k) => {
                const total = allStats[k].total;
                const top = Math.max(...KEYS.map((x) => allStats[x].total));
                return (
                  <div key={k} className="rounded-xl border border-border p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-heading text-[13px] font-bold text-heading">
                        <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}
                      </span>
                      {total === top && total > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold uppercase text-amber-700 dark:text-amber-300">Highest</span>}
                    </div>
                    <div className={`mt-2 font-heading text-2xl font-extrabold tabular-nums ${tone(total)}`}>{money(total)}</div>
                    <div className="text-[12px] tabular-nums text-muted">≈ $ {Math.round(total / result[k].rate).toLocaleString("en-US")}</div>
                  </div>
                );
              })}
            </div>
            {(() => {
                            const ex = score.best ?? KEYS[0];
              const e = result[ex].bd;
              const nEx = e.tradeWins + e.tradeLosses;
              return (
                <div className="mb-4 rounded-xl border border-primary/20 bg-primary/5 p-4">
                  <div className="font-heading text-[14px] font-bold text-heading">In simple words</div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-body">
                    Each time a strategy opens and closes a position, that is one <b>trade</b>. Some trades <b className="text-emerald-600 dark:text-emerald-400">make money</b>,
                    some <b className="text-rose-600 dark:text-rose-400">lose money</b>. Add up all the wins, subtract all the losses — what is left is the <b>net profit</b>.
                  </p>
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    {KEYS.map((k) => {
                      const b = result[k].bd;
                      const lost = Math.abs(b.grossLoss);
                      const net = allStats[k].total;
                      const keptPct = b.grossProfit > 0 ? Math.max(0, Math.min(100, (net / b.grossProfit) * 100)) : 0;
                      return (
                        <div key={k} className="rounded-xl border border-border bg-card p-4">
                          <div className="flex items-center gap-2 font-heading text-[13px] font-bold text-heading">
                            <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}
                          </div>
                          <div className="mt-3 flex items-center gap-4">
                            <div
                              className="relative size-[84px] shrink-0 rounded-full"
                              style={{ background: `conic-gradient(${SET_COLORS[k]} ${keptPct * 3.6}deg, rgba(148,163,184,0.25) 0deg)` }}
                              role="img"
                              aria-label={`Keeps ${keptPct.toFixed(0)} percent of what it wins`}
                            >
                              <div className="absolute inset-[9px] flex flex-col items-center justify-center rounded-full bg-card">
                                <span className="font-heading text-[19px] font-extrabold leading-none text-heading">{keptPct.toFixed(0)}%</span>
                                <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-muted">kept</span>
                              </div>
                            </div>
                            <p className="text-[12.5px] leading-snug text-body">
                              {net > 0 ? (
                                <>
                                  Out of every <b>₹100</b> it wins, <b className="text-rose-600 dark:text-rose-400">₹{(100 - keptPct).toFixed(0)}</b> goes back in losses and it keeps{" "}
                                  <b className="text-emerald-600 dark:text-emerald-400">₹{keptPct.toFixed(0)}</b>.
                                </>
                              ) : (
                                <>It loses <b className="text-rose-600 dark:text-rose-400">more than it wins</b> over these dates.</>
                              )}
                            </p>
                          </div>
                          <dl className="mt-3 divide-y divide-border rounded-lg border border-border text-[12.5px]">
                            <div className="flex justify-between px-3 py-1.5"><dt className="text-muted">Money won</dt><dd className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{money(b.grossProfit)}</dd></div>
                            <div className="flex justify-between px-3 py-1.5"><dt className="text-muted">Money lost</dt><dd className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">− {money(lost)}</dd></div>
                            <div className="flex justify-between bg-surface-alt/60 px-3 py-1.5"><dt className="font-semibold text-heading">You keep (net)</dt><dd className={`font-bold tabular-nums ${tone(net)}`}>{money(net)}</dd></div>
                          </dl>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-[12px] leading-relaxed text-muted">
                    <b className="text-heading">A higher “kept” % is better</b> — it means fewer losses eat into the winnings. For example, {NAMES[ex]} made {nEx.toLocaleString("en-IN")} trades:{" "}
                    {e.tradeWins.toLocaleString("en-IN")} won {money(e.grossProfit)} and {e.tradeLosses.toLocaleString("en-IN")} lost {money(Math.abs(e.grossLoss))}, so it kept{" "}
                    {money(allStats[ex].total)}. {e.grossLoss < 0 ? `That is ₹ ${(e.grossProfit / Math.abs(e.grossLoss)).toFixed(2)} earned for every ₹1 lost.` : ""}
                  </p>
                </div>
              );
            })()}
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[560px] border-collapse text-[13px]">
                <thead>
                  <tr className="bg-surface-alt text-left text-[11.5px] font-bold uppercase tracking-wide text-body">
                    <th className="px-4 py-3">What it tells you</th>
                    {KEYS.map((k) => (
                      <th key={k} className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Net profit", "Total won − total lost (the number in the cards above)", (k: Key) => money(allStats[k].total), (k: Key) => allStats[k].total],
                      ["Total won", "All the winning trades added together (before subtracting the losses)", (k: Key) => money(result[k].bd.grossProfit), (k: Key) => result[k].bd.grossProfit],
                      ["Total lost", "All the losing trades added together", (k: Key) => money(result[k].bd.grossLoss), (k: Key) => result[k].bd.grossLoss],
                      ["Earned for every ₹1 lost", "Total won ÷ total lost. Above ₹1 means it earns more than it loses; higher is better", (k: Key) => (result[k].bd.grossLoss < 0 ? `₹ ${(result[k].bd.grossProfit / Math.abs(result[k].bd.grossLoss)).toFixed(2)}` : "—"), (k: Key) => (result[k].bd.grossProfit + result[k].bd.grossLoss)],
                      ["Profit per trade (average)", "Net profit ÷ number of trades", (k: Key) => money(allStats[k].trades ? allStats[k].total / allStats[k].trades : 0), (k: Key) => allStats[k].total],
                      ["Profit per day (average)", "Net profit ÷ days it traded", (k: Key) => money(allStats[k].avg), (k: Key) => allStats[k].avg],
                      ["Profit per month (average)", extra ? `Net profit ÷ ${extra.months.length} months` : "", (k: Key) => money(extra && extra.months.length ? allStats[k].total / extra.months.length : 0), (k: Key) => allStats[k].total],
                      ["Best single trade", "The one trade that made the most money", (k: Key) => money(result[k].bd.best), (k: Key) => result[k].bd.best],
                      ["Worst single trade", "The one trade that lost the most money", (k: Key) => money(result[k].bd.worst), (k: Key) => result[k].bd.worst],
                      ["Winning trades", "How many trades made money out of all trades", (k: Key) => { const n = result[k].bd.tradeWins + result[k].bd.tradeLosses; return n ? `${result[k].bd.tradeWins.toLocaleString("en-IN")} of ${n.toLocaleString("en-IN")} (${((result[k].bd.tradeWins / n) * 100).toFixed(1)}%)` : "—"; }, () => 0],
                    ] as [string, string, (k: Key) => string, (k: Key) => number][]
                  ).map(([label, help, show, val]) => (
                    <tr key={label} className="border-t border-border first:border-t-0">
                      <td className="w-[34%] px-4 py-2.5">
                        <div className="font-semibold text-heading">{label}</div>
                        <div className="text-[11.5px] text-muted">{help}</div>
                      </td>
                      {KEYS.map((k) => (
                        <td key={k} className={`px-4 py-2.5 text-center tabular-nums ${tone(val(k))}`}>{show(k)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={cardCls}>
            <h3 className="font-heading text-[15px] font-bold text-heading">Statistic-by-statistic comparison</h3>
            <p className="mb-3 mt-0.5 text-[12px] text-muted">
              The best value in each row is highlighted in green with a ✓. These six statistics decide the rating and the overall winner.
            </p>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[680px] border-collapse text-[13px]">
                <thead>
                  <tr className="bg-surface-alt text-left text-[11.5px] font-bold uppercase tracking-wide text-body">
                    <th className="px-4 py-3">Statistic</th>
                    {KEYS.map((k) => (
                      <th key={k} className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />
                          {NAMES[k]}
                        </span>
                      </th>
                    ))}
                    <th className="px-4 py-3 text-center">Winner</th>
                  </tr>
                </thead>
                <tbody>
                  {METRICS.filter((m) => !m.sizeBased).map((m) => {
                    const best = winner(m, allStats);
                    return (
                      <tr key={m.label} className="border-t border-border">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-heading">{m.label}</div>
                          <div className="text-[11.5px] text-muted">{m.help} · {m.better === "high" ? "higher is better" : "lower is better"}</div>
                        </td>
                        {KEYS.map((k) => {
                          const isBest = best === k;
                          return (
                            <td key={k} className={`px-4 py-3 text-center tabular-nums ${isBest ? "bg-emerald-500/10 font-bold text-emerald-700 dark:text-emerald-300" : "text-heading"}`}>
                              {m.show(m.value(allStats[k]))}{isBest ? " ✓" : ""}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-center">
                          {best === "tie" ? (
                            <span className="text-[12px] font-semibold text-muted">Even</span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold text-white" style={{ background: SET_COLORS[best] }}>{NAMES[best]}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-surface-alt/60">
                    <td className="px-4 py-3 font-semibold text-heading">Statistics won <span className="font-normal text-muted">(out of 6)</span></td>
                    {KEYS.map((k) => (
                      <td key={k} className="px-4 py-3 text-center font-bold tabular-nums text-heading">{score.wins[k]}</td>
                    ))}
                    <td />
                  </tr>
                  <tr className="border-t border-border bg-surface-alt/60">
                    <td className="px-4 py-3 font-heading font-bold text-heading">Overall rating <span className="font-normal text-muted">(out of 10)</span></td>
                    {KEYS.map((k) => (
                      <td key={k} className={`px-4 py-3 text-center font-heading text-[15px] font-extrabold tabular-nums ${score.best === k ? "text-emerald-600 dark:text-emerald-400" : "text-heading"}`}>
                        {score.rating[k].toFixed(1)}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-center">
                      {score.best ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold text-white" style={{ background: SET_COLORS[score.best] }}>🏆 {NAMES[score.best]}</span>
                      ) : (
                        <span className="text-[12px] font-semibold text-muted">Even</span>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className={cardCls}>
            <h3 className="font-heading text-[15px] font-bold text-heading">More details</h3>
            <p className="mb-3 mt-0.5 text-[12px] text-muted">
              For information — these are not part of the rating. The three sets trade different quantities, so rupee figures are not a like-for-like comparison — use the overall multipliers above to put them on the same footing.
              {chargesOn ? ` Taxes & charges deducted — FinEdge ${money(result.own.charges.tradingFee + result.own.charges.gst)}, Old Strategies ${money(result.old.charges.tradingFee + result.old.charges.gst)}, CryptoX ${money(result.cryptox.charges.tradingFee + result.cryptox.charges.gst)}.` : ""}
            </p>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead>
                  <tr className="bg-surface-alt text-left text-[11.5px] font-bold uppercase tracking-wide text-body">
                    <th className="px-4 py-3">Detail</th>
                    {KEYS.map((k) => (
                      <th key={k} className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["How much it traded", [
                        ["Total trades", "Every trade in the dates chosen", (k: Key) => String(allStats[k].trades)],
                        ["Trading days", "Days that had at least one trade closed", (k: Key) => String(allStats[k].periods)],
                        ["Trades per day", "On average", (k: Key) => (allStats[k].periods ? (allStats[k].trades / allStats[k].periods).toFixed(1) : "—")],
                      ]],
                      ["Winning and losing days", [
                        ["Win %", "Share of days that ended in profit", (k: Key) => `${allStats[k].winPct.toFixed(1)}%`],
                        ["Loss %", "Share of days that ended in loss", (k: Key) => `${allStats[k].lossPct.toFixed(1)}%`],
                        ["Average winning day", "What a profitable day earns", (k: Key) => money(allStats[k].avgWin)],
                        ["Average losing day", "What a losing day costs", (k: Key) => money(allStats[k].avgLoss)],
                        ["Best day", "Biggest single-day profit", (k: Key) => money(allStats[k].maxProfit)],
                        ["Worst day", "Biggest single-day loss", (k: Key) => money(allStats[k].maxLoss)],
                      ]],
                      ["Money", [
                        ["Total profit", "Over the chosen dates", (k: Key) => money(allStats[k].total)],
                        ["Average profit per day", "Total profit ÷ trading days", (k: Key) => money(allStats[k].avg)],
                        ["Max drawdown", "Biggest fall from a high", (k: Key) => money(allStats[k].dd.mdd)],
                        ["Longest fall lasted", "Calendar days of the biggest fall", (k: Key) => `${allStats[k].dd.days} days`],
                      ]],
                      ["Month by month", extra ? [
                        ["Profitable months", `Out of ${extra.months.length} months`, (k: Key) => `${extra.monthStats[k].positive} / ${extra.months.length}`],
                        ["Best month", "Biggest monthly profit", (k: Key) => money(extra.monthStats[k].best)],
                        ["Worst month", "Biggest monthly loss", (k: Key) => money(extra.monthStats[k].worst)],
                        ["Months it came first", "Head to head, the month with the highest profit", (k: Key) => String(extra.monthWins[k])],
                      ] : []],
                    ] as [string, [string, string, (k: Key) => string][]][]
                  ).map(([group, rows]) => (
                    <Fragment key={group}>
                      <tr className="border-t border-border bg-surface-alt/50">
                        <td colSpan={4} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-primary">{group}</td>
                      </tr>
                      {rows.map(([label, help, get]) => (
                        <tr key={label} className="border-t border-border">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-heading">{label}</div>
                            <div className="text-[11.5px] text-muted">{help}</div>
                          </td>
                          {KEYS.map((k) => (
                            <td key={k} className="px-4 py-2.5 text-center tabular-nums text-heading">{get(k)}</td>
                          ))}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[12px] text-muted">Backtest results are hypothetical and do not guarantee future returns.</p>
          </div>

          <div className={cardCls}>
            <h3 className="mb-2 font-heading text-[15px] font-bold text-heading">Cumulative PnL</h3>
            <Chart options={chart.options} series={chart.series} type="line" height={360} />
          </div>

          {extra && (
            <>
              <div className={cardCls}>
                <h3 className="font-heading text-[15px] font-bold text-heading">Biggest falls</h3>
                <p className="mb-3 mt-0.5 text-[12px] text-muted">
                  A fall is how far a set dropped from its best level before it made a new high. Smaller and shorter is safer.
                </p>
                <div className="grid gap-4 lg:grid-cols-3">
                  {KEYS.map((k) => {
                    const st = allStats[k];
                    const worstAll = Math.max(...KEYS.map((x) => Math.abs(allStats[x].dd.mdd)), 1);
                    const pct = Math.max(3, (Math.abs(st.dd.mdd) / worstAll) * 100);
                    const f = extra.falls[k];
                    const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
                    return (
                      <div key={k} className="rounded-xl border border-border p-4">
                        <div className="flex items-center gap-2 font-heading text-[14px] font-bold text-heading">
                          <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />
                          {NAMES[k]}
                        </div>
                        <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">Deepest fall</div>
                        <div className="font-heading text-2xl font-extrabold tabular-nums text-rose-600 dark:text-rose-400">{money(st.dd.mdd)}</div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-alt" title="Compared with the deepest of the three">
                          <div className="h-full rounded-full bg-rose-500/80" style={{ width: `${pct}%` }} />
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
                          <div>
                            <dt className="text-muted">Lasted</dt>
                            <dd className="font-semibold tabular-nums text-heading">{st.dd.days} days</dd>
                          </div>
                          <div>
                            <dt className="text-muted">Longest without a new high</dt>
                            <dd className="font-semibold tabular-nums text-heading">{st.dd.maxRun} days</dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-muted">Right now</dt>
                            <dd className={`font-semibold ${f.now < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                              {f.now < 0 ? `${money(f.now)} below its best` : "At its best level ✓"}
                            </dd>
                          </div>
                        </dl>
                        {f.top.length > 0 && (
                          <div className="mt-3 border-t border-border pt-3">
                            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Worst {f.top.length} falls</div>
                            <ol className="space-y-1.5 text-[12px]">
                              {f.top.map((x, i) => (
                                <li key={i} className="flex items-start justify-between gap-2">
                                  <span className="text-body">
                                    <span className="font-semibold text-heading">{fmt(x.from)}</span> → {fmt(x.to)}
                                    <span className="block text-[11px] text-muted">{x.days} days · {x.recovered ? "recovered" : "not recovered yet"}</span>
                                  </span>
                                  <span className="shrink-0 font-semibold tabular-nums text-rose-600 dark:text-rose-400">{money(x.depth)}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={cardCls}>
                <h3 className="font-heading text-[15px] font-bold text-heading">Month-by-month profit</h3>
                <p className="mb-3 mt-0.5 text-[12px] text-muted">Green = profit, red = loss. The ★ marks the set that earned the most that month.</p>
                <div className="max-h-[420px] overflow-auto rounded-xl border border-border">
                  <table className="w-full min-w-[560px] border-collapse text-[13px]">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-surface-alt text-left text-[11.5px] font-bold uppercase tracking-wide text-body">
                        <th className="px-4 py-3">Month</th>
                        {KEYS.map((k) => (
                          <th key={k} className="px-4 py-3 text-center">
                            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {extra.months.map((mo) => {
                        const v = KEYS.map((k) => extra.byMonth[k].get(mo) ?? 0);
                        const top = Math.max(...v);
                        return (
                          <tr key={mo} className="border-t border-border">
                            <td className="px-4 py-2 font-semibold text-heading">{new Date(`${mo}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}</td>
                            {KEYS.map((k, i) => (
                              <td key={k} className={`px-4 py-2 text-center tabular-nums ${v[i] > 0 ? "text-emerald-600 dark:text-emerald-400" : v[i] < 0 ? "text-rose-600 dark:text-rose-400" : "text-muted"}`}>
                                {money(v[i])}{v[i] === top && v.filter((x) => x === top).length === 1 ? <span className="ml-1 text-amber-500" aria-label="highest">★</span> : null}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <ProfitTable
                title="Profit by year"
                hint="Each calendar year's profit, side by side."
                rows={[...new Set(KEYS.flatMap((k) => result[k].list.map((p) => p.date.slice(0, 4))))].sort().map((y) => ({
                  label: y,
                  v: Object.fromEntries(KEYS.map((k) => [k, result[k].list.filter((p) => p.date.startsWith(y)).reduce((a, p) => a + p.pnl, 0)])) as Record<Key, number>,
                }))}
              />

              <ProfitTable
                title="Profit by weekday"
                hint="Which days of the week each set earns on (by the day the trade was entered)."
                rows={WEEKDAYS.filter((d) => KEYS.some((k) => result[k].bd.byWeekday[d] !== undefined)).map((d) => ({
                  label: d.charAt(0).toUpperCase() + d.slice(1),
                  v: Object.fromEntries(KEYS.map((k) => [k, result[k].bd.byWeekday[d] ?? 0])) as Record<Key, number>,
                }))}
              />

              {[...new Set(KEYS.flatMap((k) => Object.keys(result[k].bd.byCoin)))].length > 1 && (
                <ProfitTable
                  title="Profit by coin"
                  hint="How much came from each underlying (BTC, ETH …)."
                  rows={[...new Set(KEYS.flatMap((k) => Object.keys(result[k].bd.byCoin)))].sort().map((c) => ({
                    label: c,
                    v: Object.fromEntries(KEYS.map((k) => [k, result[k].bd.byCoin[c] ?? 0])) as Record<Key, number>,
                  }))}
                />
              )}

              <div className={cardCls}>
                <h3 className="font-heading text-[15px] font-bold text-heading">Best and weakest strategies</h3>
                <p className="mb-3 mt-0.5 text-[12px] text-muted">The three strategies that earned the most and the three that earned the least in each set.</p>
                <div className="grid gap-4 lg:grid-cols-3">
                  {KEYS.map((k) => {
                    const all = Object.values(result[k].bd.byStrategy).filter((x) => x.trades > 0).sort((p, q) => q.total - p.total);
                    const best = all.slice(0, 3);
                    const weak = all.length > 3 ? all.slice(-Math.min(3, all.length - 3)).reverse() : [];
                    const line = (x: (typeof all)[number], i: number) => (
                      <li key={`${x.name}-${i}`} className="flex items-start justify-between gap-2 text-[12px]">
                        <span className="min-w-0 text-body">
                          <span className="block truncate font-semibold text-heading" title={x.name}>{x.name}</span>
                          <span className="text-[11px] text-muted">{x.coin} · {x.trades} trades</span>
                        </span>
                        <span className={`shrink-0 font-semibold tabular-nums ${tone(x.total)}`}>{money(x.total)}</span>
                      </li>
                    );
                    return (
                      <div key={k} className="rounded-xl border border-border p-4">
                        <div className="mb-2 flex items-center gap-2 font-heading text-[14px] font-bold text-heading">
                          <span className="size-2.5 rounded-full" style={{ background: SET_COLORS[k] }} aria-hidden="true" />{NAMES[k]}
                          <span className="text-[11px] font-normal text-muted">{all.length} strategies</span>
                        </div>
                        {all.length === 0 ? <p className="text-[12px] text-muted">No trades in these dates.</p> : (
                          <>
                            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Top</div>
                            <ul className="space-y-2">{best.map(line)}</ul>
                            {weak.length > 0 && (
                              <>
                                <div className="mb-1 mt-3 border-t border-border pt-3 text-[11px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">Weakest</div>
                                <ul className="space-y-2">{weak.map(line)}</ul>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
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
