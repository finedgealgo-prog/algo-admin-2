import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { Link } from "react-router";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";

const SCANNER_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const REFRESH_OPTIONS = [
  { value: 20, label: "20 Sec" },
  { value: 30, label: "30 Sec" },
  { value: 60, label: "60 Sec" },
];
const PAGE_SIZE_OPTIONS = [5, 10, 15, 50, 100];

type PortfolioMeta = Record<string, unknown>;

type InvestmentRow = Record<string, unknown> & {
  _id?: string;
  kite_token?: string | number;
  dhan_token?: string | number;
  token?: string | number;
  tokens?: string | number;
  instrument_token?: string | number;
  exchange_token?: string | number;
  symbol?: string;
  company_name?: string;
  sector?: string;
  universe?: string;
  indentification?: string;
  entry_date?: string;
  exit_date?: string;
  primary_exit_date?: string;
  secondary_exit_date?: string;
  exit_type?: string;
  entry_price?: number | string;
  exit_price?: number | string;
  investment_amount?: number | string;
  ltp?: number | string;
  overall_pnl_amount?: number | string;
  overall_pnl_percent?: number | string;
  today_pnl?: number | string;
  today_change?: number | string;
  position_status?: number | string;
  position_qty?: number | string;
  exited_qty?: number | string;
  exit_qty?: number | string;
  qty?: number | string;
  quantity?: number | string;
  yesterday_close?: number | string;
  rank?: number | string;
  score?: number | string;
};

type PortfolioDetail = {
  portfolio_id?: string;
  portfolio_name?: string;
  strategy_name?: string;
  description?: string;
  created_at?: string;
  total_stocks?: number | string;
  holdings?: number | string;
  investment_value?: number | string;
  current_investment?: number | string;
  current_value?: number | string;
  idle_cash?: number | string;
  day_returns?: number | string;
  day_returns_value?: number | string;
  day_returns_percent?: number | string;
  realized_returns?: number | string;
  realized_returns_value?: number | string;
  unrealized_returns?: number | string;
  unrealized_returns_value?: number | string;
  returns?: number | string;
  return_pct?: number | string;
  returns_percent?: number | string;
  total_returns_value?: number | string;
  total_returns_percent?: number | string;
  formula?: string;
  strategy_index?: string[] | string;
  sector?: string[] | string;
  starting_capital?: number | string;
  entry_rank?: number | string;
  exit_rank?: number | string;
  entry_rank_1?: number | string;
  exit_rank_1?: number | string;
  rebalance_frequency?: string;
  rebalance_date?: string | number;
  rebalance_frequency_1?: string;
  rebalance_date_1?: string | number;
  alternative_rebalance_days?: string[] | string;
  position_sizing?: string;
  uncorrelated_asset_status?: boolean;
  uncorrelated_asset_allocation?: number | string;
  uncorrelated_asset_type?: string;
  formula_1?: string;
  score_model?: string;
  investments?: InvestmentRow[];
  portfolio?: PortfolioMeta;
  broker?: string;
};

type ScoreRow = Record<string, unknown> & {
  rank?: number;
  Rank?: number;
  universe?: string;
  symbol?: string;
  sector?: string;
  last_price?: number;
  score?: number;
  perf_1M?: number;
  perf_3M?: number;
  perf_6M?: number;
  perf_1Y?: number;
  vol_1M?: number;
  vol_3M?: number;
  vol_6M?: number;
  vol_1Y?: number;
};

type InvestmentSuggestion = {
  Investment: number;
  last_price: number;
  qty: number;
  rank: number;
  universe: string;
  sector: string;
  score: number;
  symbol: string;
  amount: number;
  perf_1M: number;
  perf_3M: number;
  perf_6M: number;
  perf_1Y: number;
  vol_1M: number;
  vol_3M: number;
  vol_6M: number;
  vol_1Y: number;
};

type CapitalSummary = {
  total_capital: number;
  used_capital: number;
  remaining_capital: number;
};

type PendingActionState = {
  title: string;
  message: string;
  endpoint: string;
  successMessage: (json: Record<string, unknown>) => string;
};

type RebalanceExitStock = {
  symbol: string;
  entry_price: number;
  exit_price: number;
  exit_qty: number;
  entry_value: number;
  exit_value: number;
  realized_profit: number;
};

type RebalanceNewStock = {
  symbol: string;
  rank: number;
  sector: string;
  entry_price: number;
  qty: number;
  investment_amount: number;
  score: number;
};

type RebalanceResult = {
  total_realized_profit: number;
  exit_stock_value: number;
  remaining_capital_after: number;
  new_buy_amount: number;
  exited_stocks: RebalanceExitStock[];
  new_stocks: RebalanceNewStock[];
};

const UPDATE_INVESTMENTS_CONFIRM_ENDPOINT = "__custom_update_investments__";

type SummaryMetrics = {
  totalHoldings: number;
  currentInvestment: number;
  currentValue: number;
  totalReturnsValue: number;
  totalReturnsPercent: number;
  dayReturnsValue: number;
  dayReturnsPercent: number;
  realizedReturnsValue: number;
  realizedReturnsPercent: number;
  unrealizedReturnsValue: number;
  unrealizedReturnsPercent: number;
};

type SortState = {
  key: string;
  direction: "asc" | "desc";
} | null;

type HoldingsColumn<Row> = {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  searchable?: boolean;
  formatter?: (row: Row, index: number) => ReactNode;
};

type TableOptions = {
  rowSelectable: boolean;
  hideRowSelectionCheckbox: boolean;
  multiSelectable: boolean;
  showToolbar: boolean;
  columnHideable: boolean;
  columnSortable: boolean;
  columnPinnable: boolean;
  rowHover: boolean;
  rowStriped: boolean;
  showPaginator: boolean;
  loadingStatus: boolean;
  columnResizable: boolean;
};

const DEFAULT_TABLE_OPTIONS: TableOptions = {
  rowSelectable: true,
  hideRowSelectionCheckbox: false,
  multiSelectable: true,
  showToolbar: true,
  columnHideable: true,
  columnSortable: true,
  columnPinnable: true,
  rowHover: true,
  rowStriped: true,
  showPaginator: true,
  loadingStatus: false,
  columnResizable: false,
};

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

function toNumber(value: unknown, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function formatCurrency(value: unknown) {
  const amount = toNumber(value);
  return `₹ ${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPercent(value: unknown) {
  return `${toNumber(value).toFixed(2)}%`;
}

function formatInteger(value: unknown) {
  return Math.round(toNumber(value)).toLocaleString("en-IN");
}

function formatDate(value: unknown) {
  if (!value) return "N/A";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatDateOnly(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

type TrendEquityPoint = {
  date: string;
  portfolio: number;
  index: number;
  cumulative_pnl: number;
};

type MonthlyRoiItem = {
  month: string;
  Monthly_ROI_Pct: number;
  Start_Value?: number;
  End_Value?: number;
};

type TrendLegSummary = {
  symbol?: string;
  roi_percent?: number;
  buy_price?: number;
  sell_price?: number;
  start_date?: string;
  end_date?: string;
  holding_days?: number;
};

type TrendMetrics = {
  invested_capital?: number;
  current_capital?: number;
  total_return_percent?: number;
  cagr_percent?: number;
  max_drawdown_percent?: number;
  max_drawdown_date?: string | null;
  win_rate_percent?: number;
  avg_winners_roi_percent?: number;
  avg_losers_roi_percent?: number;
  total_trades?: number;
  avg_trades_per_year?: number;
  risk_reward?: number | null;
  biggest_winner?: TrendLegSummary | null;
  biggest_loser?: TrendLegSummary | null;
};

type PortfolioTrendResponse = {
  strategy_id?: string;
  portfolio_name?: string;
  starting_capital?: number;
  current_cumulative_pnl?: number;
  positions_count?: number;
  equity_curve?: TrendEquityPoint[];
  monthly_breakup?: MonthlyRoiItem[];
  metrics?: TrendMetrics;
};

const TREND_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type TrendMonthDetail = { cc: number; op: number; pnl: number };

function buildTrendMonthlyGrid(monthlyBreakup: MonthlyRoiItem[] | undefined, startingCapital: number) {
  const dataMap: Record<string, Record<number, number>> = {};
  const detailMap: Record<string, Record<number, TrendMonthDetail>> = {};
  const years: string[] = [];

  (monthlyBreakup || []).forEach((item) => {
    const parts = String(item.month || "").split("-");
    if (parts.length !== 2) return;
    const year = parts[0];
    const month = Number(parts[1]);
    if (!dataMap[year]) {
      dataMap[year] = {};
      detailMap[year] = {};
      years.push(year);
    }
    dataMap[year][month] = toNumber(item.Monthly_ROI_Pct);
    const startVal = toNumber(item.Start_Value);
    const endVal = toNumber(item.End_Value);
    detailMap[year][month] = {
      cc: startVal,
      op: startVal - startingCapital,
      pnl: endVal - startVal,
    };
  });

  years.sort((left, right) => Number(left) - Number(right));
  return { dataMap, detailMap, years };
}

function buildPortfolioTrendChart(equityCurve: TrendEquityPoint[]) {
  const cumulativePnl = equityCurve.map((point) => toNumber(point.cumulative_pnl));
  const pnlSeries = equityCurve.map((point, i) => ({ x: point.date, y: cumulativePnl[i] }));
  const isNetPositive = (cumulativePnl[cumulativePnl.length - 1] ?? 0) >= 0;
  const lineColor = isNetPositive ? "#10b981" : "#ef4444";
  const pnlMin = cumulativePnl.length ? Math.min(...cumulativePnl, 0) : 0;
  const pnlMax = cumulativePnl.length ? Math.max(...cumulativePnl, 0) : 0;
  const pad = Math.max((pnlMax - pnlMin) * 0.1, 1);

  const options: ApexOptions = {
    chart: {
      height: 380,
      type: "area",
      background: "transparent",
      toolbar: { show: true, tools: { download: true, zoom: true, pan: true, reset: true } },
      zoom: { enabled: true },
      animations: { enabled: false },
    },
    dataLabels: { enabled: false },
    stroke: { curve: "smooth", width: 2 },
    colors: [lineColor],
    series: [{ name: "Cumulative P&L", data: pnlSeries }],
    xaxis: {
      type: "datetime",
      labels: { datetimeUTC: false, style: { colors: "#555", fontSize: "11px" } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        formatter: (value) => `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
        style: { colors: "#555", fontSize: "11px" },
      },
      min: Math.floor(pnlMin - pad),
      max: Math.ceil(pnlMax + pad),
    },
    annotations: {
      yaxis: [
        {
          y: 0,
          borderColor: "#888",
          borderWidth: 1.5,
          strokeDashArray: 5,
          label: {
            text: "Break-even",
            borderColor: "#888",
            position: "left",
            offsetX: 12,
            style: { color: "#555", fontSize: "11px", background: "#f5f5f5" },
          },
        },
      ],
    },
    fill: {
      type: "gradient",
      gradient: {
        type: "vertical",
        shadeIntensity: 0,
        colorStops: [
          [
            { offset: 0, color: lineColor, opacity: 0.35 },
            { offset: 100, color: lineColor, opacity: 0.02 },
          ],
        ] as any,
      },
    },
    grid: { borderColor: "#e9ecef", strokeDashArray: 4 },
    legend: { show: false },
    title: {
      text: "Daily P&L",
      align: "left",
      style: { color: "#2a2a2a", fontWeight: "bold", fontSize: "16px" },
    },
    tooltip: {
      shared: true,
      intersect: false,
      x: { format: "dd MMM yyyy" },
      custom: ({ dataPointIndex }) => {
        const pnl = cumulativePnl[dataPointIndex] ?? 0;
        return `
          <div style="min-width:200px;padding:14px 16px;background:var(--nx-card);border:1px solid var(--nx-border);border-radius:14px;box-shadow:0 12px 32px rgba(15,23,42,0.12);">
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:6px;">
              Cumulative P&amp;L: <span style="color:${pnl >= 0 ? "#10b981" : "#ef4444"};font-weight:700;">₹${pnl.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>
            </div>
          </div>
        `;
      },
    },
  };

  return { options, series: options.series || [] };
}

