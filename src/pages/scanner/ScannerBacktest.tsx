import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { useParams } from "react-router";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { Modal } from "../../components/ui/modal";
import DateInput from "../../components/ui/DateInput";
import Select from "../../components/form/Select";
import FormulaInput from "../../components/scanner/FormulaInput";
import BacktestResultsOverview, { ScannerSectionHead } from "../../components/scanner/BacktestResultsOverview";
import DailyReportTable from "../../components/scanner/DailyReportTable";
import { EodCapitalSummary, EodInvestmentTable, EodScoreTable } from "../../components/scanner/EodResults";
import { buildBacktestWorkbook, type DailyPoint } from "../../components/scanner/backtestReport";
import { CHART_BENCHMARK, CHART_GREEN, CHART_RED, SCANNER_CARD_CLS, scannerChartLook } from "../../components/scanner/styles";
import { useTheme } from "../../context/ThemeContext";
import { validateFormula } from "../../components/scanner/formula";
import { createPortal } from "react-dom";
import {
  Activity, Calculator, Coins, Layers, ListOrdered, Loader2, Play, RefreshCw, Rocket, RotateCcw,
  ShieldAlert, Sigma, SlidersHorizontal, Target, AlertCircle, LineChart, TrendingDown, TrendingUp, CalendarDays, type LucideIcon,
} from "lucide-react";

const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || (import.meta.env.VITE_SIGMA_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:8010/algo").replace(/\/+$/, "");
const INVEST_BROKER_USER_ID = "69dcf52711877c164638d2a7";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
};
type MetaResponse<T> = { items?: T[]; status?: string };
type PortfolioSettingsResponse = Partial<Record<keyof FormState, unknown>> & {
  alternative_rebalance_days?: unknown;
};

type FormState = {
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
};

type Metrics = Record<string, string | number>;
type MonthlyRoiItem = { month: string; Monthly_ROI_Pct: number; Start_Value?: number; End_Value?: number; Capital_Base?: number; CumBeforeMonth?: number; MonthPnL?: number };

type DrawdownItem = { date: string; drawdown_pct: number; peak_value?: number; bottom_value?: number; drawdown_rupee?: number };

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
  regime_filter_status: true,
  regime_filter: "supertrend_1_2_5",
  regime_filter_action: "go_cash",
  regime_filter_indexes: "nifty_500",
  benchmark_index: "nifty_500",
  uncorrelated_asset_status: true,
  uncorrelated_asset_type: "gold_bees",
  uncorrelated_asset_allocation: "100",
  score_model: "current",
  stoploss_status: false,
  stoploss_percent: "0",
  stoploss_rebalance_timing: "same_day",
  reuse_leftover_cash: false,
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
const REGIME_FILTERS = [{ value: "supertrend_1_2_5", label: "SUPERTREND 1,2.5" }];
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

function formatInt(value: unknown) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return safe.toLocaleString("en-IN");
}

function formatPercent(value: unknown) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0.00";
  return numeric.toFixed(2);
}

// Fallback list of backtest universes (the backend's GET /universes is the source of truth): NSE
// broad-market indices with constituent history in scanner_universe_stock_list.
const BACKTEST_INDEX_VALUES = new Set([
  "nifty_50", "nifty_next_50", "nifty_100", "nifty_200", "nifty_500",
  "nifty_midcap_50", "nifty_midcap_100", "nifty_midcap_150",
  "nifty_smallcap_50", "nifty_smallcap_100", "nifty_smallcap_250",
  "nifty_large_midcap_250", "nifty_total_market",
]);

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
    regime_filter_action: String(payload.regime_filter_action ?? DEFAULT_FORM.regime_filter_action),
    regime_filter_indexes: String(payload.regime_filter_indexes ?? DEFAULT_FORM.regime_filter_indexes),
    // strategies saved before the benchmark option compared against their regime index
    benchmark_index: String(payload.benchmark_index ?? payload.regime_filter_indexes ?? DEFAULT_FORM.benchmark_index),
    uncorrelated_asset_status: typeof payload.uncorrelated_asset_status === "boolean" ? payload.uncorrelated_asset_status : DEFAULT_FORM.uncorrelated_asset_status,
    uncorrelated_asset_type: String(payload.uncorrelated_asset_type ?? DEFAULT_FORM.uncorrelated_asset_type),
    uncorrelated_asset_allocation: String(payload.uncorrelated_asset_allocation ?? DEFAULT_FORM.uncorrelated_asset_allocation),
    score_model: String(payload.score_model ?? DEFAULT_FORM.score_model),
    stoploss_status: typeof payload.stoploss_status === "boolean" ? payload.stoploss_status : DEFAULT_FORM.stoploss_status,
    stoploss_percent: String(payload.stoploss_percent ?? DEFAULT_FORM.stoploss_percent),
    stoploss_rebalance_timing: String(payload.stoploss_rebalance_timing ?? DEFAULT_FORM.stoploss_rebalance_timing),
    reuse_leftover_cash: typeof payload.reuse_leftover_cash === "boolean" ? payload.reuse_leftover_cash : DEFAULT_FORM.reuse_leftover_cash,
  };
}

function buildScorePayload(form: FormState) {
  return {
    index_name: form.indexes,
    sectors: form.sectors,
    min_price: null,
    max_price: null,
    top_n: Number(form.entry_rank || 0),
    total_capital: Number(form.starting_capital || 0),
    score_date: todayYmd(),
    formula: form.formula || DEFAULT_FORMULA,
    score_model: form.score_model || "current",
    reuse_leftover_cash: form.reuse_leftover_cash,
  };
}

function buildBacktestPayload(form: FormState) {
  return {
    stock_price_min: Number(form.stock_price_min || 0),
    stock_price_max: Number(form.stock_price_max || 0),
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
    regime_filter: form.regime_filter,
    regime_filter_action: form.regime_filter_action,
    regime_filter_indexes: form.regime_filter_indexes,
    benchmark_index: form.benchmark_index,
    uncorrelated_asset_status: form.uncorrelated_asset_status,
    uncorrelated_asset_type: form.uncorrelated_asset_type,
    uncorrelated_asset_allocation: Number(form.uncorrelated_asset_allocation || 0),
    min_price: Number(form.stock_price_min || 0) === 0 ? null : Number(form.stock_price_min || 0),
    max_price: Number(form.stock_price_max || 0) === 0 ? null : Number(form.stock_price_max || 0),
    score_model: form.score_model || "current",
    stoploss_status: form.stoploss_status,
    stoploss_percent: Number(form.stoploss_percent || 0),
    stoploss_rebalance_timing: form.stoploss_rebalance_timing,
    reuse_leftover_cash: form.reuse_leftover_cash,
  };
}

