import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { authFetch } from "../../utils/authGuard";
import { useParams } from "react-router";
import { createPortal } from "react-dom";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import PortfolioTrendPanel, { type PortfolioTrendResponse } from "../../components/scanner/PortfolioTrendPanel";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import Select from "../../components/form/Select";
import { KpiCard, ScannerSectionHead, type Kpi } from "../../components/scanner/BacktestResultsOverview";
import { SCANNER_CARD_CLS } from "../../components/scanner/styles";
import { toDisplayFormula } from "../../components/scanner/formula";
import { universeName } from "../../components/scanner/universes";
import { useCanSeeScoreModel } from "../../utils/useCanSeeScoreModel";
import { ToggleSwitch } from "../../components/scanner/FormParts";
import { EodCapitalSummary } from "../../components/scanner/EodResults";
import { rolloverPicks } from "../../components/scanner/stockRollover";
import { priceBounds, priceFilterText } from "../../components/scanner/priceFilter";
import { daysBetween, nextRebalanceDate } from "../../components/scanner/rebalanceSchedule";
import {
  ArrowDown, ArrowUp, ArrowUpDown, Calculator, Factory, TriangleAlert, ChevronDown, ChevronLeft, ChevronRight, Coins, Layers, LineChart, ListOrdered, LogOut, PieChart, PiggyBank, Repeat, Search, SlidersHorizontal, TrendingDown, TrendingUp, Wallet, CalendarDays, Sigma, RefreshCw, WalletCards,
} from "lucide-react";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";

const SCANNER_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const REFRESH_SECONDS = 5;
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
  budget?: number | string;
  skip_reason?: string;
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
  /** picks that could not be bought, with the reason */
  skipped_stocks: { symbol: string; rank: number; entry_price: number; reason: string }[];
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

// a left-aligned column right after a right-aligned one would touch its numbers: give it room
function leftAfterRight(columns: HoldingsColumn<any>[], index: number) {
  const column = columns[index];
  return index > 0 && columns[index - 1].align === "right" && (!column.align || column.align === "left") ? "pl-9" : "";
}

const pnlText = (amount: number, base: number) => (
  <span className={amount > 0 ? "positive" : amount < 0 ? "negative" : ""}>
    {`${amount.toFixed(2)} (${(base > 0 ? (amount / base) * 100 : 0).toFixed(2)}%)`}
  </span>
);
const sumOf = <Row,>(rows: Row[], pick: (row: Row) => number) => rows.reduce((total, row) => total + pick(row), 0);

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

const tabClass = (active: boolean) =>
  `-mb-px inline-flex h-11 items-center gap-2 border-b-[3px] px-4 text-sm font-semibold transition disabled:cursor-wait disabled:opacity-60 ${
    active ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"
  }`;