function formatTextList(value: unknown) {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item ?? "").trim()).filter(Boolean);
    return items.length ? items.join(", ") : "N/A";
  }
  const text = String(value ?? "").trim();
  return text || "N/A";
}

function getQuantity(row: InvestmentRow) {
  return toNumber(row.position_qty ?? row.qty ?? row.quantity);
}

function getHoldingToken(row: InvestmentRow, broker?: string) {
  const token = broker === "dhan"
    ? (row.dhan_token ?? row.kite_token ?? row.token ?? row.tokens ?? row.instrument_token ?? row.exchange_token)
    : (row.kite_token ?? row.token ?? row.tokens ?? row.instrument_token ?? row.exchange_token);
  return String(token ?? "").trim();
}

function getExitedQuantity(row: InvestmentRow) {
  return toNumber(row.exited_qty ?? row.exit_qty ?? row.position_qty ?? row.qty ?? row.quantity);
}

function getExitedRowPnl(row: InvestmentRow) {
  if (row.exit_overall_pnl_amount !== undefined && row.exit_overall_pnl_amount !== null) {
    return toNumber(row.exit_overall_pnl_amount);
  }
  return toNumber(row.overall_pnl_amount);
}

function getExitedRowInvestedCapital(row: InvestmentRow) {
  const entryPrice = toNumber(row.entry_price);
  const qty = getExitedQuantity(row);
  return entryPrice * qty;
}

function isSameDate(dateA: Date, dateB: unknown) {
  if (!dateB) return false;
  const a = new Date(dateA).toDateString();
  const b = new Date(String(dateB)).toDateString();
  return a === b;
}

function rankValue(row: ScoreRow) {
  return toNumber(row.rank ?? row.Rank, Number.MAX_SAFE_INTEGER);
}

function computeSummary(portfolio: PortfolioDetail | null, activeHoldings: InvestmentRow[], exitedHoldings: InvestmentRow[], now: Date) {
  const metrics: SummaryMetrics = {
    totalHoldings: activeHoldings.length,
    currentInvestment: 0,
    currentValue: 0,
    totalReturnsValue: 0,
    totalReturnsPercent: 0,
    dayReturnsValue: 0,
    dayReturnsPercent: 0,
    realizedReturnsValue: 0,
    realizedReturnsPercent: 0,
    unrealizedReturnsValue: 0,
    unrealizedReturnsPercent: 0,
  };

  activeHoldings.forEach((stock) => {
    const entryPrice = toNumber(stock.entry_price);
    const qty = getQuantity(stock);
    const ltp = toNumber(stock.ltp, entryPrice);
    const close = toNumber(stock.yesterday_close, ltp);
    // Entered today: nothing moved "since yesterday's close" yet from this
    // position's point of view, so day P&L must match the table's own
    // since-entry figure (see showOverallAsDay below) — otherwise the card
    // shows a move the row-level P&L doesn't, which looks contradictory.
    const sinceEntryToday = isSameDate(now, stock.entry_date);
    const dayPnl = sinceEntryToday ? (ltp - entryPrice) * qty : (ltp - close) * qty;

    metrics.currentInvestment += entryPrice * qty;
    metrics.currentValue += ltp * qty;
    metrics.dayReturnsValue += dayPnl;
  });

  const unrealizedReturnsValue = metrics.currentValue - metrics.currentInvestment;
  metrics.dayReturnsPercent =
    metrics.currentValue > 0 ? (metrics.dayReturnsValue / metrics.currentValue) * 100 : 0;

  let realizedTotal = 0;
  let realizedInvested = 0;
  exitedHoldings.forEach((stock) => {
    realizedTotal += getExitedRowPnl(stock);
    realizedInvested += getExitedRowInvestedCapital(stock);
  });

  const totalCapital = toNumber(portfolio?.starting_capital, 1_000_000);

  metrics.realizedReturnsValue = realizedTotal;
  metrics.realizedReturnsPercent = totalCapital > 0 ? (realizedTotal / totalCapital) * 100 : 0;
  metrics.totalReturnsValue = unrealizedReturnsValue + realizedTotal;

  const totalInvested = metrics.currentInvestment + realizedInvested;
  metrics.totalReturnsPercent = totalInvested > 0 ? (metrics.totalReturnsValue / totalInvested) * 100 : 0;
  metrics.unrealizedReturnsValue = toNumber(portfolio?.unrealized_returns_value, unrealizedReturnsValue);
  metrics.unrealizedReturnsPercent = totalInvested > 0 ? (metrics.unrealizedReturnsValue / totalInvested) * 100 : 0;

  return metrics;
}

function applyLiveQuotesToDetail(portfolio: PortfolioDetail, quotes: Record<string, number>): PortfolioDetail {
  const investments = Array.isArray(portfolio.investments) ? portfolio.investments : [];
  let currentInvestment = 0;
  let currentValue = 0;
  let dayReturnsValue = 0;
  let unrealizedReturnsValue = 0;

  const nextInvestments = investments.map((investment) => {
    if (toNumber(investment.position_status, 1) !== 1) {
      return investment;
    }

    const entryPrice = toNumber(investment.entry_price);
    const qty = getQuantity(investment);
    const token = getHoldingToken(investment, portfolio.broker);
    const liveLtp = toNumber(quotes[token], toNumber(investment.ltp, entryPrice));
    const close = toNumber(investment.yesterday_close, liveLtp);
    const overallPnlAmount = (liveLtp - entryPrice) * qty;
    const overallPnlPercent = entryPrice > 0 ? ((liveLtp - entryPrice) / entryPrice) * 100 : 0;
    const todayPnl = (liveLtp - close) * qty;
    const todayChange = close > 0 ? ((liveLtp - close) / close) * 100 : 0;

    currentInvestment += entryPrice * qty;
    currentValue += liveLtp * qty;
    dayReturnsValue += todayPnl;
    unrealizedReturnsValue += overallPnlAmount;

    if (!token || !Number.isFinite(liveLtp) || liveLtp <= 0) {
      return investment;
    }

    return {
      ...investment,
      ltp: Number(liveLtp.toFixed(2)),
      overall_pnl_amount: Number(overallPnlAmount.toFixed(2)),
      overall_pnl_percent: Number(overallPnlPercent.toFixed(2)),
      today_pnl: Number(todayPnl.toFixed(2)),
      today_change: Number(todayChange.toFixed(2)),
    };
  });

  const realizedReturnsValue = toNumber(portfolio.realized_returns_value ?? portfolio.realized_returns);
  const totalReturnsValue = realizedReturnsValue + unrealizedReturnsValue;
  const dayReturnsPercent = currentValue > 0 ? (dayReturnsValue / currentValue) * 100 : 0;
  const totalReturnsPercent = currentInvestment > 0 ? (totalReturnsValue / currentInvestment) * 100 : 0;

  return {
    ...portfolio,
    investments: nextInvestments,
    current_investment: Number(currentInvestment.toFixed(2)),
    investment_value: Number(currentInvestment.toFixed(2)),
    current_value: Number(currentValue.toFixed(2)),
    day_returns: Number(dayReturnsValue.toFixed(2)),
    day_returns_value: Number(dayReturnsValue.toFixed(2)),
    day_returns_percent: Number(dayReturnsPercent.toFixed(2)),
    unrealized_returns: Number(unrealizedReturnsValue.toFixed(2)),
    unrealized_returns_value: Number(unrealizedReturnsValue.toFixed(2)),
    returns: Number(totalReturnsValue.toFixed(2)),
    total_returns_value: Number(totalReturnsValue.toFixed(2)),
    return_pct: Number(totalReturnsPercent.toFixed(2)),
    returns_percent: Number(totalReturnsPercent.toFixed(2)),
    total_returns_percent: Number(totalReturnsPercent.toFixed(2)),
  };
}

function getStringValue(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function compareValues(left: unknown, right: unknown) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }
  return getStringValue(left).localeCompare(getStringValue(right), undefined, { sensitivity: "base", numeric: true });
}

function getTableRowId(row: Record<string, unknown>) {
  return Object.values(row).map((value) => getStringValue(value)).join("|");
}