function generatePortfolio(stocks: any[], totalCapital: number, topN: number, reuseLeftoverCash: boolean = false) {
  const equalInvestment = totalCapital / topN;
  let usedCapital = 0;

  // Pass 1: every rank gets the same fixed totalCapital/topN slot — same as
  // reuseLeftoverCash off. A rank too expensive for its own slot (qty=0) is
  // tracked by index in skippedIdx, not bought yet.
  const skippedIdx: number[] = [];
  let leftover = 0;
  const portfolio: InvestmentStock[] = [...stocks]
    .sort((a, b) => (Number(a.rank ?? a.Rank) || 0) - (Number(b.rank ?? b.Rank) || 0))
    .slice(0, topN)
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

  // Pass 2 (reuseLeftoverCash only): spend the pooled leftover buying the
  // ranks Pass 1 skipped, in rank order. Every already-bought rank's
  // qty/amount is left untouched.
  if (reuseLeftoverCash) {
    for (const idx of skippedIdx) {
      if (leftover <= 0) break;
      const row = portfolio[idx];
      const lastPrice = Number(row.last_price || 0);
      if (lastPrice <= 0) continue;
      const qty = Math.floor(leftover / lastPrice);
      if (qty > 0) {
        const used = qty * lastPrice;
        usedCapital += used;
        leftover -= used;
        row.qty = qty;
        row.amount = parseFloat(used.toFixed(2));
      }
    }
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

type MonthDetail = { cc: number; op: number; pnl: number };

function buildFinalJsonLookup(monthlyFinalJson: BacktestResult["monthly_final_json"]) {
  const lookup: Record<string, Record<string, unknown>> = {};
  (monthlyFinalJson || []).forEach((row) => {
    const endDate = String(row.end_date || "");
    const date = endDate ? new Date(`${endDate}T00:00:00`) : null;
    if (!date || Number.isNaN(date.getTime())) return;
    const yyyy = String(date.getFullYear());
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    lookup[`${yyyy}-${mm}`] = row;
  });
  return lookup;
}

/** Realized P&L by month (backend monthly_roi): profit booked when positions are sold, against
 * starting capital + profit booked before the month. Year total = sum of the months. */
function prepareRealizedMonthlyRoi(
  monthlyStats: BacktestResult["monthly_roi"],
  monthlyFinalJson: BacktestResult["monthly_final_json"],
  startingCapital: number,
) {
  const dataMap: Record<string, Record<number, number>> = {};
  const detailMap: Record<string, Record<number, MonthDetail>> = {};
  const yearTotals: Record<string, number> = {};
  const years: string[] = [];
  const finalLookup = buildFinalJsonLookup(monthlyFinalJson);

  (monthlyStats || []).forEach((item) => {
    const parts = String(item.month || "").split("-");
    if (parts.length !== 2) return;
    const year = parts[0];
    const month = Number(parts[1]);
    if (!dataMap[year]) {
      dataMap[year] = {};
      detailMap[year] = {};
      years.push(year);
    }
    dataMap[year][month] = Number(item.Monthly_ROI_Pct || 0);

    if (item.Start_Value != null || item.End_Value != null) {
      const startVal = Number(item.Start_Value ?? 0);
      const endVal = Number(item.End_Value ?? 0);
      detailMap[year][month] = {
        cc: startVal,
        op: startVal - startingCapital,
        pnl: endVal - startVal,
      };
    } else if (item.Capital_Base != null) {
      // Realized P&L based — consistent with Monthly_ROI_Pct = MonthPnL / Capital_Base
      detailMap[year][month] = {
        cc: Number(item.Capital_Base ?? 0),
        op: Number(item.CumBeforeMonth ?? 0),
        pnl: Number(item.MonthPnL ?? 0),
      };
    } else {
      const mm = String(month).padStart(2, "0");
      const finalRow = finalLookup[`${year}-${mm}`];
      if (finalRow) {
        const startVal = Number(finalRow.portfolio_start_value ?? 0);
        const pnl = Number(finalRow.pnl_rupee ?? 0);
        detailMap[year][month] = {
          cc: startVal,
          op: startVal - startingCapital,
          pnl,
        };
      }
    }
  });

  years.sort((left, right) => Number(left) - Number(right));
  years.forEach((y) => {
    yearTotals[y] = Object.values(dataMap[y] || {}).reduce((sum, v) => sum + Number(v || 0), 0);
  });
  return { dataMap, detailMap, yearTotals, years };
}

/** Monthly returns on the portfolio's value (mark-to-market), the same basis as Total Return, the NAV
 * chart and the report's Monthly tab: each month closes on its last trading day and is measured from
 * the previous month's close (the first month from the first day's value). Open positions count at
 * their market value, so a month's figure does not jump when long-held stocks are finally sold. */
function prepareMtmMonthlyRoi(dailyEquity: BacktestResult["daily_equity_json"]) {
  const dataMap: Record<string, Record<number, number>> = {};
  const detailMap: Record<string, Record<number, MonthDetail>> = {};
  const yearTotals: Record<string, number> = {};
  const years: string[] = [];

  const rows = [...(dailyEquity || [])]
    .filter((r) => /^\d{4}-\d{2}/.test(String(r.date || "")) && Number(r.portfolio) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!rows.length) return { dataMap, detailMap, yearTotals, years };

  const monthClose = new Map<string, number>();
  rows.forEach((r) => monthClose.set(String(r.date).slice(0, 7), Number(r.portfolio)));

  const base = Number(rows[0].portfolio);
  let prev = base;
  const yearOpen: Record<string, number> = {};
  const yearClose: Record<string, number> = {};
  monthClose.forEach((close, key) => {
    const [year, mm] = key.split("-");
    const month = Number(mm);
    if (!dataMap[year]) {
      dataMap[year] = {};
      detailMap[year] = {};
      years.push(year);
      yearOpen[year] = prev;
    }
    const pnl = close - prev;
    // a month with no change at all (capital not yet invested) shows "-"
    if (Math.abs(pnl) >= 0.005) {
      dataMap[year][month] = prev > 0 ? (pnl / prev) * 100 : 0;
      detailMap[year][month] = { cc: prev, op: prev - base, pnl };
    }
    yearClose[year] = close;
    prev = close;
  });
  years.forEach((y) => {
    yearTotals[y] = yearOpen[y] > 0 ? (yearClose[y] / yearOpen[y] - 1) * 100 : 0;
  });
  // drop a year with no movement at all (e.g. a December start before money is invested)
  const activeYears = years.filter((y) => Object.keys(dataMap[y] || {}).length);
  return { dataMap, detailMap, yearTotals, years: activeYears };
}

function hasMonthlyRoiEntry(
  dataMap: Record<string, Record<number, number>>,
  year: string,
  monthIndex: number,
) {
  return Object.prototype.hasOwnProperty.call(dataMap[year] || {}, monthIndex + 1);
}

function createEquityChart(equityCurve: BacktestResult["equity_curve_json"], startingCapital: number, benchmarkLabel = "Nifty 500") {
  const data = equityCurve || [];
  const baseNav = 1000;
  const portfolioRaw = data.map((item) => Number(item.portfolio || 0));
  const portfolioStart = portfolioRaw.find((v) => v > 0) ?? Math.max(startingCapital, 1);
  const indexRaw = data.map((item) => Number(item.index || 0));
  const indexStart = indexRaw.find((v) => v > 0) ?? 1;
  const startDate = data[0]?.date ? new Date(`${data[0].date}T00:00:00`) : null;
  const portfolioCapital = portfolioRaw.map((value) => parseFloat(value.toFixed(2)));
  const portfolioNav = portfolioRaw.map((value) => parseFloat(((value / portfolioStart) * baseNav).toFixed(2)));
  const benchmarkNav = indexRaw.map((value) => parseFloat(((value / indexStart) * baseNav).toFixed(2)));

  // running peak of the portfolio NAV (value, index) for the tooltip's drawdown line
  const portfolioPeaks: Array<[number, number]> = [];
  portfolioNav.reduce<[number, number]>((peak, v, i) => {
    const next: [number, number] = v >= peak[0] ? [v, i] : peak;
    portfolioPeaks.push(next);
    return next;
  }, [Number.NEGATIVE_INFINITY, 0]);
  const portfolioSeries = data.map((item, i) => ({ x: item.date, y: portfolioNav[i] }));
  const niftySeries = data.map((item, i) => ({ x: item.date, y: benchmarkNav[i] }));
  const allNavs = [...portfolioNav, ...benchmarkNav].filter((value) => Number.isFinite(value) && value > 0);
  const navMin = allNavs.length ? Math.min(...allNavs) : baseNav;
  const navMax = allNavs.length ? Math.max(...allNavs) : baseNav;

  const options: ApexOptions = {
    chart: {
      height: 350,
      type: "area",
      background: "transparent",
      toolbar: { show: true, tools: { download: true, zoom: true, pan: true, reset: true } },
      zoom: { enabled: true },
      animations: { enabled: false },
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: [2, 2] },
    colors: ["#05a4bf", "#8b5cf6"],
    series: [
      { name: "Strategy", data: portfolioSeries },
      { name: benchmarkLabel, data: niftySeries },
    ],
    xaxis: {
      type: "datetime",
      labels: {
        datetimeUTC: false,
        style: { colors: "#555", fontSize: "11px" },
      },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        formatter: (value) => {
          if (value >= 1000) return `${(value / 1000).toFixed(value >= 2000 ? 0 : 1)}k`;
          return Number(value).toFixed(0);
        },
        style: { colors: "#555", fontSize: "11px" },
      },
      min: Math.floor(navMin * 0.97),
      max: Math.ceil(navMax * 1.05),
    },
    annotations: {
      yaxis: [{
        y: baseNav,
        borderColor: "#888",
        borderWidth: 1.5,
        strokeDashArray: 5,
        label: {
          text: `Base NAV ${baseNav}`,
          borderColor: "#888",
          position: "left",
          offsetX: 12,
          style: { color: "#555", fontSize: "11px", background: "#f5f5f5" },
        },
      }],
    },
    tooltip: {
      shared: true,
      intersect: false,
      x: { format: "dd MMM yyyy" },
      custom: ({ dataPointIndex }) => {
        const i = dataPointIndex;
        const pNav = portfolioNav[i] ?? baseNav;
        const bNav = benchmarkNav[i] ?? baseNav;
        const pCap = portfolioCapital[i] ?? startingCapital;
        const pRet = (pNav / baseNav - 1) * 100;
        const bRet = (bNav / baseNav - 1) * 100;
        const edge = pRet - bRet;
        const [peakNav, peakIdx] = portfolioPeaks[i] ?? [pNav, i];
        const dd = peakNav > 0 ? (pNav / peakNav - 1) * 100 : 0;
        const at = data[i]?.date ? new Date(`${data[i].date}T00:00:00`) : null;
        const days = at && startDate ? Math.round((at.getTime() - startDate.getTime()) / 86400000) : 0;
        const UP = "#16a34a";
        const DOWN = "#e11d48";
        const col = (v: number) => (v >= 0 ? UP : DOWN);
        const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
        const rupee = (v: number, signed = false) =>
          `${signed ? sign(v) : v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
        const pctTxt = (v: number) => `${sign(v)}${Math.abs(v).toFixed(2)}%`;
        const shortDate = (d: Date | null) =>
          d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "--";
        const peakDate = data[peakIdx]?.date ? new Date(`${data[peakIdx].date}T00:00:00`) : null;
        // one label / value per line: easy to scan, nothing can run past the card edge
        const line = (name: string, value: string, color = "var(--nx-heading)", strong = false) => `
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;white-space:nowrap;padding:2px 0 2px 15px;">
            <span style="font-size:12px;color:var(--nx-body);">${name}</span>
            <span style="font-size:${strong ? "13.5px" : "12.5px"};font-weight:${strong ? 800 : 600};color:${color};font-variant-numeric:tabular-nums;">${value}</span>
          </div>`;
        const group = (name: string, swatch: string) => `
          <div style="display:flex;align-items:center;gap:7px;margin:8px 0 2px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--nx-muted);">
            <span style="width:8px;height:8px;border-radius:999px;background:${swatch};flex:none;"></span>${name}
          </div>`;
        const foot = (name: string, value: string) => `
          <div style="display:flex;justify-content:space-between;gap:12px;white-space:nowrap;padding:1px 0;font-size:11px;color:var(--nx-muted);">
            <span>${name}</span><span style="font-weight:600;color:var(--nx-body);font-variant-numeric:tabular-nums;">${value}</span>
          </div>`;
        const pPnl = pCap - startingCapital;
        // the benchmark's actual index close (points), not the NAV / capital it is rebased to
        const bLevel = indexRaw[i] ?? 0;
        const points = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `
          <div class="sbt-eq-tip" style="box-sizing:border-box;width:268px;padding:11px 13px;background:var(--nx-card);border:1px solid var(--nx-border);border-radius:14px;box-shadow:0 18px 40px -16px rgba(1,19,22,.45);font-family:Inter,sans-serif;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <div style="min-width:0;">
                <div style="font-size:13.5px;font-weight:700;color:var(--nx-heading);white-space:nowrap;">${shortDate(at)}</div>
                <div style="font-size:11px;color:var(--nx-muted);white-space:nowrap;">Day ${days} since ${shortDate(startDate)}</div>
              </div>
              <span style="flex:none;white-space:nowrap;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;color:${col(edge)};border:1px solid ${col(edge)}55;">
                ${edge >= 0 ? "Beating" : "Trailing"} index
              </span>
            </div>
            <div style="height:1px;background:var(--nx-border);margin:9px 0 2px;"></div>
            ${group("Strategy", CHART_GREEN)}
            ${line("Return", pctTxt(pRet), col(pRet), true)}
            ${line("Value", rupee(pCap))}
            ${line("P&amp;L", rupee(pPnl, true), col(pPnl))}
            ${group(benchmarkLabel, CHART_BENCHMARK)}
            ${line("Return", pctTxt(bRet), col(bRet), true)}
            ${bLevel > 0 ? line("Index level", points(bLevel)) : ""}
            ${bLevel > 0 ? line("Change", `${sign(bLevel - indexStart)}${points(Math.abs(bLevel - indexStart))} pts`, col(bLevel - indexStart)) : ""}
            <div style="height:1px;background:var(--nx-border);margin:8px 0 4px;"></div>
            ${line("Outperformance", `${sign(edge)}${Math.abs(edge).toFixed(2)} pts`, col(edge), true)}
            ${line("Drawdown from peak", dd < -0.005 ? pctTxt(dd) : "At peak", dd < -0.005 ? DOWN : "var(--nx-heading)")}
            ${dd < -0.005 ? line("Peak on", shortDate(peakDate)) : ""}
            <div style="height:1px;background:var(--nx-border);margin:6px 0 3px;"></div>
            ${foot("Start capital", rupee(startingCapital))}
            ${foot(`${benchmarkLabel} at start`, points(indexStart))}
          </div>
        `;
      },
    },
    legend: {
      position: "top",
      horizontalAlign: "right",
      fontSize: "13px",
      labels: { colors: "#333" },
      markers: { size: 8 } as any,
    },
    fill: {
      type: "gradient",
      gradient: {
        type: "vertical",
        shadeIntensity: 0,
        colorStops: [
          [
            { offset: 0, color: "#2ecc71", opacity: 0.4 },
            { offset: 100, color: "#2ecc71", opacity: 0.02 },
          ],
          [
            { offset: 0, color: "#f39c12", opacity: 0.25 },
            { offset: 100, color: "#f39c12", opacity: 0.02 },
          ],
        ] as any,
      },
    },
    grid: {
      borderColor: "#e9ecef",
      strokeDashArray: 4,
    },
    title: {
      text: "Portfolio performance",
      align: "left",
      style: { color: "#2a2a2a", fontWeight: "bold", fontSize: "16px" },
    },
  };
  return { options, series: options.series || [] };
}

function buildDailyPerformanceRows(equityCurve: BacktestResult["equity_curve_json"], startingCapital: number) {
  const data = equityCurve || [];
  const indexRaw = data.map((item) => Number(item.index || 0));
  const indexStart = indexRaw.find((v) => v > 0) ?? 1;
  const normalizedIndex = indexRaw.map((v) => parseFloat(((v / indexStart) * startingCapital).toFixed(2)));

  return data.map((item, index) => {
    const portfolioValue = Number(item.portfolio || 0);
    const previousPortfolio = index > 0 ? Number(data[index - 1]?.portfolio || 0) : portfolioValue;
    const dailyPnl = portfolioValue - previousPortfolio;
    const dailyRoi = previousPortfolio > 0 ? (dailyPnl / previousPortfolio) * 100 : 0;

    const indexValue = normalizedIndex[index] || 0;
    const previousIndexValue = index > 0 ? normalizedIndex[index - 1] || 0 : indexValue;
    const indexDailyPnl = indexValue - previousIndexValue;
    const indexLevel = indexRaw[index] || 0;
    const previousLevel = index > 0 ? indexRaw[index - 1] || 0 : indexLevel;
    const indexChange = previousLevel > 0 ? indexLevel - previousLevel : 0;
    const indexChangePct = previousLevel > 0 ? (indexChange / previousLevel) * 100 : 0;

    return {
      date: String(item.date || "--"),
      portfolio_value: parseFloat(portfolioValue.toFixed(2)),
      daily_pnl: parseFloat(dailyPnl.toFixed(2)),
      daily_roi: parseFloat(dailyRoi.toFixed(4)),
      index_value: parseFloat(indexValue.toFixed(2)),
      index_daily_pnl: parseFloat(indexDailyPnl.toFixed(2)),
      // actual index close (points) and its day-on-day move, for the on-screen daily report
      index_level: parseFloat(indexLevel.toFixed(2)),
      index_change: parseFloat(indexChange.toFixed(2)),
      index_change_pct: parseFloat(indexChangePct.toFixed(4)),
    };
  });
}

/** Monday of the date's week, YYYY-MM-DD in local time */
function weekStartKey(dateText: string) {
  const d = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateText;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type ChartPeriod = "daily" | "weekly" | "monthly";
const CHART_PERIOD_OPTIONS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
const CHART_PERIOD_CAPTION: Record<ChartPeriod, string> = { daily: "daily values", weekly: "weekly closes", monthly: "monthly closes" };

/** One row per week / month: the period's last trading day (its close), for the NAV and drawdown charts */
function periodCloses<T extends { date: string }>(rows: T[] | undefined, period: "weekly" | "monthly") {
  const byPeriod = new Map<string, T>();
  [...(rows || [])]
    .sort((x, y) => String(x.date).localeCompare(String(y.date)))
    .forEach((r) => byPeriod.set(period === "weekly" ? weekStartKey(String(r.date)) : String(r.date).slice(0, 7), r));
  return Array.from(byPeriod.values());
}

function buildDailyDrawdownFromEquity(equityCurve: BacktestResult["equity_curve_json"]) {
  let runningPeak = 0;
  return (equityCurve || []).map((item) => {
    const portfolioValue = Number(item.portfolio || 0);
    runningPeak = Math.max(runningPeak, portfolioValue);
    const drawdownPct = runningPeak > 0 ? ((portfolioValue - runningPeak) / runningPeak) * 100 : 0;
    const drawdownRupee = portfolioValue - runningPeak;
    return {
      date: String(item.date || ""),
      drawdown_pct: parseFloat(drawdownPct.toFixed(4)),
      peak_value: runningPeak,
      bottom_value: portfolioValue,
      drawdown_rupee: parseFloat(drawdownRupee.toFixed(2)),
    } satisfies DrawdownItem;
  });
}

function createDrawdownChart(drawdownData: DrawdownItem[], periodLabel: string) {
  const data = drawdownData || [];
  const seriesData = data.map((item) => ({ x: item.date, y: parseFloat(Number(item.drawdown_pct).toFixed(4)) }));
  const minVal = data.reduce((m, item) => Math.min(m, Number(item.drawdown_pct)), 0);

  const options: ApexOptions = {
    chart: {
      height: 250,
      type: "area",
      background: "transparent",
      toolbar: { show: true, tools: { download: true, zoom: true, pan: true, reset: true } },
      zoom: { enabled: true },
      animations: { enabled: false },
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: 2 },
    colors: ["#e74c3c"],
    series: [{ name: "Drawdown (%)", data: seriesData }],
    xaxis: {
      type: "datetime",
      labels: { datetimeUTC: false, style: { colors: "#555", fontSize: "11px" } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        formatter: (value) => `${Number(value).toFixed(2)}%`,
        style: { colors: "#555", fontSize: "11px" },
      },
      min: minVal * 1.05,
      max: 0,
    },
    tooltip: {
      shared: true,
      intersect: false,
      custom: ({ dataPointIndex }) => {
        const item = data[dataPointIndex];
        if (!item) return "";
        const ddPct = Number(item.drawdown_pct || 0);
        const peak = Number(item.peak_value ?? 0);
        const value = Number(item.bottom_value ?? 0);
        const ddRupee = item.drawdown_rupee != null ? Number(item.drawdown_rupee) : peak && value ? value - peak : null;
        const recovery = value > 0 && peak > value ? (peak / value - 1) * 100 : 0;
        const inDd = ddPct < -0.005;
        const RED = "#e11d48";
        const parsed = /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? new Date(`${item.date}T00:00:00`) : null;
        const when = parsed
          ? parsed.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
          : String(item.date || "--");
        const rupee = (v: number) => `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
        const line = (name: string, val: string, color = "var(--nx-heading)", strong = false) => `
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;white-space:nowrap;padding:2px 0;">
            <span style="font-size:12px;color:var(--nx-body);">${name}</span>
            <span style="font-size:${strong ? "14px" : "12.5px"};font-weight:${strong ? 800 : 600};color:${color};font-variant-numeric:tabular-nums;">${val}</span>
          </div>`;
        return `
          <div class="sbt-eq-tip" style="box-sizing:border-box;width:240px;padding:11px 13px;background:var(--nx-card);border:1px solid var(--nx-border);border-radius:14px;box-shadow:0 18px 40px -16px rgba(1,19,22,.45);font-family:Inter,sans-serif;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="min-width:0;">
                <div style="font-size:13.5px;font-weight:700;color:var(--nx-heading);white-space:nowrap;">${when}</div>
                <div style="font-size:11px;color:var(--nx-muted);white-space:nowrap;">${periodLabel} drawdown</div>
              </div>
              <span style="flex:none;white-space:nowrap;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;color:${inDd ? RED : "#16a34a"};border:1px solid ${inDd ? RED : "#16a34a"}55;">
                ${inDd ? "In drawdown" : "At peak"}
              </span>
            </div>
            <div style="height:1px;background:var(--nx-border);margin:9px 0 4px;"></div>
            ${line("Drawdown", `${inDd ? "−" : ""}${Math.abs(ddPct).toFixed(2)}%`, inDd ? RED : "var(--nx-heading)", true)}
            ${ddRupee != null && inDd ? line("Drawdown ₹", rupee(ddRupee), RED) : ""}
            ${value > 0 ? line("Portfolio value", rupee(value)) : ""}
            ${peak > 0 ? line("Peak value", rupee(peak)) : ""}
            ${inDd && recovery > 0 ? line("Recovery needed", `+${recovery.toFixed(2)}%`) : ""}
          </div>`;
      },
    },
    fill: {
      type: "gradient",
      gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.08, stops: [0, 90, 100] },
    },
    title: {
      text: `${periodLabel} Drawdown Curve`,
      align: "left",
      style: { color: "#b42318", fontWeight: "bold", fontSize: "16px" },
    },
  };
  return { options, series: options.series || [] };
}

