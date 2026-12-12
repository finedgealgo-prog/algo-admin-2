import { useMemo, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { authFetch } from "../../utils/authGuard";
import { refreshScannerAccess } from "../../utils/scannerAccess";

const SCANNER_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");

type SelectOption = {
  value: string;
  label: string;
};

type StrategyFormState = {
  strategy_name: string;
  start_date: string;
  end_date: string;
  regime_filter_status: boolean;
  regime_filter: string;
  regime_filter_action: string;
  regime_filter_indexes: string;
  uncorrelated_asset_status: boolean;
  uncorrelated_asset_type: string;
  uncorrelated_asset_allocation: string;
  starting_capital: string;
  indexes: string[];
  stock_price_min: string;
  stock_price_max: string;
  entry_rank: string;
  exit_rank: string;
  rebalance_frequency: string;
  rebalance_date: string;
  alternative_rebalance_day: string;
  position_sizing: string;
  formula: string;
};

type MetricConfig = {
  key: string;
  label: string;
  icon: string;
  suffix?: string;
};

type BacktestMetrics = Record<string, string | number | null | undefined>;

type EquityPoint = {
  date: string;
  portfolio: number;
  index: number;
};

type MonthlyBreakupItem = {
  month?: string;
  Monthly_ROI_Pct?: number;
  Capital_Base?: number;
  CumBeforeMonth?: number;
  MonthPnL?: number;
};

type BacktestResult = {
  metrics?: BacktestMetrics;
  monthly_roi?: MonthlyBreakupItem[];
  equity_curve_json?: EquityPoint[];
  monthly_final_json?: Array<Record<string, unknown>>;
  yearly_final_json?: Array<Record<string, unknown>>;
};

type StrategyRunResult = {
  strategyLabel: string;
  result: BacktestResult;
};

type ReportRow = {
  monthLabel: string;
  startValue: number;
  endValue: number;
  pnl: number;
  roi: number;
  year: string;
};

const INDEX_OPTIONS: SelectOption[] = [
  { value: "nifty_50", label: "NIFTY 50" },
  { value: "nifty_100", label: "NIFTY 100" },
  { value: "nifty_200", label: "NIFTY 200" },
  { value: "nifty_500", label: "NIFTY 500" },
];

const REBALANCE_OPTIONS: SelectOption[] = [
  { value: "weekly", label: "Weekly" },
  { value: "bi-weekly", label: "Bi-Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "bi-monthly", label: "Bi-Monthly" },
  { value: "quarterly", label: "Quarterly" },
];

const ALTERNATIVE_OPTIONS: SelectOption[] = [
  { value: "next_day", label: "Next Day" },
  { value: "previous_day", label: "Previous Day" },
];

const POSITION_OPTIONS: SelectOption[] = [{ value: "equal_weight", label: "Equal Weight" }];
const REGIME_FILTER_OPTIONS: SelectOption[] = [{ value: "supertrend_1_2_5", label: "SUPERTREND 1,2.5" }];
const REGIME_ACTION_OPTIONS: SelectOption[] = [
  { value: "half_portfolio", label: "Half Portfolio" },
  { value: "go_cash", label: "Go Cash" },
];
const UNCORRELATED_ASSETS: SelectOption[] = [{ value: "gold_bees", label: "Gold Bees" }];

const METRIC_CONFIGS: MetricConfig[] = [
  { key: "invested_capital", label: "Investment Capital", icon: "money" },
  { key: "final_capital", label: "Current Capital", icon: "money" },
  { key: "idle_cash", label: "Idle Cash", icon: "money" },
  { key: "total_return", label: "Total Return", icon: "money", suffix: "%" },
  { key: "win_rate_percent", label: "Win Rate(%)", icon: "trending_up", suffix: "%" },
  { key: "avg_winners_roi_percent", label: "Avg. Winners ROI(%)", icon: "bar_chart", suffix: "%" },
  { key: "avg_losers_roi_percent", label: "Avg. Losers ROI(%)", icon: "bar_chart", suffix: "%" },
  { key: "max_drawdown", label: "Max. DD(%)", icon: "bar_chart", suffix: "%" },
  { key: "gagr", label: "CAGR(%)", icon: "money", suffix: "%" },
  { key: "avg_trades_per_year", label: "Avg. trade per year", icon: "bar_chart" },
  { key: "risk_reward", label: "Risk To Reward", icon: "money" },
  { key: "biggest_winner_roi_percent", label: "Biggest Winner ROI(%)", icon: "money", suffix: "%" },
  { key: "biggest_loser_roi_percent", label: "Biggest Loser ROI(%)", icon: "money", suffix: "%" },
];

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

function createDefaultStrategy(index: number): StrategyFormState {
  return {
    strategy_name: `Strategy ${index + 1}`,
    start_date: "2019-01-01",
    end_date: todayYmd(),
    regime_filter_status: true,
    regime_filter: "supertrend_1_2_5",
    regime_filter_action: "go_cash",
    regime_filter_indexes: "nifty_500",
    uncorrelated_asset_status: true,
    uncorrelated_asset_type: "gold_bees",
    uncorrelated_asset_allocation: "100",
    starting_capital: "300000",
    indexes: ["nifty_50"],
    stock_price_min: "0",
    stock_price_max: "0",
    entry_rank: "12",
    exit_rank: "25",
    rebalance_frequency: "monthly",
    rebalance_date: "10",
    alternative_rebalance_day: "next_day",
    position_sizing: "equal_weight",
    formula: "((70% * 6 Month Volatility) + (20% * 3 Month Performance) + (10% * 1 Year Performance)) / 3 Month Volatility",
  };
}

function toNumber(value: unknown, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function formatCurrency(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}

function metricCardTone(icon: string) {
  if (icon === "trending_up") return "trending";
  if (icon === "bar_chart") return "chart";
  return "money";
}

function buildBacktestPayload(strategy: StrategyFormState) {
  return {
    stock_price_min: Number(strategy.stock_price_min || 0),
    stock_price_max: Number(strategy.stock_price_max || 0),
    sectors: [],
    indexes: strategy.indexes,
    formula: strategy.formula,
    starting_capital: Number(strategy.starting_capital || 0),
    entry_rank: Number(strategy.entry_rank || 0),
    exit_rank: Number(strategy.exit_rank || 0),
    rebalance_frequency: strategy.rebalance_frequency,
    rebalance_date: String(strategy.rebalance_date || 10),
    alternative_rebalance_day: strategy.alternative_rebalance_day,
    position_sizing: strategy.position_sizing,
    strategy_name: strategy.strategy_name,
    start_date: strategy.start_date,
    end_date: strategy.end_date,
    regime_filter_status: strategy.regime_filter_status,
    regime_filter: strategy.regime_filter,
    regime_filter_action: strategy.regime_filter_action,
    regime_filter_indexes: strategy.regime_filter_indexes,
    uncorrelated_asset_status: strategy.uncorrelated_asset_status,
    uncorrelated_asset_type: strategy.uncorrelated_asset_type,
    uncorrelated_asset_allocation: Number(strategy.uncorrelated_asset_allocation || 0),
    min_price: Number(strategy.stock_price_min || 0) === 0 ? null : Number(strategy.stock_price_min || 0),
    max_price: Number(strategy.stock_price_max || 0) === 0 ? null : Number(strategy.stock_price_max || 0),
  };
}

function buildScorePayload(strategy: StrategyFormState) {
  return {
    index_name: strategy.indexes,
    sectors: [],
    min_price: Number(strategy.stock_price_min || 0) === 0 ? null : Number(strategy.stock_price_min || 0),
    max_price: Number(strategy.stock_price_max || 0) === 0 ? null : Number(strategy.stock_price_max || 0),
    top_n: Number(strategy.entry_rank || 0),
    total_capital: Number(strategy.starting_capital || 0),
    score_date: todayYmd(),
    formula: strategy.formula,
  };
}

function getMetricNumber(metrics: BacktestMetrics | undefined, key: string) {
  return toNumber(metrics?.[key], 0);
}

function combineMetrics(results: StrategyRunResult[]): BacktestMetrics {
  const investedCapital = results.reduce((sum, item) => sum + getMetricNumber(item.result.metrics, "invested_capital"), 0);
  const finalCapital = results.reduce((sum, item) => sum + getMetricNumber(item.result.metrics, "final_capital"), 0);
  const idleCash = results.reduce((sum, item) => sum + getMetricNumber(item.result.metrics, "idle_cash"), 0);
  const totalReturn = investedCapital > 0 ? ((finalCapital - investedCapital) / investedCapital) * 100 : 0;
  const average = (key: string) => (results.length ? results.reduce((sum, item) => sum + getMetricNumber(item.result.metrics, key), 0) / results.length : 0);
  const maxValue = (key: string) => (results.length ? Math.max(...results.map((item) => getMetricNumber(item.result.metrics, key))) : 0);
  const minValue = (key: string) => (results.length ? Math.min(...results.map((item) => getMetricNumber(item.result.metrics, key))) : 0);

  return {
    invested_capital: investedCapital,
    final_capital: finalCapital,
    idle_cash: idleCash,
    total_return: totalReturn,
    win_rate_percent: average("win_rate_percent"),
    avg_winners_roi_percent: average("avg_winners_roi_percent"),
    avg_losers_roi_percent: average("avg_losers_roi_percent"),
    max_drawdown: maxValue("max_drawdown"),
    gagr: average("gagr"),
    avg_trades_per_year: results.reduce((sum, item) => sum + getMetricNumber(item.result.metrics, "avg_trades_per_year"), 0),
    risk_reward: average("risk_reward"),
    biggest_winner_roi_percent: maxValue("biggest_winner_roi_percent"),
    biggest_loser_roi_percent: minValue("biggest_loser_roi_percent"),
  };
}

function combineEquityCurves(results: StrategyRunResult[]): EquityPoint[] {
  const merged = new Map<string, EquityPoint>();
  results.forEach((strategyResult) => {
    (strategyResult.result.equity_curve_json || []).forEach((point) => {
      const existing = merged.get(point.date) || { date: point.date, portfolio: 0, index: 0 };
      existing.portfolio += toNumber(point.portfolio, 0);
      existing.index += toNumber(point.index, 0);
      merged.set(point.date, existing);
    });
  });
  return [...merged.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function extractMonthlyBreakup(monthlyRoi: MonthlyBreakupItem[] | undefined) {
  const grouped = new Map<string, MonthlyBreakupItem[]>();
  (monthlyRoi || []).forEach((item) => {
    const year = String(item.month || "").slice(0, 4) || "Unknown";
    grouped.set(year, [...(grouped.get(year) || []), item]);
  });
  return [...grouped.entries()].map(([year, items]) => ({ year, items }));
}

function extractReportRows(monthlyFinalJson: Array<Record<string, unknown>> | undefined) {
  return (monthlyFinalJson || []).map((row, index): ReportRow => {
    const monthLabel = String(row.month_name || row.month || row.label || `Month ${index + 1}`);
    const year = String(row.year || row.end_date || row.start_date || "").slice(0, 4) || "Unknown";
    const startValue = toNumber(row.portfolio_start_value ?? row.start_value ?? row.Start_Value, 0);
    const endValue = toNumber(row.portfolio_end_value ?? row.end_value ?? row.End_Value, 0);
    const pnl = toNumber(row.pnl_rupee ?? row.MonthPnL ?? endValue - startValue, endValue - startValue);
    const roi = toNumber(row.portfolio_roi ?? row.Monthly_ROI_Pct ?? row.roi_pct, 0);
    return { monthLabel, year, startValue, endValue, pnl, roi };
  });
}

function combineMonthlyFinalRows(results: StrategyRunResult[]): ReportRow[] {
  const merged = new Map<string, ReportRow>();
  results.forEach((strategyResult) => {
    extractReportRows(strategyResult.result.monthly_final_json).forEach((row) => {
      const key = `${row.year}-${row.monthLabel}`;
      const current = merged.get(key) || { ...row, startValue: 0, endValue: 0, pnl: 0, roi: 0 };
      current.startValue += row.startValue;
      current.endValue += row.endValue;
      current.pnl += row.pnl;
      merged.set(key, current);
    });
  });
  return [...merged.values()].map((row) => ({
    ...row,
    roi: row.startValue > 0 ? (row.pnl / row.startValue) * 100 : 0,
  }));
}

function ChevronIcon({ open: _open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M6 8l4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MultiSelectField({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: SelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const selectedLabels = options.filter((item) => value.includes(item.value)).map((item) => item.label);
  const triggerLabel = selectedLabels.length
    ? `${selectedLabels.slice(0, 2).join(", ")}${selectedLabels.length > 2 ? ` +${selectedLabels.length - 2}` : ""}`
    : "Select Index";
  const allSelected = options.length > 0 && value.length === options.length;

  const toggleOne = (optionValue: string) => {
    onChange(value.includes(optionValue) ? value.filter((item) => item !== optionValue) : [...value, optionValue]);
  };

  return (
    <div className={`combined-multi ${open ? "open" : ""}`}>
      <label>{label}</label>
      <button type="button" className="combined-multi-trigger" onClick={() => setOpen((current) => !current)}>
        <span>{triggerLabel}</span>
        <ChevronIcon open={open} />
      </button>
      {open ? (
        <div className="combined-multi-panel">
          <label className={`combined-multi-option sticky ${allSelected ? "selected" : ""}`}>
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => onChange(allSelected ? [] : options.map((item) => item.value))}
            />
            <span>Select All</span>
          </label>
          <div className="combined-multi-list">
            {options.map((option) => (
              <label key={option.value} className={`combined-multi-option ${value.includes(option.value) ? "selected" : ""}`}>
                <input type="checkbox" checked={value.includes(option.value)} onChange={() => toggleOne(option.value)} />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function CombainedBacktestPage() {
  const [strategies, setStrategies] = useState<StrategyFormState[]>([createDefaultStrategy(0)]);
  const [activeTab, setActiveTab] = useState("strategy-1");
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [scoreLoadingIndex, setScoreLoadingIndex] = useState<number | null>(null);
  const [strategyResults, setStrategyResults] = useState<StrategyRunResult[]>([]);

  const showNotice = (variant: ToastMessage["variant"], message: string) => {
    setNotice({ id: Date.now(), variant, message });
  };

  const updateStrategyField = <K extends keyof StrategyFormState>(index: number, key: K, value: StrategyFormState[K]) => {
    setStrategies((current) => current.map((strategy, strategyIndex) => (strategyIndex === index ? { ...strategy, [key]: value } : strategy)));
  };

  const addStrategy = () => {
    setStrategies((current) => [...current, createDefaultStrategy(current.length)]);
  };

  const combinedResult = useMemo<StrategyRunResult | null>(() => {
    if (strategyResults.length < 2) return null;
    return {
      strategyLabel: "Combained",
      result: {
        metrics: combineMetrics(strategyResults),
        monthly_roi: strategyResults[0]?.result.monthly_roi || [],
        equity_curve_json: combineEquityCurves(strategyResults),
        monthly_final_json: combineMonthlyFinalRows(strategyResults).map((row) => ({
          year: row.year,
          month_name: row.monthLabel,
          portfolio_start_value: row.startValue,
          portfolio_end_value: row.endValue,
          pnl_rupee: row.pnl,
          portfolio_roi: row.roi,
        })),
      },
    };
  }, [strategyResults]);

  const tabs = useMemo(() => {
    const strategyTabs = strategyResults.map((item, index) => ({
      key: `strategy-${index + 1}`,
      label: `Strategy ${index + 1}`,
      data: item,
    }));
    return combinedResult ? [...strategyTabs, { key: "combined", label: "Combained", data: combinedResult }] : strategyTabs;
  }, [combinedResult, strategyResults]);

  const activeRunData = useMemo(() => tabs.find((tab) => tab.key === activeTab)?.data ?? tabs[0]?.data ?? null, [activeTab, tabs]);

  const metricCards = useMemo(() => {
    if (!activeRunData?.result.metrics) return [];
    return METRIC_CONFIGS.map((config) => {
      const raw = activeRunData.result.metrics?.[config.key];
      const numeric = Number(raw);
      const value = Number.isFinite(numeric) ? `${numeric.toFixed(config.suffix ? 2 : 0)}${config.suffix || ""}` : `${raw ?? "--"}${config.suffix || ""}`;
      return { ...config, value };
    });
  }, [activeRunData]);

  const activeBreakup = useMemo(() => extractMonthlyBreakup(activeRunData?.result.monthly_roi), [activeRunData]);
  const activeReports = useMemo(() => extractReportRows(activeRunData?.result.monthly_final_json), [activeRunData]);
  const activeReportsByYear = useMemo(() => {
    return activeReports.reduce<Record<string, ReportRow[]>>((acc, row) => {
      acc[row.year] = acc[row.year] || [];
      acc[row.year].push(row);
      return acc;
    }, {});
  }, [activeReports]);

  const chartOptions = useMemo<ApexOptions>(() => ({
    chart: {
      height: 350,
      type: "area",
      toolbar: { show: true, tools: { download: true, zoom: false, pan: false, reset: false } },
      zoom: { enabled: false },
      background: "transparent",
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: 2 },
    colors: ["#2ecc71", "#f39c12"],
    xaxis: {
      type: "datetime",
      categories: (activeRunData?.result.equity_curve_json || []).map((item) => new Date(item.date).toISOString()),
      labels: { format: "MMM yy", style: { colors: "#555", fontSize: "12px" } },
    },
    yaxis: {
      labels: {
        formatter: (value) => `₹${Number(value).toLocaleString("en-IN")}`,
        style: { colors: "#555", fontSize: "12px" },
      },
    },
    tooltip: { shared: true, x: { format: "dd MMM yyyy" }, theme: "light" },
    legend: { position: "top", horizontalAlign: "right", fontSize: "13px", labels: { colors: "#333" } },
    grid: { borderColor: "rgba(0,0,0,0.05)" },
    fill: { type: "gradient", gradient: { shadeIntensity: 1, opacityFrom: 0.4, opacityTo: 0.08, stops: [0, 90, 100] } },
  }), [activeRunData]);

  const chartSeries = useMemo(() => {
    const curve = activeRunData?.result.equity_curve_json || [];
    return [
      { name: "Momentum Portfolio", data: curve.map((item) => toNumber(item.portfolio)) },
      { name: "Nifty Index", data: curve.map((item) => toNumber(item.index)) },
    ];
  }, [activeRunData]);

  const handleScore = async (strategyIndex: number) => {
    setScoreLoadingIndex(strategyIndex);
    setNotice(null);
    try {
      const response = await fetch(`${SCANNER_API_BASE}/eod_scoring`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildScorePayload(strategies[strategyIndex])),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json?.detail || "Unable to fetch score.");
      }
      showNotice("success", `Strategy ${strategyIndex + 1} score fetched successfully.`);
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Unable to fetch score.");
    } finally {
      setScoreLoadingIndex(null);
    }
  };

  const handleBacktest = async () => {
    setBacktestLoading(true);
    setNotice(null);
    try {
      const responses = await Promise.all(
        strategies.map(async (strategy, index) => {
          // signed in: each backtest uses 1 of the user's daily credits (scanner/credits.py)
          const response = await authFetch(`${SCANNER_API_BASE}/run_backtest`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildBacktestPayload(strategy)),
          });
          void refreshScannerAccess();
          const json = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(json?.detail || `Unable to fetch backtest for Strategy ${index + 1}.`);
          }
          return { strategyLabel: `Strategy ${index + 1}`, result: json as BacktestResult };
        }),
      );

      setStrategyResults(responses);
      setActiveTab("strategy-1");
      showNotice("success", "Combined backtest fetched successfully.");
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Unable to fetch combined backtest.");
    } finally {
      setBacktestLoading(false);
    }
  };

  return (
    <>
      <PageMeta title="Scanner | Combained Backtest" description="Sigma combined backtest page" />
      <div className="combined-backtest-page">
        <style>{COMBINED_BACKTEST_CSS}</style>
        <PageBreadcrumb pageTitle="Combained Backtest" />
        <StatusToast toast={notice} onClose={() => setNotice(null)} />

        <div className="combined-shell">
          <section className="combined-strategy-stack">
            <div className="combined-strategy-stack-head">
              <div>
                <h2>Strategy Builder</h2>
                <p>`Scanner Backtest` page same feature-oda dynamic strategy sections.</p>
              </div>
              <button type="button" className="combined-add-btn" onClick={addStrategy}>
                Add Strategy
              </button>
            </div>

            {strategies.map((strategy, index) => (
              <div key={`strategy-${index}`} className="combined-strategy-block">
                <div className="combined-strategy-label">Strategy {index + 1}</div>
                <div className="combined-two-col">
                  <section className="combined-card">
                    <div className="combined-card-head">
                      <h2>Form Horizontal</h2>
                    </div>
                    <div className="combined-grid">
                      <div className="combined-field">
                        <label>Starting Capital*</label>
                        <input value={strategy.starting_capital} onChange={(event) => updateStrategyField(index, "starting_capital", event.target.value)} />
                      </div>
                      <MultiSelectField label="Index*" options={INDEX_OPTIONS} value={strategy.indexes} onChange={(next) => updateStrategyField(index, "indexes", next)} />
                      <div className="combined-field">
                        <label>Min value*</label>
                        <input value={strategy.stock_price_min} onChange={(event) => updateStrategyField(index, "stock_price_min", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>Max value*</label>
                        <input value={strategy.stock_price_max} onChange={(event) => updateStrategyField(index, "stock_price_max", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>No.of stocks in Portfolio*</label>
                        <input value={strategy.entry_rank} onChange={(event) => updateStrategyField(index, "entry_rank", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>Exit Rank*</label>
                        <input value={strategy.exit_rank} onChange={(event) => updateStrategyField(index, "exit_rank", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>Rebalance Frequency*</label>
                        <select value={strategy.rebalance_frequency} onChange={(event) => updateStrategyField(index, "rebalance_frequency", event.target.value)}>
                          {REBALANCE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field">
                        <label>Rebalance Date*</label>
                        <input value={strategy.rebalance_date} onChange={(event) => updateStrategyField(index, "rebalance_date", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>Alternative Rebalance Day*</label>
                        <select value={strategy.alternative_rebalance_day} onChange={(event) => updateStrategyField(index, "alternative_rebalance_day", event.target.value)}>
                          {ALTERNATIVE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field">
                        <label>Position Sizing*</label>
                        <select value={strategy.position_sizing} onChange={(event) => updateStrategyField(index, "position_sizing", event.target.value)}>
                          {POSITION_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field full">
                        <label>Scoring Console</label>
                        <textarea rows={4} value={strategy.formula} onChange={(event) => updateStrategyField(index, "formula", event.target.value)} />
                      </div>
                      <div className="combined-actions full">
                        <button type="button" className="ghost">Cancel</button>
                        <button type="button" className="primary" onClick={() => handleScore(index)} disabled={scoreLoadingIndex === index || backtestLoading}>
                          {scoreLoadingIndex === index ? "Scoring..." : "Score"}
                        </button>
                        <button type="button" className="primary" onClick={() => handleBacktest()} disabled={backtestLoading}>
                          {backtestLoading ? "Loading..." : "Backtest"}
                        </button>
                      </div>
                    </div>
                  </section>

                  <section className="combined-card">
                    <div className="combined-card-head">
                      <h2>Form Horizontal</h2>
                    </div>
                    <div className="combined-grid">
                      <div className="combined-field wide">
                        <label>Strategy Name*</label>
                        <input value={strategy.strategy_name} onChange={(event) => updateStrategyField(index, "strategy_name", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>Start date*</label>
                        <input type="date" value={strategy.start_date} onChange={(event) => updateStrategyField(index, "start_date", event.target.value)} />
                      </div>
                      <div className="combined-field">
                        <label>End date*</label>
                        <input type="date" value={strategy.end_date} onChange={(event) => updateStrategyField(index, "end_date", event.target.value)} />
                      </div>
                      <div className="combined-toggle-row full">
                        <button type="button" className={`combined-toggle ${strategy.regime_filter_status ? "active" : ""}`} onClick={() => updateStrategyField(index, "regime_filter_status", !strategy.regime_filter_status)}>
                          <span />
                        </button>
                        <span>Regime Filter Status</span>
                      </div>
                      <div className="combined-field">
                        <label>Regime Filter*</label>
                        <select value={strategy.regime_filter} onChange={(event) => updateStrategyField(index, "regime_filter", event.target.value)}>
                          {REGIME_FILTER_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field">
                        <label>Regime Filter Action*</label>
                        <select value={strategy.regime_filter_action} onChange={(event) => updateStrategyField(index, "regime_filter_action", event.target.value)}>
                          {REGIME_ACTION_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field">
                        <label>Index*</label>
                        <select value={strategy.regime_filter_indexes} onChange={(event) => updateStrategyField(index, "regime_filter_indexes", event.target.value)}>
                          {INDEX_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-toggle-row full">
                        <button type="button" className={`combined-toggle ${strategy.uncorrelated_asset_status ? "active" : ""}`} onClick={() => updateStrategyField(index, "uncorrelated_asset_status", !strategy.uncorrelated_asset_status)}>
                          <span />
                        </button>
                        <span>Invest in Uncorrelated Asset</span>
                      </div>
                      <div className="combined-field">
                        <label>Asset Type*</label>
                        <select value={strategy.uncorrelated_asset_type} onChange={(event) => updateStrategyField(index, "uncorrelated_asset_type", event.target.value)}>
                          {UNCORRELATED_ASSETS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        </select>
                      </div>
                      <div className="combined-field">
                        <label>Allocation (%)*</label>
                        <input value={strategy.uncorrelated_asset_allocation} onChange={(event) => updateStrategyField(index, "uncorrelated_asset_allocation", event.target.value)} />
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            ))}
          </section>

          {tabs.length ? (
            <section className="combined-card">
              <div className="combined-card-head">
                <div>
                  <h2>Analyse Report</h2>
                  <p>Backtest API result and report sections.</p>
                </div>
              </div>

              <div className="combined-tabs">
                {tabs.map((tab) => (
                  <button key={tab.key} type="button" className={`combined-tab ${activeTab === tab.key ? "active" : ""}`} onClick={() => setActiveTab(tab.key)}>
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="combined-metrics-grid">
                {metricCards.map((metric) => (
                  <article key={metric.key} className={`combined-metric-card ${metricCardTone(metric.icon)}`}>
                    <span className="combined-metric-label">{metric.label}</span>
                    <strong>{metric.value}</strong>
                  </article>
                ))}
              </div>

              <div className="combined-breakups">
                <div className="combined-breakup-card">
                  <h3>📊 Monthly Breakup (Realized Profit%)</h3>
                  <div className="combined-table-wrap">
                    <table className="combined-breakup-table">
                      <thead>
                        <tr>
                          <th>Year</th>
                          <th>Month</th>
                          <th>ROI%</th>
                          <th>CC</th>
                          <th>OP</th>
                          <th>P</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeBreakup.flatMap((row) =>
                          row.items.map((item, index) => (
                            <tr key={`${row.year}-${item.month}-${index}`}>
                              <td className="year-cell">{row.year}</td>
                              <td>{String(item.month || "").slice(5)}</td>
                              <td className={toNumber(item.Monthly_ROI_Pct) >= 0 ? "positive" : "negative"}>{toNumber(item.Monthly_ROI_Pct).toFixed(2)}%</td>
                              <td>{formatCurrency(toNumber(item.Capital_Base))}</td>
                              <td>{formatCurrency(toNumber(item.CumBeforeMonth))}</td>
                              <td className={toNumber(item.MonthPnL) >= 0 ? "positive" : "negative"}>{formatCurrency(toNumber(item.MonthPnL))}</td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="combined-chart-card">
                  <div className="combined-chart-head">Equity Curve</div>
                  <Chart options={chartOptions} series={chartSeries} type="area" height={350} />
                </div>
              </div>

              {Object.keys(activeReportsByYear).length ? (
                <section className="combined-report-section">
                  <div className="combined-report-title">📅 Monthly Portfolio Report</div>
                  {Object.entries(activeReportsByYear).map(([year, rows]) => (
                    <div key={year} className="combined-year-block">
                      <div className="combined-year-head">{year}</div>
                      <div className="combined-table-wrap">
                        <table className="combined-year-table">
                          <thead>
                            <tr>
                              <th>R.No</th>
                              <th>Month</th>
                              <th>Start Value</th>
                              <th>End Value</th>
                              <th>P/L</th>
                              <th>ROI%</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row, index) => (
                              <tr key={`${year}-${row.monthLabel}-${index}`}>
                                <td>{index + 1}</td>
                                <td>{row.monthLabel}</td>
                                <td>{formatCurrency(row.startValue)}</td>
                                <td>{formatCurrency(row.endValue)}</td>
                                <td className={row.pnl >= 0 ? "positive" : "negative"}>{formatCurrency(row.pnl)}</td>
                                <td className={row.roi >= 0 ? "positive" : "negative"}>{row.roi.toFixed(2)}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </section>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

const COMBINED_BACKTEST_CSS = `
.combined-backtest-page {
  min-height: 100vh;
  padding: 24px;
  background: var(--nx-surface);
}

.combined-shell {
  display: grid;
  gap: 22px;
}

.combined-card {
  background: var(--nx-card);
  border-radius: 14px;
  border: 1px solid var(--nx-border);
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.06);
  overflow: hidden;
}

.combined-strategy-stack {
  display: grid;
  gap: 18px;
}

.combined-strategy-stack-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.combined-strategy-stack-head h2 {
  margin: 0;
  font-size: 24px;
  font-weight: 800;
  color: var(--nx-heading);
}

.combined-strategy-stack-head p {
  margin: 6px 0 0;
  color: var(--nx-body);
  font-size: 13px;
}

.combined-add-btn {
  border: 0;
  border-radius: 999px;
  padding: 12px 22px;
  background: var(--nx-primary);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 10px 20px rgba(37, 99, 235, 0.18);
}

.combined-strategy-block {
  display: grid;
  gap: 10px;
}

.combined-strategy-label {
  color: var(--nx-heading);
  font-size: 18px;
  font-weight: 800;
  padding: 0 2px;
}

.combined-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 0;
}

.combined-card-head h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  color: var(--nx-heading);
}

.combined-card-head p {
  margin: 6px 0 0;
  color: var(--nx-body);
  font-size: 13px;
}

.combined-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}

.combined-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  padding: 18px 20px 22px;
}

.combined-field,
.combined-multi {
  display: grid;
  gap: 8px;
}

.combined-field.wide,
.combined-field.full,
.combined-toggle-row.full,
.combined-actions.full {
  grid-column: 1 / -1;
}

.combined-field label,
.combined-multi label {
  font-size: 13px;
  font-weight: 700;
  color: var(--nx-heading);
}

.combined-field input,
.combined-field select,
.combined-field textarea,
.combined-multi-trigger {
  width: 100%;
  border: 1px solid var(--nx-border);
  border-radius: 8px;
  background: var(--nx-card);
  color: var(--nx-heading);
  font-size: 14px;
  padding: 12px 14px;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.combined-field input:focus,
.combined-field select:focus,
.combined-field textarea:focus,
.combined-multi-trigger:focus {
  border-color: var(--nx-primary);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.combined-field textarea {
  min-height: 110px;
  resize: vertical;
}

.combined-toggle-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
}

.combined-toggle-row span {
  font-weight: 600;
  color: var(--nx-heading);
}

.combined-toggle {
  position: relative;
  width: 54px;
  height: 30px;
  border: 0;
  border-radius: 999px;
  background: var(--nx-surface-alt);
  cursor: pointer;
  transition: background 0.2s ease;
}

.combined-toggle span {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--nx-card);
  transition: transform 0.2s ease;
}

.combined-toggle.active {
  background: var(--nx-primary);
}

.combined-toggle.active span {
  transform: translateX(24px);
}

.combined-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 4px;
}

.combined-actions button {
  border: 0;
  border-radius: 999px;
  padding: 12px 24px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

.combined-actions .ghost {
  background: transparent;
  color: var(--nx-body);
}

.combined-actions .primary {
  background: var(--nx-primary);
  color: #fff;
  box-shadow: 0 10px 20px rgba(37, 99, 235, 0.18);
}

.combined-actions button:disabled,
.combined-add-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.combined-multi {
  position: relative;
}

.combined-multi-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: left;
  cursor: pointer;
  gap: 12px;
}

.combined-multi-trigger svg {
  width: 18px;
  height: 18px;
  color: var(--nx-primary);
  transition: transform 0.18s ease;
}

.combined-multi.open .combined-multi-trigger svg {
  transform: rotate(180deg);
}

.combined-multi-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 20;
  border-radius: 10px;
  border: 1px solid var(--nx-border);
  background: var(--nx-surface);
  box-shadow: 0 14px 34px rgba(15, 23, 42, 0.14);
  overflow: hidden;
}

.combined-multi-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  background: var(--nx-surface);
  font-size: 14px;
  font-weight: 600;
  color: var(--nx-heading);
}

.combined-multi-option.selected {
  background: var(--nx-surface-alt);
}

.combined-multi-option:hover {
  background: var(--nx-surface);
}

.combined-multi-option.selected:hover {
  background: var(--nx-surface-alt);
}

.combined-multi-option.sticky {
  position: sticky;
  top: 0;
  z-index: 1;
}

.combined-multi-option input {
  width: 16px;
  height: 16px;
  accent-color: var(--nx-primary);
}

.combined-multi-list {
  max-height: 220px;
  overflow: auto;
}

.combined-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 18px 20px 0;
}

.combined-tab {
  border: 1px solid var(--nx-border);
  background: var(--nx-surface);
  color: var(--nx-body);
  border-radius: 999px;
  padding: 10px 18px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.combined-tab.active {
  background: var(--nx-primary);
  color: #fff;
  border-color: var(--nx-primary);
}

.combined-metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  padding: 20px;
}

.combined-metric-card {
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.08);
}

.combined-metric-card strong {
  display: block;
  margin-top: 10px;
  font-size: 24px;
  line-height: 1.1;
  color: var(--nx-heading);
}

.combined-metric-label {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--nx-body);
}

.combined-metric-card.money { border-left: 4px solid var(--nx-primary); }
.combined-metric-card.trending { border-left: 4px solid #2ab673; }
.combined-metric-card.chart { border-left: 4px solid #d57ac7; }

.combined-breakups {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  gap: 20px;
  padding: 0 20px 20px;
}

.combined-breakup-card h3,
.combined-report-title {
  margin: 0 0 14px;
  color: #d57ac7;
  font-size: 20px;
  font-weight: 800;
}

.combined-chart-head {
  margin-bottom: 10px;
  color: var(--nx-heading);
  font-size: 18px;
  font-weight: 700;
}

.combined-report-section {
  padding: 0 20px 20px;
}

.combined-table-wrap {
  overflow-x: auto;
}

.combined-breakup-table,
.combined-year-table {
  width: 100%;
  border-collapse: collapse;
  text-align: center;
}

.combined-breakup-table th {
  background: #009c3b;
  color: #fff;
  padding: 8px 5px;
  font-size: 13px;
}

.combined-breakup-table td,
.combined-year-table td {
  border-bottom: 1px solid var(--nx-border);
  padding: 8px 6px;
}

.combined-report-title {
  background: #d57ac7;
  color: #fff;
  padding: 10px 14px;
  border-radius: 10px;
  margin: 0 0 10px;
}

.combined-year-head {
  background: var(--nx-primary);
  color: #fff;
  font-weight: 700;
  padding: 8px 14px;
  font-size: 15px;
  border-radius: 6px 6px 0 0;
  margin-top: 12px;
}

.combined-year-table th {
  background: var(--nx-primary);
  color: #fff;
  padding: 8px;
  font-size: 13px;
}

.year-cell {
  font-weight: 700;
  color: var(--nx-heading);
}

.positive {
  color: #009c3b;
  font-weight: 700;
}

.negative {
  color: #e53935;
  font-weight: 700;
}

@media (max-width: 1200px) {
  .combined-two-col,
  .combined-breakups,
  .combined-metrics-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .combined-backtest-page {
    padding: 16px;
  }

  .combined-strategy-stack-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .combined-grid {
    grid-template-columns: 1fr;
  }

  .combined-actions {
    justify-content: stretch;
    flex-wrap: wrap;
  }

  .combined-actions button,
  .combined-add-btn {
    width: 100%;
  }
}
`;