function HoldingsDataTable<Row extends Record<string, unknown>>({
  title,
  rows,
  columns,
  searchPlaceholder,
}: {
  title: string;
  rows: Row[];
  columns: HoldingsColumn<Row>[];
  searchPlaceholder: string;
}) {
  const [options, setOptions] = useState<TableOptions>(DEFAULT_TABLE_OPTIONS);
  const [searchText, setSearchText] = useState("");
  const [sortState, setSortState] = useState<SortState>(null);
  const [pageSize, setPageSize] = useState(15);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [visibleColumns, setVisibleColumns] = useState<string[]>(() => columns.map((column) => column.key));
  const deferredSearch = useDeferredValue(searchText);

  const filteredRows = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      columns.some((column) => {
        if (column.searchable === false) return false;
        return getStringValue(row[column.key]).toLowerCase().includes(query);
      }),
    );
  }, [columns, deferredSearch, rows]);

  const sortedRows = useMemo(() => {
    if (!sortState || !options.columnSortable) return filteredRows;
    const nextRows = [...filteredRows];
    nextRows.sort((left, right) => {
      const result = compareValues(left[sortState.key], right[sortState.key]);
      return sortState.direction === "asc" ? result : -result;
    });
    return nextRows;
  }, [filteredRows, sortState]);

  const totalPages = options.showPaginator ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const start = options.showPaginator ? safePageIndex * pageSize : 0;
  const paginatedRows = options.showPaginator ? sortedRows.slice(start, start + pageSize) : sortedRows;
  const allVisibleSelected = paginatedRows.length > 0 && paginatedRows.every((row) => selectedRows.includes(getTableRowId(row)));
  const renderedColumns = columns.filter((column) => visibleColumns.includes(column.key));

  useEffect(() => {
    setVisibleColumns((current) => {
      const next = columns.map((column) => column.key);
      const merged = next.filter((key) => current.includes(key));
      const missing = next.filter((key) => !merged.includes(key));
      return [...merged, ...missing];
    });
  }, [columns]);

  useEffect(() => {
    setPageIndex(0);
  }, [deferredSearch, pageSize]);

  const toggleSort = (key: string) => {
    if (!options.columnSortable) return;
    setSortState((current) => {
      if (!current || current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  };

  const toggleSelection = (rowId: string) => {
    if (!options.rowSelectable) return;
    setSelectedRows((current) => {
      const exists = current.includes(rowId);
      if (options.multiSelectable) {
        return exists ? current.filter((item) => item !== rowId) : [...current, rowId];
      }
      return exists ? [] : [rowId];
    });
  };

  const toggleSelectAll = () => {
    if (!options.rowSelectable) return;
    const pageIds = paginatedRows.map((row) => getTableRowId(row));
    setSelectedRows((current) => {
      if (allVisibleSelected) {
        return current.filter((id) => !pageIds.includes(id));
      }
      const merged = new Set(options.multiSelectable ? current : []);
      pageIds.forEach((id) => merged.add(id));
      return Array.from(merged);
    });
  };

  const toggleColumn = (key: string) => {
    setVisibleColumns((current) => {
      if (current.includes(key)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== key);
      }
      return [...current, key];
    });
  };

  return (
    <section className="scanner-portfolio-table-card">
      <div className="eod-section-header">
        <h4>{title}</h4>
        <span>{rows.length} rows</span>
      </div>

      <div className="eod-section-body">
        <div className="eod-option-row">
          <label className="eod-check"><input type="checkbox" checked={options.rowSelectable} onChange={(event) => setOptions((current) => ({ ...current, rowSelectable: event.target.checked }))} /> Row Selectable</label>
          <label className="eod-check"><input type="checkbox" checked={options.hideRowSelectionCheckbox} onChange={(event) => setOptions((current) => ({ ...current, hideRowSelectionCheckbox: event.target.checked }))} /> Hide checkbox</label>
          <span className="eod-radio-group">
            <label className="eod-radio"><input type="radio" checked={!options.multiSelectable} onChange={() => setOptions((current) => ({ ...current, multiSelectable: false }))} /> Single Selectable</label>
            <label className="eod-radio"><input type="radio" checked={options.multiSelectable} onChange={() => setOptions((current) => ({ ...current, multiSelectable: true }))} /> Multiple Selectable</label>
          </span>
          <label className="eod-check"><input type="checkbox" checked={options.showToolbar} onChange={(event) => setOptions((current) => ({ ...current, showToolbar: event.target.checked }))} /> Show Toolbar</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnHideable} onChange={(event) => setOptions((current) => ({ ...current, columnHideable: event.target.checked }))} /> Column Hiding</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnSortable} onChange={(event) => setOptions((current) => ({ ...current, columnSortable: event.target.checked }))} /> Column Sorting</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnPinnable} onChange={(event) => setOptions((current) => ({ ...current, columnPinnable: event.target.checked }))} /> Column Pinning</label>
          <label className="eod-check"><input type="checkbox" checked={options.rowHover} onChange={(event) => setOptions((current) => ({ ...current, rowHover: event.target.checked }))} /> Hover</label>
          <label className="eod-check"><input type="checkbox" checked={options.rowStriped} onChange={(event) => setOptions((current) => ({ ...current, rowStriped: event.target.checked }))} /> Striped</label>
          <label className="eod-check"><input type="checkbox" checked={options.showPaginator} onChange={(event) => setOptions((current) => ({ ...current, showPaginator: event.target.checked }))} /> Show Paginator</label>
          <label className="eod-check"><input type="checkbox" checked={options.loadingStatus} onChange={(event) => setOptions((current) => ({ ...current, loadingStatus: event.target.checked }))} /> Loading Status</label>
          <label className="eod-check"><input type="checkbox" checked={options.columnResizable} onChange={(event) => setOptions((current) => ({ ...current, columnResizable: event.target.checked }))} /> Column Resizable</label>
        </div>

        {options.showToolbar ? (
          <div className="eod-toolbar">
            <div className="eod-toolbar-left">
              <span className="eod-toolbar-badge">{rows.length} rows</span>
              <input
                className="eod-input"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={searchPlaceholder}
              />
            </div>
            <div className="eod-toolbar-right">
              {options.columnHideable ? (
                <div className="eod-pill-wrap">
                  {columns.map((column) => (
                    <button key={column.key} type="button" className={`eod-pill ${visibleColumns.includes(column.key) ? "active" : ""}`} onClick={() => toggleColumn(column.key)}>
                      {column.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="eod-table-wrap">
          {options.loadingStatus ? (
            <div className="eod-loading">
              <span className="eod-spinner" />
              Loading rows...
            </div>
          ) : null}

          {filteredRows.length === 0 ? (
            <div className="eod-empty">No rows available for the current filters.</div>
          ) : (
            <div className="eod-table-scroll">
              <table className="eod-table">
                <thead>
                  <tr>
                    {options.rowSelectable && !options.hideRowSelectionCheckbox ? (
                      <th className="eod-selection-col center">
                        <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} />
                      </th>
                    ) : null}
                    {renderedColumns.map((column) => (
                      <th key={column.key} className={column.align === "right" ? "right" : column.align === "center" ? "center" : ""}>
                        <button type="button" onClick={() => toggleSort(column.key)}>
                          {column.label}
                          {sortState?.key === column.key ? (sortState.direction === "asc" ? "↑" : "↓") : options.columnSortable ? "↕" : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.map((row, index) => {
                    const rowId = getTableRowId(row);
                    const selected = selectedRows.includes(rowId);
                    return (
                      <tr
                        key={rowId}
                        className={[
                          options.rowStriped && index % 2 === 1 ? "striped" : "",
                          options.rowHover ? "hoverable" : "",
                          selected ? "selected" : "",
                        ].join(" ")}
                        onClick={() => {
                          if (options.rowSelectable && options.hideRowSelectionCheckbox) {
                            toggleSelection(rowId);
                          }
                        }}
                      >
                        {options.rowSelectable && !options.hideRowSelectionCheckbox ? (
                          <td className="center">
                            <input type="checkbox" checked={selected} onChange={() => toggleSelection(rowId)} />
                          </td>
                        ) : null}
                        {renderedColumns.map((column) => (
                          <td key={column.key} className={column.align === "right" ? "right" : column.align === "center" ? "center" : ""}>
                          {column.formatter ? column.formatter(row, start + index) : getStringValue(row[column.key] ?? "—")}
                        </td>
                      ))}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {options.showPaginator && filteredRows.length > 0 ? (
          <div className="eod-pagination">
            <div className="eod-pagination-info">
              Showing {Math.min(start + 1, filteredRows.length)} to {Math.min(start + pageSize, filteredRows.length)} of {filteredRows.length} rows
            </div>
            <div className="eod-pagination-controls">
              <select className="eod-select" style={{ width: "92px", minWidth: "92px" }} value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}/page
                  </option>
                ))}
              </select>
              <button type="button" className="eod-mini-btn" disabled={safePageIndex === 0} onClick={() => setPageIndex((current) => Math.max(0, current - 1))}>
                Prev
              </button>
              <span className="eod-pagination-info">
                Page {safePageIndex + 1} / {totalPages}
              </span>
              <button type="button" className="eod-mini-btn" disabled={safePageIndex >= totalPages - 1} onClick={() => setPageIndex((current) => Math.min(totalPages - 1, current + 1))}>
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function buildInvestmentSuggestions(portfolio: PortfolioDetail | null, rows: ScoreRow[]) {
  const totalCapital = toNumber(portfolio?.current_value);
  const entryRank = Math.max(1, toNumber(portfolio?.entry_rank, 0));
  const equalInvestment = entryRank > 0 ? totalCapital / entryRank : 0;
  let usedCapital = 0;

  const suggestions: InvestmentSuggestion[] = [...rows]
    .sort((left, right) => rankValue(left) - rankValue(right))
    .slice(0, entryRank)
    .map((stock) => {
      const lastPrice = toNumber(stock.last_price);
      const qty = lastPrice > 0 ? Math.floor(equalInvestment / lastPrice) : 0;
      const used = qty * lastPrice;
      usedCapital += used;

      return {
        Investment: Number(equalInvestment.toFixed(2)),
        last_price: Number(lastPrice.toFixed(2)),
        qty,
        rank: rankValue(stock),
        universe: String(stock.universe ?? ""),
        sector: String(stock.sector ?? ""),
        score: Number(toNumber(stock.score).toFixed(6)),
        symbol: String(stock.symbol ?? ""),
        amount: Number(used.toFixed(2)),
        perf_1M: Number(toNumber(stock.perf_1M).toFixed(6)),
        perf_3M: Number(toNumber(stock.perf_3M).toFixed(6)),
        perf_6M: Number(toNumber(stock.perf_6M).toFixed(6)),
        perf_1Y: Number(toNumber(stock.perf_1Y).toFixed(6)),
        vol_1M: Number(toNumber(stock.vol_1M).toFixed(6)),
        vol_3M: Number(toNumber(stock.vol_3M).toFixed(6)),
        vol_6M: Number(toNumber(stock.vol_6M).toFixed(6)),
        vol_1Y: Number(toNumber(stock.vol_1Y).toFixed(6)),
      };
    });

  const summary: CapitalSummary = {
    total_capital: totalCapital,
    used_capital: Number(usedCapital.toFixed(2)),
    remaining_capital: Number((totalCapital - usedCapital).toFixed(2)),
  };

  return { suggestions, summary };
}

function Spinner() {
  return <span className="scanner-portfolio-detail-spinner" aria-hidden="true" />;
}

function TrendBadge({ value, fallback = "Live" }: { value?: number; fallback?: string }) {
  if (!Number.isFinite(value)) {
    return <span className="summary-badge neutral">{fallback}</span>;
  }

  const numeric = Number(value);
  const tone = numeric > 0 ? "positive" : numeric < 0 ? "negative" : "neutral";
  const arrow = numeric > 0 ? "↑" : numeric < 0 ? "↓" : "•";
  const display = numeric > 0 ? `+${formatPercent(numeric)}` : formatPercent(numeric);

  return (
    <span className={`summary-badge ${tone}`}>
      <span className="summary-badge-arrow" aria-hidden="true">
        {arrow}
      </span>
      {display}
    </span>
  );
}

export default function ScannerPortfolioDetailPage({ combined = false }: { combined?: boolean }) {
  const { strategyId = "" } = useParams();
  const [detail, setDetail] = useState<PortfolioDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingActionState | null>(null);
  const [rebalanceResult, setRebalanceResult] = useState<RebalanceResult | null>(null);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [rebalanceLoading, setRebalanceLoading] = useState(false);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendData, setTrendData] = useState<PortfolioTrendResponse | null>(null);
  const [trendOpen, setTrendOpen] = useState(false);
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  const [investmentSuggestions, setInvestmentSuggestions] = useState<InvestmentSuggestion[]>([]);
  const [capitalSummary, setCapitalSummary] = useState<CapitalSummary | null>(null);
  const [refreshSeconds, setRefreshSeconds] = useState(20);
  const [countdown, setCountdown] = useState(20);
  const [currentDate, setCurrentDate] = useState(() => new Date());

  function showSuccessNotice(message: string) {
    setNotice({
      id: Date.now(),
      message,
      variant: "success",
    });
  }

  async function loadDetail(options?: { silent?: boolean }) {
    try {
      if (!options?.silent) {
        setLoading(true);
      }
      setError("");

      const liveEndpoint = combined
        ? `${SCANNER_API_BASE}/live_prices/combained_strategy/${encodeURIComponent(strategyId)}`
        : `${SCANNER_API_BASE}/live_prices/strategy/${encodeURIComponent(strategyId)}`;
      const scannerEndpoint = combined
        ? `${SCANNER_API_BASE}/combainedDetailPortfolio/${encodeURIComponent(strategyId)}`
        : `${SCANNER_API_BASE}/detailPortfolio/${encodeURIComponent(strategyId)}`;

      let response: Response;
      let json: unknown;

      try {
        response = await fetch(liveEndpoint);
        json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error((json && typeof json === "object" && ("detail" in json || "message" in json))
            ? String((json as Record<string, unknown>).detail || (json as Record<string, unknown>).message)
            : "Live portfolio endpoint unavailable.");
        }
      } catch {
        response = await fetch(scannerEndpoint);
        json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error((json && typeof json === "object" && ("detail" in json || "message" in json))
            ? String((json as Record<string, unknown>).detail || (json as Record<string, unknown>).message)
            : "Unable to load portfolio detail.");
        }
      }

      setDetail(json && typeof json === "object" ? (json as PortfolioDetail) : null);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Unable to load portfolio detail.");
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setCurrentDate(new Date());
    }, 1000);
    return () => window.clearInterval(timerId);
  }, []);

  useEffect(() => {
    if (!strategyId) {
      setError("Portfolio id is missing.");
      setLoading(false);
      return;
    }

    loadDetail().catch(() => undefined);
  }, [combined, strategyId]);

  const investments = useMemo(() => detail?.investments ?? [], [detail]);

  const activeHoldings = useMemo(
    () => investments.filter((item) => toNumber(item.position_status, 1) === 1),
    [investments],
  );

  const exitedHoldings = useMemo(() => {
    return investments.filter((item) => {
      const status = toNumber(item.position_status, 1);
      if (status === 2) return true;
      if (status === 1) {
        return Boolean(item.primary_exit_date || item.secondary_exit_date);
      }
      return false;
    });
  }, [investments]);

  const hasActiveGoldBees = useMemo(
    () =>
      activeHoldings.some((item) => {
        const symbol = String(item.symbol ?? "").trim().toUpperCase();
        return symbol === "GOLDBEES" || symbol === "GOLDBEES";
      }),
    [activeHoldings],
  );

  const trendChart = useMemo(() => {
    if (!trendData?.equity_curve?.length) return null;
    return buildPortfolioTrendChart(trendData.equity_curve);
  }, [trendData]);

  const trendMonthlyGrid = useMemo(
    () => buildTrendMonthlyGrid(trendData?.monthly_breakup, toNumber(trendData?.starting_capital)),
    [trendData],
  );

  const trendMetricCards = useMemo(() => {
    const metrics = trendData?.metrics;
    return [
      { key: "invested_capital", label: "Investment Capital", value: formatCurrency(metrics?.invested_capital) },
      { key: "current_capital", label: "Current Capital", value: formatCurrency(metrics?.current_capital) },
      { key: "total_return_percent", label: "Total Return(%)", value: formatPercent(metrics?.total_return_percent) },
      { key: "win_rate_percent", label: "Win Rate(%)", value: formatPercent(metrics?.win_rate_percent) },
      { key: "avg_winners_roi_percent", label: "Avg. Winners ROI(%)", value: formatPercent(metrics?.avg_winners_roi_percent) },
      { key: "avg_losers_roi_percent", label: "Avg. Losers ROI(%)", value: formatPercent(metrics?.avg_losers_roi_percent) },
      {
        key: "max_drawdown_percent",
        label: "Max. DD(%)",
        value: formatPercent(metrics?.max_drawdown_percent),
        note: metrics?.max_drawdown_date ? `Date: ${metrics.max_drawdown_date}` : undefined,
      },
      { key: "cagr_percent", label: "CAGR(%)", value: formatPercent(metrics?.cagr_percent) },
      { key: "avg_trades_per_year", label: "Avg. trade per year", value: toNumber(metrics?.avg_trades_per_year).toFixed(2) },
      { key: "risk_reward", label: "Risk To Reward", value: metrics?.risk_reward != null ? toNumber(metrics.risk_reward).toFixed(3) : "--" },
      {
        key: "biggest_winner_roi_percent",
        label: "Biggest Winner ROI(%)",
        value: metrics?.biggest_winner ? formatPercent(metrics.biggest_winner.roi_percent) : "--",
      },
      {
        key: "biggest_loser_roi_percent",
        label: "Biggest Loser ROI(%)",
        value: metrics?.biggest_loser ? formatPercent(metrics.biggest_loser.roi_percent) : "--",
      },
    ];
  }, [trendData]);

  const activeHoldingTokens = useMemo(
    () =>
      Array.from(
        new Set(
          activeHoldings
            .map((item) => getHoldingToken(item, detail?.broker))
            .filter(Boolean),
        ),
      ),
    [activeHoldings, detail?.broker],
  );

  const activeHoldingTokensSignature = useMemo(() => activeHoldingTokens.join(","), [activeHoldingTokens]);

  useEffect(() => {
    if (!activeHoldingTokensSignature) {
      setCountdown(0);
      return;
    }

    let active = true;

    const refreshQuotes = async () => {
      try {
        const response = await fetch(`${SCANNER_API_BASE}/quotes?tokens=${encodeURIComponent(activeHoldingTokens.join(","))}`);
        const json = await response.json().catch(() => null) as {
          status?: string;
          quotes?: Record<string, { ltp?: number | string }>;
        } | null;

        if (!active || !response.ok || json?.status === "error") {
          return;
        }

        const quoteMap: Record<string, number> = {};
        Object.entries(json?.quotes || {}).forEach(([token, quote]) => {
          const ltp = toNumber(quote?.ltp, 0);
          if (ltp > 0) {
            quoteMap[String(token).trim()] = ltp;
          }
        });

        if (!Object.keys(quoteMap).length) {
          return;
        }

        setDetail((current) => (current ? applyLiveQuotesToDetail(current, quoteMap) : current));
      } catch {
        // best-effort live LTP refresh
      }
    };

    refreshQuotes().catch(() => undefined);
    setCountdown(refreshSeconds);
    const refreshIntervalId = window.setInterval(() => {
      refreshQuotes().catch(() => undefined);
      setCountdown(refreshSeconds);
    }, refreshSeconds * 1000);
    const countdownIntervalId = window.setInterval(() => {
      setCountdown((current) => Math.max(0, current - 1));
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(refreshIntervalId);
      window.clearInterval(countdownIntervalId);
    };
  }, [activeHoldingTokensSignature, refreshSeconds]);

  const summary = useMemo(
    () => computeSummary(detail, activeHoldings, exitedHoldings, currentDate),
    [detail, activeHoldings, exitedHoldings, currentDate],
  );

  const activeHoldingRows = useMemo(
    () =>
      activeHoldings.map((row, index) => {
        const showOverallAsDay = isSameDate(currentDate, row.entry_date);
        const dayPnlValue = showOverallAsDay ? toNumber(row.overall_pnl_amount) : toNumber(row.today_pnl);
        const dayPnlPercent = showOverallAsDay ? toNumber(row.overall_pnl_percent) : toNumber(row.today_change);
        const totalPnlValue = toNumber(row.overall_pnl_amount);

        return {
          row_rank: `${index + 1}${row.indentification ? ` - ${String(row.indentification)}` : ""}`,
          symbol_qty: `${String(row.symbol ?? "N/A")} - ${formatInteger(getQuantity(row))}`,
          company_name: String(row.company_name ?? "N/A"),
          entry_date: formatDate(row.entry_date),
          entry_price: toNumber(row.entry_price).toFixed(2),
          ltp: toNumber(row.ltp).toFixed(2),
          day_pnl: `${dayPnlValue.toFixed(2)} (${dayPnlPercent.toFixed(2)}%)`,
          total_pnl: `${toNumber(row.overall_pnl_amount).toFixed(2)} (${toNumber(row.overall_pnl_percent).toFixed(2)}%)`,
          qty_date: formatDateOnly(currentDate),
          dayPnlPositive: dayPnlValue > 0,
          dayPnlNegative: dayPnlValue < 0,
          totalPnlPositive: totalPnlValue > 0,
          totalPnlNegative: totalPnlValue < 0,
        };
      }),
    [activeHoldings, currentDate],
  );

  const exitedHoldingRows = useMemo(
    () =>
      exitedHoldings.map((row) => {
        const pnl = toNumber(row.overall_pnl_amount);
        return {
          symbol_qty: `${String(row.symbol ?? "N/A")} - ${formatInteger(getQuantity(row))}`,
          exit_type: row.secondary_exit_date ? "Primary" : "Secondary",
          company_name: String(row.company_name ?? "N/A"),
          entry_date: formatDate(row.entry_date),
          entry_price: toNumber(row.entry_price).toFixed(2),
          exit_price: toNumber(row.exit_price).toFixed(2),
          exit_date: formatDate(row.exit_date),
          exited_qty: formatInteger(getExitedQuantity(row)),
          pnl_text: `${toNumber(row.overall_pnl_amount).toFixed(2)} (${toNumber(row.overall_pnl_percent).toFixed(2)}%)`,
          pnlPositive: pnl > 0,
          pnlNegative: pnl < 0,
        };
      }),
    [exitedHoldings],
  );

  const investmentSuggestionRows = useMemo(
    () =>
      investmentSuggestions.map((row) => ({
        rank: row.rank,
        universe: row.universe,
        symbol: row.symbol,
        sector: row.sector,
        last_price: row.last_price.toFixed(2),
        score: row.score.toFixed(6),
        qty: String(row.qty),
        amount: formatCurrency(row.amount),
        allocation: formatCurrency(row.Investment),
      })),
    [investmentSuggestions],
  );

  const eodScoreTableRows = useMemo(
    () =>
      scoreRows.map((row) => ({
        rank: String(rankValue(row)),
        universe: String(row.universe ?? ""),
        symbol: String(row.symbol ?? ""),
        sector: String(row.sector ?? ""),
        last_price: toNumber(row.last_price).toFixed(2),
        score: toNumber(row.score).toFixed(6),
      })),
    [scoreRows],
  );

  const pageTitle = detail?.strategy_name || detail?.portfolio_name || "Portfolio Detail";

  async function handleAction(
    endpoint: string,
    successMessage: (json: Record<string, unknown>) => string,
  ): Promise<Record<string, unknown>> {
    try {
      setRebalanceLoading(true);
      const response = await fetch(`${SCANNER_API_BASE}/${endpoint}/${encodeURIComponent(strategyId)}`);
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Action failed.");
      }
      showSuccessNotice(successMessage(json));
      await loadDetail({ silent: true });
      return json as Record<string, unknown>;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Action failed.");
      return {};
    } finally {
      setRebalanceLoading(false);
    }
  }

  function confirmAction(
    title: string,
    message: string,
    endpoint: string,
    successMessage: (json: Record<string, unknown>) => string,
  ) {
    setPendingAction({
      title,
      message,
      endpoint,
      successMessage,
    });
  }

  async function proceedPendingAction() {
    if (!pendingAction) return;
    const currentAction = pendingAction;
    setPendingAction(null);
    if (currentAction.endpoint === UPDATE_INVESTMENTS_CONFIRM_ENDPOINT) {
      await updateInvestments();
      return;
    }
    const json = await handleAction(currentAction.endpoint, currentAction.successMessage);
    if (
      (currentAction.endpoint === "prtfolio/rebalance" || currentAction.endpoint === "prtfolio/combained_rebalance") &&
      (Array.isArray(json.exited_stocks) || Array.isArray(json.insert_status))
    ) {
      // Backend returns exited_stocks with entry_amount/pnl and new buys under
      // insert_status (not new_stocks) — normalize to this modal's shape.
      const exitedStocks: RebalanceExitStock[] = ((json.exited_stocks as any[]) ?? []).map((s) => ({
        symbol: s.symbol,
        entry_price: toNumber(s.entry_price),
        exit_price: toNumber(s.exit_price),
        exit_qty: toNumber(s.exit_qty),
        entry_value: toNumber(s.entry_amount),
        exit_value: toNumber(s.exit_value),
        realized_profit: toNumber(s.pnl),
      }));
      const newStocks: RebalanceNewStock[] = ((json.insert_status as any[]) ?? []).map((s) => ({
        symbol: s.symbol,
        rank: toNumber(s.rank),
        sector: s.sector ?? "",
        entry_price: toNumber(s.entry_price),
        qty: toNumber(s.qty),
        investment_amount: toNumber(s.investment_amount),
        score: toNumber(s.score),
      }));
      setRebalanceResult({
        total_realized_profit: Number(json.total_realized_profit) || exitedStocks.reduce((sum, s) => sum + s.realized_profit, 0),
        exit_stock_value: Number(json.exit_stock_value) || exitedStocks.reduce((sum, s) => sum + toNumber(s.exit_value), 0),
        remaining_capital_after: Number(json.remaining_capital_after ?? 0),
        new_buy_amount: Number(json.new_buy_amount) || newStocks.reduce((sum, s) => sum + toNumber(s.investment_amount), 0),
        exited_stocks: exitedStocks,
        new_stocks: newStocks,
      });
    }
  }

  async function getScore() {
    if (!detail) return;
    try {
      setScoreLoading(true);
      setError("");
      const hasSecondaryFormula = String(detail.formula_1 ?? "").trim().length > 0;
      const payload = {
        index_name: detail.strategy_index ?? detail.portfolio?.indexes ?? [],
        sectors: detail.sector ?? detail.portfolio?.sectors ?? [],
        min_price: null,
        max_price: null,
        top_n: toNumber(detail.entry_rank, 0),
        total_capital: toNumber(detail.current_value, 0),
        score_date: new Date().toISOString().split("T")[0],
        formula: detail.formula ?? "",
        score_model: detail.score_model ?? String(detail.portfolio?.score_model ?? "current"),
        ...(hasSecondaryFormula
          ? {
              index_name_1: detail.strategy_index ?? detail.portfolio?.indexes ?? [],
              sectors_1: detail.sector ?? detail.portfolio?.sectors ?? [],
              min_price_1: null,
              max_price_1: null,
              top_n_1: toNumber(detail.entry_rank_1, toNumber(detail.entry_rank, 0)),
              total_capital_1: toNumber(detail.current_value, 0),
              score_date_1: new Date().toISOString().split("T")[0],
              formula_1: detail.formula_1 ?? detail.formula ?? "",
            }
          : {}),
      };

      const scoreUrl = hasSecondaryFormula
        ? `${SCANNER_API_BASE}/eod_scoring_combained`
        : `${SCANNER_API_BASE}/eod_scoring`;
      const response = await fetch(scoreUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Unable to fetch score.");
      }

      const rows = Array.isArray(json?.stocks_scored) ? (json.stocks_scored as ScoreRow[]) : [];
      const generated = buildInvestmentSuggestions(detail, rows);
      setScoreRows(rows);
      setInvestmentSuggestions(generated.suggestions);
      setCapitalSummary(generated.summary);
      showSuccessNotice("Score fetched successfully.");
    } catch (scoreError) {
      setError(scoreError instanceof Error ? scoreError.message : "Unable to fetch score.");
    } finally {
      setScoreLoading(false);
    }
  }

  async function loadPortfolioTrend() {
    if (!strategyId) return;
    try {
      setTrendLoading(true);
      setError("");
      const response = await fetch(`${SCANNER_API_BASE}/portfolioTrend/${encodeURIComponent(strategyId)}`);
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Unable to load portfolio trend.");
      }
      setTrendData(json as PortfolioTrendResponse);
      setTrendOpen(true);
    } catch (trendError) {
      setError(trendError instanceof Error ? trendError.message : "Unable to load portfolio trend.");
    } finally {
      setTrendLoading(false);
    }
  }

  async function updateInvestments() {
    try {
      if (!scoreRows.length) {
        throw new Error("Please fetch score before updating investments.");
      }
      if (!investmentSuggestions.length) {
        throw new Error("No investment suggestions available to update.");
      }
      setRebalanceLoading(true);
      const payload = {
        portfolio_strategy_id: strategyId,
        invest_stock_data: investmentSuggestions,
        score_data: scoreRows,
        total_capital: toNumber(detail?.current_value, 0),
        top_n: toNumber(detail?.entry_rank, 0),
      };
      const response = await fetch(`${SCANNER_API_BASE}/update_portfolio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Unable to update investments.");
      }
      showSuccessNotice(`Investments updated successfully (${Number(json?.inserted_investments || 0)} rows).`);
      await loadDetail({ silent: true });
      setScoreRows([]);
      setInvestmentSuggestions([]);
      setCapitalSummary(null);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update investments.");
    } finally {
      setRebalanceLoading(false);
    }
  }

  return (
    <>
      <PageMeta title="Scanner Portfolio Detail" description="Sigma scanner portfolio detail" />
      <div className="scanner-portfolio-detail-page">
        <style>{scopeCss(PORTFOLIO_DETAIL_CSS, ".scanner-portfolio-detail-page")}</style>
        <div className="scanner-portfolio-detail-page-header">
          <div className="scanner-portfolio-detail-page-header-main">
            <h2 className="scanner-portfolio-detail-page-title">Portfolio Detail</h2>
            <div className="scanner-portfolio-detail-refresh-bar">
              <span className="scanner-portfolio-detail-now">{formatDate(currentDate)}</span>
              {refreshSeconds > 0 ? (
                <span className="scanner-portfolio-detail-countdown">
                  Update in 00:{String(countdown).padStart(2, "0")}
                </span>
              ) : null}
              <select
                className="scanner-portfolio-detail-refresh-select"
                value={refreshSeconds}
                onChange={(event) => {
                  const nextValue = Number(event.target.value) || 20;
                  setRefreshSeconds(nextValue);
                  setCountdown(nextValue);
                }}
              >
                {REFRESH_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <nav className="scanner-portfolio-detail-breadcrumb">
            <ol>
              <li>
                <Link to="/">Home</Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>Portfolio Detail</li>
            </ol>
          </nav>
        </div>

        <div className="scanner-portfolio-detail-shell">
          <section className="scanner-portfolio-detail-topbar">
            <div className="scanner-portfolio-detail-heading-wrap">
              <div className="scanner-portfolio-detail-title-block">
                <span className="scanner-portfolio-detail-kicker">Live Portfolio</span>
                <h1>{pageTitle}</h1>
              </div>
            </div>
            <div className="scanner-portfolio-detail-actions">
              {hasActiveGoldBees ? (
                <button
                  type="button"
                  className="action-btn action-btn-danger"
                  onClick={() =>
                    confirmAction(
                      "Exit Gold",
                      "Are you sure you want to exit the current Gold investment?",
                      "prtfolio/exit_goldbees",
                      (json) =>
                        `Gold Exited Successfully. Exited count: ${toNumber(json.exited_count)}. New buy count: ${toNumber(json.new_buy_count)}.`,
                    )}
                  disabled={rebalanceLoading || !detail}
                >
                  Exit Gold
                </button>
              ) : (
                <>
                  <button type="button" className="action-btn" onClick={getScore} disabled={scoreLoading || !detail}>
                    {scoreLoading ? "Scoring..." : "Score"}
                  </button>
                  <button type="button" className="action-btn" onClick={loadPortfolioTrend} disabled={trendLoading || !detail}>
                    {trendLoading ? "Loading..." : "Portfolio Trend"}
                  </button>
                  <button
                    type="button"
                    className="action-btn"
                    onClick={() =>
                      confirmAction(
                        "Rebalance Portfolio",
                        "Are you sure you want to rebalance this portfolio now?",
                        combined ? "prtfolio/combained_rebalance" : "prtfolio/rebalance",
                        (json) =>
                          `Portfolio Rebalanced Successfully. Exited count: ${toNumber(json.exited_count)}. New buy count: ${toNumber(json.new_buy_count)}.`,
                      )}
                    disabled={rebalanceLoading || !detail}
                  >
                    <span className="action-btn-content">
                      <i className="fa fa-retweet" aria-hidden="true" />
                      <span>{rebalanceLoading ? "Working..." : "Rebalance"}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="action-btn"
                    onClick={() =>
                      confirmAction(
                        "Gold Investment",
                        "Are you sure you want to move this portfolio into Gold investment?",
                        "prtfolio/invest_goldbees",
                        (json) =>
                          `Gold Invested Successfully. Exited count: ${toNumber(json.exited_count)}. New buy count: ${toNumber(json.new_buy_count)}.`,
                      )}
                    disabled={rebalanceLoading || !detail}
                  >
                    Gold Investment
                  </button>
                </>
              )}
            </div>
          </section>

          <StatusToast toast={notice} onClose={() => setNotice(null)} />
          {pendingAction ? (
            <div className="scanner-portfolio-detail-modal-backdrop" role="presentation" onClick={() => setPendingAction(null)}>
              <div
                className="scanner-portfolio-detail-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="scanner-confirm-title"
                onClick={(event) => event.stopPropagation()}
              >
                <h3 id="scanner-confirm-title">{pendingAction.title}</h3>
                <p>{pendingAction.message}</p>
                <div className="scanner-portfolio-detail-modal-actions">
                  <button type="button" className="scanner-portfolio-detail-modal-btn secondary" onClick={() => setPendingAction(null)}>
                    Cancel
                  </button>
                  <button type="button" className="scanner-portfolio-detail-modal-btn primary" onClick={() => proceedPendingAction()} disabled={rebalanceLoading}>
                    {rebalanceLoading ? "Processing..." : "Proceed"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          {rebalanceResult ? (
            <div className="scanner-portfolio-detail-modal-backdrop" role="presentation" onClick={() => setRebalanceResult(null)}>
              <div className="rb-result-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <div className="rb-result-header">
                  <h3>Rebalance Summary</h3>
                  <button type="button" className="rb-result-close" onClick={() => setRebalanceResult(null)}>✕</button>
                </div>
                <div className="rb-result-metrics">
                  <div className="rb-metric">
                    <span>Realized Profit</span>
                    <strong className={rebalanceResult.total_realized_profit >= 0 ? "positive" : "negative"}>
                      {rebalanceResult.total_realized_profit >= 0 ? "+" : ""}
                      {formatCurrency(rebalanceResult.total_realized_profit)}
                    </strong>
                  </div>
                  <div className="rb-metric">
                    <span>Realized Amount</span>
                    <strong>{formatCurrency(rebalanceResult.exit_stock_value)}</strong>
                  </div>
                  <div className="rb-metric">
                    <span>New Buy Amount</span>
                    <strong>{formatCurrency(rebalanceResult.new_buy_amount)}</strong>
                  </div>
                  <div className="rb-metric">
                    <span>Remaining Capital</span>
                    <strong>{formatCurrency(rebalanceResult.remaining_capital_after)}</strong>
                  </div>
                </div>
                <div className="rb-result-columns">
                  <div className="rb-col">
                    <div className="rb-col-title exit">Exit Stocks ({rebalanceResult.exited_stocks.length})</div>
                    {rebalanceResult.exited_stocks.length === 0 ? (
                      <p className="rb-empty">No stocks exited</p>
                    ) : (
                      <table className="rb-table">
                        <thead>
                          <tr>
                            <th>Symbol</th>
                            <th>Qty</th>
                            <th>Entry</th>
                            <th>Entry Amt</th>
                            <th>Exit</th>
                            <th>Exit Amt</th>
                            <th>P&amp;L</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rebalanceResult.exited_stocks.map((s) => {
                            const entryAmt = toNumber(s.entry_value) || Math.round(toNumber(s.entry_price) * toNumber(s.exit_qty));
                            return (
                              <tr key={s.symbol}>
                                <td className="sym">{s.symbol}</td>
                                <td>{s.exit_qty}</td>
                                <td>{toNumber(s.entry_price).toFixed(2)}</td>
                                <td>{Math.round(entryAmt).toLocaleString("en-IN")}</td>
                                <td>{toNumber(s.exit_price).toFixed(2)}</td>
                                <td>{Math.round(toNumber(s.exit_value)).toLocaleString("en-IN")}</td>
                                <td className={s.realized_profit >= 0 ? "positive" : "negative"}>
                                  {s.realized_profit >= 0 ? "+" : ""}{Math.round(s.realized_profit).toLocaleString("en-IN")}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div className="rb-col">
                    <div className="rb-col-title buy">New Buy ({rebalanceResult.new_stocks.length})</div>
                    {rebalanceResult.new_stocks.length === 0 ? (
                      <p className="rb-empty">No new stocks added</p>
                    ) : (
                      <table className="rb-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Symbol</th>
                            <th>Price</th>
                            <th>Qty</th>
                            <th>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rebalanceResult.new_stocks.map((s) => (
                            <tr key={s.symbol}>
                              <td>{s.rank}</td>
                              <td className="sym">{s.symbol}</td>
                              <td>{toNumber(s.entry_price).toFixed(2)}</td>
                              <td>{s.qty}</td>
                              <td>{Math.round(s.investment_amount).toLocaleString("en-IN")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
                <div className="rb-result-footer">
                  <button type="button" className="scanner-portfolio-detail-modal-btn primary" onClick={() => setRebalanceResult(null)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {trendOpen ? (
            <div className="scanner-portfolio-detail-modal-backdrop" role="presentation" onClick={() => setTrendOpen(false)}>
              <div className="rb-result-modal trend-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <div className="rb-result-header">
                  <h3>Portfolio Trend{trendData?.portfolio_name ? ` — ${trendData.portfolio_name}` : ""}</h3>
                  <button type="button" className="rb-result-close" onClick={() => setTrendOpen(false)}>✕</button>
                </div>
                {trendChart ? (
                  <div className="trend-body">
                    <div className="scanner-metrics-grid">
                      {trendMetricCards.map((metric) => (
                        <div key={metric.key} className="scanner-metric-card">
                          <div className="scanner-metric-label">
                            <span className="scanner-metric-label-icon">₹</span>
                            <span>{metric.label}</span>
                          </div>
                          <div className="scanner-metric-value">{metric.value}</div>
                          {metric.note ? <div className="scanner-metric-note">{metric.note}</div> : null}
                        </div>
                      ))}

                      <div className="scanner-big-card">
                        <div className="scanner-big-card-head">
                          <span className="scanner-big-card-icon">▥</span>
                          <span>Biggest Winner Stats{trendData?.metrics?.biggest_winner ? ` - ${trendData.metrics.biggest_winner.symbol}` : ""}</span>
                        </div>
                        {trendData?.metrics?.biggest_winner ? (
                          <div className="scanner-big-card-stats">
                            <h4>
                              Buy Price - {toNumber(trendData.metrics.biggest_winner.buy_price).toFixed(2)} | Sell Price {toNumber(trendData.metrics.biggest_winner.sell_price).toFixed(2)}
                            </h4>
                            <h4>
                              {trendData.metrics.biggest_winner.start_date} to {trendData.metrics.biggest_winner.end_date} ({trendData.metrics.biggest_winner.holding_days} days)
                            </h4>
                          </div>
                        ) : (
                          <p className="rb-empty">No winning closed positions yet.</p>
                        )}
                      </div>

                      <div className="scanner-big-card">
                        <div className="scanner-big-card-head">
                          <span className="scanner-big-card-icon">▥</span>
                          <span>Biggest Loser Stats{trendData?.metrics?.biggest_loser ? ` - ${trendData.metrics.biggest_loser.symbol}` : ""}</span>
                        </div>
                        {trendData?.metrics?.biggest_loser ? (
                          <div className="scanner-big-card-stats">
                            <h4>
                              Buy Price - {toNumber(trendData.metrics.biggest_loser.buy_price).toFixed(2)} | Sell Price {toNumber(trendData.metrics.biggest_loser.sell_price).toFixed(2)}
                            </h4>
                            <h4>
                              {trendData.metrics.biggest_loser.start_date} to {trendData.metrics.biggest_loser.end_date} ({trendData.metrics.biggest_loser.holding_days} days)
                            </h4>
                          </div>
                        ) : (
                          <p className="rb-empty">No losing closed positions yet.</p>
                        )}
                      </div>
                    </div>

                    {trendMonthlyGrid.years.length ? (
                      <section className="scanner-section">
                        <h3 className="scanner-section-title">Monthly Breakup (Realized Profit%)</h3>
                        <div className="scanner-table-wrap">
                          <table className="scanner-table">
                            <thead>
                              <tr>
                                <th>Year</th>
                                {TREND_MONTHS.map((month) => <th key={month}>{month}</th>)}
                                <th>Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {trendMonthlyGrid.years.map((year) => {
                                const compounded = TREND_MONTHS.reduce(
                                  (factor, _, index) => factor * (1 + toNumber(trendMonthlyGrid.dataMap[year]?.[index + 1]) / 100),
                                  1,
                                );
                                const total = (compounded - 1) * 100;
                                return (
                                  <tr key={year}>
                                    <td className="year-cell">{year}</td>
                                    {TREND_MONTHS.map((month, index) => {
                                      const hasRoi = Object.prototype.hasOwnProperty.call(trendMonthlyGrid.dataMap[year] || {}, index + 1);
                                      const value = toNumber(trendMonthlyGrid.dataMap[year]?.[index + 1]);
                                      const detail = trendMonthlyGrid.detailMap[year]?.[index + 1];
                                      return (
                                        <td key={`${year}-${month}`} className="scanner-month-cell">
                                          {hasRoi ? (
                                            <>
                                              <div className={`scanner-month-roi ${value >= 0 ? "positive" : "negative"}`}>
                                                {formatPercent(value)}
                                              </div>
                                              {detail ? (
                                                <div className="scanner-month-meta">
                                                  <div><span>CC:</span> ₹{formatInteger(detail.cc)}</div>
                                                  <div><span>OP:</span> ₹{formatInteger(detail.op)}</div>
                                                  <div className={detail.pnl >= 0 ? "positive" : "negative"}><span>P:</span> ₹{formatInteger(detail.pnl)}</div>
                                                </div>
                                              ) : null}
                                            </>
                                          ) : (
                                            <span className="scanner-month-empty">-</span>
                                          )}
                                        </td>
                                      );
                                    })}
                                    <td className={total >= 0 ? "positive" : "negative"}>{formatPercent(total)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ) : null}

                    <div className="trend-chart-wrap">
                      <Chart options={trendChart.options} series={trendChart.series} type="area" height={380} />
                    </div>
                  </div>
                ) : (
                  <p className="rb-empty">No trend data available for this portfolio.</p>
                )}
                <div className="rb-result-footer">
                  <button type="button" className="scanner-portfolio-detail-modal-btn primary" onClick={() => setTrendOpen(false)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {error ? <div className="scanner-portfolio-detail-error">{error}</div> : null}

          {loading ? (
            <div className="scanner-portfolio-detail-loading">
              <Spinner />
              <p>Loading portfolio detail…</p>
            </div>
          ) : !detail ? (
            <div className="scanner-portfolio-detail-empty">
              <h3>Portfolio detail unavailable</h3>
              <p>Current portfolio data load ஆகவில்லை.</p>
            </div>
          ) : (
            <>
              <section className="scanner-portfolio-settings">
                <div className="scanner-portfolio-section-head full">
                  <div>
                    <span className="scanner-portfolio-section-kicker">Configuration</span>
                    <h3>Portfolio Setup</h3>
                  </div>
                </div>
                <div>
                  <strong>Capital</strong>
                  <span>{toNumber(detail.starting_capital)}</span>
                </div>
                <div>
                  <strong>Universe</strong>
                  <span>{formatTextList(detail.strategy_index ?? detail.portfolio?.indexes)}</span>
                </div>
                <div>
                  <strong>Rebalance Frequency</strong>
                  <span>{String(detail.rebalance_date ?? "")}</span>
                </div>
                <div>
                  <strong>Rebalance Date</strong>
                  <span>{String(detail.rebalance_frequency ?? "")}</span>
                </div>
                <div>
                  <strong>No of Stocks</strong>
                  <span>{toNumber(detail.entry_rank)}</span>
                </div>
                <div>
                  <strong>Exit Rank</strong>
                  <span>{toNumber(detail.exit_rank)}</span>
                </div>
                <div>
                  <strong>Score Model</strong>
                  <span>{detail.score_model || String(detail.portfolio?.score_model ?? "current")}</span>
                </div>
                <div className="full">
                  <strong>Formula</strong>
                  <span>{detail.formula || "N/A"}</span>
                </div>
              </section>

              <section className="scanner-portfolio-summary-section">
                <div className="scanner-portfolio-section-head">
                  <div>
                    <span className="scanner-portfolio-section-kicker">Overview</span>
                    <h3>Portfolio Metrics</h3>
                  </div>
                </div>
                <div className="scanner-portfolio-summary-grid">
                <article className="summary-card">
                  <h6>Current Investment</h6>
                  <div className="summary-card-value-row">
                    <h3>{formatCurrency(detail.current_investment ?? summary.currentInvestment)}</h3>
                    <TrendBadge fallback="Live" />
                  </div>
                </article>
                <article className="summary-card">
                  <h6>Current Value</h6>
                  <div className="summary-card-value-row">
                    <h3>{formatCurrency(detail.current_value ?? summary.currentValue)}</h3>
                    <TrendBadge value={summary.totalReturnsPercent} />
                  </div>
                </article>
                <article className={`summary-card ${summary.totalReturnsValue > 0 ? "positive" : summary.totalReturnsValue < 0 ? "negative" : ""}`}>
                  <h6>Total Returns</h6>
                  <div className="summary-card-value-row">
                    <h3 className={summary.totalReturnsValue > 0 ? "positive" : summary.totalReturnsValue < 0 ? "negative" : ""}>
                      {formatCurrency(summary.totalReturnsValue)}
                    </h3>
                    <TrendBadge value={summary.totalReturnsPercent} />
                  </div>
                </article>
                <article className="summary-card">
                  <h6>Total Holdings</h6>
                  <div className="summary-card-value-row">
                    <h3>{summary.totalHoldings}</h3>
                    <TrendBadge fallback="Active" />
                  </div>
                </article>
                <article className="summary-card">
                  <h6>Idle Cash</h6>
                  <div className="summary-card-value-row">
                    <h3>{formatCurrency(toNumber(detail.idle_cash))}</h3>
                    <TrendBadge fallback="Uninvested" />
                  </div>
                </article>
                <article className={`summary-card ${summary.dayReturnsValue > 0 ? "positive" : summary.dayReturnsValue < 0 ? "negative" : ""}`}>
                  <h6>Day Returns</h6>
                  <div className="summary-card-value-row">
                    <h3 className={summary.dayReturnsValue > 0 ? "positive" : summary.dayReturnsValue < 0 ? "negative" : ""}>
                      {formatCurrency(summary.dayReturnsValue)}
                    </h3>
                    <TrendBadge value={summary.dayReturnsPercent} />
                  </div>
                </article>
                <article className={`summary-card ${summary.unrealizedReturnsValue > 0 ? "positive" : summary.unrealizedReturnsValue < 0 ? "negative" : ""}`}>
                  <h6>Un-Realized Returns</h6>
                  <div className="summary-card-value-row">
                    <h3 className={summary.unrealizedReturnsValue > 0 ? "positive" : summary.unrealizedReturnsValue < 0 ? "negative" : ""}>
                      {formatCurrency(detail.unrealized_returns_value ?? summary.unrealizedReturnsValue)}
                    </h3>
                    <TrendBadge value={summary.unrealizedReturnsPercent} />
                  </div>
                </article>
                <article className={`summary-card ${summary.realizedReturnsValue > 0 ? "positive" : summary.realizedReturnsValue < 0 ? "negative" : ""}`}>
                  <h6>Realized Returns</h6>
                  <div className="summary-card-value-row">
                    <h3 className={summary.realizedReturnsValue > 0 ? "positive" : summary.realizedReturnsValue < 0 ? "negative" : ""}>
                      {formatCurrency(summary.realizedReturnsValue)}
                    </h3>
                    <TrendBadge value={summary.realizedReturnsPercent} />
                  </div>
                </article>
                </div>
              </section>

              <HoldingsDataTable
                title="Active Holdings"
                rows={activeHoldingRows}
                searchPlaceholder="Search symbol, company, entry date..."
                columns={[
                  { key: "row_rank", label: "Rank" },
                  { key: "symbol_qty", label: "Symbol" },
                  { key: "company_name", label: "Company" },
                  { key: "entry_date", label: "Entry Date" },
                  { key: "entry_price", label: "Entry", align: "right" },
                  { key: "ltp", label: "LTP", align: "right" },
                  {
                    key: "day_pnl",
                    label: "Day P&L",
                    align: "right",
                    formatter: (row) => (
                      <span className={row.dayPnlPositive ? "positive" : row.dayPnlNegative ? "negative" : ""}>
                        {row.day_pnl as string}
                      </span>
                    ),
                  },
                  {
                    key: "total_pnl",
                    label: "Total P&L",
                    align: "right",
                    formatter: (row) => (
                      <span className={row.totalPnlPositive ? "positive" : row.totalPnlNegative ? "negative" : ""}>
                        {row.total_pnl as string}
                      </span>
                    ),
                  },
                  { key: "qty_date", label: "Qty", align: "right" },
                ]}
              />

              {exitedHoldingRows.length ? (
                <HoldingsDataTable
                  title="Exited Holdings"
                  rows={exitedHoldingRows}
                  searchPlaceholder="Search symbol, company, exit date..."
                  columns={[
                    { key: "symbol_qty", label: "Symbol" },
                    { key: "exit_type", label: "Exit Type" },
                    { key: "company_name", label: "Company" },
                    { key: "entry_date", label: "Entry Date" },
                    { key: "entry_price", label: "Entry Price" },
                    { key: "exit_date", label: "Exit Date" },
                    { key: "exit_price", label: "Exit Price" },
                    { key: "exited_qty", label: "Exited Qty" },
                    {
                      key: "pnl_text",
                      label: "P&L",
                      formatter: (row) => (
                        <span className={row.pnlPositive ? "positive" : row.pnlNegative ? "negative" : ""}>
                          {row.pnl_text as string}
                        </span>
                      ),
                    },
                  ]}
                />
              ) : null}

              {investmentSuggestions.length ? (
                <section className="scanner-portfolio-table-card">
                  <div className="eod-result-title">EOD INVESTMENT RESULT</div>
                  <div className="eod-summary-grid">
                    <div className="eod-summary-card">
                      <strong>Capital:</strong> {formatCurrency(capitalSummary?.total_capital || 0)}
                    </div>
                    <div className="eod-summary-card">
                      <strong>Used:</strong> {formatCurrency(capitalSummary?.used_capital || 0)}
                    </div>
                    <div className="eod-summary-card">
                      <strong>Remaining:</strong> {formatCurrency(capitalSummary?.remaining_capital || 0)}
                    </div>
                  </div>
                  <HoldingsDataTable
                    title="EOD Investment Result"
                    rows={investmentSuggestionRows}
                    searchPlaceholder="Search symbol, sector, universe..."
                    columns={[
                      { key: "rank", label: "Rank" },
                      { key: "universe", label: "Index" },
                      { key: "symbol", label: "Symbol" },
                      { key: "sector", label: "Sector" },
                      { key: "last_price", label: "Last Price" },
                      { key: "score", label: "Score" },
                      { key: "qty", label: "Qty" },
                      { key: "amount", label: "Amount" },
                      { key: "allocation", label: "Allocation" },
                    ]}
                  />
                  <button
                    type="button"
                    className="action-btn update-btn"
                    onClick={() =>
                      confirmAction(
                        "Update Investments",
                        "Are you sure you want to update this portfolio with the current score-based investments?",
                        UPDATE_INVESTMENTS_CONFIRM_ENDPOINT,
                        () => "",
                      )}
                    disabled={rebalanceLoading || !scoreRows.length || !investmentSuggestions.length}
                  >
                    Update Investments
                  </button>
                </section>
              ) : null}

              {scoreRows.length ? (
                <section className="scanner-portfolio-table-card">
                  <div className="table-subtitle">EOD Score Rows</div>
                  <HoldingsDataTable
                    title="EOD Score Rows"
                    rows={eodScoreTableRows}
                    searchPlaceholder="Search symbol, sector, universe..."
                    columns={[
                      { key: "rank", label: "Rank" },
                      { key: "universe", label: "Index" },
                      { key: "symbol", label: "Symbol" },
                      { key: "sector", label: "Sector" },
                      { key: "last_price", label: "Last Price" },
                      { key: "score", label: "Score" },
                    ]}
                  />
                </section>
              ) : null}
            </>
          )}
        </div>
      </div>
    </>
  );
}

const PORTFOLIO_DETAIL_CSS = `
.scanner-portfolio-detail-page {
  position: relative;
  min-height: 100%;
  background: linear-gradient(180deg, var(--nx-surface) 0%, var(--nx-surface) 45%, var(--nx-surface) 100%);
  color: var(--nx-heading);
  font-feature-settings: "tnum" 1, "cv11" 1;
}

.scanner-portfolio-detail-page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  padding: 10px 4px 0;
}

.scanner-portfolio-detail-page-header-main {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
}

.scanner-portfolio-detail-page-title {
  margin: 0;
  font-size: 21px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: var(--nx-heading);
}

.scanner-portfolio-detail-breadcrumb ol {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  list-style: none;
  color: var(--nx-body);
  font-size: 13px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.scanner-portfolio-detail-breadcrumb a {
  color: var(--nx-primary);
  font-weight: 600;
  text-decoration: none;
}

.scanner-portfolio-detail-breadcrumb a:hover {
  text-decoration: underline;
}

.scanner-portfolio-detail-shell {
  display: grid;
  gap: 18px;
}

.scanner-portfolio-detail-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1250;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(9, 20, 39, 0.45);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.scanner-portfolio-detail-modal {
  width: min(440px, calc(100vw - 32px));
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 20px;
  box-shadow: 0 24px 70px rgba(11, 35, 64, 0.28);
  padding: 30px 30px 26px;
  animation: scannerConfirmPopIn 0.2s ease-out;
}

.scanner-portfolio-detail-modal h3 {
  margin: 0 0 10px;
  font-size: 19px;
  font-weight: 800;
  color: var(--nx-heading);
}

.scanner-portfolio-detail-modal p {
  margin: 0 0 22px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--nx-body);
}

.scanner-portfolio-detail-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.scanner-portfolio-detail-modal-btn {
  border-radius: 10px;
  padding: 10px 20px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, opacity 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.scanner-portfolio-detail-modal-btn.secondary {
  border: 1px solid var(--nx-border);
  background: var(--nx-card);
  color: var(--nx-heading);
}

.scanner-portfolio-detail-modal-btn.secondary:hover {
  background: var(--nx-surface);
  border-color: var(--nx-border);
}

.scanner-portfolio-detail-modal-btn.primary {
  border: 1px solid var(--nx-primary);
  background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary) 100%);
  color: #fff;
  box-shadow: 0 8px 18px -6px rgba(18, 132, 208, 0.55);
}

.scanner-portfolio-detail-modal-btn.primary:hover:not(:disabled) {
  background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary-dark) 100%);
  transform: translateY(-1px);
  box-shadow: 0 10px 22px -6px rgba(18, 132, 208, 0.6);
}

.scanner-portfolio-detail-modal-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

.scanner-portfolio-detail-topbar,
.scanner-portfolio-settings,
.scanner-portfolio-table-card,
.scanner-portfolio-summary-section,
.scanner-portfolio-detail-loading,
.scanner-portfolio-detail-empty,
.scanner-portfolio-detail-error {
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 18px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 10px 30px -14px rgba(11, 65, 133, 0.16);
}

.scanner-portfolio-detail-topbar {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 20px 18px 24px;
  background: var(--nx-card);
  overflow: hidden;
}

.scanner-portfolio-detail-topbar::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 5px;
  background: linear-gradient(180deg, var(--nx-primary) 0%, var(--nx-primary) 55%, var(--nx-primary-dark) 100%);
}

.scanner-portfolio-detail-topbar h1 {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: var(--nx-heading);
}

.scanner-portfolio-detail-heading-wrap {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
}

.scanner-portfolio-detail-title-block {
  display: grid;
  gap: 7px;
}

.scanner-portfolio-detail-kicker,
.scanner-portfolio-section-kicker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 3px 10px 3px 8px;
  border-radius: 999px;
  background: var(--nx-surface-alt);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--nx-primary);
}

.scanner-portfolio-detail-kicker::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.18);
}

.scanner-portfolio-detail-refresh-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.scanner-portfolio-detail-now {
  font-size: 12px;
  font-weight: 500;
  color: var(--nx-heading);
}

.scanner-portfolio-detail-countdown {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgb(245 158 11 / 0.12);
  border: 1px solid rgb(245 158 11 / 0.35);
  color: #b45309;
  font-size: 11px;
  font-weight: 700;
}

.scanner-portfolio-detail-refresh-select {
  height: 30px;
  border: 1px solid var(--nx-border);
  border-radius: 8px;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--nx-heading);
  background: var(--nx-card);
  outline: none;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.scanner-portfolio-detail-refresh-select:hover {
  border-color: rgb(var(--nx-primary-rgb) / 0.45);
}

.scanner-portfolio-detail-back {
  border: 0;
  background: transparent;
  color: var(--nx-primary);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}

.scanner-portfolio-detail-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
}

.action-btn {
  min-height: 36px;
  border: 1px solid var(--nx-primary);
  border-radius: 9px;
  padding: 6px 16px;
  background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary) 100%);
  color: #fff;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.01em;
  cursor: pointer;
  min-width: 108px;
  box-shadow: 0 6px 16px -6px rgba(18, 132, 208, 0.55);
  transition: transform 0.18s ease, opacity 0.18s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.action-btn-content {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.action-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary-dark) 100%);
  box-shadow: 0 10px 22px -6px rgba(18, 132, 208, 0.6);
}

