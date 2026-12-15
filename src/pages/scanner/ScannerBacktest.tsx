import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { Modal } from "../../components/ui/modal";
import DateInput from "../../components/ui/DateInput";
import Select from "../../components/form/Select";
import SectorSelect from "../../components/scanner/MultiSelectField";
import FormulaInput from "../../components/scanner/FormulaInput";
import InfoTip from "../../components/scanner/InfoTip";
import PortfolioTreePicker, { NEW_PORTFOLIO } from "../../components/scanner/PortfolioTreePicker";
import type { PortfolioNode } from "../../components/scanner/portfolioTree";
import { FormField, FormSection, SBT_INPUT, SBT_SELECT_PROPS, ToggleSwitch } from "../../components/scanner/FormParts";
import BacktestResultsOverview from "../../components/scanner/BacktestResultsOverview";
import DailyReportTable from "../../components/scanner/DailyReportTable";
import { EodCapitalSummary, EodInvestmentTable, EodScoreTable, EodSkippedStocks, skipReasonText } from "../../components/scanner/EodResults";
import { buildBacktestWorkbook, type DailyPoint } from "../../components/scanner/backtestReport";
import { authFetch } from "../../utils/authGuard";
import { applyCreditsFromRun, formatResetTime, refreshScannerAccess, useScannerAccess } from "../../utils/scannerAccess";
import {
  CHART_STYLES, MonthlyBreakup, NavDrawdownCharts, buildDailyDrawdownFromEquity, buildDailyPerformanceRows, prepareMtmMonthlyRoi,
  prepareRealizedMonthlyRoi, resultId, worstDrawdown, type DrawdownItem, type MonthlyRoiItem,
} from "../../components/scanner/backtestCharts";
import { rolloverPicks } from "../../components/scanner/stockRollover";
import { priceBounds, priceFilterIssue, priceFilterText } from "../../components/scanner/priceFilter";
import { toDisplayFormula, validateFormula } from "../../components/scanner/formula";
import { BACKTEST_INDEX_VALUES, universeName } from "../../components/scanner/universes";
import { createPortal } from "react-dom";
import { BarChart3,
  Activity, Calculator, Coins, Layers, ListOrdered, Loader2, Play, RefreshCw, Rocket, RotateCcw,
  ShieldAlert, Sigma, SlidersHorizontal, Target, AlertCircle, 
} from "lucide-react";