/** Same look as the tables on the Backtest page: section head, search, blue header row, pagination. */
function HoldingsDataTable<Row extends Record<string, unknown>>({
  title,
  rows,
  columns,
  searchPlaceholder,
  icon,
  caption,
  action,
  footer,
}: {
  title: string;
  rows: Row[];
  columns: HoldingsColumn<Row>[];
  searchPlaceholder: string;
  icon?: ReactNode;
  caption?: ReactNode;
  action?: ReactNode;
  /** a totals row under the table: given every row that matches the search (all pages), column key -> what to show */
  footer?: (rows: Row[]) => Record<string, ReactNode>;
}) {
  const [searchText, setSearchText] = useState("");
  const [sortState, setSortState] = useState<SortState>(null);
  const [pageSize, setPageSize] = useState(15);
  const [pageIndex, setPageIndex] = useState(0);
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
  const footerCells = useMemo(() => (footer ? footer(filteredRows) : {}), [footer, filteredRows]);

  const sortedRows = useMemo(() => {
    if (!sortState) return filteredRows;
    return [...filteredRows].sort((left, right) => {
      const result = compareValues(left[sortState.key], right[sortState.key]);
      return sortState.direction === "asc" ? result : -result;
    });
  }, [filteredRows, sortState]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const start = safePageIndex * pageSize;
  const paginatedRows = sortedRows.slice(start, start + pageSize);

  useEffect(() => {
    setPageIndex(0);
  }, [deferredSearch, pageSize]);

  const toggleSort = (key: string) => {
    setSortState((current) => {
      if (!current || current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  };

  const align = (value?: string) => (value === "right" ? "text-right" : value === "center" ? "text-center" : "text-left");
  const pageBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-surface-alt hover:text-heading disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <section className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={icon ?? <ListOrdered className="size-[18px]" aria-hidden="true" />}
        title={title}
        caption={caption ?? `${rows.length} stock${rows.length === 1 ? "" : "s"}`}
        right={action}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-[270px] max-w-full rounded-lg border border-border bg-card pl-9 pr-3 text-[13px] text-heading outline-none transition placeholder:text-muted hover:border-primary/50 focus:border-primary focus:ring-4 focus:ring-primary/15"
          />
        </label>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          Rows per page
          <div className="w-[88px]">
            <Select
              className="h-8! min-h-8 rounded-lg! px-2.5! text-[12.5px] shadow-none!"
              menuClassName="p-1"
              optionClassName="rounded-md py-1.5"
              selectedOptionClassName="rounded-md py-1.5"
              options={PAGE_SIZE_OPTIONS.map((size) => ({ value: String(size), label: String(size) }))}
              value={String(pageSize)}
              onChange={(value) => setPageSize(Number(value))}
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {columns.map((column, columnIndex) => {
                const active = sortState?.key === column.key;
                const Icon = !active ? ArrowUpDown : sortState?.direction === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th key={column.key} className={`bg-primary px-3 py-2 text-white first:rounded-l-lg last:rounded-r-lg dark:bg-primary/85 ${align(column.align)} ${leftAfterRight(columns, columnIndex)}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort(column.key)}
                      className={`inline-flex items-center gap-1.5 text-[12.5px] font-bold uppercase leading-5 tracking-[0.06em] ${column.align === "right" ? "flex-row-reverse" : ""}`}
                    >
                      {column.label}
                      <Icon className={`size-4 ${active ? "" : "opacity-60"}`} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paginatedRows.map((row, index) => (
              <tr
                key={getTableRowId(row)}
                className={`transition-colors hover:bg-primary/[0.07] [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg ${index % 2 ? "bg-surface dark:bg-white/[0.03]" : "bg-card"}`}
              >
                {columns.map((column, columnIndex) => (
                  <td key={column.key} className={`border-b border-border/60 px-3 py-2.5 font-medium tabular-nums text-heading ${align(column.align)} ${leftAfterRight(columns, columnIndex)}`}>
                    {column.formatter ? column.formatter(row, start + index) : getStringValue(row[column.key] ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
            {!paginatedRows.length ? (
              <tr>
                <td colSpan={columns.length} className="py-10 text-center text-[13px] text-muted">No stocks match your search.</td>
              </tr>
            ) : null}
          </tbody>
          {footer && filteredRows.length ? (
            <tfoot>
              <tr className="bg-primary/[0.07] [&>td:first-child]:rounded-l-lg [&>td:last-child]:rounded-r-lg">
                {columns.map((column, columnIndex) => (
                  <td key={column.key} className={`px-3 py-3 font-bold tabular-nums text-heading ${align(column.align)} ${leftAfterRight(columns, columnIndex)}`}>
                    {footerCells[column.key] ?? ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12.5px] text-muted">
          Showing <b className="text-heading">{sortedRows.length ? start + 1 : 0}</b>–<b className="text-heading">{Math.min(start + pageSize, sortedRows.length)}</b> of{" "}
          <b className="text-heading">{sortedRows.length}</b>
        </span>
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <button type="button" className={pageBtn} disabled={safePageIndex === 0} onClick={() => setPageIndex(safePageIndex - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></button>
          <span className="px-2 text-[12.5px] text-muted">Page <b className="text-heading">{safePageIndex + 1}</b> of {totalPages}</span>
          <button type="button" className={pageBtn} disabled={safePageIndex >= totalPages - 1} onClick={() => setPageIndex(safePageIndex + 1)} aria-label="Next page"><ChevronRight className="size-4" /></button>
        </nav>
      </div>
    </section>
  );
}

function buildInvestmentSuggestions(portfolio: PortfolioDetail | null, rows: ScoreRow[]) {
  // what the portfolio has to invest: its idle cash plus what the open holdings are worth now.
  // (current_value leaves the cash out: with nothing held it is only the profit or loss so far,
  // which can be negative and gave negative quantities)
  const heldValue = (portfolio?.investments ?? [])
    .filter((row) => toNumber(row.position_status, 1) === 1)
    .reduce((sum, row) => sum + toNumber(row.ltp) * getQuantity(row), 0);
  const totalCapital = Math.max(0, toNumber(portfolio?.idle_cash) + heldValue);
  const entryRank = Math.max(1, toNumber(portfolio?.entry_rank, 0));
  const equalInvestment = entryRank > 0 ? totalCapital / entryRank : 0;
  let usedCapital = 0;

  const ranked = [...rows].sort((left, right) => rankValue(left) - rankValue(right));
  const picked = portfolio?.portfolio?.stock_rollover === true
    ? rolloverPicks(ranked, entryRank, toNumber(portfolio?.exit_rank), totalCapital, rankValue, (s) => toNumber(s.last_price))
    : ranked.slice(0, entryRank);
  const suggestions: InvestmentSuggestion[] = picked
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

const signedPercent = (value: unknown) => {
  const n = toNumber(value);
  return `${n > 0 ? "+" : ""}${formatPercent(n)}`;
};

/** A returns figure as a KPI card, coloured by its sign. */
function returnKpi(label: string, shown: unknown, value: number, percent: number): Kpi {
  return {
    label,
    icon: value < 0 ? TrendingDown : TrendingUp,
    value: formatCurrency(shown),
    tone: value > 0 ? "up" : value < 0 ? "down" : "flat",
    sub: signedPercent(percent),
  };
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
  const [setupOpen, setSetupOpen] = useState(false);
  const canSeeScoreModel = useCanSeeScoreModel();
  const [activeTab, setActiveTab] = useState<"holdings" | "score" | "trend">("holdings");
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  const [investmentSuggestions, setInvestmentSuggestions] = useState<InvestmentSuggestion[]>([]);
  const [capitalSummary, setCapitalSummary] = useState<CapitalSummary | null>(null);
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
        setError("");
      }

      const liveEndpoint = combined
        ? `${SCANNER_API_BASE}/live_prices/combained_strategy/${encodeURIComponent(strategyId)}`
        : `${SCANNER_API_BASE}/live_prices/strategy/${encodeURIComponent(strategyId)}`;
      const scannerEndpoint = combined
        ? `${SCANNER_API_BASE}/combainedDetailPortfolio/${encodeURIComponent(strategyId)}`
        : `${SCANNER_API_BASE}/detailPortfolio/${encodeURIComponent(strategyId)}`;

      let response: Response;
      let json: unknown;

      try {
        response = await authFetch(liveEndpoint);
        json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error((json && typeof json === "object" && ("detail" in json || "message" in json))
            ? String((json as Record<string, unknown>).detail || (json as Record<string, unknown>).message)
            : "Live portfolio endpoint unavailable.");
        }
      } catch {
        response = await authFetch(scannerEndpoint);
        json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error((json && typeof json === "object" && ("detail" in json || "message" in json))
            ? String((json as Record<string, unknown>).detail || (json as Record<string, unknown>).message)
            : "Unable to load portfolio detail.");
        }
      }

      setDetail(json && typeof json === "object" ? (json as PortfolioDetail) : null);
    } catch (fetchError) {
      // a failed background refresh keeps the values on screen
      if (!options?.silent) {
        setError(fetchError instanceof Error ? fetchError.message : "Unable to load portfolio detail.");
      }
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

  // nothing held (for example right after Exit Gold): there is nothing to rebalance, so the
  // portfolio has to be scored and invested again
  const noHoldings = Boolean(detail) && activeHoldings.length === 0;

  // live refresh: re-read the portfolio, which the backend prices from the Angel One websocket
  const hasDetail = Boolean(detail);
  useEffect(() => {
    if (!hasDetail) return;

    let busy = false;
    const refreshIntervalId = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      await loadDetail({ silent: true });
      busy = false;
    }, REFRESH_SECONDS * 1000);

    return () => window.clearInterval(refreshIntervalId);
  }, [hasDetail, combined, strategyId]);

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
          serial_no: index + 1,
          company_name: String(row.company_name ?? "N/A"),
          sector: String(row.sector || "–"),
          qty: formatInteger(getQuantity(row)),
          // what was put in: the amount saved with the holding, else entry price x quantity
          investment: formatCurrency(toNumber(row.investment_amount) || toNumber(row.entry_price) * getQuantity(row)),
          entry_date: formatDate(row.entry_date),
          entry_price: toNumber(row.entry_price).toFixed(2),
          ltp: toNumber(row.ltp).toFixed(2),
          // plain numbers for the totals row
          costValue: toNumber(row.investment_amount) || toNumber(row.entry_price) * getQuantity(row),
          dayValue: dayPnlValue,
          // today's change is measured on yesterday's value (a stock bought today: on what was paid)
          dayBase: showOverallAsDay ? toNumber(row.investment_amount) || toNumber(row.entry_price) * getQuantity(row) : toNumber(row.ltp) * getQuantity(row) - dayPnlValue,
          totalValue: totalPnlValue,
          day_pnl: `${dayPnlValue.toFixed(2)} (${dayPnlPercent.toFixed(2)}%)`,
          total_pnl: `${toNumber(row.overall_pnl_amount).toFixed(2)} (${toNumber(row.overall_pnl_percent).toFixed(2)}%)`,
          dayPnlPositive: dayPnlValue > 0,
          dayPnlNegative: dayPnlValue < 0,
          totalPnlPositive: totalPnlValue > 0,
          totalPnlNegative: totalPnlValue < 0,
        };
      }),
    [activeHoldings, currentDate],
  );

  // picks that could not be bought when this portfolio was invested (status 3): kept with the reason
  const skippedRows = useMemo(
    () =>
      investments
        .filter((item) => toNumber(item.position_status, 1) === 3)
        .map((row, index) => ({
          serial_no: index + 1,
          date: formatDate(row.entry_date),
          company_name: String(row.company_name ?? row.symbol ?? "N/A"),
          sector: String(row.sector || "–"),
          rank: String(row.rank ?? "–"),
          price: formatCurrency(row.entry_price),
          budget: formatCurrency(row.budget),
          reason: String(row.skip_reason || "—"),
        })),
    [investments],
  );

  const exitedHoldingRows = useMemo(
    () =>
      exitedHoldings.map((row, index) => {
        const pnl = toNumber(row.overall_pnl_amount);
        const qty = getExitedQuantity(row);
        return {
          serial_no: index + 1,
          exit_type: row.secondary_exit_date ? "Primary" : "Secondary",
          company_name: String(row.company_name ?? "N/A"),
          sector: String(row.sector || "–"),
          entry_date: formatDate(row.entry_date),
          qty: formatInteger(qty),
          // what was put in: the amount saved with the holding, else entry price x quantity
          investment: formatCurrency(toNumber(row.investment_amount) || toNumber(row.entry_price) * qty),
          entry_price: toNumber(row.entry_price).toFixed(2),
          exit_price: toNumber(row.exit_price).toFixed(2),
          exit_date: formatDate(row.exit_date),
          pnl_text: `${toNumber(row.overall_pnl_amount).toFixed(2)} (${toNumber(row.overall_pnl_percent).toFixed(2)}%)`,
          costValue: toNumber(row.investment_amount) || toNumber(row.entry_price) * qty,
          pnlValue: pnl,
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
        universe: universeName(row.universe),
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
        universe: universeName(String(row.universe ?? "")),
        symbol: String(row.symbol ?? ""),
        sector: String(row.sector ?? ""),
        last_price: toNumber(row.last_price).toFixed(2),
        score: toNumber(row.score).toFixed(6),
      })),
    [scoreRows],
  );

  const pageTitle = detail?.strategy_name || detail?.portfolio_name || "Portfolio Detail";

  // Rebalance is only enabled on its scheduled day, unless "Manual rebalance" is ticked
  const [manualRebalance, setManualRebalance] = useState(false);
  const [holidays, setHolidays] = useState<ReadonlySet<string>>(new Set<string>());
  useEffect(() => {
    fetch(`${SCANNER_API_BASE}/market_holidays`)
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => { if (Array.isArray(json?.dates)) setHolidays(new Set<string>(json.dates)); })
      .catch(() => undefined); // without the list only weekends are skipped
  }, []);
  const today = currentDate.toDateString();
  const nextRebalance = useMemo(
    () =>
      detail
        ? nextRebalanceDate(
            {
              frequency: String(detail.rebalance_frequency ?? ""),
              day: String(detail.rebalance_date ?? ""),
              alternative: String(detail.portfolio?.alternative_rebalance_day ?? ""),
              createdAt: String(detail.portfolio?.created_at ?? ""),
            },
            holidays,
            new Date(today),
          )
        : null,
    [detail, holidays, today],
  );
  const daysToRebalance = nextRebalance ? daysBetween(new Date(today), nextRebalance) : null;
  const rebalanceDue = daysToRebalance === 0;
  const rebalanceLabel = rebalanceLoading
    ? "Working..."
    : manualRebalance
      ? "Manual Rebalance"
      : daysToRebalance === null
        ? "Rebalance date not set"
        : rebalanceDue
          ? "Rebalance Today"
          : `Rebalance in ${daysToRebalance} day${daysToRebalance === 1 ? "" : "s"}`;
  const nextRebalanceText = nextRebalance?.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });

  async function handleAction(
    endpoint: string,
    successMessage: (json: Record<string, unknown>) => string,
  ): Promise<Record<string, unknown>> {
    try {
      setRebalanceLoading(true);
      const response = await authFetch(`${SCANNER_API_BASE}/${endpoint}/${encodeURIComponent(strategyId)}`);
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
    if (currentAction.endpoint.endsWith("rebalance")) setManualRebalance(false);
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
        skipped_stocks: ((json.skipped_stocks as any[]) ?? []).map((s) => ({
          symbol: String(s.symbol ?? ""),
          rank: toNumber(s.rank),
          entry_price: toNumber(s.entry_price),
          reason: String(s.reason ?? ""),
        })),
      });
    }
  }

  async function getScore() {
    if (!detail) return;
    try {
      setScoreLoading(true);
      setError("");
      const hasSecondaryFormula = String(detail.formula_1 ?? "").trim().length > 0;
      const price = priceBounds(detail.portfolio ?? {});
      const payload = {
        index_name: detail.strategy_index ?? detail.portfolio?.indexes ?? [],
        sectors: detail.sector ?? detail.portfolio?.sectors ?? [],
        min_price: price.min,
        max_price: price.max,
        top_n: toNumber(detail.entry_rank, 0),
        total_capital: toNumber(detail.current_value, 0),
        score_date: new Date().toISOString().split("T")[0],
        formula: detail.formula ?? "",
        score_model: detail.score_model ?? String(detail.portfolio?.score_model ?? "current"),
        ...(hasSecondaryFormula
          ? {
              index_name_1: detail.strategy_index ?? detail.portfolio?.indexes ?? [],
              sectors_1: detail.sector ?? detail.portfolio?.sectors ?? [],
              min_price_1: price.min,
              max_price_1: price.max,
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
      const response = await authFetch(`${SCANNER_API_BASE}/portfolioTrend/${encodeURIComponent(strategyId)}`);
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error((json && (json.detail || json.message)) || "Unable to load portfolio trend.");
      }
      setTrendData(json as PortfolioTrendResponse);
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
      const response = await authFetch(`${SCANNER_API_BASE}/update_portfolio`, {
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
      setActiveTab("holdings");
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
        <PageBreadcrumb pageTitle={pageTitle} />

        <div className="scanner-portfolio-detail-shell">
          <StatusToast toast={notice} onClose={() => setNotice(null)} />
          <Modal isOpen={Boolean(pendingAction)} onClose={() => setPendingAction(null)} className="m-4 w-full max-w-[440px] overflow-hidden p-0">
            <div className="border-b border-border bg-surface px-5 py-4">
              <h4 className="m-0 text-base font-bold text-heading">{pendingAction?.title}</h4>
            </div>
            <div className="bg-card px-5 py-5">
              <p className="m-0 text-sm text-body">{pendingAction?.message}</p>
              <div className="mt-5 flex justify-end gap-3">
                <button type="button" className="inline-flex h-10 min-w-[82px] items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-body transition hover:border-primary hover:text-primary" onClick={() => setPendingAction(null)} disabled={rebalanceLoading}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
                  onClick={() => proceedPendingAction()}
                  disabled={rebalanceLoading}
                >
                  {rebalanceLoading ? "Processing..." : "Proceed"}
                </button>
              </div>
            </div>
          </Modal>
          <Modal isOpen={Boolean(rebalanceResult)} onClose={() => setRebalanceResult(null)} className="m-4 w-full max-w-[1000px] overflow-hidden p-0">
            <div className="border-b border-border bg-surface px-5 py-4">
              <h4 className="m-0 text-base font-bold text-heading">Rebalance Summary</h4>
              <p className="m-0 mt-1 text-xs text-body">Stocks sold and bought in this rebalance</p>
            </div>
            <div className="bg-card px-5 py-5">
              {/* this popup sits outside the page, so it brings the page's scoped styles with it (minus the page's own padding and background) */}
              <style>{scopeCss(RB_RESULT_CSS, ".rb-result-scope")}</style>
              <div className="rb-result-scope max-h-[68vh] overflow-y-auto">
                {rebalanceResult ? (
                  <>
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
                {rebalanceResult.skipped_stocks.length ? (
                  <div className="rb-col" style={{ borderTop: "1px solid var(--nx-border)" }}>
                    <div className="rb-col-title exit">Skipped ({rebalanceResult.skipped_stocks.length})</div>
                    <table className="rb-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Symbol</th>
                          <th>1 Share Costs</th>
                          <th>Why it was skipped</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rebalanceResult.skipped_stocks.map((s) => (
                          <tr key={s.symbol}>
                            <td>{s.rank}</td>
                            <td className="sym">{s.symbol}</td>
                            <td>{toNumber(s.entry_price).toFixed(2)}</td>
                            <td style={{ whiteSpace: "normal", maxWidth: 520 }}>{s.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                  </>
                ) : null}
              </div>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:bg-primary-dark"
                  onClick={() => setRebalanceResult(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </Modal>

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
              {hasActiveGoldBees ? null : (
                <div role="tablist" aria-label="Portfolio sections" className="flex flex-wrap items-center gap-1 border-b border-border">
                  <button type="button" role="tab" aria-selected={activeTab === "holdings"} className={tabClass(activeTab === "holdings")} onClick={() => setActiveTab("holdings")}>
                    <Layers className="size-4" aria-hidden="true" /> Holdings
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "score"}
                    className={tabClass(activeTab === "score")}
                    onClick={() => {
                      setActiveTab("score");
                      if (!scoreRows.length && !scoreLoading) void getScore();
                    }}
                  >
                    <Calculator className="size-4" aria-hidden="true" /> Score
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "trend"}
                    className={tabClass(activeTab === "trend")}
                    onClick={() => {
                      setActiveTab("trend");
                      if (!trendLoading) void loadPortfolioTrend();
                    }}
                  >
                    <LineChart className="size-4" aria-hidden="true" /> Portfolio Trend
                  </button>
                </div>
              )}

              {activeTab !== "trend" || hasActiveGoldBees ? (
                <section className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.05)]">
                  <button
                    type="button"
                    onClick={() => setSetupOpen((open) => !open)}
                    aria-expanded={setupOpen}
                    aria-controls="portfolio-setup"
                    className="group flex w-full items-center justify-between gap-3 bg-gradient-to-r from-primary/12 via-primary/[0.04] to-transparent px-5 py-4 text-left transition hover:from-primary/[0.18]"
                  >
                    <span className="flex items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.8)]">
                        <SlidersHorizontal className="size-5" aria-hidden="true" />
                      </span>
                      <span>
                        <span className="block font-heading text-base font-bold text-heading">{activeTab === "score" ? "EOD Setup" : "Portfolio Setup"}</span>
                        <span className="block text-xs text-muted">{activeTab === "score" ? "Rules used for this score" : "Rules this portfolio follows"}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      {/* key rules, visible while closed */}
                      <span className={`hidden flex-wrap justify-end gap-2 transition-opacity duration-300 md:flex ${setupOpen ? "opacity-0" : "opacity-100"}`} aria-hidden={setupOpen}>
                        {[
                          { icon: Wallet, text: formatCurrency(detail.starting_capital) },
                          { icon: Layers, text: formatTextList([detail.strategy_index ?? detail.portfolio?.indexes ?? []].flat().map((id) => universeName(String(id)))) },
                          { icon: ListOrdered, text: `${toNumber(detail.entry_rank)} stocks` },
                          { icon: Repeat, text: activeTab === "score" ? "" : String(detail.rebalance_frequency ?? "") },
                        ].filter((chip) => chip.text).map((chip) => (
                          <span key={chip.text} className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-card px-3 py-1 text-xs font-semibold capitalize text-primary">
                            <chip.icon className="size-3.5 shrink-0" aria-hidden="true" />
                            {chip.text}
                          </span>
                        ))}
                      </span>
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-card text-primary transition group-hover:bg-primary group-hover:text-white">
                        <ChevronDown className={`size-4 transition-transform duration-300 ${setupOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                      </span>
                    </span>
                  </button>
                  <div
                    id="portfolio-setup"
                    // height animates through grid rows 0fr → 1fr; `invisible` keeps closed content out of tab order
                    className={`grid transition-all duration-300 ease-in-out motion-reduce:transition-none ${setupOpen ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"}`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="border-t border-border p-5">
                        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          {[
                            { label: "Capital", icon: Wallet, value: formatCurrency(detail.starting_capital) },
                            { label: "Universe", icon: Layers, value: formatTextList([detail.strategy_index ?? detail.portfolio?.indexes ?? []].flat().map((id) => universeName(String(id)))) },
                            { label: "Sector", icon: Factory, value: [detail.sector ?? []].flat().filter(Boolean).join(", ") || "All sectors" },
                            { label: "Rebalance Frequency", icon: Repeat, value: String(detail.rebalance_frequency ?? "") },
                            { label: "Rebalance Date", icon: CalendarDays, value: String(detail.rebalance_date ?? "") },
                            { label: "No of Stocks", icon: ListOrdered, value: String(toNumber(detail.entry_rank)) },
                            { label: "Exit Rank", icon: LogOut, value: String(toNumber(detail.exit_rank)) },
                            ...(detail.portfolio?.stock_rollover === true ? [{ label: "Stock Rollover", icon: Repeat, value: "On" }] : []),
                            ...(detail.portfolio?.price_filter_status === true ? [{ label: "Price Filter", icon: Coins, value: priceFilterText(detail.portfolio) }] : []),
                            ...(canSeeScoreModel ? [{ label: "Score Model", icon: Calculator, value: detail.score_model || String(detail.portfolio?.score_model ?? "current") }] : []),
                          ].filter((item) => activeTab !== "score" || ["Capital", "Universe", "Sector", "No of Stocks", "Score Model", "Price Filter", "Stock Rollover"].includes(item.label)).map((item) => (
                            <div key={item.label} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_10px_20px_-14px_rgb(var(--nx-primary-rgb)/0.8)]">
                              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <item.icon className="size-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{item.label}</dt>
                                <dd className="break-words font-heading text-[14.5px] font-bold capitalize text-heading">{item.value || "—"}</dd>
                              </div>
                            </div>
                          ))}
                        </dl>
                        <div className="mt-3 flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-3.5 py-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
                            <Sigma className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-primary">Formula</div>
                            <div className="mt-0.5 break-words font-mono text-[13px] font-semibold leading-relaxed text-heading">{detail.formula ? toDisplayFormula(String(detail.formula)) : "N/A"}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}

              {activeTab === "holdings" || hasActiveGoldBees ? (
                <>

                <section className={SCANNER_CARD_CLS}>
                  <ScannerSectionHead icon={<PieChart className="size-[18px]" aria-hidden="true" />} title="Portfolio Metrics" caption="Live values" />
                  <div className="nx-stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {([
                      { label: "Current Investment", icon: PiggyBank, value: formatCurrency(detail.current_investment ?? summary.currentInvestment) },
                      { label: "Current Value", icon: Wallet, value: formatCurrency(detail.current_value ?? summary.currentValue), sub: signedPercent(summary.totalReturnsPercent) },
                      returnKpi("Total Returns", summary.totalReturnsValue, summary.totalReturnsValue, summary.totalReturnsPercent),
                      { label: "Total Holdings", icon: Layers, value: String(summary.totalHoldings), sub: "active" },
                      { label: "Idle Cash", icon: Coins, value: formatCurrency(toNumber(detail.idle_cash)), sub: "uninvested" },
                      returnKpi("Day Returns", summary.dayReturnsValue, summary.dayReturnsValue, summary.dayReturnsPercent),
                      returnKpi("Un-Realized Returns", detail.unrealized_returns_value ?? summary.unrealizedReturnsValue, summary.unrealizedReturnsValue, summary.unrealizedReturnsPercent),
                      returnKpi("Realized Returns", summary.realizedReturnsValue, summary.realizedReturnsValue, summary.realizedReturnsPercent),
                    ] as Kpi[]).map((k) => <KpiCard key={k.label} k={k} />)}
                  </div>
                </section>

                <HoldingsDataTable
                  title="Active Holdings"
                  icon={<TrendingUp className="size-[18px]" aria-hidden="true" />}
                  rows={activeHoldingRows}
                  footer={(shown) => {
                    const invested = sumOf(shown, (r) => r.costValue);
                    return {
                      serial_no: "Total",
                      investment: formatCurrency(invested),
                      day_pnl: pnlText(sumOf(shown, (r) => r.dayValue), sumOf(shown, (r) => r.dayBase)),
                      total_pnl: pnlText(sumOf(shown, (r) => r.totalValue), invested),
                    };
                  }}
                  searchPlaceholder="Search company, sector, entry date..."
                  columns={[
                    { key: "serial_no", label: "S.No" },
                    { key: "entry_date", label: "Entry Date" },
                    { key: "company_name", label: "Company" },
                    { key: "sector", label: "Sector" },
                    { key: "qty", label: "Qty", align: "right" },
                    { key: "investment", label: "Investment", align: "right" },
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
                  ]}
                />

                {exitedHoldingRows.length ? (
                  <HoldingsDataTable
                    title="Exited Holdings"
                    icon={<LogOut className="size-[18px]" aria-hidden="true" />}
                    rows={exitedHoldingRows}
                    footer={(shown) => {
                      const invested = sumOf(shown, (r) => r.costValue);
                      return { serial_no: "Total", investment: formatCurrency(invested), pnl_text: pnlText(sumOf(shown, (r) => r.pnlValue), invested) };
                    }}
                    searchPlaceholder="Search company, sector, entry date, exit date..."
                    columns={[
                      { key: "serial_no", label: "S.No" },
                      { key: "entry_date", label: "Entry Date" },
                      { key: "company_name", label: "Company" },
                      { key: "sector", label: "Sector" },
                      { key: "qty", label: "Qty", align: "right" },
                      { key: "investment", label: "Investment", align: "right" },
                      { key: "entry_price", label: "Entry Price", align: "right" },
                      { key: "exit_date", label: "Exit Date" },
                      { key: "exit_price", label: "Exit Price", align: "right" },
                      {
                        key: "pnl_text",
                        label: "P&L",
                        align: "right",
                        formatter: (row) => (
                          <span className={row.pnlPositive ? "positive" : row.pnlNegative ? "negative" : ""}>
                            {row.pnl_text as string}
                          </span>
                        ),
                      },
                    ]}
                  />
                ) : null}

                {skippedRows.length ? (
                  <HoldingsDataTable
                    title="Skipped Stocks"
                    icon={<TriangleAlert className="size-[18px]" aria-hidden="true" />}
                    rows={skippedRows}
                    searchPlaceholder="Search company, sector..."
                    columns={[
                      { key: "serial_no", label: "S.No" },
                      { key: "date", label: "Date" },
                      { key: "company_name", label: "Company" },
                      { key: "sector", label: "Sector" },
                      { key: "rank", label: "Rank", align: "right" },
                      { key: "price", label: "1 Share Costs", align: "right" },
                      { key: "budget", label: "Budget", align: "right" },
                      { key: "reason", label: "Why it was skipped" },
                    ]}
                  />
                ) : null}
                </>
              ) : activeTab === "trend" ? (
                trendData ? (
                  <PortfolioTrendPanel data={trendData} idleCash={toNumber(detail.idle_cash)} />
                ) : (
                  <div className="rounded-xl border border-dashed border-border bg-card py-14 text-center text-sm text-muted">
                    {trendLoading ? "Loading portfolio trend…" : "Trend not loaded. Click Portfolio Trend again."}
                  </div>
                )
              ) : (
                <>
                  <p className="text-[13px] text-muted">Today's ranking using this portfolio's formula.</p>
                  {!scoreRows.length ? (
                    <div className="rounded-xl border border-dashed border-border bg-card py-14 text-center text-sm text-muted">
                      {scoreLoading ? "Scoring stocks…" : "No score yet. Click Refresh Score below."}
                    </div>
                  ) : null}

                {investmentSuggestions.length ? (
                  <>
                    <EodCapitalSummary
                      summary={{
                        total_capital: toNumber(capitalSummary?.total_capital),
                        used_capital: toNumber(capitalSummary?.used_capital),
                        remaining_capital: toNumber(capitalSummary?.remaining_capital),
                      }}
                      picks={investmentSuggestions}
                      topN={investmentSuggestions.length}
                      reuseLeftoverCash={Boolean(detail.portfolio?.reuse_leftover_cash)}
                    />
                    <HoldingsDataTable
                      title="EOD Investment Result"
                      rows={investmentSuggestionRows}
                      searchPlaceholder="Search symbol, sector, universe..."
                      columns={[
                        { key: "rank", label: "Rank" },
                        { key: "universe", label: "Index" },
                        { key: "symbol", label: "Symbol" },
                        { key: "sector", label: "Sector" },
                        { key: "last_price", label: "Last Price", align: "right" },
                        { key: "score", label: "Score", align: "right" },
                        { key: "qty", label: "Qty", align: "right" },
                        { key: "amount", label: "Amount", align: "right" },
                        { key: "allocation", label: "Allocation", align: "right" },
                      ]}
                    />
                  </>
                ) : null}

                {scoreRows.length ? (
                  <HoldingsDataTable
                    title="EOD Score Rows"
                    rows={eodScoreTableRows}
                    searchPlaceholder="Search symbol, sector, universe..."
                    columns={[
                      { key: "rank", label: "Rank" },
                      { key: "universe", label: "Index" },
                      { key: "symbol", label: "Symbol" },
                      { key: "sector", label: "Sector" },
                      { key: "last_price", label: "Last Price", align: "right" },
                      { key: "score", label: "Score", align: "right" },
                    ]}
                  />
                ) : null}
                </>
              )}
            </>
          )}
        </div>

        {createPortal(
          <footer data-fixed-bottom-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-10px_30px_-18px_rgba(1,19,22,0.35)] backdrop-blur">
            <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3 md:px-6">
              {activeTab === "score" && !hasActiveGoldBees ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-2 rounded-lg border-2 border-primary bg-card px-4 text-sm font-bold text-primary transition hover:bg-primary hover:text-white disabled:cursor-wait disabled:opacity-60"
                    onClick={getScore}
                    disabled={scoreLoading || !detail}
                  >
                    <RefreshCw className={`size-4 ${scoreLoading ? "animate-spin" : ""}`} aria-hidden="true" /> {scoreLoading ? "Scoring..." : "Refresh Score"}
                  </button>
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-primary to-primary-dark px-5 text-sm font-semibold text-white shadow-[0_8px_18px_-10px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100"
                    onClick={() =>
                      confirmAction(
                        "Update Investments",
                        "Are you sure you want to update this portfolio with the current score-based investments?",
                        UPDATE_INVESTMENTS_CONFIRM_ENDPOINT,
                        () => "",
                      )}
                    disabled={rebalanceLoading || !scoreRows.length || !investmentSuggestions.length}
                  >
                    <WalletCards className="size-4" aria-hidden="true" /> Update Investments
                  </button>
                </div>
              ) : (
                <>
                      {hasActiveGoldBees || noHoldings || !detail ? null : (
                        <div className="mr-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                          {nextRebalanceText ? (
                            <span className="text-muted">Next rebalance: <b className="text-heading">{nextRebalanceText}</b></span>
                          ) : null}
                          {rebalanceDue ? null : (
                            <span className="inline-flex items-center gap-2 font-semibold text-body">
                              Manual rebalance
                              <ToggleSwitch checked={manualRebalance} onChange={setManualRebalance} label="Manual rebalance" />
                              <span className={`w-7 text-[11px] font-bold uppercase ${manualRebalance ? "text-primary" : "text-muted"}`}>{manualRebalance ? "On" : "Off"}</span>
                            </span>
                          )}
                        </div>
                      )}
                      {hasActiveGoldBees ? (
                        <button
                          type="button"
                          className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-500 px-4 text-sm font-semibold text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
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
                          <LogOut className="size-4" aria-hidden="true" /> Exit Gold
                        </button>
                      ) : (
                        <div className="inline-flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary transition hover:bg-primary hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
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
                            <Coins className="size-4" aria-hidden="true" /> Gold Investment
                          </button>
                          {noHoldings ? (
                            <button
                              type="button"
                              className="inline-flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-primary to-primary-dark px-5 text-sm font-semibold text-white shadow-[0_8px_18px_-10px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                              onClick={() => {
                                setActiveTab("score");
                                if (!scoreRows.length && !scoreLoading) void getScore();
                              }}
                              disabled={rebalanceLoading || scoreLoading}
                              title="No stocks are held: score and invest again"
                            >
                              <Calculator className="size-4" aria-hidden="true" /> Score
                            </button>
                          ) : (
                          <button
                            type="button"
                            className="inline-flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-primary to-primary-dark px-5 text-sm font-semibold text-white shadow-[0_8px_18px_-10px_rgb(var(--nx-primary-rgb)/0.9)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100"
                            onClick={() =>
                              confirmAction(
                                "Rebalance Portfolio",
                                "Are you sure you want to rebalance this portfolio now?",
                                combined ? "prtfolio/combained_rebalance" : "prtfolio/rebalance",
                                (json) =>
                                  `Portfolio Rebalanced Successfully. Exited count: ${toNumber(json.exited_count)}. New buy count: ${toNumber(json.new_buy_count)}.`,
                              )}
                            disabled={rebalanceLoading || !detail || !(rebalanceDue || manualRebalance)}
                            title={nextRebalanceText ? `Next rebalance: ${nextRebalanceText}` : "This portfolio has no rebalance schedule"}
                          >
                            <Repeat className="size-4" aria-hidden="true" /> {rebalanceLabel}
                          </button>
                          )}
                        </div>
                      )}
                </>
              )}
            </div>
          </footer>,
          document.body,
        )}
      </div>
    </>
  );
}