.action-btn:disabled {
  opacity: 0.6;
  cursor: wait;
  box-shadow: none;
}

.action-btn-danger {
  background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%);
  border-color: #dc2626;
  box-shadow: 0 6px 16px -6px rgba(220, 38, 38, 0.55);
}

.action-btn-danger:hover:not(:disabled) {
  background: linear-gradient(135deg, #ef4444 0%, #991b1b 100%);
  box-shadow: 0 10px 22px -6px rgba(220, 38, 38, 0.6);
}

.update-btn {
  margin-top: 16px;
}

.scanner-portfolio-detail-error {
  padding: 14px 16px;
  font-size: 14px;
}

.scanner-portfolio-detail-error {
  color: #b91c1c;
  background: rgb(239 68 68 / 0.12);
  border-color: rgb(239 68 68 / 0.35);
}

.scanner-portfolio-settings {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  padding: 18px 20px 22px;
}

.scanner-portfolio-settings div {
  display: grid;
  gap: 5px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--nx-surface);
  border: 1px solid var(--nx-border);
  transition: border-color 0.15s ease, background 0.15s ease;
}

.scanner-portfolio-settings div:hover {
  border-color: var(--nx-border);
  background: var(--nx-surface);
}

.scanner-portfolio-settings div.full {
  grid-column: span 2;
}