// One id per backtest result object, used in the charts' keys so every new run builds fresh charts
// (Apex's in-place updateOptions keeps the previous run's tooltip closures).
const resultIds = new WeakMap<object, number>();
let nextResultId = 0;
function resultId(result: object | null | undefined) {
  if (!result) return 0;
  let id = resultIds.get(result);
  if (id === undefined) {
    nextResultId += 1;
    id = nextResultId;
    resultIds.set(result, id);
  }
  return id;
}

// ── Backtest form building blocks (Nexora tokens: light/dark follow ThemeContext) ──
const SBT_INPUT =
  "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-heading outline-none transition placeholder:text-muted hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-surface disabled:opacity-60";
// Theme dropdown (components/form/Select: portal menu, keyboard, Nexora colours), sized like the inputs.
const SBT_SELECT_PROPS = {
  className: "h-10! min-h-10 rounded-lg! px-3! text-sm shadow-none! hover:border-primary/50 focus:border-primary! focus:ring-4! focus:ring-primary/15!",
  menuClassName: "p-1.5 shadow-[0_18px_40px_-18px_rgba(1,19,22,0.45)]",
  optionClassName: "rounded-lg py-2.5",
  selectedOptionClassName: "rounded-lg py-2.5",
} as const;
const SCORE_MODELS = [
  { value: "current", label: "Current EOD Score" },
  { value: "old", label: "Old EOD Score" },
];