const PORTFOLIO_DETAIL_CSS = `
.scanner-portfolio-detail-page {
  position: relative;
  /* room for the fixed action bar */
  padding-bottom: 88px;
  min-height: 100%;
  background: linear-gradient(180deg, var(--nx-surface) 0%, var(--nx-surface) 45%, var(--nx-surface) 100%);
  color: var(--nx-heading);
  font-feature-settings: "tnum" 1, "cv11" 1;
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

.scanner-portfolio-detail-loading,
.scanner-portfolio-detail-empty,
.scanner-portfolio-detail-error {
  background: var(--nx-card);
  border: 1px solid var(--nx-border);
  border-radius: 18px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 10px 30px -14px rgba(11, 65, 133, 0.16);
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

@keyframes eod-spin {
  to { transform: rotate(360deg); }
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

@media (max-width: 820px) {
  

  

  

  

  

  

  

  

  

  

  

  

  

  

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

// the rebalance summary popup's styles; the popup is outside the page, so they get their own scope
const RB_RESULT_CSS = `
.positive { color: #16a34a; font-weight: 700; }
.negative { color: #e11d48; font-weight: 700; }
.rb-result-metrics {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--nx-border);
  background: var(--nx-card);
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

@media (max-width: 820px) {
  

  

  

  

  

  

  

  

  

  

  

  

  

  

  .rb-result-columns {
    flex-direction: column;
  }

  .rb-col {
    min-width: 0;
  }
}
`;