.scanner-portfolio-settings strong {
  color: var(--nx-muted);
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.scanner-portfolio-settings span {
  color: var(--nx-heading);
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.45;
  word-break: break-word;
}

.scanner-portfolio-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 4px;
  margin-bottom: 4px;
}

.scanner-portfolio-section-head h3 {
  margin: 4px 0 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: var(--nx-heading);
}

.scanner-portfolio-settings div.scanner-portfolio-section-head {
  grid-column: 1 / -1;
  padding: 0;
  margin-bottom: 6px;
  background: transparent;
  border: 0;
}

.scanner-portfolio-settings div.scanner-portfolio-section-head:hover {
  background: transparent;
}

.scanner-portfolio-summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.scanner-portfolio-summary-section {
  padding: 4px 20px 22px;
}

.summary-card {
  position: relative;
  display: grid;
  gap: 12px;
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 14px;
  padding: 18px 18px 16px;
  min-height: 112px;
  overflow: hidden;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03), 0 8px 20px -12px rgba(11, 65, 133, 0.14);
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.summary-card::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: linear-gradient(90deg, var(--nx-primary), var(--nx-primary));
}

.summary-card:hover {
  transform: translateY(-2px);
  border-color: var(--nx-border);
  box-shadow: 0 12px 26px -14px rgba(11, 65, 133, 0.28);
}