// ── Monthly Breakup (Realized Profit%): heatmap table in the crypto Year-wise Returns style ──
type MonthlyRoi = ReturnType<typeof prepareMtmMonthlyRoi>;
type BreakupMode = "realized" | "mtm";

function MonthlyBreakup({ realized, mtm }: { realized: MonthlyRoi; mtm: MonthlyRoi }) {
  const [mode, setMode] = useState<BreakupMode>("realized");
  const monthlyRoi = mode === "realized" ? realized : mtm;
  const cells: { year: string; month: number; value: number }[] = [];
  monthlyRoi.years.forEach((year) =>
    MONTHS.forEach((_, i) => {
      if (hasMonthlyRoiEntry(monthlyRoi.dataMap, year, i)) cells.push({ year: String(year), month: i, value: Number(monthlyRoi.dataMap[year]?.[i + 1] || 0) });
    }),
  );
  const best = cells.reduce<(typeof cells)[number] | null>((b, c) => (!b || c.value > b.value ? c : b), null);
  const worst = cells.reduce<(typeof cells)[number] | null>((w, c) => (!w || c.value < w.value ? c : w), null);
  const positive = cells.filter((c) => c.value > 0).length;
  const th = "border-b-2 border-border px-2.5 pb-2.5 pt-1 text-[11px] font-bold uppercase tracking-[0.08em] text-muted";
  const up = "text-green-600 dark:text-green-400";
  const down = "text-red-500 dark:text-red-400";

  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<CalendarDays className="size-[18px]" aria-hidden="true" />}
        title="Monthly Breakup"
        caption={
          mode === "realized"
            ? "Realized profit % by month (booked when positions are sold) · hover a value for capital and profit"
            : "Portfolio return % by month (month-end value vs previous month-end, open positions at market value) · same as the report's Monthly tab"
        }
        right={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
            <SegmentedToggle
              value={mode}
              onChange={(v) => setMode(v as BreakupMode)}
              options={[{ value: "realized", label: "Realized P&L" }, { value: "mtm", label: "Portfolio Value (MTM)" }]}
            />
            {best ? (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <TrendingUp className={`size-4 ${up}`} aria-hidden="true" /> Best
                <span className="font-semibold text-heading">{MONTHS[best.month]} {best.year}</span>
                <span className={`font-bold tabular-nums ${up}`}>{best.value > 0 ? "+" : ""}{formatPercent(best.value)}%</span>
              </span>
            ) : null}
            {worst ? (
              <span className="inline-flex items-center gap-1.5 border-l border-border pl-4 text-muted">
                <TrendingDown className={`size-4 ${down}`} aria-hidden="true" /> Worst
                <span className="font-semibold text-heading">{MONTHS[worst.month]} {worst.year}</span>
                <span className={`font-bold tabular-nums ${down}`}>{formatPercent(worst.value)}%</span>
              </span>
            ) : null}
            {cells.length ? (
              <span className="border-l border-border pl-4 text-muted">
                <span className="font-bold tabular-nums text-heading">{positive}</span>/{cells.length} months positive
              </span>
            ) : null}
          </div>
        }
      />
      {monthlyRoi.years.length ? (
        <div className="overflow-x-auto [scrollbar-width:thin]">
          <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={`${th} text-left`}>Year</th>
                {MONTHS.map((month) => <th key={month} className={`${th} text-center`}>{month}</th>)}
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {monthlyRoi.years.map((year) => {
                // realized: sum of the months · MTM: year's closing value against its opening value
                const total = Number(monthlyRoi.yearTotals[year] || 0);
                return (
                  <tr key={year} className="group">
                    <td className="border-b border-border px-2.5 py-3 align-middle font-heading text-[15px] font-bold text-heading">
                      <span className="border-l-2 border-primary pl-2">{year}</span>
                    </td>
                    {MONTHS.map((month, index) => {
                      const hasRoi = hasMonthlyRoiEntry(monthlyRoi.dataMap, year, index);
                      const value = Number(monthlyRoi.dataMap[year]?.[index + 1] || 0);
                      const detail = monthlyRoi.detailMap[year]?.[index + 1];
                      return (
                        <td key={`${year}-${month}`} className="border-b border-border px-2 py-3 text-center align-middle">
                          {hasRoi ? (
                            <MonthTip
                              label={`${MONTHS[index]} ${year}`}
                              value={value}
                              detail={detail}
                            >
                              <span className={`sbt-bounce inline-flex cursor-default items-center gap-0.5 rounded py-0.5 font-heading text-[15px] font-bold tabular-nums underline decoration-dotted decoration-1 underline-offset-4 ${value >= 0 ? up : down}`}>
                                <span className="text-[9px] no-underline" aria-hidden="true">{value >= 0 ? "▲" : "▼"}</span>
                                {formatPercent(Math.abs(value))}%
                              </span>
                            </MonthTip>
                          ) : (
                            <span className="font-heading text-[15px] font-semibold text-muted" aria-label={mode === "realized" ? "No trades this month" : "No change this month"}>-</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b border-border px-2.5 py-3 text-right align-middle">
                      <span className={`font-heading text-[15px] font-extrabold tabular-nums ${total >= 0 ? up : down}`}>
                        {total > 0 ? "+" : ""}{formatPercent(total)}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-8 text-center text-[13px] text-muted">No monthly returns yet.</p>
      )}
    </div>
  );
}

/** Hover / focus card for a month: CC (capital at month start), OP (cumulative profit before the
 * month), P (this month's profit) — see prepareRealizedMonthlyRoi / prepareMtmMonthlyRoi. Portalled
 * with fixed positioning so the table's scroll container can't clip it. */
function MonthTip({ label, value, detail, children }: {
  label: string;
  value: number;
  detail?: { cc: number; op: number; pnl: number } | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  const cancelHide = () => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };
  const show = () => {
    cancelHide();
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 150;   // not enough room above: open below the value
    const left = Math.min(Math.max(r.left + r.width / 2, 145), window.innerWidth - 145);
    setPos({ left, top: below ? r.bottom + 6 : r.top - 6, below });
  };
  // small grace period so the pointer can travel from the value onto the tooltip without it closing
  const scheduleHide = () => {
    cancelHide();
    hideTimer.current = window.setTimeout(() => setPos(null), 160);
  };
  useEffect(() => () => cancelHide(), []);
  const tone = (n: number) => (n >= 0 ? "text-green-600 dark:text-green-400" : "text-red-500 dark:text-red-400");
  return (
    <span ref={ref} tabIndex={0} onMouseEnter={show} onMouseLeave={scheduleHide} onFocus={show} onBlur={scheduleHide} className="sbt-tip-trigger inline-block rounded outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
      {children}
      {pos && detail
        ? createPortal(
            <div
              role="tooltip"
              onMouseEnter={cancelHide}
              onMouseLeave={scheduleHide}
              className="fixed z-[70] w-[270px] rounded-xl border border-border bg-card p-3 text-left shadow-[0_18px_40px_-16px_rgba(1,19,22,0.45)]"
              style={{ left: pos.left, top: pos.top, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}
            >
              <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
                <span className="font-heading text-[13px] font-bold text-heading">{label}</span>
                <span className={`font-heading text-[13px] font-bold tabular-nums ${tone(value)}`}>{value > 0 ? "+" : ""}{formatPercent(value)}%</span>
              </div>
              <dl className="space-y-1.5 text-[12px] tabular-nums">
                <div className="flex items-center justify-between gap-4"><dt className="whitespace-nowrap text-muted">Capital at month start (CC)</dt><dd className="whitespace-nowrap font-semibold text-heading">₹{formatInt(detail.cc)}</dd></div>
                <div className="flex items-center justify-between gap-4"><dt className="whitespace-nowrap text-muted">Profit till last month (OP)</dt><dd className={`whitespace-nowrap font-semibold ${tone(detail.op)}`}>₹{formatInt(detail.op)}</dd></div>
                <div className="flex items-center justify-between gap-4"><dt className="whitespace-nowrap text-muted">Profit this month (P)</dt><dd className={`whitespace-nowrap font-semibold ${tone(detail.pnl)}`}>₹{formatInt(detail.pnl)}</dd></div>
              </dl>
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

function SegmentedToggle({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition ${
            value === o.value ? "bg-card text-primary shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-muted hover:text-heading"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ToggleSwitch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${checked ? "bg-primary" : "bg-border"}`}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

function FormSection({
  icon: Icon, title, hint, toggle, className = "", children,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  toggle?: { checked: boolean; onChange: (value: boolean) => void; label: string };
  className?: string;
  children: ReactNode;
}) {
  const off = toggle ? !toggle.checked : false;
  return (
    <div className={`rounded-xl border border-border bg-surface/60 p-4 transition ${toggle?.checked ? "ring-1 ring-primary/25" : ""} ${className}`}>
      <div className="mb-3.5 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`flex size-8 items-center justify-center rounded-lg ${off ? "bg-border/60 text-muted" : "bg-primary/12 text-primary"}`}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h4 className="font-heading text-sm font-semibold text-heading">{title}</h4>
            {hint ? <p className="text-[11.5px] text-muted">{hint}</p> : null}
          </div>
        </div>
        {toggle ? (
          <div className="flex items-center gap-2">
            <span className={`text-[11px] font-semibold uppercase tracking-wide ${toggle.checked ? "text-primary" : "text-muted"}`}>{toggle.checked ? "On" : "Off"}</span>
            <ToggleSwitch checked={toggle.checked} onChange={toggle.onChange} label={toggle.label} />
          </div>
        ) : null}
      </div>
      <div className={`grid gap-3 sm:grid-cols-2 ${off ? "opacity-60" : ""}`}>{children}</div>
    </div>
  );
}

function FormField({
  label, required, prefix, suffix, className = "", children,
}: {
  label: string;
  required?: boolean;
  prefix?: string;
  suffix?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[11.5px] font-semibold uppercase tracking-[0.04em] text-muted">
        {label}
        {required ? <span className="ml-0.5 text-red-500">*</span> : null}
      </span>
      <span className="relative block">
        {prefix ? <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">{prefix}</span> : null}
        {children}
        {suffix ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{suffix}</span> : null}
      </span>
    </label>
  );
}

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
      <label>{label}*</label>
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
@keyframes sbt-bounce {
  0% { transform: translateY(0) scale(1); }
  30% { transform: translateY(-5px) scale(1.07); }
  55% { transform: translateY(0) scale(1); }
  72% { transform: translateY(-2px) scale(1.02); }
  86% { transform: translateY(0) scale(1); }
  94% { transform: translateY(-0.5px); }
  100% { transform: translateY(0) scale(1); }
}
.scanner-backtest-page .sbt-bounce { display: inline-flex; transform-origin: center bottom; }
.scanner-backtest-page .sbt-tip-trigger:hover .sbt-bounce,
.scanner-backtest-page .sbt-tip-trigger:focus-visible .sbt-bounce { animation: sbt-bounce .9s cubic-bezier(.33, .9, .45, 1) .1s both; }
/* the equity tooltip draws its own card: drop Apex's wrapper box (light and dark) */
.scanner-backtest-page .apexcharts-tooltip:has(.sbt-eq-tip),
.dark .scanner-backtest-page .apexcharts-tooltip.apexcharts-theme-light:has(.sbt-eq-tip),
.dark .scanner-backtest-page .apexcharts-tooltip.apexcharts-theme-dark:has(.sbt-eq-tip) {
  background: transparent !important; border: 0 !important; box-shadow: none !important; overflow: visible !important;
}
@media (prefers-reduced-motion: reduce) {
  .scanner-backtest-page .sbt-tip-trigger:hover .sbt-bounce,
  .scanner-backtest-page .sbt-tip-trigger:focus-visible .sbt-bounce { animation: none; }
}
.scanner-backtest-page .sbt-form .sbt-multi .scanner-field { margin: 0; }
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

export default function ScannerBacktestPage() {
  const { strategyId = "" } = useParams();
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  // live check of the scoring formula: Score / Run Backtest stay disabled while it is invalid
  const formulaIssue = useMemo(() => validateFormula(form.formula), [form.formula]);
  const [indexes, setIndexes] = useState<OptionItem[]>([]);
  // Stock Universe → Index: only indices with constituent history (GET /universes); Regime Index keeps the full list
  const [universes, setUniverses] = useState<OptionItem[]>([]);
  const [, setSectors] = useState<OptionItem[]>([]);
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
  const [investModalOpen, setInvestModalOpen] = useState(false);
  const [investStrategyName, setInvestStrategyName] = useState("");
  const [investPortfolioOptions, setInvestPortfolioOptions] = useState<Array<{ value: string; label: string }>>([
    { value: "__new__", label: "Add New Portfolio" },
  ]);
  const [investPortfolioSelection, setInvestPortfolioSelection] = useState("__new__");
  const [investPortfolioName, setInvestPortfolioName] = useState("");
  const [investPortfolioLoading, setInvestPortfolioLoading] = useState(false);
  const [investBrokerOptions, setInvestBrokerOptions] = useState<InvestBrokerOption[]>([
    { value: "paper_trade", label: "Virtual (Paper Trade)", brokerType: "paper", isLoggedIn: true },
  ]);
  const [investSelectedBroker, setInvestSelectedBroker] = useState("paper_trade");
  const [investBrokerLoading, setInvestBrokerLoading] = useState(false);
  // NAV + drawdown charts share one Daily / Weekly switch (shown on both cards)
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("daily");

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
          setUniverses((current) => (current.length ? current : all.filter((item) => BACKTEST_INDEX_VALUES.has(item.value))));
        }
        try {
          const universesResponse = await fetch(`${SIGMA_API_BASE}/universes`);
          if (universesResponse.ok) {
            const universesJson = (await universesResponse.json()) as MetaResponse<IndexItem> | IndexItem[];
            const universeItems = Array.isArray(universesJson) ? universesJson : (universesJson?.items || []);
            const normalized = normalizeIndexes(universeItems).map((item, i) => ({ ...item, label: String(universeItems[i]?.label ?? item.label) }));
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

  useEffect(() => {
    if (!strategyId) return;

    let active = true;

    const loadPortfolioSettings = async () => {
      try {
        setNotice(null);
        const response = await fetch(`${SIGMA_API_BASE}/portfolio_settings/${encodeURIComponent(strategyId)}`);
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
        const response = await fetch(`${SIGMA_API_BASE}/get_portfolio`);
        const json = await response.json().catch(() => []);
        if (!response.ok) throw new Error("Failed to load portfolios.");
        if (!active) return;

        const rawItems: PortfolioOption[] = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : [];
        const items = rawItems
          .map((item) => {
            const value = String(item?._id || "").trim();
            const label = String(item?.name || "").trim();
            return value && label ? { value, label } : null;
          })
          .filter((item): item is { value: string; label: string } => !!item);

        const unique = Array.from(new Map(items.map((item) => [item.value, item])).values());
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio" }, ...unique]);
      } catch {
        if (!active) return;
        setInvestPortfolioOptions([{ value: "__new__", label: "Add New Portfolio" }]);
      } finally {
        if (active) setInvestPortfolioLoading(false);
      }
    };

    const loadBrokers = async () => {
      try {
        setInvestBrokerLoading(true);
        const response = await fetch(`${API_BASE}/broker-configurations?broker_type=live`);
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
          ...liveOptions,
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

  // benchmark the shown result was run against (label from the index list)
  const benchmarkValue = backtestResult?.benchmark_index || form.benchmark_index || form.regime_filter_indexes;
  const benchmarkLabel = indexes.find((i) => i.value === benchmarkValue)?.label ?? benchmarkValue.replace(/_/g, " ").toUpperCase();
  // day-by-day series for the local report and drawdown; results from an older backend
  // (no daily_equity_json) fall back to the month-end equity curve
  const dailyEquity = useMemo(
    () => (backtestResult?.daily_equity_json?.length ? backtestResult.daily_equity_json : backtestResult?.equity_curve_json),
    [backtestResult?.daily_equity_json, backtestResult?.equity_curve_json],
  );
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
  // weekly / monthly views: each period's close, for both charts, so the NAV tooltip's drawdown
  // matches the drawdown chart
  const chartEquity = useMemo(
    () => (chartPeriod === "daily" ? dailyEquity : periodCloses(dailyEquity, chartPeriod)),
    [dailyEquity, chartPeriod],
  );
  const localDailyDrawdown = useMemo(() => buildDailyDrawdownFromEquity(dailyEquity), [dailyEquity]);
  const chartDrawdown = useMemo(() => buildDailyDrawdownFromEquity(chartEquity), [chartEquity]);
  const worstOf = (rows: DrawdownItem[]) =>
    rows.length ? rows.reduce((worst, item) => (Number(item.drawdown_pct || 0) < Number(worst.drawdown_pct || 0) ? item : worst)) : null;
  // KPI card: daily (the true maximum); chart header: the shown period
  const maxLocalDrawdown = useMemo(() => worstOf(localDailyDrawdown), [localDailyDrawdown]);
  const maxChartDrawdown = useMemo(() => worstOf(chartDrawdown), [chartDrawdown]);
  const drawdownChart = useMemo(
    () => createDrawdownChart(chartDrawdown, CHART_PERIOD_OPTIONS.find((o) => o.value === chartPeriod)?.label ?? "Daily"),
    [chartDrawdown, chartPeriod],
  );

  // NAV chart on the same values as the drawdown chart (daily, or weekly closes), so its tooltip's
  // "Drawdown from peak" matches the drawdown chart (month-end points miss intra-month peaks/lows)
  const equityChart = useMemo(
    () => createEquityChart(chartEquity, Number(form.starting_capital || 0), benchmarkLabel),
    [chartEquity, form.starting_capital, benchmarkLabel],
  );

  // whole-period return of the strategy and of the index, from the equity curve's first/last points
  const navSummary = useMemo(() => {
    const rows = dailyEquity || [];
    const first = (key: "portfolio" | "index") => Number(rows.find((r) => Number(r[key] || 0) > 0)?.[key] || 0);
    const last = (key: "portfolio" | "index") => Number([...rows].reverse().find((r) => Number(r[key] || 0) > 0)?.[key] || 0);
    const p0 = first("portfolio"), p1 = last("portfolio"), i0 = first("index"), i1 = last("index");
    if (!p0 || !i0) return null;
    return { strategy: (p1 / p0 - 1) * 100, index: (i1 / i0 - 1) * 100 };
  }, [dailyEquity]);

  const { theme } = useTheme();
  const isDark = theme === "dark";
  const equityOptions = useMemo(
    () => scannerChartLook(equityChart.options, isDark, { colors: [CHART_GREEN, CHART_BENCHMARK], filled: [true, false] }),
    [equityChart.options, isDark],
  );
  const drawdownOptions = useMemo(
    () => scannerChartLook(drawdownChart.options, isDark, { colors: [CHART_RED] }),
    [drawdownChart.options, isDark],
  );

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const resetForm = () => {
    setForm(DEFAULT_FORM);
    setNotice(null);
    setBacktestResult(null);
    setScoreResult([]);
    setInvestmentResult([]);
    setInvestSummary(null);
    setInvestModalOpen(false);
    setInvestStrategyName("");
    resetInvestModalState();
    setChartPeriod("daily");
  };


  const getScore = async () => {
    if (formulaIssue) { showErrorNotice(`Scoring formula: ${formulaIssue}`); return; }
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
      const totalCapital = Number(form.starting_capital || 0);
      const topN = Number(form.entry_rank || 0);
      if (stocks.length > 0 && totalCapital > 0 && topN > 0) {
        const { portfolio, summary } = generatePortfolio(stocks, totalCapital, topN, form.reuse_leftover_cash);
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

  const universeLabel = (v: string) => universes.find((u) => u.value === v)?.label ?? indexes.find((i) => i.value === v)?.label ?? v.replace(/_/g, " ").toUpperCase();
  const scoreTopN = investmentResult.length || Number(form.entry_rank || 0);
  const eodSections = (
    <>
      {investmentResult.length > 0 && investSummary ? (
        <div className="scanner-col-12">
          <EodCapitalSummary summary={investSummary} picks={investmentResult} topN={scoreTopN} reuseLeftoverCash={form.reuse_leftover_cash} />
        </div>
      ) : null}

      {investmentResult.length > 0 ? (
        <div className="scanner-col-12">
          <EodInvestmentTable
            picks={investmentResult}
            totalCapital={Number(investSummary?.total_capital || 0)}
            topScore={scoreResult.reduce((m, r) => Math.max(m, r.score), 0)}
            universeLabel={universeLabel}
            action={(
              <button
                type="button"
                onClick={openInvestModal}
                disabled={investLoading}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white shadow-[0_8px_20px_-10px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Rocket className="size-4" aria-hidden="true" />
                {investLoading ? "Investing..." : "Invest Now"}
              </button>
            )}
          />
        </div>
      ) : null}

      {scoreResult.length > 0 ? (
        <div className="scanner-col-12">
          <EodScoreTable stocks={scoreResult} topN={scoreTopN} universeLabel={universeLabel} />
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
        strategy_name: trimmedStrategyName,
        portfolio_name: portfolioName,
        portfolio_id: portfolioId,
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
      const payload = { portfolio_settings: portfolioSettings, invest_stock_data: investmentResult };
      const response = await fetch(`${SIGMA_API_BASE}/save_portfolio`, {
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

  const runBacktest = async () => {
    if (formulaIssue) { showErrorNotice(`Scoring formula: ${formulaIssue}`); return; }
    setBacktestLoading(true);
    setNotice(null);
    try {
      const response = await fetch(`${SIGMA_API_BASE}/run_backtest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBacktestPayload(form)),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json?.detail || "Unable to fetch backtest.");
      }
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
    // 0 / empty = no limit (the backend ignores a zero price bound)
    const hasMin = Number(f.stock_price_min || 0) > 0;
    const hasMax = Number(f.stock_price_max || 0) > 0;
    const settings: Array<[string, string]> = [
      ["Strategy name", f.strategy_name || "-"],
      ["Backtest period", `${f.start_date} to ${f.end_date}`],
      ["Starting capital", rupee(f.starting_capital)],
      ["Stock universe", f.indexes.map((v) => universes.find((u) => u.value === v)?.label ?? v).join(", ") || "-"],
      ["Stock price filter", hasMin || hasMax ? `${hasMin ? rupee(f.stock_price_min) : "no minimum"} to ${hasMax ? rupee(f.stock_price_max) : "no maximum"}` : "None (all prices)"],
      ["Stocks to hold (entry rank)", `Top ${f.entry_rank}`],
      ["Exit rank", `Sell when rank drops below ${f.exit_rank}`],
      ["Position sizing", label(POSITION_SIZINGS, f.position_sizing)],
      ["Rebalance", `${label(REBALANCE_FREQUENCIES, f.rebalance_frequency)}, ${
        ["monthly", "bi-monthly", "quarterly"].includes(f.rebalance_frequency) && /^\d+$/.test(String(f.rebalance_date))
          ? `on day ${f.rebalance_date} of the month`
          : `rebalance day ${f.rebalance_date}`
      } · if that day is a holiday: ${label(ALTERNATIVE_REBALANCE_DAYS, f.alternative_rebalance_day)}`],
      ["Scoring formula", f.formula],
      ["Score model", label(SCORE_MODELS, f.score_model)],
      ["Market regime filter", f.regime_filter_status
        ? `On · ${label(REGIME_FILTERS, f.regime_filter)} on ${indexLabel(f.regime_filter_indexes)} · weak market: ${label(REGIME_FILTER_ACTIONS, f.regime_filter_action)}`
        : "Off"],
      ["Hedge asset on regime exit", f.uncorrelated_asset_status
        ? `On · ${label(UNCORRELATED_ASSETS, f.uncorrelated_asset_type)} · ${f.uncorrelated_asset_allocation}% of the exit money`
        : "Off"],
      ["Stop loss", f.stoploss_status ? `On · ${f.stoploss_percent}% below buy price · replace: ${label(STOPLOSS_REBALANCE_TIMINGS, f.stoploss_rebalance_timing)}` : "Off"],
      ["Reuse leftover cash", f.reuse_leftover_cash ? "Yes" : "No"],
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
                    <DateInput className={`${SBT_INPUT} text-left`} value={form.start_date} max={form.end_date || undefined} onChange={(value) => setField("start_date", value)} placeholder="Pick start date" />
                  </FormField>
                  <FormField label="End Date" required>
                    <DateInput className={`${SBT_INPUT} text-left`} value={form.end_date} min={form.start_date || undefined} onChange={(value) => setField("end_date", value)} placeholder="Pick end date" />
                  </FormField>
                  <FormField label="Starting Capital" required className="sm:col-span-2" prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.starting_capital} onChange={(event) => setField("starting_capital", event.target.value)} />
                  </FormField>
                </FormSection>

                <FormSection icon={Layers} title="Stock Universe" hint="Which stocks are eligible">
                  <div className="sbt-multi sm:col-span-2">
                    <MultiSelectField label="Universe" options={universes} value={form.indexes} onChange={(value) => setField("indexes", value)} />
                  </div>
                  <FormField label="Min Price" required prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.stock_price_min} onChange={(event) => setField("stock_price_min", event.target.value)} />
                  </FormField>
                  <FormField label="Max Price" required prefix="₹">
                    <input className={`${SBT_INPUT} pl-8`} inputMode="decimal" value={form.stock_price_max} onChange={(event) => setField("stock_price_max", event.target.value)} />
                  </FormField>
                  <FormField label="Benchmark Index" className="sm:col-span-2">
                    <Select {...SBT_SELECT_PROPS} options={indexes} value={form.benchmark_index} onChange={(value) => setField("benchmark_index", value)} placeholder="Select benchmark" />
                  </FormField>
                </FormSection>

                <FormSection icon={ListOrdered} title="Portfolio Rules" hint="Ranking, sizing and score model">
                  <FormField label="No. of Stocks in Portfolio" required>
                    <input className={SBT_INPUT} inputMode="numeric" value={form.entry_rank} onChange={(event) => setField("entry_rank", event.target.value)} />
                  </FormField>
                  <FormField label="Exit Rank" required>
                    <input className={SBT_INPUT} inputMode="numeric" value={form.exit_rank} onChange={(event) => setField("exit_rank", event.target.value)} />
                  </FormField>
                  <FormField label="Position Sizing" required>
                    <Select {...SBT_SELECT_PROPS} options={POSITION_SIZINGS} value={form.position_sizing} onChange={(value) => setField("position_sizing", value)} />
                  </FormField>
                  <FormField label="EOD Score Model">
                    <Select {...SBT_SELECT_PROPS} options={SCORE_MODELS} value={form.score_model} onChange={(value) => setField("score_model", value)} />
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
                      <p className="text-sm font-medium text-heading">Reuse Cash</p>
                      <p className="text-xs text-muted">Re-invest cash left over after exits</p>
                    </div>
                    <ToggleSwitch checked={form.reuse_leftover_cash} onChange={(v) => setField("reuse_leftover_cash", v)} label="Reuse cash" />
                  </div>
                </FormSection>

                <FormSection
                  icon={Activity}
                  title="Regime Filter"
                  hint="Step aside when the market turns"
                  toggle={{ checked: form.regime_filter_status, onChange: (v) => setField("regime_filter_status", v), label: "Regime filter" }}
                >
                  <FormField label="Regime Filter" required>
                    <Select {...SBT_SELECT_PROPS} options={REGIME_FILTERS} value={form.regime_filter} onChange={(value) => setField("regime_filter", value)} disabled={!form.regime_filter_status} />
                  </FormField>
                  <FormField label="Filter Action" required>
                    <Select {...SBT_SELECT_PROPS} options={REGIME_FILTER_ACTIONS} value={form.regime_filter_action} onChange={(value) => setField("regime_filter_action", value)} disabled={!form.regime_filter_status} />
                  </FormField>
                  <FormField label="Regime Index" required className="sm:col-span-2">
                    <Select {...SBT_SELECT_PROPS} options={indexes} value={form.regime_filter_indexes} onChange={(value) => setField("regime_filter_indexes", value)} disabled={!form.regime_filter_status} />
                  </FormField>
                </FormSection>

                <FormSection
                  icon={Coins}
                  title="Uncorrelated Asset"
                  hint="Park part of the capital outside equities"
                  toggle={{ checked: form.uncorrelated_asset_status, onChange: (v) => setField("uncorrelated_asset_status", v), label: "Uncorrelated asset" }}
                >
                  <FormField label="Asset Type" required>
                    <Select {...SBT_SELECT_PROPS} options={UNCORRELATED_ASSETS} value={form.uncorrelated_asset_type} onChange={(value) => setField("uncorrelated_asset_type", value)} disabled={!form.uncorrelated_asset_status} />
                  </FormField>
                  <FormField label="Allocation" required suffix="%">
                    <input className={`${SBT_INPUT} pr-8`} inputMode="decimal" value={form.uncorrelated_asset_allocation} onChange={(event) => setField("uncorrelated_asset_allocation", event.target.value)} disabled={!form.uncorrelated_asset_status} />
                  </FormField>
                </FormSection>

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
                  <button type="button" onClick={resetForm} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary">
                    <RotateCcw className="size-4" aria-hidden="true" /> Reset
                  </button>
                  <button type="button" onClick={getScore} disabled={scoreLoading || Boolean(formulaIssue)} title={formulaIssue || undefined} className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary transition hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-60">
                    {scoreLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Calculator className="size-4" aria-hidden="true" />}
                    {scoreLoading ? "Scoring…" : "Score"}
                  </button>
                  <button type="button" onClick={runBacktest} disabled={backtestLoading || Boolean(formulaIssue)} title={formulaIssue || undefined} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">
                    {backtestLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                    {backtestLoading ? "Running…" : "Run Backtest"}
                  </button>
                </div>
                </div>
              </footer>,
              document.body,
            )}
            </section>
          </div>

          {backtestResult ? (
            <>
              <div className="scanner-col-12">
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

              <div className="scanner-col-12">
                <div className={SCANNER_CARD_CLS}>
                  <ScannerSectionHead
                    icon={<LineChart className="size-[18px]" aria-hidden="true" />}
                    title={`NAV Chart · Strategy vs ${benchmarkLabel}`}
                    caption={`Both rebased to 1,000 on day one, so the two lines compare performance directly · ${CHART_PERIOD_CAPTION[chartPeriod]}`}
                    right={
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        {navSummary ? (
                          <div className="flex items-center gap-4 text-[12px]">
                            <span className="inline-flex items-center gap-1.5 text-muted">
                              <span className="size-2 rounded-full" style={{ background: CHART_GREEN }} /> Strategy
                              <b className={`font-heading text-[15px] tabular-nums ${navSummary.strategy >= 0 ? "text-green-600 dark:text-green-400" : "text-red-500 dark:text-red-400"}`}>
                                {navSummary.strategy > 0 ? "+" : ""}{formatPercent(navSummary.strategy)}%
                              </b>
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-muted">
                              <span className="size-2 rounded-full" style={{ background: CHART_BENCHMARK }} /> {benchmarkLabel}
                              <b className={`font-heading text-[15px] tabular-nums ${navSummary.index >= 0 ? "text-green-600 dark:text-green-400" : "text-red-500 dark:text-red-400"}`}>
                                {navSummary.index > 0 ? "+" : ""}{formatPercent(navSummary.index)}%
                              </b>
                            </span>
                            <span className="inline-flex items-center gap-1.5 border-l border-border pl-4 text-muted">
                              Outperformance
                              <b className={`font-heading text-[15px] tabular-nums ${navSummary.strategy - navSummary.index >= 0 ? "text-green-600 dark:text-green-400" : "text-red-500 dark:text-red-400"}`}>
                                {navSummary.strategy - navSummary.index > 0 ? "+" : ""}{formatPercent(navSummary.strategy - navSummary.index)} pts
                              </b>
                            </span>
                          </div>
                        ) : null}
                        <SegmentedToggle
                          value={chartPeriod}
                          onChange={(v) => setChartPeriod(v as ChartPeriod)}
                          options={CHART_PERIOD_OPTIONS}
                        />
                      </div>
                    }
                  />
                  {/* key: a fresh chart for every run, view and theme. Apex's in-place updateOptions keeps the
                      previous tooltip closure; scannerChartLook also drops undefined keys that made it throw. */}
                  <Chart key={`nav-${resultId(backtestResult)}-${chartPeriod}-${theme}`} options={equityOptions} series={equityChart.series} type="area" height={320} />
                </div>
              </div>

              <div className="scanner-col-12">
                <div className={SCANNER_CARD_CLS}>
                  <ScannerSectionHead
                    icon={<TrendingDown className="size-[18px]" aria-hidden="true" />}
                    title="Drawdown"
                    caption={`Distance from the running peak · ${CHART_PERIOD_CAPTION[chartPeriod]}`}
                    right={
                      <div className="flex flex-wrap items-center gap-3">
                        <SegmentedToggle
                          value={chartPeriod}
                          onChange={(v) => setChartPeriod(v as ChartPeriod)}
                          options={CHART_PERIOD_OPTIONS}
                        />
                        <span className="font-heading text-[18px] font-bold tabular-nums text-red-500 dark:text-red-400">
                          -{formatPercent(Math.abs(Number(maxChartDrawdown?.drawdown_pct ?? 0)))}%
                        </span>
                      </div>
                    }
                  />
                  {drawdownChart.series.length ? (
                    <Chart key={`dd-${resultId(backtestResult)}-${chartPeriod}-${theme}`} options={drawdownOptions} series={drawdownChart.series} type="area" height={260} />
                  ) : (
                    <p className="py-10 text-center text-[13px] text-muted">No {chartPeriod} drawdown data available.</p>
                  )}
                </div>
              </div>

              {eodSections}

              <div className="scanner-col-12">
                <DailyReportTable rows={dailyPerformanceRows} benchmark={benchmarkLabel} />
              </div>

            </>
          ) : null}

          {!backtestResult ? eodSections : null}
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
            <label className="mb-1.5 block text-[13px] font-semibold text-heading">Portfolio</label>
            <Select
              {...SBT_SELECT_PROPS}
              options={investPortfolioOptions}
              value={investPortfolioSelection}
              onChange={(value) => setInvestPortfolioSelection(value)}
              disabled={investPortfolioLoading}
              placeholder="Select portfolio"
            />
            {investPortfolioLoading ? <p className="mt-1.5 text-xs text-body">Loading portfolios...</p> : null}
          </div>

          {investPortfolioSelection === "__new__" ? (
            <div className="mb-4">
              <label className="mb-1.5 block text-[13px] font-semibold text-heading">Portfolio Name</label>
              <input
                type="text"
                className={SBT_INPUT}
                placeholder="Enter portfolio name"
                value={investPortfolioName}
                onChange={(event) => setInvestPortfolioName(event.target.value)}
                disabled={investLoading}
                autoFocus
              />
            </div>
          ) : null}

          <div className="mb-4">
            <label className="mb-1.5 block text-[13px] font-semibold text-heading">Strategy Name</label>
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
            <label className="mb-1.5 block text-[13px] font-semibold text-heading">Broker</label>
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