// For now investing is Virtual (Paper Trade) only. Set to true to list the live brokers again.
const LIVE_BROKERS_ENABLED = false;
import { clampDate, useScannerDataRange } from "../../utils/scannerDataRange";
const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || (import.meta.env.VITE_SIGMA_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:8010/algo").replace(/\/+$/, "");
const INVEST_BROKER_USER_ID = "69dcf52711877c164638d2a7";

type OptionItem = { label: string; value: string };
type SectorItem = { industry_name?: string; label?: string; value?: string };
type IndexItem = { label?: string; value?: string };
type BrokerRecord = {
  _id: string;
  name?: string;
  broker_name?: string;
  broker_icon?: string;
  broker_type?: string;
  user_id?: string;
  is_logged_in?: boolean;
  session_expired?: boolean;
};
type InvestBrokerOption = {
  value: string;
  label: string;
  brokerType: "live" | "paper";
  isLoggedIn: boolean;
};
type PortfolioOption = {
  _id?: string;
  name?: string;
  parent_id?: string;
};
type MetaResponse<T> = { items?: T[]; status?: string };
type PortfolioSettingsResponse = Partial<Record<keyof FormState, unknown>> & {
  alternative_rebalance_days?: unknown;
};

type FormState = {
  stock_rollover: boolean;
  price_filter_status: boolean;
  stock_price_min: string;
  stock_price_max: string;
  sectors: string[];
  indexes: string[];
  formula: string;
  starting_capital: string;
  entry_rank: string;
  exit_rank: string;
  rebalance_frequency: string;
  rebalance_date: string;
  alternative_rebalance_day: string;
  position_sizing: string;
  strategy_name: string;
  start_date: string;
  end_date: string;
  regime_filter_status: boolean;
  regime_filter: string;
  regime_indicator: string;
  regime_timeframe: string;
  regime_params: Record<string, string>;
  regime_filter_action: string;
  regime_filter_indexes: string;
  benchmark_index: string;
  uncorrelated_asset_status: boolean;
  uncorrelated_asset_type: string;
  uncorrelated_asset_allocation: string;
  score_model: string;
  stoploss_status: boolean;
  stoploss_percent: string;
  stoploss_rebalance_timing: string;
  reuse_leftover_cash: boolean;
  charges_status: boolean;
  /** the market is weak when the backtest starts: buy gold on day 1 (true) or on the first rebalance date (false) */
  gold_at_start: boolean;
  brokerage_per_order: string;
  slippage_percent: string;
};

type Metrics = Record<string, string | number>;
type RegimeEventStock = { symbol: string; qty: number; price: number; rank?: number | null; action?: string; reason?: string; date?: string };
type RegimeEvent = {
  signal_date: string;
  signal_day?: string;
  signal: "Buy" | "Sell";
  sell_date?: string;
  buy_date?: string;
  stocks_sold?: RegimeEventStock[];
  stocks_skipped?: RegimeEventStock[];
  gold_bought?: RegimeEventStock | null;
  stocks_bought?: RegimeEventStock[];
  gold_sold?: RegimeEventStock | null;
};

type StoplossEvent = {
  date: string;
  day?: string;
  action: string;
  symbol: string;
  qty: number;
  price: number;
  rank?: number | null;
  buy_price?: number | string;
  loss_percent?: number | string;
};

type BacktestResult = {
  benchmark_index?: string;
  metrics?: Metrics;
  monthly_roi?: MonthlyRoiItem[];
  weekly_json?: Array<Record<string, unknown>>;
  monthly_final_json?: Array<Record<string, unknown>>;
  monthly_equity_json?: Array<Record<string, unknown>>;
  yearly_final_json?: Array<Record<string, unknown>>;
  trade_history?: Array<Record<string, unknown>>;
  closed_trades_json?: Array<Record<string, unknown>>;
  daily_json?: Array<Record<string, unknown>>;
  monthly_closed_json?: Array<Record<string, unknown>>;
  equity_details?: Array<Record<string, unknown>>;
  equity_curve_json?: Array<{ date: string; portfolio: number; index: number }>;
  /** every trading day: portfolio value + benchmark close (equity_curve_json is month-end only) */
  daily_equity_json?: Array<{ date: string; portfolio: number; index: number }>;
  daily_drawdown_json?: DrawdownItem[];
  monthly_drawdown_json?: DrawdownItem[];
  regime_events?: RegimeEvent[];
  stoploss_events?: StoplossEvent[];
};

type InvestmentStock = Record<string, unknown> & {
  rank: number;
  universe: string;
  symbol: string;
  sector: string;
  last_price: number;
  score: number;
  qty: number;
  amount: number;
  Investment: number;
  kite_token?: string | number;
  dhan_token?: string | number;
};

type ScoreStock = {
  rank: number;
  universe: string;
  symbol: string;
  company_name?: string;
  sector: string;
  last_price: number;
  score: number;
  last_price_date?: string;
  perf_1M?: number;
  perf_3M?: number;
  perf_6M?: number;
  perf_1Y?: number;
  vol_3M?: number;
  kite_token?: string | number;
  dhan_token?: string | number;
};

type InvestmentSummary = {
  total_capital: number;
  used_capital: number;
  remaining_capital: number;
};

const DEFAULT_FORMULA = "((70% * 6 Month Volatility) + (20% * 3 Month Performance) + (10% * 1 Year Performance)) / 3 Month Volatility";

const DEFAULT_FORM: FormState = {
  stock_rollover: false,
  price_filter_status: false,
  stock_price_min: "0",
  stock_price_max: "0",
  sectors: [],
  indexes: ["nifty_50"],
  formula: DEFAULT_FORMULA,
  starting_capital: "300000",
  entry_rank: "12",
  exit_rank: "25",
  rebalance_frequency: "monthly",
  rebalance_date: "10",
  alternative_rebalance_day: "next_day",
  position_sizing: "equal_weight",
  strategy_name: "test",
  // default backtest window: the last 1 year
  start_date: oneYearAgoYmd(),
  end_date: todayYmd(),
  regime_filter_status: false,
  regime_filter: "supertrend_1_2_5",
  regime_indicator: "supertrend",
  regime_timeframe: "weekly",
  regime_params: { atr_period: "1", multiplier: "2.5" },
  regime_filter_action: "go_cash",
  regime_filter_indexes: "nifty_500",
  benchmark_index: "nifty_500",
  uncorrelated_asset_status: false,
  uncorrelated_asset_type: "gold_bees",
  uncorrelated_asset_allocation: "100",
  score_model: "current",
  stoploss_status: false,
  stoploss_percent: "0",
  stoploss_rebalance_timing: "same_day",
  reuse_leftover_cash: false,
  charges_status: false,
  gold_at_start: false,
  brokerage_per_order: "0",
  slippage_percent: "0",
};

const REBALANCE_FREQUENCIES = [
  { value: "weekly", label: "Weekly" },
  { value: "bi-weekly", label: "Bi-Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "bi-monthly", label: "Bi-Monthly" },
  { value: "quarterly", label: "Quarterly" },
];

const ALTERNATIVE_REBALANCE_DAYS = [
  { value: "next_day", label: "Next Day" },
  { value: "previous_day", label: "Previous Day" },
];

const STOPLOSS_REBALANCE_TIMINGS = [
  { value: "same_day", label: "Same Day" },
  { value: "next_day", label: "Next Day" },
];

const POSITION_SIZINGS = [{ value: "equal_weight", label: "Equal Weight" }];
// Stop loss and Brokerage & Taxes are built and working; they are hidden for now and switched back on here.
// While hidden they are always off in what is sent, even for a strategy saved with them on.
const SHOW_STOPLOSS = false;
const SHOW_CHARGES = false;

const CHARGE_PARTS = [
  ["brokerage", "Brokerage"], ["stt", "STT"], ["exchange", "Exchange"], ["sebi", "SEBI"],
  ["stamp_duty", "Stamp duty"], ["gst", "GST"], ["dp", "DP charges"], ["slippage", "Slippage"],
] as const;
const rupees = (value: unknown) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;
// one market filter at a time; the fields and defaults match scanner/market_filter.py
const REGIME_INDICATORS = [
  { value: "supertrend", label: "Supertrend", fields: [{ key: "atr_period", label: "ATR Period", value: "1" }, { key: "multiplier", label: "Multiplier", value: "2.5" }] },
  { value: "ma", label: "Moving Average", fields: [{ key: "period", label: "Period", value: "30" }] },
  { value: "rsi", label: "RSI", fields: [{ key: "period", label: "Period", value: "14" }, { key: "level", label: "Sell Below", value: "50" }] },
  { value: "macd", label: "MACD", fields: [{ key: "fast", label: "Fast", value: "12" }, { key: "slow", label: "Slow", value: "26" }, { key: "signal", label: "Signal", value: "9" }] },
];
const REGIME_TIMEFRAMES = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
const regimeIndicator = (value: string) => REGIME_INDICATORS.find((item) => item.value === value) ?? REGIME_INDICATORS[0];
// a monthly average needs far fewer candles than a weekly one
const regimeDefaults = (indicator: string, timeframe: string): Record<string, string> => {
  const values = Object.fromEntries(regimeIndicator(indicator).fields.map((field) => [field.key, field.value]));
  if (indicator === "ma" && timeframe === "monthly") values.period = "10";
  return values;
};
const regimeLabel = (form: FormState) => {
  const indicator = regimeIndicator(form.regime_indicator);
  const values = indicator.fields.map((field) => `${field.label} ${form.regime_params[field.key] || field.value}`).join(", ");
  return `${form.regime_timeframe === "monthly" ? "Monthly" : "Weekly"} ${indicator.label} (${values})`;
};
const REGIME_FILTER_ACTIONS = [
  { value: "half_portfolio", label: "Half Portfolio" },
  { value: "go_cash", label: "Go Cash" },
];
const UNCORRELATED_ASSETS = [{ value: "gold_bees", label: "Gold Bees" }];

// local calendar date (toISOString() is UTC, which is still "yesterday" in IST before 05:30)
function ymdLocal(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayYmd() {
  return ymdLocal(new Date());
}

/** Same calendar day one year back (29 Feb → 28 Feb / 1 Mar handled by Date). */
function oneYearAgoYmd() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return ymdLocal(d);
}

function scopeCss(css: string, scope: string) {
  return css.replace(/(^|[{}])\s*([^@{}][^{]*)\{/g, (match, prefix: string, selectors: string) => {
    const scopedSelectors = selectors
      .split(",")
      .map((selector) => selector.trim())
      .filter(Boolean)
      .map((selector) => (selector.startsWith(scope) ? selector : `${scope} ${selector}`))
      .join(", ");
    if (!scopedSelectors) return match;
    return `${prefix}\n  ${scopedSelectors} {`;
  });
}

function normalizeIndexes(values: IndexItem[] | OptionItem[] | unknown[]) {
  return (values || []).map((item: any) => ({
    label: String(item?.label ?? item?.value ?? "").replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()),
    value: String(item?.value ?? ""),
  }));
}

function normalizeSectors(values: SectorItem[] | unknown[]) {
  return (values || []).map((item: any) => ({
    label: String(item?.industry_name ?? item?.label ?? item?.value ?? ""),
    value: String(item?.industry_name ?? item?.value ?? item?.label ?? ""),
  }));
}

function normalizeStringList(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }
  return [];
}

function normalizeDateValue(value: unknown, fallback: string) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (trimmed.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return fallback;
}

function mapPortfolioSettingsToForm(payload: PortfolioSettingsResponse): FormState {
  const alternativeRebalanceDay = normalizeStringList(payload.alternative_rebalance_days)[0]
    || (typeof payload.alternative_rebalance_day === "string" ? payload.alternative_rebalance_day : "")
    || DEFAULT_FORM.alternative_rebalance_day;

  return {
    stock_rollover: payload.stock_rollover === true,
    // strategies saved before the switch existed: on if they had a price bound
    price_filter_status: typeof payload.price_filter_status === "boolean"
      ? payload.price_filter_status
      : Number(payload.stock_price_min || 0) > 0 || Number(payload.stock_price_max || 0) > 0,
    stock_price_min: String(payload.stock_price_min ?? DEFAULT_FORM.stock_price_min),
    stock_price_max: String(payload.stock_price_max ?? DEFAULT_FORM.stock_price_max),
    sectors: normalizeStringList(payload.sectors),
    indexes: normalizeStringList(payload.indexes).filter((value) => BACKTEST_INDEX_VALUES.has(value)),
    formula: String(payload.formula ?? DEFAULT_FORM.formula),
    starting_capital: String(payload.starting_capital ?? DEFAULT_FORM.starting_capital),
    entry_rank: String(payload.entry_rank ?? DEFAULT_FORM.entry_rank),
    exit_rank: String(payload.exit_rank ?? DEFAULT_FORM.exit_rank),
    rebalance_frequency: String(payload.rebalance_frequency ?? DEFAULT_FORM.rebalance_frequency),
    rebalance_date: String(payload.rebalance_date ?? DEFAULT_FORM.rebalance_date),
    alternative_rebalance_day: alternativeRebalanceDay,
    position_sizing: String(payload.position_sizing ?? DEFAULT_FORM.position_sizing),
    strategy_name: String(payload.strategy_name ?? DEFAULT_FORM.strategy_name),
    start_date: normalizeDateValue(payload.start_date, DEFAULT_FORM.start_date),
    end_date: normalizeDateValue(payload.end_date, DEFAULT_FORM.end_date),
    regime_filter_status: typeof payload.regime_filter_status === "boolean" ? payload.regime_filter_status : DEFAULT_FORM.regime_filter_status,
    regime_filter: String(payload.regime_filter ?? DEFAULT_FORM.regime_filter),
    regime_indicator: String(payload.regime_indicator || DEFAULT_FORM.regime_indicator),
    regime_timeframe: String(payload.regime_timeframe || DEFAULT_FORM.regime_timeframe),
    regime_params: {
      ...regimeDefaults(String(payload.regime_indicator || DEFAULT_FORM.regime_indicator), String(payload.regime_timeframe || DEFAULT_FORM.regime_timeframe)),
      ...Object.fromEntries(Object.entries((payload.regime_params ?? {}) as Record<string, unknown>).map(([key, value]) => [key, String(value)])),
    },
    regime_filter_action: String(payload.regime_filter_action ?? DEFAULT_FORM.regime_filter_action),
    regime_filter_indexes: String(payload.regime_filter_indexes ?? DEFAULT_FORM.regime_filter_indexes),
    // strategies saved before the benchmark option compared against their regime index
    benchmark_index: String(payload.benchmark_index ?? payload.regime_filter_indexes ?? DEFAULT_FORM.benchmark_index),
    uncorrelated_asset_status: typeof payload.uncorrelated_asset_status === "boolean" ? payload.uncorrelated_asset_status : DEFAULT_FORM.uncorrelated_asset_status,
    uncorrelated_asset_type: String(payload.uncorrelated_asset_type ?? DEFAULT_FORM.uncorrelated_asset_type),
    uncorrelated_asset_allocation: String(payload.uncorrelated_asset_allocation ?? DEFAULT_FORM.uncorrelated_asset_allocation),
    // the old model is retired: strategies saved with it run on the current one
    score_model: "current",
    stoploss_status: typeof payload.stoploss_status === "boolean" ? payload.stoploss_status : DEFAULT_FORM.stoploss_status,
    stoploss_percent: String(payload.stoploss_percent ?? DEFAULT_FORM.stoploss_percent),
    stoploss_rebalance_timing: String(payload.stoploss_rebalance_timing ?? DEFAULT_FORM.stoploss_rebalance_timing),
    reuse_leftover_cash: typeof payload.reuse_leftover_cash === "boolean" ? payload.reuse_leftover_cash : DEFAULT_FORM.reuse_leftover_cash,
    charges_status: payload.charges_status === true,
    gold_at_start: payload.gold_at_start === true,
    brokerage_per_order: String(payload.brokerage_per_order ?? DEFAULT_FORM.brokerage_per_order),
    slippage_percent: String(payload.slippage_percent ?? DEFAULT_FORM.slippage_percent),
  };
}

function buildScorePayload(form: FormState) {
  const price = priceBounds(form);
  return {
    index_name: form.indexes,
    sectors: form.sectors,
    min_price: price.min,
    max_price: price.max,
    top_n: Number(form.entry_rank || 0),
    total_capital: Number(form.starting_capital || 0),
    score_date: todayYmd(),
    formula: form.formula || DEFAULT_FORMULA,
    score_model: form.score_model || "current",
    reuse_leftover_cash: form.reuse_leftover_cash,
    // used on this page to pick the stocks; part of the payload so a change re-scores
    stock_rollover: form.stock_rollover,
    exit_rank: Number(form.exit_rank || 0),
  };
}

function buildBacktestPayload(form: FormState) {
  const price = priceBounds(form);
  return {
    stock_rollover: form.stock_rollover,
    price_filter_status: form.price_filter_status,
    stock_price_min: price.min ?? 0,
    stock_price_max: price.max ?? 0,
    sectors: form.sectors,
    indexes: form.indexes,
    formula: form.formula || DEFAULT_FORMULA,
    starting_capital: Number(form.starting_capital || 0),
    entry_rank: Number(form.entry_rank || 0),
    exit_rank: Number(form.exit_rank || 0),
    rebalance_frequency: form.rebalance_frequency,
    rebalance_date: String(form.rebalance_date || 10),
    alternative_rebalance_day: form.alternative_rebalance_day,
    position_sizing: form.position_sizing,
    strategy_name: form.strategy_name,
    start_date: form.start_date,
    end_date: form.end_date,
    regime_filter_status: form.regime_filter_status,
    charges_status: SHOW_CHARGES && form.charges_status,
    gold_at_start: form.gold_at_start,
    brokerage_per_order: Number(form.brokerage_per_order || 0),
    slippage_percent: Number(form.slippage_percent || 0),
    regime_filter: form.regime_filter,
    regime_indicator: form.regime_indicator,
    regime_timeframe: form.regime_timeframe,
    // an empty box means the default value
    regime_params: Object.fromEntries(
      regimeIndicator(form.regime_indicator).fields.map((field) => [field.key, Number(form.regime_params[field.key] || field.value)]),
    ),
    regime_filter_action: form.regime_filter_action,
    regime_filter_indexes: form.regime_filter_indexes,
    benchmark_index: form.benchmark_index,
    uncorrelated_asset_status: form.regime_filter_status && form.uncorrelated_asset_status,
    uncorrelated_asset_type: form.uncorrelated_asset_type,
    uncorrelated_asset_allocation: Number(form.uncorrelated_asset_allocation || 0),
    min_price: price.min,
    max_price: price.max,
    score_model: form.score_model || "current",
    stoploss_status: SHOW_STOPLOSS && form.stoploss_status,
    stoploss_percent: Number(form.stoploss_percent || 0),
    stoploss_rebalance_timing: form.stoploss_rebalance_timing,
    reuse_leftover_cash: form.reuse_leftover_cash,
  };
}

function generatePortfolio(stocks: any[], totalCapital: number, topN: number, reuseLeftoverCash: boolean = false, rolloverExitRank = 0) {
  const equalInvestment = totalCapital / topN;
  let usedCapital = 0;

  // Pass 1: every rank gets the same fixed totalCapital/topN slot — same as
  // reuseLeftoverCash off. A rank too expensive for its own slot (qty=0) is
  // tracked by index in skippedIdx, not bought yet.
  const skippedIdx: number[] = [];
  let leftover = 0;
  const rankOf = (s: any) => Number(s.rank ?? s.Rank) || 0;
  const ranked = [...stocks].sort((a, b) => rankOf(a) - rankOf(b));
  const picked = rolloverExitRank > 0
    ? rolloverPicks(ranked, topN, rolloverExitRank, totalCapital, rankOf, (s) => Number(s.last_price || 0))
    : ranked.slice(0, topN);
  const portfolio: InvestmentStock[] = picked
    .map((stock, idx) => {
      const lastPrice = Number(stock.last_price || 0);
      const qty = lastPrice > 0 ? Math.floor(equalInvestment / lastPrice) : 0;
      const used = qty * lastPrice;
      usedCapital += used;
      if (qty === 0) {
        skippedIdx.push(idx);
        leftover += equalInvestment;
      } else {
        leftover += equalInvestment - used;
      }
      return {
        ...stock,
        rank: Number(stock.rank ?? stock.Rank ?? 0),
        universe: String(stock.universe || ""),
        symbol: String(stock.symbol || ""),
        sector: String(stock.sector || ""),
        last_price: parseFloat(lastPrice.toFixed(2)),
        score: parseFloat(Number(stock.score || 0).toFixed(6)),
        qty,
        amount: parseFloat(used.toFixed(2)),
        Investment: parseFloat(equalInvestment.toFixed(2)),
        kite_token: stock.kite_token ?? stock.token ?? "",
        dhan_token: stock.dhan_token ?? "",
      };
    });

  // Pass 2: cash left over from the slots buys ONE share of a rank Pass 1 skipped, in rank order, while
  // the leftover covers it (the same rule as the EOD Score page and the backtest). With "reuse leftover
  // cash" on it buys as many shares as the leftover allows. Already-bought ranks are left untouched.
  for (const idx of skippedIdx) {
    const row = portfolio[idx];
    const lastPrice = Number(row.last_price || 0);
    if (lastPrice <= 0 || leftover < lastPrice) continue;
    const qty = reuseLeftoverCash ? Math.floor(leftover / lastPrice) : 1;
    const used = qty * lastPrice;
    usedCapital += used;
    leftover -= used;
    row.qty = qty;
    row.amount = parseFloat(used.toFixed(2));
  }

  const summary: InvestmentSummary = {
    total_capital: totalCapital,
    used_capital: parseFloat(usedCapital.toFixed(2)),
    remaining_capital: parseFloat((totalCapital - usedCapital).toFixed(2)),
  };
  return { portfolio, summary };
}

const optNum = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

function normalizeScoreStocks(stocks: any[]): ScoreStock[] {
  return (stocks || []).map((stock) => ({
    rank: Number(stock.rank ?? stock.Rank ?? 0),
    universe: String(stock.universe || ""),
    symbol: String(stock.symbol || ""),
    company_name: stock.company_name ? String(stock.company_name) : undefined,
    sector: String(stock.sector || ""),
    last_price: parseFloat(Number(stock.last_price || 0).toFixed(2)),
    score: parseFloat(Number(stock.score || 0).toFixed(6)),
    // kept for the Score Result table (recent returns / volatility from the score engine)
    last_price_date: stock.last_price_date ? String(stock.last_price_date) : undefined,
    perf_1M: optNum(stock.perf_1M),
    perf_3M: optNum(stock.perf_3M),
    perf_6M: optNum(stock.perf_6M),
    perf_1Y: optNum(stock.perf_1Y),
    vol_3M: optNum(stock.vol_3M),
    kite_token: stock.kite_token ?? stock.token ?? "",
    dhan_token: stock.dhan_token ?? "",
  }));
}

// ── Backtest form building blocks (Nexora tokens: light/dark follow ThemeContext) ──
function MultiSelectField({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: OptionItem[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const allValues = useMemo(() => options.map((option) => option.value), [options]);
  const selectedLabels = useMemo(
    () => options.filter((option) => value.includes(option.value)).map((option) => option.label),
    [options, value],
  );
  const allSelected = options.length > 0 && value.length === options.length;

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const toggleValue = (nextValue: string) => {
    if (value.includes(nextValue)) {
      onChange(value.filter((item) => item !== nextValue));
      return;
    }
    onChange([...value, nextValue]);
  };

  const toggleAll = () => {
    onChange(allSelected ? [] : allValues);
  };

  const triggerLabel = selectedLabels.length
    ? selectedLabels.length <= 2
      ? selectedLabels.join(", ")
      : `${selectedLabels.slice(0, 2).join(", ")} +${selectedLabels.length - 2}`
    : `Select ${label}`;

  return (
    <div className={`scanner-field scanner-eod-multi-field ${isOpen ? "scanner-eod-multi-field-open" : ""}`} ref={rootRef}>
      <label>{label}* <InfoTip label={label} /></label>
      <button type="button" className="scanner-eod-multi-trigger" onClick={() => setIsOpen((current) => !current)}>
        <span className={selectedLabels.length ? "" : "scanner-eod-multi-placeholder"}>{triggerLabel}</span>
        <span className={`scanner-eod-multi-caret ${isOpen ? "open" : ""}`}>▾</span>
      </button>
      {isOpen ? (
        <div className="scanner-eod-multi-panel">
          <label className="scanner-eod-multi-option scanner-eod-multi-option-sticky">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            <span>Select All</span>
          </label>
          <div className="scanner-eod-multi-list">
            {options.map((option) => (
              <label
                key={option.value}
                className={`scanner-eod-multi-option ${value.includes(option.value) ? "selected" : ""}`}
              >
                <input type="checkbox" checked={value.includes(option.value)} onChange={() => toggleValue(option.value)} />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}


// Backtest form polish that Tailwind classes can't express (select chevron, native pickers on dark,
// and the shared Index multi-select restyled to match the new inputs).
const SBT_STYLES = `
${CHART_STYLES}.scanner-backtest-page .sbt-form .sbt-multi .scanner-field { margin: 0; }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-field > label {
  display: block; margin: 0 0 6px; font-size: 11.5px; font-weight: 600; letter-spacing: .04em;
  text-transform: uppercase; color: var(--nx-muted);
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-trigger {
  min-height: 40px; align-items: center; padding: 8px 12px; border: 1px solid var(--nx-border);
  border-radius: 8px; font-size: 14px; transition: border-color .15s, box-shadow .15s;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-trigger:hover { border-color: rgb(var(--nx-primary-rgb) / .5); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-field-open .scanner-eod-multi-trigger {
  border-color: var(--nx-primary); box-shadow: 0 0 0 4px rgb(var(--nx-primary-rgb) / .15);
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-panel {
  top: calc(100% + 6px); border: 1px solid var(--nx-border); border-radius: 10px;
  background: var(--nx-card); box-shadow: 0 18px 40px -18px rgba(1, 19, 22, .45); overflow: hidden;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-list {
  background: var(--nx-card); max-height: 260px; padding: 4px 0;
  scrollbar-width: thin; scrollbar-color: var(--nx-border) transparent;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option {
  min-height: 38px; margin: 0 6px; padding: 8px 10px; border-radius: 8px;
  background: transparent; font-size: 13.5px; font-weight: 500; transition: background .12s;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option:hover { background: rgb(var(--nx-primary-rgb) / .08); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option.selected { background: rgb(var(--nx-primary-rgb) / .12); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option.selected span { color: var(--nx-primary); font-weight: 600; }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"] {
  -webkit-appearance: none; appearance: none; flex: 0 0 auto; display: grid; place-content: center;
  width: 18px; height: 18px; margin: 0; border-radius: 6px; cursor: pointer;
  border: 1.5px solid var(--nx-border); background: var(--nx-card);
  transition: background-color .15s ease, border-color .15s ease, box-shadow .15s ease, transform .1s ease;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"]::after {
  content: ""; width: 10px; height: 10px; transform: scale(0); transition: transform .15s cubic-bezier(.3, 1.6, .5, 1);
  background: no-repeat center / contain url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='white' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.6l4.5-5.2'/%3E%3C/svg%3E");
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option:hover input[type="checkbox"] { border-color: rgb(var(--nx-primary-rgb) / .6); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"]:checked {
  background: var(--nx-primary); border-color: var(--nx-primary);
  box-shadow: 0 4px 10px -4px rgb(var(--nx-primary-rgb) / .7);
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"]:checked::after { transform: scale(1); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"]:active { transform: scale(.92); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option input[type="checkbox"]:focus-visible {
  outline: none; box-shadow: 0 0 0 4px rgb(var(--nx-primary-rgb) / .2);
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option-sticky {
  margin: 0; border-radius: 0; padding: 10px 16px; background: var(--nx-surface);
  border-bottom: 1px solid var(--nx-border); font-weight: 600;
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-option-sticky:hover { background: var(--nx-surface-alt); }
.scanner-backtest-page .sbt-form .sbt-multi .scanner-eod-multi-caret { color: var(--nx-muted); }
`;

const scopedStyles = scopeCss(
  `
  * { box-sizing: border-box; }

  .scanner-backtest-page {
    min-height: 100vh;
    /* bottom room for the fixed Reset / Score / Run Backtest bar so the last rows stay visible */
    padding: 24px 24px 140px;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 16px;
  }

  .scanner-backtest-page .scanner-col-6 {
    grid-column: span 6;
    min-width: 0;
  }

  .scanner-backtest-page .scanner-col-12 {
    grid-column: span 12;
  }

  .scanner-backtest-page .scanner-card {
    border: 1px solid var(--nx-border);
    border-radius: 18px;
    background: var(--nx-card);
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.05);
    overflow: hidden;
  }

  .scanner-backtest-page .scanner-card-body {
    padding: 18px 18px 16px;
  }

  .scanner-backtest-page .scanner-card-title {
    margin: 0 0 16px;
    font-size: 1rem;
    font-weight: 500;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-form-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 14px 14px;
  }

  .scanner-backtest-page .scanner-field {
    grid-column: span 6;
    min-width: 0;
  }

  .scanner-backtest-page .scanner-field.full {
    grid-column: span 12;
  }

  .scanner-backtest-page .scanner-field.wide {
    grid-column: span 8;
  }

  .scanner-backtest-page .scanner-field label {
    display: block;
    margin: 0 0 6px;
    font-size: 0.82rem;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-input,
  .scanner-backtest-page .scanner-select,
  .scanner-backtest-page .scanner-textarea,
  .scanner-backtest-page .scanner-multi-trigger {
    width: 100%;
    border: 1px solid #9ca3af;
    border-radius: 6px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 14px 14px;
    min-height: 58px;
    font-size: 0.95rem;
    outline: none;
  }

  .scanner-backtest-page .scanner-textarea {
    min-height: 106px;
    resize: vertical;
    line-height: 1.45;
  }

  .scanner-backtest-page .scanner-input:focus,
  .scanner-backtest-page .scanner-select:focus,
  .scanner-backtest-page .scanner-textarea:focus,
  .scanner-backtest-page .scanner-multi-trigger:focus {
    border-color: var(--nx-primary);
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
  }

  .scanner-backtest-page .scanner-switch-row {
    grid-column: span 12;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0 2px;
  }

  .scanner-backtest-page .scanner-switch {
    width: 54px;
    height: 32px;
    border-radius: 999px;
    border: 0;
    background: var(--nx-surface-alt);
    position: relative;
    cursor: pointer;
    transition: background .2s ease;
  }

  .scanner-backtest-page .scanner-switch.active {
    background: var(--nx-primary);
  }

  .scanner-backtest-page .scanner-switch::after {
    content: "✓";
    position: absolute;
    top: 4px;
    left: 4px;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: var(--nx-card);
    color: var(--nx-primary);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.9rem;
    font-weight: 700;
    transition: transform .2s ease;
  }

  .scanner-backtest-page .scanner-switch.active::after {
    transform: translateX(22px);
  }

  .scanner-backtest-page .scanner-switch-label {
    font-size: 0.95rem;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-actions {
    grid-column: span 12;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
    margin-top: 4px;
  }

  .scanner-backtest-page .scanner-btn {
    border: 0;
    background: none;
    color: var(--nx-primary);
    font-size: 0.95rem;
    font-weight: 500;
    cursor: pointer;
    padding: 8px 10px;
  }

  .scanner-backtest-page .scanner-btn.primary {
    min-width: 104px;
    border-radius: 999px;
    background: var(--nx-primary);
    color: #fff;
    font-weight: 600;
    padding: 12px 22px;
  }

  .scanner-backtest-page .scanner-btn.primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .scanner-backtest-page .scanner-status {
    grid-column: span 12;
    color: var(--nx-body);
    font-size: 0.86rem;
  }

  .scanner-backtest-page .scanner-error {
    grid-column: span 12;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid rgb(239 68 68 / 0.35);
    background: rgb(239 68 68 / 0.12);
    color: #be123c;
    font-size: 0.88rem;
  }

  .scanner-backtest-page .scanner-eod-multi-field {
    position: relative;
  }

  .scanner-backtest-page .scanner-eod-multi-field-open {
    z-index: 20;
  }

  .scanner-backtest-page .scanner-eod-multi-trigger {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    text-align: left;
    cursor: pointer;
    width: 100%;
    border: 2px solid var(--nx-primary);
    border-radius: 4px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 13px 16px 12px;
    font-size: 1rem;
    line-height: 1.3;
    box-shadow: none;
    gap: 12px;
  }

  .scanner-backtest-page .scanner-eod-multi-placeholder {
    color: var(--nx-muted);
  }

  .scanner-backtest-page .scanner-eod-multi-trigger > span:first-child {
    flex: 1;
    min-width: 0;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    word-break: break-word;
  }

  .scanner-backtest-page .scanner-eod-multi-caret {
    font-size: 0.9rem;
    color: var(--nx-primary);
    transition: transform .18s ease;
    margin-left: 0;
    flex: 0 0 auto;
    align-self: center;
  }

  .scanner-backtest-page .scanner-eod-multi-caret.open {
    transform: rotate(180deg);
  }

  .scanner-backtest-page .scanner-eod-multi-panel {
    position: absolute;
    top: calc(100% - 1px);
    left: 0;
    right: 0;
    margin-top: 0;
    border: 0;
    border-top: 0;
    border-radius: 0 0 4px 4px;
    background: var(--nx-surface);
    box-shadow: 0 8px 16px rgba(15, 23, 42, 0.12);
    overflow: hidden;
    z-index: 8;
  }

  .scanner-backtest-page .scanner-eod-multi-option {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 8px 16px;
    font-size: 0.95rem;
    font-weight: 500;
    line-height: 1.2;
    color: var(--nx-heading);
    cursor: pointer;
    background: var(--nx-surface);
  }

  .scanner-backtest-page .scanner-eod-multi-panel label.scanner-eod-multi-option {
    display: flex;
    margin: 0;
  }

  .scanner-backtest-page .scanner-eod-multi-option.selected {
    background: var(--nx-surface-alt);
  }

  .scanner-backtest-page .scanner-eod-multi-option:hover {
    background: var(--nx-surface);
  }

  .scanner-backtest-page .scanner-eod-multi-option.selected:hover {
    background: var(--nx-surface-alt);
  }

  .scanner-backtest-page .scanner-eod-multi-option input {
    display: block;
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--nx-primary);
    cursor: pointer;
    transform: translateY(0);
  }

  .scanner-backtest-page .scanner-eod-multi-option span {
    flex: 1;
    display: inline-block;
    color: var(--nx-heading);
    line-height: 1.35;
    white-space: normal;
    overflow: visible;
    text-overflow: unset;
  }

  .scanner-backtest-page .scanner-eod-multi-option-sticky {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--nx-surface);
  }

  .scanner-backtest-page .scanner-eod-multi-list {
    max-height: 270px;
    overflow: auto;
    background: var(--nx-surface);
  }

  .scanner-backtest-page .scanner-metrics-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 16px;
  }

  .scanner-backtest-page .scanner-metric-card {
    grid-column: span 3;
    border: 1px solid var(--nx-border);
    border-radius: 14px;
    background: var(--nx-card);
    padding: 14px 16px;
  }

  .scanner-backtest-page .scanner-metric-label {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--nx-body);
    font-size: 0.86rem;
  }

  .scanner-backtest-page .scanner-metric-label-icon {
    width: 18px;
    height: 18px;
    border-radius: 999px;
    background: var(--nx-surface-alt);
    color: var(--nx-primary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.72rem;
    font-weight: 700;
  }

  .scanner-backtest-page .scanner-metric-value {
    margin-top: 12px;
    color: var(--nx-heading);
    font-size: 1.4rem;
    font-weight: 700;
  }

  .scanner-backtest-page .scanner-metric-note {
    margin-top: 6px;
    color: var(--nx-body);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .scanner-backtest-page .scanner-big-card {
    grid-column: span 6;
    border: 1px solid var(--nx-border);
    border-radius: 16px;
    background: var(--nx-card);
    padding: 16px 16px 18px;
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.05);
  }

  .scanner-backtest-page .scanner-big-card-head {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--nx-heading);
    font-size: 0.98rem;
    font-weight: 700;
  }

  .scanner-backtest-page .scanner-big-card-icon {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    border: 1px solid rgb(139 92 246 / 0.35);
    color: #7c3aed;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.76rem;
    background: rgb(139 92 246 / 0.12);
    flex: 0 0 auto;
  }

  .scanner-backtest-page .scanner-big-card-stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
    align-items: center;
    margin-top: 28px;
  }

  .scanner-backtest-page .scanner-big-card-stats h4 {
    margin: 0;
    color: var(--nx-heading);
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .scanner-backtest-page .scanner-big-card-stats h4:last-child {
    text-align: right;
  }

  .scanner-backtest-page .scanner-report-actions {
    display: flex;
    justify-content: flex-end;
    padding: 0 0 14px;
  }

  .scanner-backtest-page .scanner-report-download {
    border: 0;
    border-radius: 999px;
    padding: 12px 20px;
    background: var(--nx-primary);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 10px 20px rgba(37, 99, 235, 0.18);
    transition: transform 0.18s ease, opacity 0.18s ease;
  }

  .scanner-backtest-page .scanner-report-download:hover {
    transform: translateY(-1px);
  }

  .scanner-backtest-page .scanner-report-download:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .scanner-backtest-page .scanner-section {
    margin-top: 20px;
    border-radius: 16px;
    background: var(--nx-card);
    padding: 20px;
    border: 1px solid var(--nx-border);
    box-shadow: 0 10px 26px rgba(15, 23, 42, 0.05);
  }

  .scanner-backtest-page .scanner-section-title {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 16px;
    color: #1e7e34;
    font-size: 0.98rem;
    font-weight: 800;
  }

  .scanner-backtest-page .scanner-section-title::before {
    content: "📊";
    font-size: 1.2rem;
  }

  .scanner-backtest-page .scanner-table {
    width: 100%;
    border-collapse: collapse;
    text-align: center;
    font-size: 14px;
    min-width: 1280px;
  }

  .scanner-backtest-page .scanner-table th {
    background: #009c3b;
    color: #fff;
    padding: 10px 8px;
    font-weight: 700;
  }

  .scanner-backtest-page .scanner-table td {
    padding: 10px 8px;
    border-bottom: 1px solid var(--nx-border);
    color: var(--nx-heading);
    vertical-align: middle;
  }

  .scanner-backtest-page .scanner-table .year-cell {
    font-weight: 700;
    font-size: 1.05rem;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-month-cell {
    min-width: 110px;
  }

  .scanner-backtest-page .scanner-month-roi {
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1.2;
    margin-bottom: 4px;
  }

  .scanner-backtest-page .scanner-month-meta {
    display: grid;
    gap: 2px;
    font-size: 0.8rem;
    line-height: 1.25;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-month-meta span {
    font-weight: 700;
    color: var(--nx-heading);
  }

  .scanner-backtest-page .scanner-month-empty {
    color: var(--nx-body);
    font-size: 0.95rem;
  }

  .scanner-backtest-page .positive,
  .scanner-backtest-page td.positive,
  .scanner-backtest-page th.positive {
    color: #009c3b;
    font-weight: 600;
  }

  .scanner-backtest-page .negative,
  .scanner-backtest-page td.negative,
  .scanner-backtest-page th.negative {
    color: #e53935;
    font-weight: 600;
  }

  .scanner-backtest-page .scanner-section-chart {
    padding: 16px 20px;
  }

  .scanner-backtest-page .scanner-drawdown-tabs {
    display: flex;
    gap: 10px;
    margin-bottom: 14px;
    flex-wrap: wrap;
  }

  .scanner-backtest-page .scanner-drawdown-tab {
    border: 1px solid var(--nx-border);
    background: var(--nx-card);
    color: var(--nx-heading);
    border-radius: 999px;
    padding: 9px 16px;
    font-size: 0.88rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .scanner-backtest-page .scanner-drawdown-tab.active {
    background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary) 100%);
    border-color: var(--nx-primary);
    color: #fff;
    box-shadow: 0 10px 20px rgba(15, 106, 223, 0.2);
  }

  .scanner-backtest-page .scanner-empty {
    color: var(--nx-body);
    font-size: 0.92rem;
  }

  @media (max-width: 1280px) {
    .scanner-backtest-page .scanner-col-6,
    .scanner-backtest-page .scanner-metric-card,
    .scanner-backtest-page .scanner-big-card {
      grid-column: span 12;
    }
  }

































  @media (max-width: 900px) {
    .scanner-backtest-page {
      padding: 16px 16px 140px;
    }

    .scanner-backtest-page .scanner-field,
    .scanner-backtest-page .scanner-field.full,
    .scanner-backtest-page .scanner-field.wide {
      grid-column: span 12;
    }

    .scanner-backtest-page .scanner-actions {
      justify-content: stretch;
      flex-wrap: wrap;
    }

    .scanner-backtest-page .scanner-big-card-stats {
      grid-template-columns: 1fr;
      gap: 12px;
    }

    .scanner-backtest-page .scanner-big-card-stats h4:last-child {
      text-align: left;
    }





  }
`,
  ".scanner-backtest-page",
);

const resultTabClass = (active: boolean) =>
  `-mb-px inline-flex h-11 items-center gap-2 border-b-[3px] px-4 text-sm font-semibold transition ${
    active ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"
  }`;

/** Shown in a results tab while there is nothing to show yet. */
function ResultPlaceholder({ busy, title, hint }: { busy: boolean; title: string; hint: string }) {
  const Icon = busy ? Loader2 : BarChart3;
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-4 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className={`size-6 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
      </span>
      <p className="font-heading text-[15px] font-bold text-heading">{title}</p>
      <p className="text-[13px] text-muted">{hint}</p>
    </div>
  );
}

export default function ScannerBacktestPage() {
  const { strategyId = "" } = useParams();
  const location = useLocation();
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  // calendars only allow dates the scanner has data for (first saved day .. latest; today only after the 6 PM IST sync)
  const dataRange = useScannerDataRange();
  useEffect(() => {
    if (!dataRange.max) return;
    setForm((c) => {
      const start = clampDate(c.start_date, dataRange);
      const end = clampDate(c.end_date, dataRange);
      return start === c.start_date && end === c.end_date ? c : { ...c, start_date: start, end_date: end };
    });
  }, [dataRange, form.start_date, form.end_date]);
  // live check of the scoring formula: Score / Run Backtest stay disabled while it is invalid
  const formulaIssue = useMemo(() => validateFormula(form.formula), [form.formula]);
  const priceIssue = priceFilterIssue(form);
  // results area below the form
  const [resultTab, setResultTab] = useState<"backtest" | "score">("backtest");
  const [scoredKey, setScoredKey] = useState("");
  // the price filter the shown picks were scored with: that is what an investment saves,
  // even if the form is edited afterwards
  const [scoredPrice, setScoredPrice] = useState<Pick<FormState, "sectors" | "stock_rollover" | "price_filter_status" | "stock_price_min" | "stock_price_max"> | null>(null);
  const [indexes, setIndexes] = useState<OptionItem[]>([]);
  // Stock Universe → Index: only indices with constituent history (GET /universes); Regime Index keeps the full list
  const [universes, setUniverses] = useState<OptionItem[]>([]);
  const [sectors, setSectors] = useState<OptionItem[]>([]);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [backtestResult, setBacktestResult] = useState<BacktestResult | null>(null);
  // the settings the shown result was run with (the form may be edited afterwards)
  const [runForm, setRunForm] = useState<FormState | null>(null);
  const [scoreResult, setScoreResult] = useState<ScoreStock[]>([]);
  const [investmentResult, setInvestmentResult] = useState<InvestmentStock[]>([]);
  const [investSummary, setInvestSummary] = useState<InvestmentSummary | null>(null);
  const [investLoading, setInvestLoading] = useState(false);
  // daily backtest credits (scanner/credits.py): admins unlimited, others N per IST day
  const scannerAccess = useScannerAccess();
  const creditsLeft = scannerAccess && !scannerAccess.unlimited ? scannerAccess.remaining ?? 0 : null;
  const outOfCredits = creditsLeft !== null && creditsLeft <= 0;
  const [investModalOpen, setInvestModalOpen] = useState(false);
  const [investStrategyName, setInvestStrategyName] = useState("");
  const [investPortfolioOptions, setInvestPortfolioOptions] = useState<PortfolioNode[]>([
    { value: "__new__", label: "Add New Portfolio", parentId: "" },
  ]);
  // parent of the new portfolio being created ("" = top level)
  const [investParentId, setInvestParentId] = useState("");
  const [investPortfolioSelection, setInvestPortfolioSelection] = useState("__new__");
  const [investPortfolioName, setInvestPortfolioName] = useState("");
  const [investPortfolioLoading, setInvestPortfolioLoading] = useState(false);
  const [investBrokerOptions, setInvestBrokerOptions] = useState<InvestBrokerOption[]>([
    { value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true },
  ]);
  const [investSelectedBroker, setInvestSelectedBroker] = useState("paper_trade");
  const [investBrokerLoading, setInvestBrokerLoading] = useState(false);
  // NAV + drawdown charts share one Daily / Weekly switch (shown on both cards)

  function showNotice(variant: ToastMessage["variant"], message: string, title?: string) {
    setNotice({
      id: Date.now(),
      message,
      variant,
      title,
    });
  }

  function showSuccessNotice(message: string) {
    showNotice("success", message);
  }

  function showErrorNotice(message: string) {
    showNotice("error", message);
  }

  useEffect(() => {
    const load = async () => {
      try {
        const [indexesResponse, sectorsResponse] = await Promise.all([
          fetch(`${SIGMA_API_BASE}/indexes`),
          fetch(`${SIGMA_API_BASE}/sectors`),
        ]);
        const [indexesJson, sectorsJson] = await Promise.all([
          indexesResponse.json() as Promise<MetaResponse<IndexItem> | IndexItem[]>,
          sectorsResponse.json() as Promise<MetaResponse<SectorItem> | SectorItem[]>,
        ]);
        if (indexesResponse.ok) {
          const indexItems = Array.isArray(indexesJson) ? indexesJson : (indexesJson?.items || []);
          const all = normalizeIndexes(indexItems);
          setIndexes(all);
          // fallback until /universes answers (older backend): the known universes out of /indexes
          setUniverses((current) => (current.length ? current : all.filter((item) => BACKTEST_INDEX_VALUES.has(item.value)).map((item) => ({ ...item, label: universeName(item.value) }))));
        }
        try {
          const universesResponse = await fetch(`${SIGMA_API_BASE}/universes`);
          if (universesResponse.ok) {
            const universesJson = (await universesResponse.json()) as MetaResponse<IndexItem> | IndexItem[];
            const universeItems = Array.isArray(universesJson) ? universesJson : (universesJson?.items || []);
            const normalized = normalizeIndexes(universeItems).map((item) => ({ ...item, label: universeName(item.value) }));
            if (normalized.length) setUniverses(normalized);
          }
        } catch {
          // keep the /indexes-based fallback
        }
        if (sectorsResponse.ok) {
          const sectorItems = Array.isArray(sectorsJson) ? sectorsJson : (sectorsJson?.items || []);
          setSectors(normalizeSectors(sectorItems));
        }
      } catch {
        // keep quiet; user can still use defaults
      }
    };
    load();
  }, []);

  // coming from EOD Score → Invest Now: start from that score setup, the rest stays at the defaults
  useEffect(() => {
    const pre = (location.state as { fromEodScore?: Partial<FormState> } | null)?.fromEodScore;
    if (!pre || strategyId) return;
    setForm({ ...DEFAULT_FORM, ...pre });
    setBacktestResult(null);
    setScoreResult([]);
    setNotice({ id: Date.now(), variant: "info", message: "Filled from EOD Score. Set rebalance, regime filter and the rest, then run the backtest and invest." });
    window.history.replaceState({ ...window.history.state, usr: null }, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!strategyId) return;

    let active = true;

    const loadPortfolioSettings = async () => {
      try {
        setNotice(null);
        const response = await authFetch(`${SIGMA_API_BASE}/portfolio_settings/${encodeURIComponent(strategyId)}`);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(json?.detail || "Unable to load portfolio settings.");
        }
        if (!active) return;
        setForm(mapPortfolioSettingsToForm(json as PortfolioSettingsResponse));
        setBacktestResult(null);
        setScoreResult([]);
        setInvestmentResult([]);
        setInvestSummary(null);
        setInvestModalOpen(false);
        setInvestStrategyName("");
        resetInvestModalState();
      } catch (settingsError) {
        if (!active) return;
        showErrorNotice(settingsError instanceof Error ? settingsError.message : "Unable to load portfolio settings.");
      }
    };

    loadPortfolioSettings().catch(() => undefined);

    return () => {
      active = false;
    };
  }, [strategyId]);

  useEffect(() => {
    let active = true;
    if (!investModalOpen) return () => { active = false; };

    const loadPortfolios = async () => {
      try {
        setInvestPortfolioLoading(true);
        const response = await authFetch(`${SIGMA_API_BASE}/get_portfolio`);
        const json = await response.json().catch(() => []);
        if (!response.ok) throw new Error("Failed to load portfolios.");
        if (!active) return;

        const rawItems: PortfolioOption[] = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : [];
        const items = rawItems
          .map((item) => {
            const value = String(item?._id || "").trim();
            const label = String(item?.name || "").trim();
            return value && label ? { value, label, parentId: String(item?.parent_id || "") } : null;
          })
          .filter((item): item is PortfolioNode => !!item);

        const unique = Array.from(new Map(items.map((item) => [item.value, item])).values());
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio", parentId: "" }, ...unique]);
      } catch {
        if (!active) return;
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio", parentId: "" }]);
      } finally {
        if (active) setInvestPortfolioLoading(false);
      }
    };

    const loadBrokers = async () => {
      try {
        setInvestBrokerLoading(true);
        const response = LIVE_BROKERS_ENABLED ? await fetch(`${API_BASE}/broker-configurations?broker_type=live`) : new Response("{}");
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error("Failed to load brokers.");
        if (!active) return;

        const liveOptions = (Array.isArray(json?.records) ? json.records : [])
          .filter((broker: BrokerRecord) => String(broker?.user_id || "") === INVEST_BROKER_USER_ID)
          .map((broker: BrokerRecord): InvestBrokerOption => {
            const brokerName = String(broker?.name || broker?.broker_name || "Broker").trim();
            const isLoggedIn = !!broker?.is_logged_in && !broker?.session_expired;
            return {
              value: String(broker?._id || ""),
              label: `${brokerName} (${isLoggedIn ? "Logged In" : "Not Logged In"})`,
              brokerType: "live",
              isLoggedIn,
            };
          })
          .filter((broker: InvestBrokerOption) => broker.value);

        setInvestBrokerOptions([
          { value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true },
          ...(LIVE_BROKERS_ENABLED ? liveOptions : []),
        ]);
      } catch {
        if (!active) return;
        setInvestBrokerOptions([{ value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true }]);
      } finally {
        if (active) setInvestBrokerLoading(false);
      }
    };

    loadPortfolios();
    loadBrokers();
    return () => { active = false; };
  }, [investModalOpen]);

  useEffect(() => {
    if (investPortfolioSelection !== "__new__") {
      const selectedOption = investPortfolioOptions.find((option) => option.value === investPortfolioSelection);
      setInvestPortfolioName(selectedOption?.label || "");
    }
  }, [investPortfolioOptions, investPortfolioSelection]);

  useEffect(() => {
    if (!investBrokerOptions.some((option) => option.value === investSelectedBroker)) {
      setInvestSelectedBroker("paper_trade");
    }
  }, [investBrokerOptions, investSelectedBroker]);

  // the benchmark the result was run against; the NAV chart's dropdown can switch it without a new run
  const resultBenchmark = backtestResult?.benchmark_index || form.benchmark_index || form.regime_filter_indexes;
  const [pickedBenchmark, setPickedBenchmark] = useState("");
  const benchmarkValue = pickedBenchmark || resultBenchmark;
  const benchmarkLabel = indexes.find((i) => i.value === benchmarkValue)?.label ?? benchmarkValue.replace(/_/g, " ").toUpperCase();
  // closes of the picked benchmark by date, fetched once per index
  const [benchmarkCloses, setBenchmarkCloses] = useState<Record<string, Array<{ date: string; close: number }>>>({});
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);
  // a new result starts on its own benchmark again
  useEffect(() => { setPickedBenchmark(""); }, [backtestResult]);
  // day-by-day series for the local report and drawdown; results from an older backend
  // (no daily_equity_json) fall back to the month-end equity curve
  const resultEquity = useMemo(
    () => (backtestResult?.daily_equity_json?.length ? backtestResult.daily_equity_json : backtestResult?.equity_curve_json),
    [backtestResult?.daily_equity_json, backtestResult?.equity_curve_json],
  );
  // with another benchmark picked, every day's index value becomes that index's last close on or before the day
  const dailyEquity = useMemo(() => {
    const closes = pickedBenchmark ? benchmarkCloses[pickedBenchmark] : undefined;
    if (!resultEquity || !closes?.length) return resultEquity;
    let at = -1;
    return resultEquity.map((row) => {
      while (at + 1 < closes.length && closes[at + 1].date <= row.date.slice(0, 10)) at += 1;
      return at >= 0 ? { ...row, index: closes[at].close } : row;
    });
  }, [resultEquity, pickedBenchmark, benchmarkCloses]);
  const changeBenchmark = async (value: string) => {
    if (!value || value === benchmarkValue) return;
    if (value === resultBenchmark) {
      setPickedBenchmark("");
      return;
    }
    if (!benchmarkCloses[value]) {
      const first = resultEquity?.[0]?.date?.slice(0, 10);
      const last = resultEquity?.[resultEquity.length - 1]?.date?.slice(0, 10);
      if (!first || !last) return;
      setBenchmarkLoading(true);
      try {
        const response = await fetch(`${SIGMA_API_BASE}/index_closes?index=${encodeURIComponent(value)}&from=${first}&to=${last}`);
        const json = await response.json().catch(() => ({}));
        if (!response.ok || !json?.items?.length) throw new Error("No price data for this index.");
        setBenchmarkCloses((current) => ({ ...current, [value]: json.items }));
      } catch (error) {
        showErrorNotice(error instanceof Error ? error.message : "Unable to load this benchmark.");
        return;
      } finally {
        setBenchmarkLoading(false);
      }
    }
    setPickedBenchmark(value);
  };
  // Monthly Breakup tabs: realized P&L (default, backend monthly_roi) and portfolio value (MTM) —
  // the MTM tab is built from the same daily values as the report, so the two always agree
  const monthlyRoi = useMemo(
    () => prepareRealizedMonthlyRoi(backtestResult?.monthly_roi, backtestResult?.monthly_final_json, Number(form.starting_capital || 0)),
    [backtestResult?.monthly_roi, backtestResult?.monthly_final_json, form.starting_capital],
  );
  const monthlyMtmRoi = useMemo(() => prepareMtmMonthlyRoi(dailyEquity), [dailyEquity]);
  const dailyPerformanceRows = useMemo(
    () => buildDailyPerformanceRows(dailyEquity, Number(form.starting_capital || 0)),
    [dailyEquity, form.starting_capital],
  );
  const localDailyDrawdown = useMemo(() => buildDailyDrawdownFromEquity(dailyEquity), [dailyEquity]);
  // KPI card: daily (the true maximum)
  const maxLocalDrawdown = useMemo(() => worstDrawdown(localDailyDrawdown), [localDailyDrawdown]);
  // the uncorrelated asset only works with the regime filter on: it is where the filter parks the money
  const hedgeOn = form.regime_filter_status && form.uncorrelated_asset_status;
  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const resetForm = () => {
    setResultTab("backtest");
    setForm(DEFAULT_FORM);
    setNotice(null);
    setBacktestResult(null);
    setScoreResult([]);
    setInvestmentResult([]);
    setInvestSummary(null);
    setInvestModalOpen(false);
    setInvestStrategyName("");
    resetInvestModalState();
  };


  const getScore = async () => {
    setResultTab("score");
    if (formulaIssue) { showErrorNotice(`Scoring formula: ${formulaIssue}`); return; }
    if (priceIssue) { showErrorNotice(priceIssue); return; }
    setScoreLoading(true);
    setNotice(null);
    try {
      const response = await fetch(`${SIGMA_API_BASE}/eod_scoring`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildScorePayload(form)),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json?.detail || "Unable to fetch score.");
      }
      const stocks = json.stocks_scored || [];
      setScoreResult(normalizeScoreStocks(stocks));
      setScoredKey(JSON.stringify(buildScorePayload(form)));
      setScoredPrice({ sectors: form.sectors, stock_rollover: form.stock_rollover, price_filter_status: form.price_filter_status, stock_price_min: form.stock_price_min, stock_price_max: form.stock_price_max });
      const totalCapital = Number(form.starting_capital || 0);
      const topN = Number(form.entry_rank || 0);
      if (stocks.length > 0 && totalCapital > 0 && topN > 0) {
        const { portfolio, summary } = generatePortfolio(stocks, totalCapital, topN, form.reuse_leftover_cash, form.stock_rollover ? Number(form.exit_rank || 0) : 0);
        setInvestmentResult(portfolio);
        setInvestSummary(summary);
      } else {
        setInvestmentResult([]);
        setInvestSummary(null);
      }
      showSuccessNotice("Score fetched successfully.");
    } catch (scoreError) {
      showErrorNotice(scoreError instanceof Error ? scoreError.message : "Unable to fetch score.");
    } finally {
      setScoreLoading(false);
    }
  };

  const resetInvestModalState = () => {
    setInvestPortfolioSelection("__new__");
    setInvestParentId("");
    setInvestPortfolioName("");
    setInvestSelectedBroker("paper_trade");
  };

  const openInvestModal = () => {
    if (!form.strategy_name.trim()) {
      showErrorNotice("Strategy Name is required.");
      return;
    }
    setNotice(null);
    setInvestStrategyName(form.strategy_name);
    resetInvestModalState();
    setInvestModalOpen(true);
  };

  const closeInvestModal = () => {
    if (investLoading) return;
    setInvestModalOpen(false);
    resetInvestModalState();
  };

  const universeLabel = (v: string) => universes.find((u) => u.value === v)?.label ?? indexes.find((i) => i.value === v)?.label ?? universeName(v);
  const scoreTopN = investmentResult.length || Number(form.entry_rank || 0);
  const eodSections = (
    <>
      {investmentResult.length > 0 && investSummary ? (
        <div className="scanner-col-12">
          <EodCapitalSummary summary={investSummary} picks={investmentResult} topN={scoreTopN} reuseLeftoverCash={form.reuse_leftover_cash} />
        </div>
      ) : null}

      {investmentResult.length > 0 ? (
        <>
        <div className="scanner-col-12">
          <EodInvestmentTable
            picks={investmentResult}
            totalCapital={Number(investSummary?.total_capital || 0)}
            topScore={scoreResult.reduce((m, r) => Math.max(m, r.score), 0)}
            universeLabel={universeLabel}
          />
        </div>
        <div className="scanner-col-12">
          <EodSkippedStocks picks={investmentResult} stocks={scoreResult} topN={investmentResult.length} leftover={Number(investSummary?.remaining_capital || 0)} rollover={form.stock_rollover} />
        </div>
        </>
      ) : null}

      {scoreResult.length > 0 ? (
        <div className="scanner-col-12">
          <EodScoreTable stocks={scoreResult} topN={scoreTopN} universeLabel={universeLabel} picked={new Set(investmentResult.filter((r) => r.qty > 0).map((r) => r.symbol))} />
        </div>
      ) : null}
    </>
  );

  const investNow = async () => {
    const selectedPortfolio = investPortfolioOptions.find((option) => option.value === investPortfolioSelection);
    const portfolioName = investPortfolioSelection === "__new__" ? investPortfolioName.trim() : String(selectedPortfolio?.label || "").trim();
    const portfolioId = investPortfolioSelection === "__new__" ? "" : String(selectedPortfolio?.value || "").trim();
    const trimmedStrategyName = investStrategyName.trim();
    const selectedBroker = investBrokerOptions.find((option) => option.value === investSelectedBroker);
    if (!portfolioName) {
      showErrorNotice("Portfolio Name is required.");
      return;
    }
    if (!trimmedStrategyName) {
      showErrorNotice("Strategy Name is required.");
      return;
    }
    if (!selectedBroker) {
      showErrorNotice("Broker is required.");
      return;
    }
    setInvestLoading(true);
    setNotice(null);
    try {
      const portfolioSettings = {
        ...form,
        ...scoredPrice,
        strategy_name: trimmedStrategyName,
        portfolio_name: portfolioName,
        portfolio_id: portfolioId,
        parent_portfolio_id: investPortfolioSelection === "__new__" ? investParentId : "",
        starting_capital: Number(form.starting_capital || 0),
        rebalance_date: String(form.rebalance_date || 10),
        uncorrelated_asset_allocation: Number(form.uncorrelated_asset_allocation || 0),
        entry_rank: Number(form.entry_rank || 0),
        exit_rank: Number(form.exit_rank || 0),
        score_date: todayYmd(),
        broker: selectedBroker.brokerType === "live" ? selectedBroker.value : "",
        broker_id: selectedBroker.brokerType === "live" ? selectedBroker.value : "",
        broker_type: selectedBroker.brokerType,
        broker_name: selectedBroker.label,
      };
      const payload = {
        portfolio_settings: portfolioSettings,
        // a pick that could not be bought goes along with its reason, and is saved as "skipped"
        invest_stock_data: investmentResult.map((row) => (
          row.qty > 0 ? row : { ...row, skip_reason: skipReasonText(row.last_price, row.Investment, Number(investSummary?.remaining_capital || 0), form.stock_rollover) }
        )),
      };
      const response = await authFetch(`${SIGMA_API_BASE}/save_portfolio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json?.detail || "Unable to invest.");
      if (json.status === "success") {
        showSuccessNotice("Invested successfully.");
        setInvestModalOpen(false);
        resetInvestModalState();
      }
    } catch (err) {
      showErrorNotice(err instanceof Error ? err.message : "Unable to invest.");
    } finally {
      setInvestLoading(false);
    }
  };

  // the Score tab always shows the current configuration: score again if it changed
  const openScoreTab = () => {
    setResultTab("score");
    if (!scoreLoading && (!scoreResult.length || scoredKey !== JSON.stringify(buildScorePayload(form)))) void getScore();
  };

  const runBacktest = async () => {
    setResultTab("backtest");
    if (formulaIssue) { showErrorNotice(`Scoring formula: ${formulaIssue}`); return; }
    if (priceIssue) { showErrorNotice(priceIssue); return; }
    setBacktestLoading(true);
    setNotice(null);
    try {
      // signed in: each run uses 1 of today's credits; 429 = today's credits are used up
      const response = await authFetch(`${SIGMA_API_BASE}/run_backtest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBacktestPayload(form)),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        void refreshScannerAccess();
        throw new Error(json?.detail || "Unable to fetch backtest.");
      }
      applyCreditsFromRun(json?.credits);
      setBacktestResult(json);
      setRunForm(form);
      showSuccessNotice("Backtest fetched successfully.");
    } catch (backtestError) {
      setBacktestResult(null);
      showErrorNotice(backtestError instanceof Error ? backtestError.message : "Unable to fetch backtest.");
    } finally {
      setBacktestLoading(false);
    }
  };

  const downloadReport = () => {
    if (!backtestResult) {
      showErrorNotice("Run backtest first to download the report.");
      return;
    }
    // built in the browser from the shown result; nothing is saved on the server
    const f = runForm ?? form;
    const label = (list: { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label ?? v;
    const indexLabel = (v: string) => indexes.find((o) => o.value === v)?.label ?? v.replace(/_/g, " ").toUpperCase();
    const rupee = (v: string | number) => `₹${Number(v || 0).toLocaleString("en-IN")}`;
    const settings: Array<[string, string]> = [
      ["Strategy name", f.strategy_name || "-"],
      ["Backtest period", `${f.start_date} to ${f.end_date}`],
      ["Starting capital", rupee(f.starting_capital)],
      ["Stock universe", f.indexes.map((v) => universes.find((u) => u.value === v)?.label ?? v).join(", ") || "-"],
      ["Stock price filter", priceFilterText(f)],
      ["Stock rollover", f.stock_rollover ? "On: a stock too expensive for its share is replaced by the next ranked one" : "Off"],
      ["Stocks to hold (entry rank)", `Top ${f.entry_rank}`],
      ["Exit rank", `Sell when rank drops below ${f.exit_rank}`],
      ["Position sizing", label(POSITION_SIZINGS, f.position_sizing)],
      ["Rebalance", `${label(REBALANCE_FREQUENCIES, f.rebalance_frequency)}, ${
        ["monthly", "bi-monthly", "quarterly"].includes(f.rebalance_frequency) && /^\d+$/.test(String(f.rebalance_date))
          ? `on day ${f.rebalance_date} of the month`
          : `rebalance day ${f.rebalance_date}`
      } · if that day is a holiday: ${label(ALTERNATIVE_REBALANCE_DAYS, f.alternative_rebalance_day)}`],
      ["Scoring formula", toDisplayFormula(f.formula)],
      ["Market regime filter", f.regime_filter_status
        ? `On · ${regimeLabel(f)} on ${indexLabel(f.regime_filter_indexes)} · weak market: ${label(REGIME_FILTER_ACTIONS, f.regime_filter_action)}`
        : "Off"],
      ["Hedge asset on regime exit", f.regime_filter_status && f.uncorrelated_asset_status
        ? `On · ${label(UNCORRELATED_ASSETS, f.uncorrelated_asset_type)} · ${f.uncorrelated_asset_allocation}% of the exit money${f.gold_at_start ? " · bought on day 1 if the market starts weak" : " · bought on the first rebalance date if the market starts weak"}`
        : "Off"],
      ["Stop loss", SHOW_STOPLOSS && f.stoploss_status ? `On · ${f.stoploss_percent}% below buy price · replace: ${label(STOPLOSS_REBALANCE_TIMINGS, f.stoploss_rebalance_timing)}` : "Off"],
      ["Reuse leftover cash", f.reuse_leftover_cash ? "Yes" : "No"],
      ["Brokerage and taxes", SHOW_CHARGES && f.charges_status ? `Included · brokerage ₹${f.brokerage_per_order || 0} per order · slippage ${f.slippage_percent || 0}% · plus STT, stamp duty, exchange, SEBI, GST and DP charges (Zerodha Kite delivery rates)` : "Not included"],
      ["Benchmark index", benchmarkLabel],
    ];
    const workbookXml = buildBacktestWorkbook({
      strategyName: f.strategy_name,
      benchmark: benchmarkLabel,
      startingCapital: Number(f.starting_capital || 0),
      settings,
      daily: (dailyEquity || []) as DailyPoint[],
      metrics: (backtestResult.metrics || {}) as Record<string, unknown>,
      closedTrades: (backtestResult.closed_trades_json || []) as Array<Record<string, unknown>>,
      transactions: (backtestResult.trade_history || []) as Array<Record<string, unknown>>,
      equityDetails: (backtestResult.equity_details || []) as Array<Record<string, unknown>>,
      regimeEvents: (backtestResult.regime_events || []) as unknown as Array<Record<string, unknown>>,
      stoplossEvents: (backtestResult.stoploss_events || []) as unknown as Array<Record<string, unknown>>,
      monthlyMtm: monthlyMtmRoi,
      monthlyRealized: monthlyRoi,
    });

    const blob = new Blob([workbookXml], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(f.strategy_name || "scanner").replace(/[\\/:*?"<>|]+/g, "-")} - backtest report.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showSuccessNotice("Backtest report downloaded successfully.");
  };

  return (
    <>
      <PageMeta title="FinEdge Scanner | Backtest" description="Sigma backtest page clone in React" />
      <style>{scopedStyles}</style>
      <style>{SBT_STYLES}</style>
      <StatusToast toast={notice} onClose={() => setNotice(null)} />

      <div className="scanner-backtest-page">
        <PageBreadcrumb pageTitle="Backtest" />

        <div className="scanner-grid">
          <div className="scanner-col-12">
            <section className="sbt-form overflow-hidden rounded-2xl border border-border bg-card shadow-theme-xs">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-primary/10 via-transparent to-transparent px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-white shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.8)]">
                    <SlidersHorizontal className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-heading text-base font-bold text-heading">Backtest Setup</h3>
                    <p className="text-xs text-muted">Define the universe, ranking rules and risk controls, then score or run the backtest.</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full border border-border bg-surface px-3 py-1 font-medium text-body">
                    {form.indexes.length ? `${form.indexes.length} index${form.indexes.length > 1 ? "es" : ""}` : "No index"}
                  </span>
                  <span className="rounded-full border border-border bg-surface px-3 py-1 font-medium text-body">
                    {form.start_date || "--"} → {form.end_date || "--"}
                  </span>
                </div>
              </header>

              <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-2">
                <FormSection icon={Target} title="Strategy" hint="Name, period and capital">
                  <FormField label="Strategy Name" required className="sm:col-span-2">
                    <input className={SBT_INPUT} placeholder="e.g. Momentum Top 20" value={form.strategy_name} onChange={(event) => setField("strategy_name", event.target.value)} />
                  </FormField>
                  <FormField label="Start Date" required>
                    <DateInput className={`${SBT_INPUT} text-left`} value={form.start_date} min={dataRange.min} max={(form.end_date && dataRange.max ? (form.end_date < dataRange.max ? form.end_date : dataRange.max) : form.end_date || dataRange.max) || undefined} onChange={(value) => setField("start_date", value)} placeholder="Pick start date" />
                  </FormField>
                  <FormField label="End Date" required>
                    <DateInput className={`${SBT_INPUT} text-left`} value={form.end_date} min={(form.start_date && dataRange.min ? (form.start_date > dataRange.min ? form.start_date : dataRange.min) : form.start_date || dataRange.min) || undefined} max={dataRange.max} onChange={(value) => setField("end_date", value)} placeholder="Pick end date" />
                  </FormField>
                  <FormField label="Starting Capital" required className="sm:col-span-2" prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.starting_capital} onChange={(event) => setField("starting_capital", event.target.value)} />
                  </FormField>
                </FormSection>

                <FormSection icon={Layers} title="Stock Universe" hint="Which stocks are eligible">
                  <div className="sbt-multi">
                    <MultiSelectField label="Universe" options={universes} value={form.indexes} onChange={(value) => setField("indexes", value)} />
                  </div>
                  {/* wrapped: the select's own class spans 6 of a 12 column grid, which would fill this whole row */}
                  <div>
                    <SectorSelect label="Sector" options={sectors} value={form.sectors} placeholder="All sectors" onChange={(value) => setField("sectors", value)} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5 sm:col-span-2">
                    <div>
                      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-heading">Price Filter<InfoTip label="Price Filter" /></p>
                      <p className="text-xs text-muted">Only buy stocks in this price range. A stock you hold is sold only by Exit Rank.</p>
                    </div>
                    <ToggleSwitch checked={form.price_filter_status} onChange={(v) => setField("price_filter_status", v)} label="Price filter" />
                  </div>
                  <FormField label="Min Price" required={form.price_filter_status} prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.stock_price_min} onChange={(event) => setField("stock_price_min", event.target.value)} disabled={!form.price_filter_status} />
                  </FormField>
                  <FormField label="Max Price" required={form.price_filter_status} prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.stock_price_max} onChange={(event) => setField("stock_price_max", event.target.value)} disabled={!form.price_filter_status} />
                  </FormField>
                  {form.price_filter_status ? (
                    <p className={`text-xs sm:col-span-2 ${priceIssue ? "font-medium text-red-600 dark:text-red-400" : "text-muted"}`}>
                      {priceIssue || `Stocks priced ${priceFilterText(form)}. 0 means no limit on that side.`}
                    </p>
                  ) : null}
                </FormSection>

                <FormSection icon={ListOrdered} title="Portfolio Rules" hint="Ranking and sizing">
                  <FormField label="No. of Stocks in Portfolio" required>
                    <input className={SBT_INPUT} inputMode="numeric" value={form.entry_rank} onChange={(event) => setField("entry_rank", event.target.value)} />
                  </FormField>
                  <FormField label="Exit Rank" required>
                    <input className={SBT_INPUT} inputMode="numeric" value={form.exit_rank} onChange={(event) => setField("exit_rank", event.target.value)} />
                  </FormField>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5 sm:self-end">
                    <div>
                      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-heading">Stock Rollover<InfoTip label="Stock Rollover" /></p>
                      <p className="text-xs text-muted">If a stock costs more than its share of capital, buy the next ranked stock instead (up to Exit Rank).</p>
                    </div>
                    <ToggleSwitch checked={form.stock_rollover} onChange={(v) => setField("stock_rollover", v)} label="Stock rollover" />
                  </div>
                  <FormField label="Position Sizing" required>
                    <Select {...SBT_SELECT_PROPS} options={POSITION_SIZINGS} value={form.position_sizing} onChange={(value) => setField("position_sizing", value)} />
                  </FormField>
                </FormSection>

                <FormSection icon={RefreshCw} title="Rebalancing" hint="When the portfolio is reshuffled">
                  <FormField label="Rebalance Frequency" required>
                    <Select {...SBT_SELECT_PROPS} options={REBALANCE_FREQUENCIES} value={form.rebalance_frequency} onChange={(value) => setField("rebalance_frequency", value)} />
                  </FormField>
                  <FormField label="Rebalance Date" required>
                    <input className={SBT_INPUT} value={form.rebalance_date} onChange={(event) => setField("rebalance_date", event.target.value)} />
                  </FormField>
                  <FormField label="Alternative Rebalance Day" required className="sm:col-span-2">
                    <Select {...SBT_SELECT_PROPS} options={ALTERNATIVE_REBALANCE_DAYS} value={form.alternative_rebalance_day} onChange={(value) => setField("alternative_rebalance_day", value)} />
                  </FormField>
                </FormSection>

                {SHOW_STOPLOSS ? (
                <FormSection
                  icon={ShieldAlert}
                  title="Stop Loss"
                  hint="Exit positions that fall too far"
                  toggle={{ checked: form.stoploss_status, onChange: (v) => setField("stoploss_status", v), label: "Stop loss" }}
                >
                  <FormField label="Stop Loss %" required suffix="%">
                    <input className={`${SBT_INPUT} pr-8`} inputMode="decimal" value={form.stoploss_percent} onChange={(event) => setField("stoploss_percent", event.target.value)} disabled={!form.stoploss_status} />
                  </FormField>
                  <FormField label="Stop Loss Rebalance Timing" required>
                    <Select {...SBT_SELECT_PROPS} options={STOPLOSS_REBALANCE_TIMINGS} value={form.stoploss_rebalance_timing} onChange={(value) => setField("stoploss_rebalance_timing", value)} disabled={!form.stoploss_status} />
                  </FormField>
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5 sm:col-span-2">
                    <div>
                      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-heading">Reuse Cash<InfoTip label="Reuse Cash" /></p>
                      <p className="text-xs text-muted">Re-invest cash left over after exits</p>
                    </div>
                    <ToggleSwitch checked={form.reuse_leftover_cash} onChange={(v) => setField("reuse_leftover_cash", v)} label="Reuse cash" />
                  </div>
                </FormSection>
                ) : null}

                <FormSection
                  icon={Activity}
                  title="Regime Filter"
                  hint="Step aside when the market turns"
                  toggle={{ checked: form.regime_filter_status, onChange: (v) => setField("regime_filter_status", v), label: "Regime filter" }}
                >
                  <FormField label="Indicator" required>
                    <Select
                      {...SBT_SELECT_PROPS}
                      options={REGIME_INDICATORS}
                      value={form.regime_indicator}
                      onChange={(value) => { setField("regime_indicator", value); setField("regime_params", regimeDefaults(value, form.regime_timeframe)); }}
                      disabled={!form.regime_filter_status}
                    />
                  </FormField>
                  <FormField label="Timeframe" required>
                    <Select
                      {...SBT_SELECT_PROPS}
                      options={REGIME_TIMEFRAMES}
                      value={form.regime_timeframe}
                      onChange={(value) => { setField("regime_timeframe", value); setField("regime_params", regimeDefaults(form.regime_indicator, value)); }}
                      disabled={!form.regime_filter_status}
                    />
                  </FormField>
                  {regimeIndicator(form.regime_indicator).fields.map((field) => (
                    <FormField key={field.key} label={field.label} required>
                      <input
                        className={SBT_INPUT}
                        inputMode="decimal"
                        placeholder={field.value}
                        value={form.regime_params[field.key] ?? ""}
                        onChange={(event) => setField("regime_params", { ...form.regime_params, [field.key]: event.target.value })}
                        disabled={!form.regime_filter_status}
                      />
                    </FormField>
                  ))}
                  <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
                    <FormField label="Filter Action" required>
                      <Select {...SBT_SELECT_PROPS} options={REGIME_FILTER_ACTIONS} value={form.regime_filter_action} onChange={(value) => setField("regime_filter_action", value)} disabled={!form.regime_filter_status} />
                    </FormField>
                    <FormField label="Regime Index" required>
                      <Select {...SBT_SELECT_PROPS} options={indexes} value={form.regime_filter_indexes} onChange={(value) => setField("regime_filter_indexes", value)} disabled={!form.regime_filter_status} />
                    </FormField>
                  </div>
                </FormSection>

                <FormSection
                  icon={Coins}
                  title="Uncorrelated Asset"
                  hint="Park part of the capital outside equities"
                  // the asset is what the market filter moves money into, so it needs the regime filter on
                  toggle={{ checked: hedgeOn, onChange: (v) => setField("uncorrelated_asset_status", v), label: "Uncorrelated asset", disabled: !form.regime_filter_status }}
                >
                  <FormField label="Asset Type" required>
                    <Select {...SBT_SELECT_PROPS} options={UNCORRELATED_ASSETS} value={form.uncorrelated_asset_type} onChange={(value) => setField("uncorrelated_asset_type", value)} disabled={!hedgeOn} />
                  </FormField>
                  <FormField label="Allocation" required suffix="%">
                    <input className={`${SBT_INPUT} pr-8`} inputMode="decimal" value={form.uncorrelated_asset_allocation} onChange={(event) => setField("uncorrelated_asset_allocation", event.target.value)} disabled={!hedgeOn} />
                  </FormField>
                  <div className={`flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5 sm:col-span-2 ${hedgeOn ? "" : "pointer-events-none opacity-50"}`}>
                    <div>
                      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-heading">Buy on the first day if the market starts weak<InfoTip label="Buy on the first day if the market starts weak" /></p>
                      <p className="text-xs text-muted">
                        Only when the backtest begins in a weak market and nothing is held yet. On: buy on day 1.
                        Off: wait for the first rebalance date and buy then, if the market is still weak.
                        Once stocks are held, rebalancing works as usual.
                      </p>
                    </div>
                    <ToggleSwitch checked={form.gold_at_start} onChange={(v) => setField("gold_at_start", v)} label="Buy on the first day if the market starts weak" />
                  </div>
                </FormSection>

                {SHOW_CHARGES ? (
                <FormSection
                  icon={Coins}
                  title="Brokerage & Taxes"
                  hint="Take trading costs out of every buy and sell"
                  toggle={{ checked: form.charges_status, onChange: (v) => setField("charges_status", v), label: "Brokerage and taxes" }}
                >
                  <FormField label="Brokerage per order" prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.brokerage_per_order} onChange={(event) => setField("brokerage_per_order", event.target.value)} disabled={!form.charges_status} />
                  </FormField>
                  <FormField label="Slippage" suffix="%">
                    <input className={`${SBT_INPUT} pr-8`} inputMode="decimal" value={form.slippage_percent} onChange={(event) => setField("slippage_percent", event.target.value)} disabled={!form.charges_status} />
                  </FormField>
                  <p className="text-xs text-muted sm:col-span-2">Charged like Zerodha Kite delivery (brokerage there is ₹0). STT, stamp duty, exchange and SEBI fees, GST and DP charges are added automatically. Capital gains tax is not included.</p>
                </FormSection>
                ) : null}

                <FormSection icon={Sigma} title="Scoring Formula" hint="How each stock is ranked on every rebalance" className="lg:col-span-2">
                  <div className="sm:col-span-2">
                    <FormulaInput value={form.formula} onChange={(value) => setField("formula", value)} />
                  </div>
                </FormSection>
              </div>

{createPortal(
              <footer data-fixed-bottom-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-10px_30px_-18px_rgba(1,19,22,0.35)] backdrop-blur">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
                {formulaIssue ? (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                    <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> Fix the scoring formula to run: {formulaIssue}
                  </p>
                ) : (
                  <p className="text-xs text-muted">Fields marked <span className="font-semibold text-red-500">*</span> are required.</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {resultTab === "score" ? (
                    <button
                      type="button"
                      onClick={openInvestModal}
                      disabled={investLoading || scoreLoading || !investmentResult.length}
                      title={investmentResult.length ? undefined : "Get a score first"}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-6 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Rocket className="size-4" aria-hidden="true" />
                      {investLoading ? "Investing..." : "Invest Now"}
                    </button>
                  ) : (
                    <>
                      {scannerAccess ? (
                        <span
                          className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold ${
                            scannerAccess.unlimited
                              ? "border-border text-muted"
                              : outOfCredits
                                ? "border-red-500/40 bg-red-500/[0.06] text-red-600 dark:text-red-400"
                                : "border-primary/30 bg-primary/[0.06] text-primary"
                          }`}
                          title={scannerAccess.unlimited ? "Admin: backtests are not limited" : (scannerAccess.credit_mode === "one_time" ? "1 credit per backtest · one-time credits, no daily reset" : `1 credit per backtest · resets at ${formatResetTime(scannerAccess.resets_at ?? undefined)}`)}
                        >
                          <Coins className="size-4" aria-hidden="true" />
                          {scannerAccess.unlimited
                            ? "Unlimited backtests"
                            : outOfCredits
                              ? (scannerAccess.credit_mode === "one_time" ? "No credits left · contact your admin" : `No credits left today · resets ${formatResetTime(scannerAccess.resets_at ?? undefined)}`)
                              : `${creditsLeft}/${scannerAccess.daily_limit} backtests left${scannerAccess.credit_mode === "one_time" ? "" : " today"}`}
                        </span>
                      ) : null}
                      <button type="button" onClick={resetForm} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary">
                        <RotateCcw className="size-4" aria-hidden="true" /> Reset
                      </button>
                      <button type="button" onClick={getScore} disabled={scoreLoading || Boolean(formulaIssue || priceIssue)} title={formulaIssue || priceIssue || undefined} className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary transition hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-60">
                        {scoreLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Calculator className="size-4" aria-hidden="true" />}
                        {scoreLoading ? "Scoring…" : "Score"}
                      </button>
                      <button type="button" onClick={runBacktest} disabled={backtestLoading || Boolean(formulaIssue || priceIssue) || outOfCredits} title={formulaIssue || priceIssue || (outOfCredits ? (scannerAccess?.credit_mode === "one_time" ? "Your backtest credits are used up." : "Today's backtest credits are used up — they reset at 12:00 AM IST.") : undefined)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">
                        {backtestLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                        {backtestLoading ? "Running…" : "Run Backtest"}
                      </button>
                    </>
                  )}
                </div>
                </div>
              </footer>,
              document.body,
            )}
            </section>
          </div>

          <div className="scanner-col-12">
            <div role="tablist" aria-label="Results" className="flex flex-wrap items-center gap-1 border-b border-border">
              <button type="button" role="tab" aria-selected={resultTab === "backtest"} className={resultTabClass(resultTab === "backtest")} onClick={() => setResultTab("backtest")}>
                <BarChart3 className="size-4" aria-hidden="true" /> Backtest Result
              </button>
              <button type="button" role="tab" aria-selected={resultTab === "score"} className={resultTabClass(resultTab === "score")} onClick={openScoreTab}>
                <Calculator className="size-4" aria-hidden="true" /> Score
              </button>
            </div>
          </div>

          {resultTab === "backtest" && !backtestResult ? (
            <div className="scanner-col-12">
              <ResultPlaceholder
                busy={backtestLoading}
                title={backtestLoading ? "Running backtest…" : "No backtest result yet"}
                hint={backtestLoading ? "This can take a little while." : "Set up your strategy above and click Run Backtest."}
              />
            </div>
          ) : null}

          {resultTab === "backtest" && backtestResult ? (
            <>
              <div className="scanner-col-12">
                {Number((backtestResult.metrics as Record<string, unknown> | undefined)?.total_charges) > 0 ? (
                  <div className="rounded-lg border border-border bg-card px-4 py-2.5 text-sm text-body">
                    <p>
                      Brokerage, taxes and slippage paid:{" "}
                      <b className="tabular-nums text-heading">{rupees((backtestResult.metrics as Record<string, unknown>).total_charges)}</b>
                      {" "}— already taken out of the results below.
                    </p>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                      {CHARGE_PARTS.map(([key, name]) => {
                        const amount = ((backtestResult.metrics as Record<string, unknown>).charges_breakdown as Record<string, number> | undefined)?.[key];
                        return amount ? <span key={key}>{name} <b className="tabular-nums text-body">{rupees(amount)}</b></span> : null;
                      })}
                    </p>
                  </div>
                ) : null}
                <BacktestResultsOverview
                  metrics={(backtestResult.metrics ?? {}) as Record<string, unknown>}
                  strategyName={form.strategy_name}
                  startDate={form.start_date}
                  endDate={form.end_date}
                  universes={form.indexes.map((v) => universes.find((u) => u.value === v)?.label ?? v)}
                  maxDrawdownPct={Math.abs(Number(maxLocalDrawdown?.drawdown_pct ?? 0))}
                  maxDrawdownDate={String(maxLocalDrawdown?.date ?? "")}
                  onDownload={downloadReport}
                />
              </div>

              <div className="scanner-col-12">
                <MonthlyBreakup realized={monthlyRoi} mtm={monthlyMtmRoi} />
              </div>

              <NavDrawdownCharts
                key={resultId(backtestResult)}
                chartKey={String(resultId(backtestResult))}
                dailyEquity={dailyEquity}
                startingCapital={Number(form.starting_capital || 0)}
                benchmarkLabel={benchmarkLabel}
                benchmark={{ value: benchmarkValue, options: indexes, onChange: changeBenchmark, loading: benchmarkLoading }}
                className="scanner-col-12"
              />

              <div className="scanner-col-12">
                <DailyReportTable rows={dailyPerformanceRows} benchmark={benchmarkLabel} />
              </div>

            </>
          ) : null}

          {resultTab === "score" ? (
            scoreResult.length && !scoreLoading ? (
              eodSections
            ) : (
              <div className="scanner-col-12">
                <ResultPlaceholder
                  busy={scoreLoading}
                  title={scoreLoading ? "Scoring stocks…" : "No score yet"}
                  hint={scoreLoading ? "Ranking stocks with your current configuration." : formulaIssue || priceIssue || "Click Score to rank stocks with your current configuration."}
                />
              </div>
            )
          ) : null}
        </div>
      </div>

      <Modal isOpen={investModalOpen} onClose={closeInvestModal} className="m-4 w-full max-w-[560px] overflow-hidden p-0">
        <div className="border-b border-border bg-surface px-5 py-4">
          <h4 className="m-0 text-base font-bold text-heading">Invest Strategy</h4>
          <p className="m-0 mt-1 text-xs text-body">
            Portfolio will be created at prices for <strong className="text-heading">{todayYmd()}</strong>
          </p>
        </div>
        <div className="bg-card px-5 py-5">
          <div className="mb-4">
            <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-heading">Portfolio<span className="text-red-500">*</span><InfoTip label="Portfolio" /></span>
            <PortfolioTreePicker
              portfolios={investPortfolioOptions.filter((o) => o.value !== NEW_PORTFOLIO)}
              selected={investPortfolioSelection}
              newParentId={investParentId}
              newName={investPortfolioName}
              onSelect={setInvestPortfolioSelection}
              onCreateUnder={(parentId) => {
                if (investPortfolioSelection !== NEW_PORTFOLIO) setInvestPortfolioName("");
                setInvestParentId(parentId);
                setInvestPortfolioSelection(NEW_PORTFOLIO);
              }}
              onNameChange={setInvestPortfolioName}
              disabled={investLoading}
            />
            {investPortfolioLoading ? <p className="mt-1.5 text-xs text-body">Loading portfolios...</p> : null}
          </div>

          <div className="mb-4">
            <label className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-heading">Strategy Name<span className="text-red-500">*</span><InfoTip label="Strategy Name" /></label>
            <input
              type="text"
              className={SBT_INPUT}
              placeholder="Enter strategy name"
              value={investStrategyName}
              onChange={(event) => setInvestStrategyName(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") investNow(); }}
              disabled={investLoading}
              autoFocus={investPortfolioSelection !== "__new__"}
            />
          </div>

          <div className="mb-1">
            <label className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-heading">Broker<span className="text-red-500">*</span><InfoTip label="Broker" /></label>
            <Select
              {...SBT_SELECT_PROPS}
              options={investBrokerOptions}
              value={investSelectedBroker}
              onChange={(value) => setInvestSelectedBroker(value)}
              disabled={investBrokerLoading}
              placeholder="Select broker"
            />
            {investBrokerLoading ? <p className="mt-1.5 text-xs text-body">Loading broker list...</p> : null}
          </div>

          <div className="mt-5 flex justify-end gap-3">
            <button
              type="button"
              className="inline-flex h-10 min-w-[82px] items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary"
              onClick={closeInvestModal}
              disabled={investLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
              onClick={investNow}
              disabled={
                investLoading ||
                !(investPortfolioSelection === "__new__" ? investPortfolioName.trim() : String(investPortfolioOptions.find((option) => option.value === investPortfolioSelection)?.label || "").trim()) ||
                !investStrategyName.trim() ||
                !investSelectedBroker
              }
            >
              {investLoading ? "Investing..." : "Invest Now"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