.summary-card.positive::before {
  background: linear-gradient(90deg, #34d399, #16a34a);
}

.summary-card.negative::before {
  background: linear-gradient(90deg, #fb7185, #e11d48);
}

.summary-card h6 {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--nx-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.summary-card h3 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--nx-heading);
}

.summary-card-value-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.summary-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
}

.summary-badge-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  font-size: 13px;
  line-height: 1;
}

.summary-badge.positive {
  background: rgb(34 197 94 / 0.12);
  border: 1px solid rgb(34 197 94 / 0.35);
  color: #16a34a !important;
}

.summary-badge.negative {
  background: rgb(239 68 68 / 0.12);
  border: 1px solid rgb(239 68 68 / 0.35);
  color: #ef4444 !important;
}

.summary-badge.neutral {
  background: var(--nx-surface);
  color: var(--nx-muted) !important;
  border: 1px solid var(--nx-border);
}

@keyframes scannerConfirmPopIn {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.scanner-portfolio-table-card {
  padding: 18px 20px 20px;
  overflow: hidden;
}

.scanner-portfolio-table-card h4 {
  margin: 0 0 14px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--nx-heading);
}

.eod-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.eod-section-header h4 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--nx-heading);
}

.eod-section-header span {
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--nx-surface);
  border: 1px solid var(--nx-border);
  color: var(--nx-body);
}

