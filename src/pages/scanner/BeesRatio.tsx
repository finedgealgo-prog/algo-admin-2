import { useEffect, useMemo, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { authFetch } from "../../utils/authGuard";
import { refreshScannerAccess } from "../../utils/scannerAccess";

const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || (import.meta.env.VITE_SIGMA_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");

type OptionItem = {
  label: string;
  value: string;
};

type FormState = {
  selectIndex: string;
  targetIndex: string;
  ratio: string;
  investmentCapital: string;
  rebalanceFrequency: string;
  rebalanceDate: string;
  alternativeRebalanceDay: string;
  startDate: string;
  endDate: string;
};

type Metrics = {
  invested_capital: number;
  final_capital: number;
  total_return: number;
  gagr: number;
  max_drawdown: number;
  total_trades: number;
  no_of_winners: number;
  no_of_losers: number;
  win_rate_percent: number;
  avg_winners_roi_percent: number;
  avg_losers_roi_percent: number;
  biggest_winner_roi_percent: number;
  biggest_winner_stock: string | null;
  biggest_winner_holding_days: number;
  biggest_winner_holding_start_date: string | null;
  biggest_winner_holding_end_date: string | null;
  biggest_winner_holding_buy_price: number | null;
  biggest_winner_holding_sell_price: number | null;
  biggest_loser_roi_percent: number;
  biggest_loser_stock: string | null;
  biggest_loser_holding_days: number;
  biggest_loser_holding_start_date: string | null;
  biggest_loser_holding_end_date: string | null;
  biggest_loser_holding_buy_price: number | null;
  biggest_loser_holding_sell_price: number | null;
  risk_reward: number | null;
  avg_trades_per_year: number;
  drawdown_start_date: string | null;
  drawdown_bottom_date: string | null;
  drawdown_recovery_date: string | null;
  drawdown_duration_days: number;
  drawdown_start_portfolio: number | null;
  drawdown_bottom_portfolio: number | null;
  drawdown_drop_amount: number | null;
  drawdown_drop_percent: number | null;
  total_switches: number;
  final_holding: string;
};

type EquityPoint = { date: string; portfolio: number; index: number };

type TradeRow = {
  date: string;
  action: "BUY" | "SELL";
  symbol: string;
  price: number;
  qty: number;
  cash_after: number;
  portfolio_value_after: number;
};

type ClosedTrade = {
  symbol: string;
  buy_date: string;
  sell_date: string;
  buy_price: number;
  sell_price: number;
  roi: number;
  holding_days: number;
};

type RatioCheckRow = {
  date: string;
  index_symbol: string;
  index_price: number;
  target_symbol: string;
  target_price: number;
  ratio: number;
  threshold: number;
  holding_before: string;
  action: string;
};

type BacktestResult = {
  status: string;
  metrics: Metrics;
  equity_curve_json: EquityPoint[];
  daily_drawdown_json?: Array<Record<string, unknown>>;
  trade_history: TradeRow[];
  closed_trades_json?: ClosedTrade[];
  rebalance_dates: string[];
  ratio_checks: RatioCheckRow[];
};

const REBALANCE_FREQUENCIES = [
  { value: "weekly", label: "Weekly" },
  { value: "bi-weekly", label: "Bi-Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "bi-monthly", label: "Bi-Monthly" },
];

const ALTERNATIVE_REBALANCE_DAYS = [
  { value: "next_day", label: "Next Day" },
  { value: "current_day", label: "Current Day" },
];

// Headline stat cards — the full metric set (matching run_backtest's metrics
// shape 1:1, see algo-backend/scanner-metrics.json) is all present on
// `result.metrics`; biggest-winner/loser and drawdown detail render as their
// own panels below instead of flooding this grid with all ~34 fields.
const METRIC_ORDER: Array<keyof Metrics> = [
  "invested_capital",
  "final_capital",
  "total_return",
  "gagr",
  "max_drawdown",
  "total_trades",
  "win_rate_percent",
  "risk_reward",
  "avg_trades_per_year",
  "total_switches",
  "final_holding",
];

const METRIC_LABELS: Partial<Record<keyof Metrics, string>> = {
  invested_capital: "Invested Capital",
  final_capital: "Final Capital",
  total_return: "Total Return",
  gagr: "CAGR",
  max_drawdown: "Max Drawdown",
  total_trades: "Total Trades",
  no_of_winners: "No. Of Winners",
  no_of_losers: "No. Of Losers",
  win_rate_percent: "Win Rate",
  avg_winners_roi_percent: "Avg. Winners ROI",
  avg_losers_roi_percent: "Avg. Losers ROI",
  risk_reward: "Risk To Reward",
  avg_trades_per_year: "Avg. Trades / Year",
  total_switches: "Total Switches",
  final_holding: "Final Holding",
};

const RUPEE_METRIC_KEYS = new Set<keyof Metrics>(["invested_capital", "final_capital"]);
const PERCENT_METRIC_KEYS = new Set<keyof Metrics>([
  "total_return", "gagr", "max_drawdown", "win_rate_percent",
  "avg_winners_roi_percent", "avg_losers_roi_percent",
]);
const PLAIN_NUMBER_METRIC_KEYS = new Set<keyof Metrics>(["total_trades", "avg_trades_per_year", "total_switches", "risk_reward"]);

function formatMetricValue(key: keyof Metrics, value: Metrics[keyof Metrics]) {
  if (value === null || value === undefined || value === "") {
    return "--";
  }
  if (key === "final_holding") {
    return String(value).toUpperCase();
  }
  if (RUPEE_METRIC_KEYS.has(key)) {
    return `₹${Number(value).toLocaleString("en-IN")}`;
  }
  if (PERCENT_METRIC_KEYS.has(key)) {
    return `${Number(value)}%`;
  }
  if (PLAIN_NUMBER_METRIC_KEYS.has(key)) {
    return String(value);
  }
  return String(value);
}

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createDefaultForm(): FormState {
  const endDate = new Date();
  const startDate = new Date(endDate);
  startDate.setFullYear(startDate.getFullYear() - 1);

  return {
    selectIndex: "",
    targetIndex: "GOLDBEES",
    ratio: "",
    investmentCapital: "1000000",
    rebalanceFrequency: "monthly",
    rebalanceDate: "1",
    alternativeRebalanceDay: "next_day",
    startDate: formatDateInput(startDate),
    endDate: formatDateInput(endDate),
  };
}

function normalizeIndexOptions(items: OptionItem[]) {
  const seen = new Set<string>();
  const beesOnly = items
    .map((item) => ({
      label: String(item.label || item.value || "").trim(),
      value: String(item.value || item.label || "").trim(),
    }))
    .filter((item) => item.label && item.value)
    .filter((item) => /bees/i.test(item.label) || /bees/i.test(item.value))
    .filter((item) => {
      const key = item.value.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort((left, right) => left.label.localeCompare(right.label));

  return beesOnly;
}

function buildEquityChart(equityCurve: EquityPoint[]) {
  const categories = equityCurve.map((point) => point.date);
  const options: ApexOptions = {
    chart: {
      height: 340,
      type: "area",
      background: "transparent",
      toolbar: { show: true, tools: { download: true, zoom: true, pan: true, reset: true } },
      zoom: { enabled: true },
      animations: { enabled: false },
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: [2, 2] },
    colors: ["#05a4bf", "#8b5cf6"],
    fill: { type: "gradient", gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02, stops: [0, 90, 100] } },
    xaxis: { type: "datetime", categories, labels: { datetimeUTC: false } },
    yaxis: { labels: { formatter: (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}` } },
    tooltip: {
      x: { format: "dd MMM yyyy" },
      y: { formatter: (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}` },
    },
    legend: { position: "top" },
    grid: { borderColor: "#e5edf5" },
  };
  const series = [
    { name: "Strategy", data: equityCurve.map((point) => point.portfolio) },
    { name: "Buy & Hold Index", data: equityCurve.map((point) => point.index) },
  ];
  return { options, series };
}

const scopedStyles = `
  * { box-sizing: border-box; }

  .eod-page {
    min-height: 100vh;
    padding: 24px;
    background: var(--nx-surface);
    color: var(--nx-heading);
  }

  .eod-shell {
    display: grid;
    gap: 16px;
    border-radius: 14px;
    background: var(--nx-surface);
    padding: 4px 0 12px;
  }

  .eod-card {
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 14px;
    background: var(--nx-card);
    box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }

  .eod-form-card {
    padding: 18px 18px 16px;
    overflow: visible;
  }

  .eod-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
  }

  .eod-title-wrap h3 {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--nx-heading);
  }

  .eod-title-wrap p {
    margin: 6px 0 0;
    color: var(--nx-body);
    font-size: 0.92rem;
  }

  .eod-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px;
    border-radius: 7px;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    background: var(--nx-surface);
    color: var(--nx-heading);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .eod-grid {
    display: grid;
    grid-template-columns: repeat(15, minmax(0, 1fr));
    gap: 14px;
    overflow: visible;
  }

  .eod-field {
    grid-column: span 3;
    min-width: 0;
  }

  .eod-field.eod-wide {
    grid-column: span 3;
  }

  .eod-field.eod-half {
    grid-column: span 3;
  }

  .eod-field.eod-small {
    grid-column: span 3;
  }

  .eod-field.eod-medium {
    grid-column: span 2;
  }

  .eod-field.eod-action {
    grid-column: span 3;
    align-self: end;
  }

  .eod-field label {
    display: block;
    margin: 0 0 8px;
    font-size: 0.83rem;
    font-weight: 700;
    color: var(--nx-heading);
  }

  .eod-required::after {
    content: "*";
    color: var(--nx-primary);
    margin-left: 2px;
  }

  .eod-input,
  .eod-select {
    width: 100%;
    border: 1px solid rgb(var(--nx-primary-rgb) / 0.45);
    border-radius: 7px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 10px 12px;
    font-size: 0.95rem;
    outline: none;
    transition: border-color .2s ease, box-shadow .2s ease, background .2s ease;
  }

  .eod-input:focus,
  .eod-select:focus {
    border-color: rgb(var(--nx-primary-rgb) / 0.45);
    box-shadow: 0 0 0 3px rgba(105, 187, 232, 0.18);
  }

  .eod-helper {
    margin-top: 4px;
    color: var(--nx-muted);
    font-size: 0.8rem;
  }

  .eod-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 0;
    height: 100%;
  }

  .eod-btn {
    border: 0;
    border-radius: 8px;
    padding: 10px 18px;
    font-size: 0.92rem;
    font-weight: 700;
    cursor: pointer;
    transition: transform .18s ease, box-shadow .18s ease, opacity .18s ease;
  }

  .eod-btn-primary {
    width: 100%;
    min-height: 42px;
    background: var(--nx-primary);
    color: #ffffff;
    box-shadow: 0 10px 22px rgba(18, 132, 208, 0.22);
  }

  .eod-btn-primary:hover {
    background: var(--nx-primary);
  }

  .eod-btn:disabled {
    opacity: 0.7;
    cursor: not-allowed;
    box-shadow: none;
  }

  .eod-error {
    margin-top: 14px;
    border: 1px solid rgb(239 68 68 / 0.35);
    border-radius: 10px;
    padding: 10px 12px;
    background: rgb(239 68 68 / 0.12);
    color: #b91c1c;
    font-size: 0.86rem;
  }

  .eod-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 16px 18px 0;
  }

  .eod-section-header h4 {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--nx-heading);
  }

  .eod-section-header span {
    color: var(--nx-body);
    font-size: 0.84rem;
  }

  .eod-section-body {
    padding: 16px 18px 18px;
  }

  .eod-summary-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
  }

  .eod-summary-card {
    border: 1px solid var(--nx-border);
    border-radius: 12px;
    background: var(--nx-card);
    padding: 14px;
  }

  .eod-summary-card span {
    display: block;
    color: var(--nx-body);
    font-size: 0.78rem;
    font-weight: 700;
    margin-bottom: 6px;
  }

  .eod-summary-card strong {
    display: block;
    color: var(--nx-heading);
    font-size: 0.95rem;
    font-weight: 700;
    word-break: break-word;
  }

  .eod-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--nx-border);
    border-radius: 12px;
  }

  .eod-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.86rem;
  }

  .eod-table thead th {
    text-align: left;
    padding: 10px 12px;
    background: var(--nx-surface);
    color: var(--nx-heading);
    font-weight: 700;
    white-space: nowrap;
    border-bottom: 1px solid var(--nx-border);
  }

  .eod-table tbody td {
    padding: 9px 12px;
    border-bottom: 1px solid var(--nx-border);
    white-space: nowrap;
    color: var(--nx-heading);
  }

  .eod-table tbody tr:last-child td {
    border-bottom: none;
  }

  .eod-table .eod-action-buy {
    color: #0f9d58;
    font-weight: 700;
  }

  .eod-table .eod-action-sell {
    color: #d93025;
    font-weight: 700;
  }

  .eod-empty {
    padding: 18px;
    text-align: center;
    color: var(--nx-body);
    font-size: 0.88rem;
  }

  @media (max-width: 1200px) {
    .eod-grid {
      grid-template-columns: repeat(10, minmax(0, 1fr));
    }

    .eod-field,
    .eod-field.eod-wide,
    .eod-field.eod-half,
    .eod-field.eod-small,
    .eod-field.eod-medium,
    .eod-field.eod-action {
      grid-column: span 5;
    }

    .eod-summary-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 768px) {
    .eod-page {
      padding: 16px;
    }

    .eod-topbar {
      flex-direction: column;
      align-items: flex-start;
    }

    .eod-grid,
    .eod-summary-grid {
      grid-template-columns: 1fr;
    }

    .eod-field,
    .eod-field.eod-wide,
    .eod-field.eod-half,
    .eod-field.eod-small,
    .eod-field.eod-medium,
    .eod-field.eod-action {
      grid-column: span 1;
    }

    .eod-actions {
      justify-content: stretch;
    }

    .eod-btn-primary {
      width: 100%;
    }
  }
`;

export default function BeesRatioPage() {
  const [form, setForm] = useState<FormState>(() => createDefaultForm());
  const [indexOptions, setIndexOptions] = useState<OptionItem[]>([]);
  const [loadingIndexes, setLoadingIndexes] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);

  useEffect(() => {
    let active = true;

    const loadIndexes = async () => {
      setLoadingIndexes(true);
      setError("");
      try {
        const response = await fetch(`${SIGMA_API_BASE}/indexes`);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error((json && (json.detail || json.message)) || "Unable to load bees indexes.");
        }

        if (!active) {
          return;
        }

        const items = Array.isArray(json?.items) ? json.items : Array.isArray(json) ? json : [];
        const normalized = normalizeIndexOptions(items);
        setIndexOptions(normalized);
        setForm((current) => ({
          ...current,
          selectIndex: current.selectIndex || normalized[0]?.value || "",
        }));
      } catch (fetchError) {
        if (!active) {
          return;
        }
        setIndexOptions([]);
        setError(fetchError instanceof Error ? fetchError.message : "Unable to load bees indexes.");
      } finally {
        if (active) {
          setLoadingIndexes(false);
        }
      }
    };

    loadIndexes();

    return () => {
      active = false;
    };
  }, []);

  const targetOptions = useMemo<OptionItem[]>(() => [{ label: "GOLDBEES", value: "GOLDBEES" }], []);

  const canSubmit = Boolean(
    form.selectIndex &&
      form.targetIndex &&
      form.ratio &&
      form.investmentCapital &&
      form.rebalanceFrequency &&
      form.rebalanceDate &&
      form.alternativeRebalanceDay &&
      form.startDate &&
      form.endDate
  );

  function updateField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit) {
      setError("All required fields must be filled.");
      return;
    }

    if (form.startDate > form.endDate) {
      setError("Start date should be earlier than or equal to end date.");
      return;
    }

    setError("");
    setSubmitting(true);
    setResult(null);

    try {
      // signed in: each backtest uses 1 of the user's daily credits (scanner/credits.py)
      const response = await authFetch(`${SIGMA_API_BASE}/bees_ratio_backtest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          index: form.selectIndex,
          target_index: form.targetIndex.toLowerCase() === "goldbees" ? "gold_bees" : form.targetIndex,
          ratio: Number(form.ratio),
          starting_capital: Number(form.investmentCapital),
          rebalance_frequency: form.rebalanceFrequency,
          rebalance_date: Number(form.rebalanceDate),
          alternative_rebalance_day: form.alternativeRebalanceDay,
          start_date: form.startDate,
          end_date: form.endDate,
        }),
      });
      void refreshScannerAccess();
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Backtest failed.");
      }
      setResult(json as BacktestResult);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Backtest failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const chart = useMemo(() => (result ? buildEquityChart(result.equity_curve_json) : null), [result]);

  return (
    <>
      <PageMeta title="FinEdge Scanner | Bees Ratio" description="Run a two-asset bees ratio rotation backtest in the scanner workspace." />
      <style>{scopedStyles}</style>

      <div className="eod-page">
        <PageBreadcrumb pageTitle="Bees Ratio" />

        <div className="eod-shell">
          <section className="eod-card eod-form-card">
            <div className="eod-topbar">
              <div className="eod-title-wrap">
                <h3>finEdge Scanner</h3>
                <p>Bees ratio rotation backtest — switches between index and target index on rebalance dates based on the price ratio.</p>
              </div>
              <div className="eod-chip">
                <span>{loadingIndexes ? "Loading bees indexes..." : `${indexOptions.length} bees index option${indexOptions.length === 1 ? "" : "s"}`}</span>
              </div>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="eod-grid">
                <div className="eod-field eod-small">
                  <label className="eod-required">Select Index</label>
                  <select className="eod-input" value={form.selectIndex} onChange={(event) => updateField("selectIndex", event.target.value)} disabled={loadingIndexes}>
                    <option value="">Select Index</option>
                    {indexOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="eod-field eod-small">
                  <label className="eod-required">Target Index</label>
                  <select className="eod-input" value={form.targetIndex} onChange={(event) => updateField("targetIndex", event.target.value)}>
                    {targetOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="eod-field eod-medium">
                  <label className="eod-required">Ratio</label>
                  <input
                    className="eod-input"
                    type="number"
                    step="0.01"
                    placeholder="Enter ratio"
                    value={form.ratio}
                    onChange={(event) => updateField("ratio", event.target.value)}
                  />
                </div>

                <div className="eod-field eod-medium">
                  <label className="eod-required">Investment Capital</label>
                  <input
                    className="eod-input"
                    type="number"
                    step="1000"
                    placeholder="1000000"
                    value={form.investmentCapital}
                    onChange={(event) => updateField("investmentCapital", event.target.value)}
                  />
                </div>

                <div className="eod-field eod-small">
                  <label className="eod-required">Rebalance Frequency</label>
                  <select className="eod-input" value={form.rebalanceFrequency} onChange={(event) => updateField("rebalanceFrequency", event.target.value)}>
                    {REBALANCE_FREQUENCIES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="eod-field eod-medium">
                  <label className="eod-required">Rebalance Date</label>
                  <input
                    className="eod-input"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="Day of month (1-31) or weekday (1=Mon..5=Fri)"
                    value={form.rebalanceDate}
                    onChange={(event) => updateField("rebalanceDate", event.target.value)}
                  />
                  <div className="eod-helper">Monthly/Bi-Monthly: day of month. Weekly/Bi-Weekly: 1=Mon...5=Fri.</div>
                </div>

                <div className="eod-field eod-small">
                  <label className="eod-required">Alternative Rebalance Day</label>
                  <select className="eod-input" value={form.alternativeRebalanceDay} onChange={(event) => updateField("alternativeRebalanceDay", event.target.value)}>
                    {ALTERNATIVE_REBALANCE_DAYS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="eod-field eod-medium">
                  <label className="eod-required">Start Date</label>
                  <input className="eod-input" type="date" value={form.startDate} onChange={(event) => updateField("startDate", event.target.value)} />
                </div>

                <div className="eod-field eod-medium">
                  <label className="eod-required">End Date</label>
                  <input className="eod-input" type="date" value={form.endDate} onChange={(event) => updateField("endDate", event.target.value)} />
                </div>

                <div className="eod-field eod-action">
                  <label>&nbsp;</label>
                  <div className="eod-actions">
                    <button type="submit" className="eod-btn eod-btn-primary" disabled={loadingIndexes || submitting}>
                      {submitting ? "Running Backtest..." : "Run Backtest"}
                    </button>
                  </div>
                </div>
              </div>

              <div className="eod-helper">Current scanner API response-la `BEES` match aagura names mattum list pannrom.</div>
            </form>

            {error ? <div className="eod-error">{error}</div> : null}
          </section>

          {result ? (
            <>
              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>BACKTEST RESULTS</h4>
                  <span>{form.selectIndex} vs {form.targetIndex} · ratio threshold {form.ratio}</span>
                </div>
                <div className="eod-section-body">
                  <div className="eod-summary-grid">
                    {METRIC_ORDER.map((key) => (
                      <div className="eod-summary-card" key={key}>
                        <span>{METRIC_LABELS[key] ?? key}</span>
                        <strong>{formatMetricValue(key, result.metrics[key])}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>BIGGEST WINNER / LOSER</h4>
                  <span>Round-trip trade with the best and worst ROI</span>
                </div>
                <div className="eod-section-body">
                  <div className="eod-summary-grid">
                    <div className="eod-summary-card">
                      <span>Biggest Winner</span>
                      <strong>
                        {result.metrics.biggest_winner_stock
                          ? `${result.metrics.biggest_winner_stock} · +${result.metrics.biggest_winner_roi_percent}%`
                          : "--"}
                      </strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Winner Holding</span>
                      <strong>
                        {result.metrics.biggest_winner_holding_start_date
                          ? `${result.metrics.biggest_winner_holding_start_date} → ${result.metrics.biggest_winner_holding_end_date} (${result.metrics.biggest_winner_holding_days}d)`
                          : "--"}
                      </strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Biggest Loser</span>
                      <strong>
                        {result.metrics.biggest_loser_stock
                          ? `${result.metrics.biggest_loser_stock} · ${result.metrics.biggest_loser_roi_percent}%`
                          : "--"}
                      </strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Loser Holding</span>
                      <strong>
                        {result.metrics.biggest_loser_holding_start_date
                          ? `${result.metrics.biggest_loser_holding_start_date} → ${result.metrics.biggest_loser_holding_end_date} (${result.metrics.biggest_loser_holding_days}d)`
                          : "--"}
                      </strong>
                    </div>
                  </div>
                </div>
              </section>

              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>DRAWDOWN DETAIL</h4>
                  <span>Largest peak-to-trough decline in the strategy's portfolio value</span>
                </div>
                <div className="eod-section-body">
                  <div className="eod-summary-grid">
                    <div className="eod-summary-card">
                      <span>Peak → Bottom</span>
                      <strong>{result.metrics.drawdown_start_date ?? "--"} → {result.metrics.drawdown_bottom_date ?? "--"}</strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Drop</span>
                      <strong>
                        {result.metrics.drawdown_drop_amount !== null
                          ? `₹${result.metrics.drawdown_drop_amount.toLocaleString("en-IN")} (${result.metrics.drawdown_drop_percent}%)`
                          : "--"}
                      </strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Duration</span>
                      <strong>{result.metrics.drawdown_duration_days} days</strong>
                    </div>
                    <div className="eod-summary-card">
                      <span>Recovered By</span>
                      <strong>{result.metrics.drawdown_recovery_date ?? "Not yet recovered"}</strong>
                    </div>
                  </div>
                </div>
              </section>

              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>RATIO CHECK LOG</h4>
                  <span>Every rebalance date checked · formula: {form.selectIndex} price ÷ {form.targetIndex} price</span>
                </div>
                <div className="eod-section-body">
                  {result.ratio_checks.length ? (
                    <div className="eod-table-wrap">
                      <table className="eod-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>{`Index (${result.ratio_checks[0]?.index_symbol ?? "index"}) Price`}</th>
                            <th>{`Target (${result.ratio_checks[0]?.target_symbol ?? "target"}) Price`}</th>
                            <th>Ratio = Index ÷ Target</th>
                            <th>Threshold</th>
                            <th>Holding Before</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.ratio_checks.map((row, index) => (
                            <tr key={`${row.date}-${index}`}>
                              <td>{row.date}</td>
                              <td>₹{row.index_price.toLocaleString("en-IN")}</td>
                              <td>₹{row.target_price.toLocaleString("en-IN")}</td>
                              <td>
                                {row.index_price.toLocaleString("en-IN")} ÷ {row.target_price.toLocaleString("en-IN")} = <strong>{row.ratio}</strong>
                              </td>
                              <td>{row.threshold}</td>
                              <td>{row.holding_before}</td>
                              <td className={row.action === "NO_ACTION" ? "" : "eod-action-buy"}>{row.action}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="eod-empty">No rebalance dates fell inside this date range.</div>
                  )}
                </div>
              </section>

              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>EQUITY CURVE</h4>
                  <span>Strategy vs Buy &amp; Hold {form.selectIndex}</span>
                </div>
                <div className="eod-section-body">
                  {chart ? <Chart options={chart.options} series={chart.series} type="area" height={340} /> : null}
                </div>
              </section>

              <section className="eod-card">
                <div className="eod-section-header">
                  <h4>TRADE LOG</h4>
                  <span>{result.trade_history.length} switch event{result.trade_history.length === 1 ? "" : "s"}</span>
                </div>
                <div className="eod-section-body">
                  {result.trade_history.length ? (
                    <div className="eod-table-wrap">
                      <table className="eod-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Action</th>
                            <th>Symbol</th>
                            <th>Price</th>
                            <th>Qty</th>
                            <th>Cash After</th>
                            <th>Portfolio Value After</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.trade_history.map((trade, index) => (
                            <tr key={`${trade.date}-${trade.action}-${trade.symbol}-${index}`}>
                              <td>{trade.date}</td>
                              <td className={trade.action === "BUY" ? "eod-action-buy" : "eod-action-sell"}>{trade.action}</td>
                              <td>{trade.symbol}</td>
                              <td>₹{trade.price.toLocaleString("en-IN")}</td>
                              <td>{trade.qty.toLocaleString("en-IN")}</td>
                              <td>₹{trade.cash_after.toLocaleString("en-IN")}</td>
                              <td>₹{trade.portfolio_value_after.toLocaleString("en-IN")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="eod-empty">No switches happened in this date range — the ratio never crossed the threshold on a rebalance date.</div>
                  )}
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
