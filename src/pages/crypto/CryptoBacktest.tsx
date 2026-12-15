// CryptoBacktest.tsx
// ─────────────────
// Crypto → Strategy Backtest. Renders an AlgoTest portfolio backtest the way AlgoTest
// shows it: Cumulative PnL + Drawdown charts, Year-wise Returns, the Statistic ×
// (Aggregate + per-strategy) table, and the strategy settings list.
//
// Two inputs:
//  1. Backtest response (GET api.algotest.in/backtest_portfolio/<id>):
//     { results: [{ item_id, results: { summary, trade_wise_results } }] }
//     trade_wise_results row:
//       [entryDate(YYYYMMDD), entrySecs, entrySpot, exitDate, exitSecs, exitSpot, legs[]]
//     leg:
//       [entryPrice, exitPrice, qty, side(-1 sell / 1 buy), entryDate, entrySecs,
//        exitDate, exitSecs, "CE"|"PE", strike, expiry]
//     qty already includes the strategy's leg lots (25 lots → 0.025 BTC / 0.25 ETH).
//     The backtest runs every strategy on every day at multiplier 1.
//  2. Portfolio config (from the .algtst export), keyed by item_id:
//     { checked, multiplier, weekdays{monday..sunday} }
//
// AlgoTest's portfolio math (verified against its UI):
//  • drop strategies with checked=false (they still get a greyed-out stats column)
//  • keep a trade only if the weekday of its ENTRY date is enabled for that strategy
//  • trade PnL = Σ legs (exit − entry) × side × qty × multiplier   (USD, no rounding)
//  • INR = USD × 85 (Delta: "1 USD = 85 INR")
//  • a "period" is one EXIT date; Year-wise values are truncated, not rounded
//  • periods: win = pnl > 0, loss = pnl <= 0 (Loss %, Avg Loss); a 0 period breaks
//    both win and loss streaks
//  • drawdown = cumulative − running peak (peak starts at 0, new peak only when strictly higher)
//  • MDD duration: from the entry time of the first trade after the peak to the last
//    exit time of the trough period, days = ceil(elapsed / 24h)
//  • max days in any drawdown = longest run of periods without a new peak
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageMeta from "../../components/common/PageMeta";
import { DELTA_USD_INR_RATE } from "../../utils/deltaPnl";
import { useTheme } from "../../context/ThemeContext";
import CryptoBacktestSettings from "./CryptoBacktestSettings";
import BacktestDateRange from "./BacktestDateRange";
import BacktestCheckbox from "./BacktestCheckbox";
import CorrelationMatrix, { type DaySeries } from "./CorrelationMatrix";
import BacktestCharges, {
  type ChargeTotals,
  type FeeModel,
} from "./BacktestCharges";
import {
  WEEKDAYS,
  type SettingsRow,
  type Weekday,
  type Weekdays,
} from "./cryptoBacktestTypes";
import { authFetch } from "../../utils/authGuard";

// Stored in Mongo by algo-2_0 (routers/crypto_backtest.py); refreshed daily from the
// Crypto → Backtest Upload page. Same shape as the AlgoTest response + its config.
const ALGO2_API_BASE = (
  (import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010"
).replace(/\/+$/, "");
const DATA_URL = `${ALGO2_API_BASE}/crypto/backtest/data`;

const GREEN = "#22c55e";
const RED = "#f43f5e";

type RawLeg = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  number,
  number,
];
export type RawTrade = [number, number, number, number, number, number, RawLeg[]];
type RawResult = {
  item_id: string;
  status: string;
  results: { summary: Record<string, number>; trade_wise_results: RawTrade[] };
};
type StoredResponse = RawResponse & {
  config?: PortfolioConfig;
  first_date?: string | null;
  last_date?: string | null;
  /** the day the last sync covered — can be later than last_date (AlgoTest had no trades after it) */
  synced_date?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  // false for everyone except sub-admins/admins: names arrive masked and only
  // slippage + charges may be changed on this page
  can_manage?: boolean;
};
type RawResponse = { status: string; progress: number; results: RawResult[] };

type ConfigItem = {
  item_id: string;
  name: string;
  ticker?: string;
  checked: boolean;
  multiplier: number;
  weekdays: Weekdays;
};
type PortfolioConfig = {
  name: string;
  usd_inr_rate?: number;
  items: ConfigItem[];
};

export type Trade = {
  exitDate: string; // YYYY-MM-DD, period key
  entryTs: number; // ms, wall-clock time encoded as UTC (only differences matter)
  exitTs: number;
  weekday: Weekday; // of the entry date
  pnlUsd: number; // at multiplier 1
  turnoverUsd: number; // Σ legs (entry + exit) × qty — slippage base
  // charges inputs, one entry per leg (USD, multiplier 1):
  legNotional: number[]; // trade entry spot × qty — AlgoTest uses this for both fills
  legEntryPrem: number[]; // entry price × qty
  legExitPrem: number[]; // exit price × qty
  legSide: number[]; // -1 sell / 1 buy
};
// stats of a strategy without trades (placeholder while the deferred stats catch up)
let emptyStatsCache: Stats | null = null;
const emptyStats = () => (emptyStatsCache ??= computeStats([], 0));

// quantities offered in the Qty dropdown of the combined result (0 = not counted)
const QTY_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 75, 100];

export type StrategyRow = SettingsRow & { trades: Trade[]; /** entry time shown in its own header row (scan results) */ entryTime?: string; /** exit time of the backtest strategy, shown under the entry time */ exitTime?: string };

/** USD notional (both fills) and trading fee of one trade at multiplier 1. The premium cap uses the
 *  SLIPPED fill price (verified to the paisa against AlgoTest): a sell fills at entry×(1−s) and exits at
 *  exit×(1+s); a buy fills at entry×(1+s) and exits at exit×(1−s). */
export function tradeChargesUsd(t: Trade, slipPct: number, model: FeeModel): [number, number] {
  const rate = model.ratePct / 100;
  const cap = model.capPct / 100;
  const s = slipPct / 100;
  let notional = 0;
  let fee = 0;
  t.legNotional.forEach((n, i) => {
    const sell = t.legSide[i] < 0;
    const entryPrem = t.legEntryPrem[i] * (sell ? 1 - s : 1 + s);
    const exitPrem = t.legExitPrem[i] * (sell ? 1 + s : 1 - s);
    notional += 2 * n;
    fee += Math.min(rate * n, cap * entryPrem) + Math.min(rate * n, cap * exitPrem);
  });
  return [notional, fee];
}