.eod-section-body {
  display: grid;
  gap: 14px;
}

.eod-option-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  align-items: center;
  color: var(--nx-muted);
  font-size: 12px;
  font-weight: 600;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--nx-surface);
  border: 1px dashed var(--nx-border);
}

.eod-check,
.eod-radio {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.eod-radio-group {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.eod-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.eod-toolbar-left,
.eod-toolbar-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.eod-toolbar-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 0 16px;
  border-radius: 999px;
  background: linear-gradient(135deg, var(--nx-surface-alt), var(--nx-surface-alt));
  border: 1px solid var(--nx-border);
  color: var(--nx-primary);
  font-size: 13px;
  font-weight: 800;
}

.eod-input,
.eod-select {
  min-height: 38px;
  border: 1px solid var(--nx-border);
  border-radius: 10px;
  background: var(--nx-card);
  color: var(--nx-heading);
  font-size: 13.5px;
  padding: 0 14px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.eod-input:focus,
.eod-select:focus {
  outline: none;
  border-color: var(--nx-primary);
  box-shadow: 0 0 0 3px rgba(71, 167, 223, 0.18);
}

.eod-input {
  width: 260px;
}

.eod-pill-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.eod-pill {
  border: 1px solid var(--nx-border);
  background: var(--nx-card);
  color: var(--nx-heading);
  border-radius: 999px;
  padding: 7px 14px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.eod-pill:hover {
  border-color: rgb(var(--nx-primary-rgb) / 0.45);
  transform: translateY(-1px);
}

.eod-pill.active {
  background: linear-gradient(135deg, var(--nx-primary), var(--nx-primary));
  border-color: var(--nx-primary);
  color: #fff;
  box-shadow: 0 6px 14px -6px rgba(18, 132, 208, 0.55);
}

.table-subtitle,
.eod-result-title {
  padding: 11px 14px;
  border-radius: 12px;
  text-align: center;
  font-weight: 800;
}

.table-subtitle {
  background: var(--nx-surface);
  color: var(--nx-heading);
  border: 1px solid var(--nx-border);
  margin-bottom: 14px;
}

.eod-result-title {
  background: linear-gradient(135deg, var(--nx-primary), var(--nx-primary));
  color: #fff;
  margin-bottom: 16px;
  box-shadow: 0 6px 16px -8px rgba(18, 132, 208, 0.5);
}

.eod-table-wrap,
.table-wrap {
  border: 1px solid var(--nx-border);
  border-radius: 14px;
  overflow: hidden;
  position: relative;
  background: var(--nx-card);
}

.eod-table-scroll,
.table-wrap {
  overflow-x: auto;
}

.eod-table,
.holdings-table {
  width: 100%;
  min-width: 980px;
  border-collapse: separate;
  border-spacing: 0;
}

.eod-table thead th,
.holdings-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: linear-gradient(180deg, var(--nx-surface) 0%, var(--nx-surface) 100%);
  border-bottom: 1px solid var(--nx-border);
  color: var(--nx-body);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 12px 14px;
  white-space: nowrap;
  text-align: left;
}

.eod-table thead th button,
.holdings-table thead th button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  padding: 0;
}

.eod-table tbody td,
.holdings-table tbody td {
  border-bottom: 1px solid var(--nx-border);
  padding: 11px 14px;
  font-size: 13px;
  color: var(--nx-heading);
  vertical-align: middle;
  white-space: nowrap;
}

.eod-table tbody tr:last-child td,
.holdings-table tbody tr:last-child td {
  border-bottom: 0;
}

.eod-table tbody tr.striped,
.holdings-table tbody tr.striped {
  background: var(--nx-surface);
}

.eod-table tbody tr.hoverable,
.holdings-table tbody tr.hoverable {
  transition: background 0.12s ease;
}

.eod-table tbody tr.hoverable:hover,
.holdings-table tbody tr.hoverable:hover {
  background: var(--nx-surface);
}

.eod-table tbody tr.selected,
.holdings-table tbody tr.selected {
  background: var(--nx-surface-alt);
}

.eod-table .right,
.holdings-table .right {
  text-align: right;
}

.eod-table .center,
.holdings-table .center {
  text-align: center;
}

.empty-note {
  color: var(--nx-body);
  padding: 8px 0;
}

.eod-empty {
  padding: 44px 20px;
  text-align: center;
  color: var(--nx-muted);
  font-size: 0.94rem;
  font-weight: 600;
}

.eod-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  flex-wrap: wrap;
}

.eod-pagination-info {
  color: var(--nx-muted);
  font-size: 12px;
  font-weight: 600;
}

.eod-pagination-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.eod-mini-btn {
  border: 1px solid var(--nx-border);
  background: var(--nx-card);
  color: var(--nx-heading);
  border-radius: 999px;
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.eod-mini-btn:hover:not(:disabled) {
  background: var(--nx-primary);
  border-color: var(--nx-primary);
  color: #fff;
}

.eod-mini-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.eod-loading {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--nx-card) 78%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  z-index: 2;
  color: var(--nx-primary);
  font-size: 0.95rem;
  font-weight: 700;
  backdrop-filter: blur(4px);
}

.eod-spinner {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid rgba(18, 132, 208, 0.2);
  border-top-color: var(--nx-primary);
  animation: eod-spin 0.8s linear infinite;
}

@keyframes eod-spin {
  to { transform: rotate(360deg); }
}

.eod-summary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.eod-summary-card {
  text-align: center;
  background: var(--nx-surface);
  padding: 14px 10px;
  color: var(--nx-heading);
  border: 1px solid var(--nx-border);
  border-radius: 12px;
  font-weight: 800;
}

.positive {
  color: #16a34a !important;
}

.negative {
  color: #e11d48 !important;
}

.scanner-portfolio-detail-loading,
.scanner-portfolio-detail-empty {
  display: grid;
  place-items: center;
  gap: 10px;
  padding: 46px 20px;
  text-align: center;
}

.scanner-portfolio-detail-spinner {
  width: 28px;
  height: 28px;
  border: 3px solid rgba(18, 132, 208, 0.2);
  border-top-color: var(--nx-primary);
  border-radius: 999px;
  animation: scanner-portfolio-detail-spin 0.9s linear infinite;
}

@keyframes scanner-portfolio-detail-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1280px) {
  .scanner-portfolio-summary-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .scanner-portfolio-settings {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 820px) {
  .scanner-portfolio-detail-page-header {
    flex-direction: column;
    align-items: flex-start;
    margin-bottom: 18px;
  }

  .scanner-portfolio-detail-page-header-main {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .scanner-portfolio-detail-topbar {
    flex-direction: column;
  }

  .scanner-portfolio-detail-heading-wrap {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .scanner-portfolio-detail-refresh-bar {
    width: 100%;
  }

  .scanner-portfolio-detail-actions {
    justify-content: flex-start;
  }

  .scanner-portfolio-summary-grid,
  .eod-summary-grid,
  .scanner-portfolio-settings {
    grid-template-columns: 1fr;
  }

  .eod-toolbar {
    flex-direction: column;
    align-items: stretch;
  }

  .eod-option-row {
    flex-direction: column;
    align-items: flex-start;
  }

  .eod-toolbar-left,
  .eod-toolbar-right {
    width: 100%;
  }

  .eod-input {
    width: 100%;
  }

  .summary-card h3 {
    font-size: 21px;
  }

  .scanner-portfolio-settings div.full {
    grid-column: auto;
  }

  .scanner-portfolio-detail-topbar h1 {
    font-size: 22px;
  }

  .rb-result-columns {
    flex-direction: column;
  }

  .rb-col {
    min-width: 0;
  }
}

.rb-result-modal {
  width: min(1200px, calc(100vw - 32px));
  max-height: calc(100vh - 60px);
  overflow-y: auto;
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 20px;
  box-shadow: 0 24px 70px rgba(11, 35, 64, 0.3);
  display: flex;
  flex-direction: column;
  animation: scannerConfirmPopIn 0.2s ease-out;
}

.rb-result-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 24px 16px;
  border-bottom: 1px solid var(--nx-border);
  background: linear-gradient(135deg, var(--nx-surface), var(--nx-surface));
  border-radius: 20px 20px 0 0;
}

.rb-result-header h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: var(--nx-heading);
}

.rb-result-close {
  border: 1px solid var(--nx-border);
  background: var(--nx-card);
  color: var(--nx-primary);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-size: 13px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease, color 0.15s ease;
}

.rb-result-close:hover {
  background: var(--nx-primary);
  color: #fff;
}

.rb-result-metrics {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--nx-border);
  background: var(--nx-card);
}

.trend-chart-wrap {
  padding: 16px 20px 20px;
}

.trend-body {
  padding: 16px 20px 4px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.trend-body .trend-chart-wrap {
  padding: 0;
}

.scanner-metrics-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 16px;
}

.scanner-metric-card {
  grid-column: span 3;
  border: 1px solid var(--nx-border);
  border-radius: 14px;
  background: var(--nx-card);
  padding: 14px 16px;
}

.scanner-metric-label {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--nx-body);
  font-size: 0.86rem;
}

.scanner-metric-label-icon {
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

.scanner-metric-value {
  margin-top: 12px;
  color: var(--nx-heading);
  font-size: 1.4rem;
  font-weight: 700;
}

.scanner-metric-note {
  margin-top: 6px;
  color: var(--nx-body);
  font-size: 0.78rem;
  font-weight: 600;
}

.scanner-big-card {
  grid-column: span 6;
  border: 1px solid var(--nx-border);
  border-radius: 16px;
  background: var(--nx-card);
  padding: 16px 16px 18px;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.05);
}

.scanner-big-card-head {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--nx-heading);
  font-size: 0.98rem;
  font-weight: 700;
}

.scanner-big-card-icon {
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

.scanner-big-card-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  align-items: center;
  margin-top: 16px;
}

.scanner-big-card-stats h4 {
  margin: 0;
  color: var(--nx-heading);
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.35;
}

.scanner-big-card-stats h4:last-child {
  text-align: right;
}

.scanner-section {
  border-radius: 16px;
  background: var(--nx-card);
  padding: 20px;
  border: 1px solid var(--nx-border);
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.05);
}

.scanner-section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 16px;
  color: #1e7e34;
  font-size: 0.98rem;
  font-weight: 800;
}

.scanner-table-wrap {
  overflow-x: auto;
}

.scanner-table {
  width: 100%;
  border-collapse: collapse;
  text-align: center;
  font-size: 14px;
  min-width: 1280px;
}

.scanner-table th {
  background: #009c3b;
  color: #fff;
  padding: 10px 8px;
  font-weight: 700;
}

.scanner-table td {
  padding: 10px 8px;
  border-bottom: 1px solid var(--nx-border);
  color: var(--nx-heading);
  vertical-align: middle;
}

.scanner-table .year-cell {
  font-weight: 700;
  font-size: 1.05rem;
  color: var(--nx-heading);
}

.scanner-month-cell {
  min-width: 110px;
}

.scanner-month-roi {
  font-size: 0.95rem;
  font-weight: 800;
  line-height: 1.2;
  margin-bottom: 4px;
}

.scanner-month-meta {
  display: grid;
  gap: 2px;
  font-size: 0.8rem;
  line-height: 1.25;
  color: var(--nx-heading);
}

.scanner-month-meta span {
  font-weight: 700;
  color: var(--nx-heading);
}

.scanner-month-empty {
  color: var(--nx-body);
  font-size: 0.95rem;
}

@media (max-width: 720px) {
  .scanner-metric-card,
  .scanner-big-card {
    grid-column: span 12;
  }
}

.rb-metric {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 20px;
  border-right: 1px solid var(--nx-border);
}

.rb-metric:last-child {
  border-right: 0;
}

.rb-metric span {
  font-size: 11.5px;
  color: var(--nx-muted);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.rb-metric strong {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: -0.01em;
  color: var(--nx-heading);
}

.rb-result-columns {
  display: flex;
  gap: 0;
  flex: 1;
}

.rb-col {
  flex: 1;
  min-width: 0;
  padding: 16px 18px;
  border-right: 1px solid var(--nx-border);
}

.rb-col:last-child {
  border-right: 0;
}

.rb-col-title {
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  padding: 5px 10px;
  border-radius: 999px;
  display: inline-block;
  margin-bottom: 12px;
}

.rb-col-title.exit {
  background: rgb(239 68 68 / 0.12);
  color: #dc2626;
}

.rb-col-title.buy {
  background: rgb(34 197 94 / 0.12);
  color: #16a34a;
}

.rb-empty {
  font-size: 13px;
  color: var(--nx-muted);
  padding: 8px 0;
  margin: 0;
}

.rb-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.rb-table th {
  text-align: left;
  padding: 8px 10px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--nx-muted);
  border-bottom: 1px solid var(--nx-border);
  white-space: nowrap;
  background: var(--nx-surface);
}

.rb-table td {
  padding: 8px 10px;
  color: var(--nx-heading);
  border-bottom: 1px solid var(--nx-border);
  white-space: nowrap;
}

.rb-table tbody tr:hover td {
  background: var(--nx-surface);
}

.rb-table td.sym {
  font-weight: 700;
  color: var(--nx-heading);
}

.rb-table .positive { color: #16a34a; font-weight: 700; }
.rb-table .negative { color: #e11d48; font-weight: 700; }

.rb-result-footer {
  padding: 14px 24px;
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--nx-border);
}
`;