/** AlgoTest trade rows → the Trade shape this page computes with. */
export function rawToTrades(raw: RawTrade[]): Trade[] {
  return raw.map((t) => ({
    exitDate: ymdToIso(t[3]),
    entryTs: ymdSecsToTs(t[0], t[1]),
    exitTs: ymdSecsToTs(t[3], t[4]),
    weekday: weekdayOf(ymdToIso(t[0])),
    pnlUsd: tradePnlUsd(t),
    turnoverUsd: tradeTurnoverUsd(t),
    legNotional: (t[6] || []).map((l) => Number(t[2]) * Number(l[2])),
    legEntryPrem: (t[6] || []).map((l) => Number(l[0]) * Number(l[2])),
    legExitPrem: (t[6] || []).map((l) => Number(l[1]) * Number(l[2])),
    legSide: (t[6] || []).map((l) => (Number(l[3]) < 0 ? -1 : 1)),
  }));
}

/** One period (exit date) of a strategy or of the aggregate. */
export type Period = {
  date: string;
  pnl: number;
  trades: number;
  firstEntry: number;
  lastExit: number;
};
export type Periods = Record<string, Period>;

export const MONTHS = [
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
const ALL_DAYS: Weekdays = {
  monday: true,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: true,
  sunday: true,
};
const DAY_MS = 86400000;
const EPS = 1e-9;

export function ymdToIso(n: number) {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function ymdSecsToTs(n: number, secs: number) {
  return (
    Date.UTC(Math.floor(n / 10000), (Math.floor(n / 100) % 100) - 1, n % 100) +
    Number(secs || 0) * 1000
  );
}

export function weekdayOf(iso: string): Weekday {
  // getUTCDay: 0 = Sunday
  const js = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[(js + 6) % 7];
}

export function tradePnlUsd(t: RawTrade) {
  const legs = Array.isArray(t[6]) ? t[6] : [];
  return legs.reduce(
    (acc, l) =>
      acc + (Number(l[1]) - Number(l[0])) * Number(l[3]) * Number(l[2]),
    0,
  );
}

// Slippage % is charged on both entry and exit premium of every leg (as in algo Portfolio)
export function tradeTurnoverUsd(t: RawTrade) {
  const legs = Array.isArray(t[6]) ? t[6] : [];
  return legs.reduce(
    (acc, l) => acc + (Number(l[0]) + Number(l[1])) * Number(l[2]),
    0,
  );
}

export function tsToDmy(ts: number) {
  const d = new Date(ts);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

function chartDate(iso: string) {
  const dt = new Date(`${iso}T00:00:00`);
  return dt.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function addTrade(periods: Periods, t: Trade, value: number) {
  const p = periods[t.exitDate];
  if (!p) {
    periods[t.exitDate] = {
      date: t.exitDate,
      pnl: value,
      trades: 1,
      firstEntry: t.entryTs,
      lastExit: t.exitTs,
    };
    return;
  }
  p.pnl += value;
  p.trades += 1;
  p.firstEntry = Math.min(p.firstEntry, t.entryTs);
  p.lastExit = Math.max(p.lastExit, t.exitTs);
}

export function sortedPeriods(periods: Periods) {
  return Object.keys(periods)
    .sort()
    .map((k) => periods[k]);
}

/** Daily cumulative + drawdown series for the charts. */
export function buildDaily(list: Period[]) {
  let cum = 0;
  let peak = 0;
  const cumulative: number[] = [];
  const drawdown: number[] = [];
  list.forEach((p) => {
    cum += p.pnl;
    peak = Math.max(peak, cum);
    cumulative.push(Number(cum.toFixed(2)));
    drawdown.push(Number((cum - peak).toFixed(2)));
  });
  return { days: list.map((p) => p.date), cumulative, drawdown };
}

function drawdownStats(list: Period[]) {
  let cum = 0;
  let peak = 0;
  let peakIdx = -1;
  let mdd = 0;
  let startIdx = -1;
  let endIdx = -1;
  let run = 0;
  let maxRun = 0;
  list.forEach((p, i) => {
    cum += p.pnl;
    if (cum > peak + EPS) {
      peak = cum;
      peakIdx = i;
      run = 0;
    } else {
      run += 1;
      maxRun = Math.max(maxRun, run);
    }
    if (cum - peak < mdd - EPS) {
      mdd = cum - peak;
      startIdx = peakIdx + 1;
      endIdx = i;
    }
  });
  if (mdd >= 0 || startIdx < 0)
    return { mdd: 0, start: 0, end: 0, days: 0, maxRun };
  const start = list[startIdx].firstEntry;
  const end = list[endIdx].lastExit;
  return { mdd, start, end, days: Math.ceil((end - start) / DAY_MS), maxRun };
}

export function computeStats(list: Period[], tradeCount: number) {
  const pnls = list.map((p) => p.pnl);
  const n = pnls.length;
  const total = pnls.reduce((a, b) => a + b, 0);
  const wins = pnls.filter((p) => p > EPS);
  const losses = pnls.filter((p) => p <= EPS);
  const avgWin = wins.length
    ? wins.reduce((a, b) => a + b, 0) / wins.length
    : 0;
  const avgLoss = losses.length
    ? losses.reduce((a, b) => a + b, 0) / losses.length
    : 0;
  const winPct = n ? (wins.length / n) * 100 : 0;
  const lossPct = n ? (losses.length / n) * 100 : 0;
  let ws = 0;
  let ls = 0;
  let maxWs = 0;
  let maxLs = 0;
  pnls.forEach((p) => {
    if (p > EPS) {
      ws += 1;
      ls = 0;
    } else if (p < -EPS) {
      ls += 1;
      ws = 0;
    } else {
      ws = 0;
      ls = 0;
    }
    maxWs = Math.max(maxWs, ws);
    maxLs = Math.max(maxLs, ls);
  });
  const expectancy = (winPct / 100) * avgWin + (lossPct / 100) * avgLoss;
  const dd = drawdownStats(list);
  return {
    total,
    trades: tradeCount,
    periods: n,
    avg: n ? total / n : 0,
    winPct,
    lossPct,
    avgWin,
    avgLoss,
    maxProfit: wins.length ? Math.max(...wins) : 0,
    maxLoss: losses.length ? Math.min(...losses) : 0,
    dd,
    returnToMdd: dd.mdd < 0 ? Math.abs(total / dd.mdd) : null,
    rewardToRisk: avgLoss ? Math.abs(avgWin / avgLoss) : null,
    expectancyRatio: avgLoss ? Math.abs(expectancy / avgLoss) : null,
    maxWs,
    maxLs,
  };
}
export type Stats = ReturnType<typeof computeStats>;

export function computeYearWise(list: Period[]) {
  const years = Array.from(new Set(list.map((p) => p.date.slice(0, 4)))).sort();
  return years.map((year) => {
    const yList = list.filter((p) => p.date.startsWith(year));
    const months = Array(12).fill(0) as number[];
    yList.forEach((p) => {
      months[Number(p.date.slice(5, 7)) - 1] += p.pnl;
    });
    const total = months.reduce((a, b) => a + b, 0);
    const dd = drawdownStats(yList);
    return {
      year,
      months,
      total,
      dd,
      ratio: dd.mdd < 0 ? Math.abs(total / dd.mdd) : null,
    };
  });
}

export function chartOptions(
  kind: "pnl" | "dd",
  days: string[],
  fmt: (v: number) => string,
  isDark: boolean,
): ApexOptions {
  const color = kind === "pnl" ? GREEN : RED;
  const text = isDark ? "#9fb4b8" : "#3d4857";
  return {
    chart: {
      id: `crypto-bt-${kind}`,
      type: "area",
      fontFamily: "Inter, sans-serif",
      foreColor: text,
      toolbar: {
        show: true,
        tools: {
          download: false,
          selection: false,
          zoom: true,
          zoomin: true,
          zoomout: true,
          pan: false,
          reset: true,
        },
      },
      zoom: { enabled: true, type: "x" },
      animations: { enabled: false },
    },
    colors: [color],
    stroke: { width: 3, curve: "straight" },
    fill: {
      type: "gradient",
      gradient: {
        shadeIntensity: 1,
        opacityFrom: isDark ? 0.35 : 0.28,
        opacityTo: 0.02,
        stops: [0, 95],
      },
    },
    dataLabels: { enabled: false },
    legend: { show: false },
    grid: {
      borderColor: isDark ? "rgba(159,180,184,0.12)" : "rgba(127,140,150,0.18)",
      strokeDashArray: 4,
    },
    xaxis: {
      categories: days,
      tickAmount: 12,
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: {
        rotate: 0,
        hideOverlappingLabels: true,
        formatter: (v: string) => (v ? chartDate(v) : v),
        style: { fontSize: "12px" },
      },
      tooltip: { enabled: false },
    },
    yaxis: {
      labels: {
        formatter: (v: number) => Math.trunc(v).toLocaleString("en-IN"),
        style: { fontSize: "12px" },
      },
    },
    tooltip: {
      theme: isDark ? "dark" : "light",
      x: {
        formatter: (_v: number, o?: { dataPointIndex: number }) =>
          chartDate(days[o?.dataPointIndex ?? 0] || ""),
      },
      y: { formatter: (v: number) => fmt(v) },
    },
  };
}

function SectionHead({
  icon,
  title,
  caption,
  right,
}: {
  icon: ReactNode;
  title: string;
  caption?: string;
  right?: ReactNode;
}) {
  return (
    <div className="nx-section-head mb-4 justify-between">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </span>
        <div>
          <div className="font-heading text-[17px] font-bold text-heading">
            {title}
          </div>
          {caption && <div className="text-[12px] text-muted">{caption}</div>}
        </div>
      </div>
      {right}
    </div>
  );
}

const Icon = {
  settings: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
    >
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </svg>
  ),
  up: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
    >
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M14 7h7v7" />
    </svg>
  ),
  down: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
    >
      <path d="M3 7l6 6 4-4 8 8" />
      <path d="M14 17h7v-7" />
    </svg>
  ),
  calendar: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  ),
  table: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px]"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M3 15h18M9 3v18" />
    </svg>
  ),
};

const cardCls =
  "nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]";
const thCls =
  "bg-surface-alt px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-body";

/** `embedded`: the strategies are handed in (Crypto → Strategy scan) instead of loaded from the
 *  uploaded portfolio; the page then shows its full result view without the date/Backtest bar. */
export default function CryptoBacktest({ embedded, source = "own", hideTitle = false }: { /** which stored dataset to backtest */ source?: "own" | "old" | "cryptox"; hideTitle?: boolean; embedded?: { rows: StrategyRow[]; chargesOn?: boolean; feeModel?: FeeModel; onChecked?: (changes: [string, boolean][]) => void; onSaveQty?: (qty: Record<string, number>) => Promise<void>; settingsAction?: (rows: StrategyRow[]) => ReactNode; onViewConfig?: (row: StrategyRow) => void } } = {}) {
  const [loaded, setLoaded] = useState(Boolean(embedded));
  const [error, setError] = useState<string | null>(null);
  const [portfolioName, setPortfolioName] = useState("");
  // full stored range (calendar limits) and the range of the last backtest run
  const [dataRange, setDataRange] = useState({ first: "", last: "" });
  const [shown, setShown] = useState({ start: "", end: "" });
  // null = page load: strategy list only, no trades and no results.
  // Set by the Backtest button → trades for that range are fetched and results shown.
  const [query, setQuery] = useState<{
    start: string;
    end: string;
    run: number;
  } | null>(null);
  const hasRun = Boolean(embedded) || (query !== null && loaded);
  const [fetching, setFetching] = useState(false);
  const [rows, setRows] = useState<StrategyRow[]>(embedded?.rows ?? []);
  // Sub-admin/admin only (from the API): edit qty, run days, ticks, delete/reorder.
  // Other users get the strategies as configured and may change only slippage + charges.
  const [canManage, setCanManage] = useState(Boolean(embedded));
  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  // Off by default so PnL matches AlgoTest's numbers without charges; on → deducted from every trade
  const [chargesOn, setChargesOn] = useState(embedded?.chargesOn ?? false);
  // Delta Exchange options fee: % of notional, capped at % of premium, + GST
  const [feeModel, setFeeModel] = useState<FeeModel>(
    embedded?.feeModel ?? { ratePct: 0.01, capPct: 3.5, gstPct: 18 },
  );
  const [rate, setRate] = useState<number>(DELTA_USD_INR_RATE || 85);
  const { theme } = useTheme();
  const isDark = theme === "dark";

  // embedded: new/updated strategies come in as props; the user's edits to existing rows stay
  const embeddedRows = embedded?.rows;
  // tell the caller when the user ticks / unticks a strategy, so it can be remembered
  const onChecked = embedded?.onChecked;
  const lastChecked = useRef(new Map((embedded?.rows ?? []).map((r) => [r.id, r.checked])));
  useEffect(() => {
    if (!onChecked) return;
    const changes: [string, boolean][] = rows.filter((r) => lastChecked.current.get(r.id) !== r.checked).map((r) => [r.id, r.checked]);
    lastChecked.current = new Map(rows.map((r) => [r.id, r.checked]));
    if (changes.length) onChecked(changes);
  }, [rows, onChecked]);

  // Qty row (embedded with onSaveQty): edits change the result at once, Update saves them
  const onSaveQty = embedded?.onSaveQty;
  const [qtySaving, setQtySaving] = useState(false);
  const [qtyMsg, setQtyMsg] = useState("");
  const savedQty = useMemo(() => new Map((embeddedRows ?? []).map((r) => [r.id, r.multiplier])), [embeddedRows]);
  const qtyChanges = useMemo(
    () => Object.fromEntries(rows.filter((r) => savedQty.has(r.id) && savedQty.get(r.id) !== r.multiplier).map((r) => [r.id, r.multiplier])),
    [rows, savedQty],
  );
  const qtyDirty = Object.keys(qtyChanges).length > 0;
  const saveQty = async () => {
    if (!onSaveQty || !qtyDirty) return;
    setQtySaving(true);
    setQtyMsg("");
    try {
      await onSaveQty(qtyChanges);
      setQtyMsg("Saved");
    } catch (e) {
      setQtyMsg(`Not saved: ${(e as Error).message}`);
    } finally {
      setQtySaving(false);
    }
  };

  useEffect(() => {
    if (!embeddedRows) return;
    setRows((cur) => {
      const old = new Map(cur.map((r) => [r.id, r]));
      return embeddedRows.map((n) => {
        const o = old.get(n.id);
        return o ? { ...o, trades: n.trades, checked: n.checked } : n;
      });
    });
  }, [embeddedRows]);

  useEffect(() => {
    if (embeddedRows) return;
    let alive = true;
    setFetching(true);
    const url = query
      ? `${DATA_URL}?${new URLSearchParams({ start_date: query.start, end_date: query.end, source })}`
      : `${DATA_URL}?include_trades=false&source=${source}`;
    authFetch(url)
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body?.detail || `HTTP ${r.status}`);
        }
        return r.json() as Promise<StoredResponse>;
      })
      .then((data) => {
        if (!alive) return;
        const config: PortfolioConfig = data.config || { name: "", items: [] };
        setDataRange({
          first: data.first_date || "",
          // the range ends on the synced day (today), not on the last day that happened to have trades
          last: data.synced_date && data.last_date && data.synced_date > data.last_date ? data.synced_date : data.last_date || "",
        });
        if (query)
          setShown({
            start: data.start_date || data.first_date || "",
            end: data.end_date || data.last_date || "",
          });
        setError(null);
        setCanManage(Boolean(data.can_manage));
        const cfgById = new Map(
          (config.items || []).map((c) => [c.item_id, c]),
        );
        setPortfolioName(config.name || "");
        if (config.usd_inr_rate && !query) setRate(config.usd_inr_rate);
        // AlgoTest lists strategies in backtest-response order
        const fresh = (data.results || [])
          .filter((r) => r.status === "completed" && r.results)
          .map((r): StrategyRow => {
            const cfg = cfgById.get(r.item_id);
            return {
              id: r.item_id,
              name: cfg?.name || r.item_id,
              ticker: (cfg?.ticker || "").replace(/^DELTA_/, ""),
              checked: cfg ? cfg.checked : true,
              multiplier: cfg ? cfg.multiplier : 1,
              weekdays: cfg
                ? { ...ALL_DAYS, ...cfg.weekdays }
                : { ...ALL_DAYS },
              slippage: 0,
              trades: (r.results.trade_wise_results || []).map((t) => ({
                exitDate: ymdToIso(t[3]),
                entryTs: ymdSecsToTs(t[0], t[1]),
                exitTs: ymdSecsToTs(t[3], t[4]),
                weekday: weekdayOf(ymdToIso(t[0])),
                pnlUsd: tradePnlUsd(t),
                turnoverUsd: tradeTurnoverUsd(t),
                legNotional: (t[6] || []).map(
                  (l) => Number(t[2]) * Number(l[2]),
                ),
                legEntryPrem: (t[6] || []).map(
                  (l) => Number(l[0]) * Number(l[2]),
                ),
                legExitPrem: (t[6] || []).map(
                  (l) => Number(l[1]) * Number(l[2]),
                ),
                legSide: (t[6] || []).map((l) => (Number(l[3]) < 0 ? -1 : 1)),
              })),
            };
          });
        // First load builds the list; a date-range reload only swaps each row's trades so
        // the user's edits (ticks, multiplier, days, slippage, order, deletions) stay.
        setRows((cur) => {
          if (!cur.length) return fresh;
          const byId = new Map(fresh.map((r) => [r.id, r.trades]));
          return cur.map((r) => ({ ...r, trades: byId.get(r.id) || [] }));
        });
        setLoaded(true);
      })
      .catch((e) => alive && setError(String(e?.message || e)))
      .finally(() => alive && setFetching(false));
    return () => {
      alive = false;
    };
  }, [query, embeddedRows, source]);

  const fx = currency === "INR" ? rate : 1;
  const symbol = currency === "INR" ? "₹" : "$";
  const locale = currency === "INR" ? "en-IN" : "en-US";
  // AlgoTest style: "₹ 4,25,521.5" — up to 2 decimals, no trailing zeros
  const money = useCallback(
    (v: number) => {
      const r = Math.round(v * 100) / 100;
      return `${symbol} ${r < 0 ? "-" : ""}${Math.abs(r).toLocaleString(locale, { maximumFractionDigits: 2 })}`;
    },
    [symbol, locale],
  );
  const num2 = (v: number | null) => (v == null ? "—" : v.toFixed(2));
  // Year-wise table truncates (59,238.07 → 59,238; -1,629.85 → -1,629)
  const whole = (v: number) => Math.trunc(v).toLocaleString(locale);

  // Results are computed from a deferred copy of the rows: typing in the settings
  // (slippage, multiplier…) updates the inputs immediately and the heavy recalculation
  // + chart redraw follow in the background instead of blocking every keystroke.
  const deferredRows = useDeferredValue(rows);
  // day tabs: every number below is for trades entered on that weekday only ("all" = every day the strategy runs)
  const [dayView, setDayView] = useState<Weekday | "all">("all");
  const calcRows = useMemo(
    () =>
      dayView === "all"
        ? deferredRows
        : deferredRows.map((r) => ({ ...r, weekdays: Object.fromEntries(WEEKDAYS.map((d) => [d, d === dayView && r.weekdays[d]])) as Weekdays })),
    [deferredRows, dayView],
  );
  const { aggList, aggTrades, perStrategy, charges } = useMemo(() => {
    const agg: Periods = {};
    let aggCount = 0;
    const gst = feeModel.gstPct / 100;
    const totals: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
    // USD charges for one trade at multiplier 1 → [notional (both fills), trading fee].
    // The premium cap uses the SLIPPED fill price (verified to the paisa against AlgoTest:
    // 7% slippage → Trading Fee ₹44,084.88): a sell fills at entry×(1−s) and exits at
    // exit×(1+s); a buy fills at entry×(1+s) and exits at exit×(1−s).
    const tradeCharges = (t: Trade, slipPct: number) => tradeChargesUsd(t, slipPct, feeModel);
    const per: Record<string, { list: Period[]; trades: number }> = {};
    calcRows.forEach((row) => {
      const own: Periods = {};
      let count = 0;
      row.trades.forEach((t) => {
        if (!row.weekdays[t.weekday]) return;
        const [notional, fee] = tradeCharges(t, row.slippage);
        const chargeUsd = chargesOn ? fee * (1 + gst) : 0;
        const v =
          (t.pnlUsd - (t.turnoverUsd * row.slippage) / 100 - chargeUsd) *
          row.multiplier *
          fx;
        addTrade(own, t, v);
        count += 1;
        if (row.checked && row.multiplier > 0) {
          addTrade(agg, t, v);
          aggCount += 1;
          totals.notional += notional * row.multiplier * fx;
          totals.tradingFee += fee * row.multiplier * fx;
          totals.gst += fee * gst * row.multiplier * fx;
        }
      });
      per[row.id] = { list: sortedPeriods(own), trades: count };
    });
    return {
      aggList: sortedPeriods(agg),
      aggTrades: aggCount,
      perStrategy: per,
      charges: totals,
    };
  }, [calcRows, fx, chargesOn, feeModel]);

  // daily PnL of every strategy (same maths as the statistics), optionally only one entry weekday:
  // the correlation matrix reads these
  const seriesOf = useCallback(
    (day: Weekday | null): DaySeries => {
      const gst = feeModel.gstPct / 100;
      const out: DaySeries = {};
      calcRows.forEach((row) => {
        const m = new Map<string, number>();
        row.trades.forEach((t) => {
          if (!row.weekdays[t.weekday] || (day && t.weekday !== day)) return;
          const chargeUsd = chargesOn ? tradeChargesUsd(t, row.slippage, feeModel)[1] * (1 + gst) : 0;
          const v = (t.pnlUsd - (t.turnoverUsd * row.slippage) / 100 - chargeUsd) * row.multiplier * fx;
          m.set(t.exitDate, (m.get(t.exitDate) ?? 0) + v);
        });
        out[row.id] = m;
      });
      return out;
    },
    [calcRows, fx, chargesOn, feeModel],
  );

  const matrixRows = useMemo(
    () => calcRows.map((r) => ({ id: r.id, name: r.name, checked: r.checked, days: WEEKDAYS.filter((d) => r.weekdays[d]) })),
    [calcRows],
  );
  const daily = useMemo(() => buildDaily(aggList), [aggList]);
  // Stable chart props: a fresh options object makes ApexCharts redraw every point on
  // every render of the page, which is what froze the page while typing.
  // embedded (scan results): the charts are fixed, the mouse wheel scrolls the page and nothing zooms
  const fixed = Boolean(embedded);
  const fix = (o: ApexOptions): ApexOptions =>
    fixed ? { ...o, chart: { ...o.chart, zoom: { enabled: false }, selection: { enabled: false }, toolbar: { show: false } } } : o;
  const pnlOptions = useMemo(() => fix(chartOptions("pnl", daily.days, money, isDark)), [daily, money, isDark, fixed]); // eslint-disable-line react-hooks/exhaustive-deps
  const ddOptions = useMemo(() => fix(chartOptions("dd", daily.days, money, isDark)), [daily, money, isDark, fixed]); // eslint-disable-line react-hooks/exhaustive-deps
  const pnlSeries = useMemo(() => [{ name: "Cumulative PnL", data: daily.cumulative }], [daily]);
  const ddSeries = useMemo(() => [{ name: "Drawdown", data: daily.drawdown }], [daily]);
  const yearWise = useMemo(() => computeYearWise(aggList), [aggList]);
  const aggStats = useMemo(
    () => computeStats(aggList, aggTrades),
    [aggList, aggTrades],
  );
  const strategyStats = useMemo(
    () =>
      Object.fromEntries(
        calcRows.map((r) => [
          r.id,
          computeStats(
            perStrategy[r.id]?.list || [],
            perStrategy[r.id]?.trades || 0,
          ),
        ]),
      ),
    [calcRows, perStrategy],
  );

  const updateRow = (id: string, patch: Partial<StrategyRow>) =>
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const allChecked = rows.length > 0 && rows.every((r) => r.checked);

  const tone = (v: number) =>
    v > 0
      ? "text-green-600 dark:text-green-400"
      : v < 0
        ? "text-red-500 dark:text-red-400"
        : "text-heading";

  // Statistic rows, same order/labels as AlgoTest
  const statRows: {
    label: string;
    cell: (s: Stats, isAgg: boolean) => { text: string; cls?: string };
  }[] = [
    {
      label: "Overall Profit",
      cell: (s) => ({ text: money(s.total), cls: tone(s.total) }),
    },
    {
      label: "No. of Trades(Periods)",
      cell: (s, isAgg) => ({
        text: isAgg ? `${s.trades}(${s.periods})` : String(s.trades),
      }),
    },
    {
      label: "Average Profit per Period",
      cell: (s) => ({ text: money(s.avg), cls: tone(s.avg) }),
    },
    { label: "Win %(Periods)", cell: (s) => ({ text: num2(s.winPct) }) },
    { label: "Loss %(Periods)", cell: (s) => ({ text: num2(s.lossPct) }) },
    {
      label: "Average Profit on Winning Periods",
      cell: (s) => ({
        text: money(s.avgWin),
        cls: "text-green-600 dark:text-green-400",
      }),
    },
    {
      label: "Average Loss on Losing Periods",
      cell: (s) => ({
        text: money(s.avgLoss),
        cls: "text-red-500 dark:text-red-400",
      }),
    },
    {
      label: "Max Profit in Single Period",
      cell: (s) => ({
        text: money(s.maxProfit),
        cls: "text-green-600 dark:text-green-400",
      }),
    },
    {
      label: "Max Loss in Single Period",
      cell: (s) => ({
        text: money(s.maxLoss),
        cls: "text-red-500 dark:text-red-400",
      }),
    },
    {
      label: "Max Drawdown",
      cell: (s) => ({
        text: money(s.dd.mdd),
        cls: "text-red-500 dark:text-red-400",
      }),
    },
    {
      label: "Duration of Max Drawdown",
      cell: (s) => ({
        text:
          s.dd.mdd < 0
            ? `${s.dd.days} [${tsToDmy(s.dd.start)} to ${tsToDmy(s.dd.end)}]`
            : "—",
      }),
    },
    { label: "Return/MaxDD", cell: (s) => ({ text: num2(s.returnToMdd) }) },
    {
      label: "Reward to Risk Ratio",
      cell: (s) => ({ text: num2(s.rewardToRisk) }),
    },
    {
      label: "Expectancy Ratio",
      cell: (s) => ({ text: num2(s.expectancyRatio) }),
    },
    {
      label: "Max Win Streak (Periods)",
      cell: (s) => ({ text: String(s.maxWs) }),
    },
    {
      label: "Max Losing Streak (Periods)",
      cell: (s) => ({ text: String(s.maxLs) }),
    },
    {
      label: "Max days in any drawdown(Periods)",
      cell: (s) => ({ text: String(s.dd.maxRun) }),
    },
  ];

  const selected = rows.filter((r) => r.checked).length;
  const kpis: {
    label: string;
    value: string;
    sub?: string;
    tone?: "up" | "down";
  }[] = [
    {
      label: "Overall Profit",
      value: money(aggStats.total),
      sub: `${aggStats.periods} periods`,
      tone: aggStats.total >= 0 ? "up" : "down",
    },
    {
      label: "Max Drawdown",
      value: money(aggStats.dd.mdd),
      sub:
        aggStats.dd.mdd < 0
          ? `${aggStats.dd.days}d · ${tsToDmy(aggStats.dd.start)} → ${tsToDmy(aggStats.dd.end)}`
          : "—",
      tone: "down",
    },
    {
      label: "Return / MaxDD",
      value: num2(aggStats.returnToMdd),
      sub: `Reward:Risk ${num2(aggStats.rewardToRisk)}`,
    },
    {
      label: "Win %",
      value: `${num2(aggStats.winPct)}%`,
      sub: `Streak ${aggStats.maxWs}W / ${aggStats.maxLs}L`,
    },
    {
      label: "Trades",
      value: String(aggStats.trades),
      sub: `${selected}/${rows.length} strategies`,
    },
  ];

  return (
    <>
      {!embedded && !hideTitle && (
        <PageMeta
          title="Crypto Strategy Backtest"
          description="Crypto algo backtest result"
        />
      )}
      {/* pb leaves room for the fixed Backtest bar at the bottom */}
      <div className="space-y-5 pb-28 font-body text-body">
        {/* Header */}
        <div className="nx-fade-up flex flex-wrap items-end justify-between gap-4">
          <div>
            {!embedded && !hideTitle && (
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-heading">
                Strategy Backtest
              </h1>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              {portfolioName && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                  {portfolioName}
                </span>
              )}
              <span>Delta Exchange · values in USD, 1 USD = ₹{rate}</span>
              {query && shown.end && (
                <span>
                  · Showing {shown.start} →{" "}
                  <span className="font-semibold text-heading">
                    {shown.end}
                  </span>
                  {(shown.start !== dataRange.first ||
                    shown.end !== dataRange.last) && (
                    <>
                      {" "}
                      (data {dataRange.first} → {dataRange.last})
                    </>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            {hasRun && (
              <BacktestCharges
                enabled={chargesOn}
                onToggle={setChargesOn}
                totals={charges}
                model={feeModel}
                onModelChange={setFeeModel}
                money={money}
              />
            )}
            <div className="inline-flex h-10 items-center rounded-full border border-border bg-card p-1 text-[13px] font-semibold">
              {(["INR", "USD"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`rounded-full px-4 py-1.5 transition ${currency === c ? "bg-primary text-white shadow-sm" : "text-body hover:text-primary"}`}
                >
                  {c === "INR" ? "₹ INR" : "$ USD"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-[13px] text-red-500">
            Failed to load backtest data: {error}
          </div>
        )}
        {!loaded && !error && (
          <div
            className={`${cardCls} flex items-center justify-center gap-3 py-16 text-[14px] text-muted`}
          >
            <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading strategies…
          </div>
        )}

        {loaded && (
          <>
            {/* Portfolio settings + date range + Backtest button (always shown) */}
            <div className={cardCls}>
              <SectionHead
                icon={Icon.settings}
                title="Portfolio Settings"
                right={embedded?.settingsAction?.(rows)}
                caption={
                  query
                    ? canManage
                      ? "Select strategies, multiplier, run days and slippage — results update instantly"
                      : "Set slippage and charges — results update instantly"
                    : canManage
                      ? "Select strategies and dates, then press Backtest"
                      : "Pick the dates, then press Backtest"
                }
              />
              <CryptoBacktestSettings
                rows={rows}
                readOnly={!canManage}
                // settings list only edits SettingsRow fields; carry each row's trades along
                onChange={(next) => {
                  const byId = new Map(rows.map((r) => [r.id, r]));
                  setRows(
                    next.map((n) => ({
                      ...n,
                      trades: byId.get(n.id)?.trades || [],
                    })),
                  );
                }}
              />
            </div>

            <div role="tablist" className="flex flex-wrap gap-1.5">
              {(["all", ...WEEKDAYS] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={dayView === d}
                  onClick={() => setDayView(d)}
                  className={`rounded-md border px-4 py-1.5 text-[13px] font-semibold capitalize ${dayView === d ? "border-primary bg-primary text-white" : "border-border text-body hover:border-primary"}`}
                >
                  {d === "all" ? "All days combined" : d}
                </button>
              ))}
            </div>

            {/* Fixed bottom bar: dates + Backtest button, visible while scrolling */}
            {!embedded && <BacktestDateRange
              min={dataRange.first}
              max={dataRange.last}
              loading={fetching}
              selected={rows.filter((r) => r.checked).length}
              total={rows.length}
              onRun={(start, end) =>
                setQuery((q) => ({ start, end, run: (q?.run || 0) + 1 }))
              }
            />}

            {query && fetching && !shown.end && (
              <div
                className={`${cardCls} flex items-center justify-center gap-3 py-16 text-[14px] text-muted`}
              >
                <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                Running backtest…
              </div>
            )}
          </>
        )}

        {hasRun && (embedded || shown.end) && (
          <>
            {/* KPIs */}
            <div className="nx-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {kpis.map((k) => (
                <div
                  key={k.label}
                  className="nx-stat-card rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)]"
                >
                  <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                    {k.label}
                  </div>
                  <div
                    className={`mt-1.5 font-heading text-[22px] font-bold tabular-nums ${
                      k.tone === "up"
                        ? "text-green-600 dark:text-green-400"
                        : k.tone === "down"
                          ? "text-red-500 dark:text-red-400"
                          : "text-heading"
                    }`}
                  >
                    {k.value}
                  </div>
                  {k.sub && (
                    <div className="mt-0.5 text-[12px] text-muted">{k.sub}</div>
                  )}
                </div>
              ))}
            </div>

            {/* Charts */}
            <div className={cardCls}>
              <SectionHead
                icon={Icon.up}
                title="Cumulative PnL"
                caption="Portfolio equity by exit date"
                right={
                  <span className="font-heading text-[18px] font-bold tabular-nums text-green-600 dark:text-green-400">
                    {money(aggStats.total)}
                  </span>
                }
              />
              <Chart
                type="area"
                height={320}
                options={pnlOptions}
                series={pnlSeries}
              />
            </div>
            <div className={cardCls}>
              <SectionHead
                icon={Icon.down}
                title="Drawdown"
                caption="Distance from the running peak"
                right={
                  <span className="font-heading text-[18px] font-bold tabular-nums text-red-500 dark:text-red-400">
                    {money(aggStats.dd.mdd)}
                  </span>
                }
              />
              <Chart
                type="area"
                height={260}
                options={ddOptions}
                series={ddSeries}
              />
            </div>

            {/* Year-wise */}
            <div className={cardCls}>
              <SectionHead
                icon={Icon.calendar}
                title="Year-wise Returns"
                caption="Monthly PnL by exit date · max drawdown and return/MDD per year"
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      <th className={`${thCls} rounded-l-xl`}>Year</th>
                      {MONTHS.map((m) => (
                        <th key={m} className={`${thCls} text-right`}>
                          {m}
                        </th>
                      ))}
                      <th className={`${thCls} text-right`}>Total</th>
                      <th className={`${thCls} text-right`}>Max DD</th>
                      <th className={thCls}>Days for MDD</th>
                      <th className={`${thCls} rounded-r-xl text-right`}>
                        R/MDD
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearWise.map((y) => (
                      <tr
                        key={y.year}
                        className="transition-colors hover:bg-surface-alt/50"
                      >
                        <td className="border-b border-border px-3 py-3 font-bold text-heading">
                          {y.year}
                        </td>
                        {y.months.map((v, i) => (
                          <td
                            key={i}
                            className={`border-b border-border px-3 py-3 text-right tabular-nums ${tone(Math.trunc(v))}`}
                          >
                            {whole(v)}
                          </td>
                        ))}
                        <td
                          className={`border-b border-border px-3 py-3 text-right font-bold tabular-nums ${tone(y.total)}`}
                        >
                          {whole(y.total)}
                        </td>
                        <td className="border-b border-border px-3 py-3 text-right tabular-nums text-red-500 dark:text-red-400">
                          {whole(y.dd.mdd)}
                        </td>
                        <td className="border-b border-border px-3 py-3 text-heading">
                          {y.dd.mdd < 0 ? (
                            <>
                              {y.dd.days}
                              <div className="text-[11.5px] text-muted">
                                {tsToDmy(y.dd.start)} → {tsToDmy(y.dd.end)}
                              </div>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="border-b border-border px-3 py-3 text-right font-semibold tabular-nums text-heading">
                          {num2(y.ratio)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* strategies ranked on the chosen weekday (or all days) */}
            <div className={cardCls}>
              <SectionHead
                icon={Icon.table}
                title={dayView === "all" ? "Best strategies · all days combined" : `Best strategies · ${dayView[0].toUpperCase()}${dayView.slice(1)}`}
                caption="Ranked by Return / Max DD; click a day tab above to rank for that weekday"
              />
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      {["#", "Strategy", "Overall Profit", "Max Drawdown", "Return/MaxDD", "Win %", "Trades"].map((h, i) => (
                        <th key={h} className={`border-b border-border bg-surface-alt px-3 py-2.5 text-[11px] font-bold uppercase text-body ${i < 2 ? "text-left" : "text-right"}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {calcRows
                      .filter((r) => r.checked && (strategyStats[r.id]?.trades ?? 0) > 0)
                      .sort((a, b) => (strategyStats[b.id]?.returnToMdd ?? -Infinity) - (strategyStats[a.id]?.returnToMdd ?? -Infinity))
                      .map((r, i) => {
                        const st = strategyStats[r.id];
                        return (
                          <tr key={r.id}>
                            <td className="border-b border-border px-3 py-2 text-body">{i + 1}</td>
                            <td className="border-b border-border px-3 py-2 font-semibold text-heading">{r.name}</td>
                            <td className="border-b border-border px-3 py-2 text-right tabular-nums text-body">{money(st.total)}</td>
                            <td className="border-b border-border px-3 py-2 text-right tabular-nums text-body">{money(st.dd.mdd)}</td>
                            <td className="border-b border-border px-3 py-2 text-right font-semibold tabular-nums text-heading">{num2(st.returnToMdd)}</td>
                            <td className="border-b border-border px-3 py-2 text-right tabular-nums text-body">{num2(st.winPct)}</td>
                            <td className="border-b border-border px-3 py-2 text-right tabular-nums text-body">{st.trades}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Statistic × (Aggregate + strategies) */}
            <div className={cardCls}>
              <SectionHead
                icon={Icon.table}
                title="Statistics"
                caption="Aggregate of selected strategies, then each strategy on its own"
              />
              <div
                className="overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-xl border border-border"
                style={{ WebkitOverflowScrolling: "touch", contain: "paint" }}
              >
                <table className="border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-30 min-w-[200px] transform-gpu border-b border-r border-border bg-surface-alt px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-body">
                        Statistic
                      </th>
                      <th className="sticky left-[200px] z-30 min-w-[140px] transform-gpu border-b border-r border-border bg-surface-alt px-3 py-3 text-center text-[12px] font-bold text-primary">
                        {canManage && (
                          <div className="mb-1.5 flex justify-center">
                            <BacktestCheckbox
                              size="sm"
                              label="Select all strategies"
                              checked={allChecked}
                              indeterminate={
                                !allChecked && rows.some((r) => r.checked)
                              }
                              onChange={(c) =>
                                setRows((cur) =>
                                  cur.map((r) => ({ ...r, checked: c })),
                                )
                              }
                            />
                          </div>
                        )}
                        Aggregate
                      </th>
                      {rows.map((r) => (
                        <th
                          key={r.id}
                          title={r.name}
                          className={`min-w-[124px] max-w-[124px] border-b border-r border-border bg-surface-alt px-2 py-3 text-center text-[12px] font-semibold ${
                            r.checked ? "text-heading" : "text-muted/60"
                          }`}
                        >
                          {canManage && (
                            <div className="mb-1.5 flex justify-center">
                              <BacktestCheckbox
                                size="sm"
                                label={r.name}
                                checked={r.checked}
                                onChange={(c) => updateRow(r.id, { checked: c })}
                              />
                            </div>
                          )}
                          <div className="line-clamp-3 break-all leading-tight">
                            {r.name}
                          </div>
                        </th>
                      ))}
                    </tr>
                    {onSaveQty && (
                      <tr>
                        <th className="sticky left-0 z-30 border-b border-r border-border bg-surface-alt px-4 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-body">
                          Qty
                        </th>
                        <th className="sticky left-[200px] z-30 border-b border-r border-border bg-surface-alt px-2 py-2 text-center">
                          <button
                            type="button"
                            disabled={!qtyDirty || qtySaving}
                            onClick={() => void saveQty()}
                            className="rounded-md bg-primary px-3 py-1 text-[12px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {qtySaving ? "Saving…" : `Update${qtyDirty ? ` (${Object.keys(qtyChanges).length})` : ""}`}
                          </button>
                          {qtyMsg && !qtyDirty && <div className={`mt-1 text-[11px] font-normal ${qtyMsg === "Saved" ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>{qtyMsg}</div>}
                        </th>
                        {rows.map((r) => {
                          const changed = savedQty.has(r.id) && savedQty.get(r.id) !== r.multiplier;
                          return (
                            <th key={r.id} className="border-b border-r border-border bg-surface-alt px-2 py-2 text-center">
                              <div className="flex items-center justify-center gap-1">
                              <select
                                value={r.multiplier}
                                title={changed ? `Not saved yet (saved: ${savedQty.get(r.id)})` : "Quantity (multiplier)"}
                                onChange={(e) => {
                                  setQtyMsg("");
                                  updateRow(r.id, { multiplier: Number(e.target.value) });
                                }}
                                className={`w-16 cursor-pointer rounded-md border bg-card px-1.5 py-1 text-center text-[13px] font-semibold tabular-nums text-heading focus:outline-none ${changed ? "border-amber-500 ring-1 ring-amber-500/40" : "border-border"}`}
                              >
                                {(QTY_OPTIONS.includes(r.multiplier) ? QTY_OPTIONS : [...QTY_OPTIONS, r.multiplier].sort((x, y) => x - y)).map((q) => (
                                  <option key={q} value={q}>{q}</option>
                                ))}
                              </select>
                              {embedded?.onViewConfig && (
                                <button
                                  type="button"
                                  title="View this strategy's configuration"
                                  aria-label={`View configuration of ${r.name}`}
                                  onClick={() => embedded.onViewConfig?.(r)}
                                  className="inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-md border border-border text-body hover:border-primary hover:text-primary"
                                >
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                                    <circle cx="12" cy="12" r="3" />
                                  </svg>
                                </button>
                              )}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    )}
                    {rows.some((r) => r.entryTime) && (
                      <tr>
                        <th className="sticky left-0 z-30 border-b border-r border-border bg-surface-alt px-4 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-body">
                          Entry time
                        </th>
                        <th className="sticky left-[200px] z-30 border-b border-r border-border bg-surface-alt px-3 py-2" />
                        {rows.map((r) => (
                          <th key={r.id} className="border-b border-r border-border bg-surface-alt px-2 py-2 text-center">
                            {r.entryTime && (
                              <span className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-bold tabular-nums ${r.checked ? "bg-amber-500/20 text-amber-600 dark:text-amber-400" : "bg-surface text-muted/60 line-through"}`}>
                                {r.entryTime}
                              </span>
                            )}
                          </th>
                        ))}
                      </tr>
                    )}
                    {rows.some((r) => r.exitTime) && (
                      <tr>
                        <th className="sticky left-0 z-30 border-b border-r border-border bg-surface-alt px-4 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-body">
                          Exit time
                        </th>
                        <th className="sticky left-[200px] z-30 border-b border-r border-border bg-surface-alt px-3 py-2" />
                        {rows.map((r) => (
                          <th key={r.id} className="border-b border-r border-border bg-surface-alt px-2 py-2 text-center">
                            {r.exitTime && (
                              <span className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-bold tabular-nums ${r.checked ? "bg-sky-500/20 text-sky-600 dark:text-sky-400" : "bg-surface text-muted/60 line-through"}`}>
                                {r.exitTime}
                              </span>
                            )}
                          </th>
                        ))}
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {statRows.map((sr, ri) => {
                      const rowBg = ri % 2 ? "bg-card" : "bg-surface";
                      const agg = sr.cell(aggStats, true);
                      return (
                        <tr key={sr.label}>
                          <td
                            className={`sticky left-0 z-10 min-w-[200px] transform-gpu border-b border-r border-border px-4 py-3 font-semibold text-heading ${rowBg}`}
                          >
                            {sr.label}
                          </td>
                          <td
                            className={`sticky left-[200px] z-10 min-w-[140px] transform-gpu whitespace-nowrap border-b border-r border-border px-3 py-3 text-center font-bold tabular-nums ${
                              agg.cls || "text-heading"
                            } ${rowBg}`}
                          >
                            {agg.text}
                          </td>
                          {rows.map((r) => {
                            // a strategy just added is not in the (deferred) stats yet: show it empty for that render
                            const c = sr.cell(strategyStats[r.id] ?? emptyStats(), false);
                            return (
                              <td
                                key={r.id}
                                // unchecked: plain muted text (opacity would make every cell its own layer → janky scroll)
                                className={`border-b border-r border-border px-2 py-3 text-center tabular-nums ${rowBg} ${
                                  r.checked
                                    ? c.cls || "text-body"
                                    : "text-muted/50"
                                }`}
                              >
                                {c.text}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <CorrelationMatrix rows={matrixRows} seriesOf={seriesOf} />

            <p className="nx-fade-up px-1 text-[12px] text-muted">
              Backtested results on historical data. These simulations do not
              represent actual trading and have not been executed in the live
              market.
            </p>
          </>
        )}
      </div>
    </>
  );
}
