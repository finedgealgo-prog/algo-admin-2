import { useMemo, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import type { MouseEvent } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import StatusToast, { type ToastMessage } from "../../components/common/StatusToast";
import { authFetch } from "../../utils/authGuard";
import { refreshScannerAccess } from "../../utils/scannerAccess";

const SIGMA_API_BASE = ((import.meta.env.VITE_SCANNER_API_BASE_URL as string) || (import.meta.env.VITE_SIGMA_API_BASE_URL as string) || "http://localhost:8000/scanner").replace(/\/+$/, "");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type DrawdownItem = {
  date: string;
  drawdown_pct: number;
  peak_value?: number;
  bottom_value?: number;
  drawdown_rupee?: number;
};

type EquityPoint = {
  date: string;
  portfolio: number;
  index: number;
};

type MonthlyRoiItem = {
  month: string;
  Monthly_ROI_Pct: number;
  Start_Value?: number;
  End_Value?: number;
  Capital_Base?: number;
  CumBeforeMonth?: number;
  MonthPnL?: number;
};

type LocalDailyRow = {
  date: string;
  portfolio_value: number;
  daily_pnl: number;
  daily_roi: number;
  index_value: number;
  index_daily_pnl: number;
};

type StrategyForm = {
  strategy_name: string;
  starting_capital: string;
  indexes: string[];
  entry_rank: string;
  exit_rank: string;
  stock_price_min: string;
  stock_price_max: string;
  rebalance_frequency: string;
  rebalance_date: string;
  alternative_rebalance_day: string;
  start_date: string;
  end_date: string;
  regime_filter: string;
  regime_filter_action: string;
  regime_filter_indexes: string;
  uncorrelated_asset_type: string;
  uncorrelated_asset_allocation: string;
  position_sizing: string;
  formula: string;
};

type StrategyUpload = {
  id: string;
  strategyName: string;
  file: File | null;
  parsedInputs?: StrategyForm | null;
  parseError?: string | null;
};

type BreakdownItem = {
  name: string;
  value: string;
  positive: boolean;
};

type MonthlyBreakupRow = {
  year: string;
  values: Array<{
    value: string;
    positive: boolean | null;
    breakdown?: BreakdownItem[];
  }>;
  total: string;
  totalPositive: boolean | null;
};

type MonthlyBreakupCell = {
  roi: string;
  positive: boolean | null;
  cc?: number;
  op?: number;
  pnl?: number;
  breakdown?: BreakdownItem[];
};

type ParsedStrategyReport = {
  id: string;
  strategyName: string;
  fileName: string;
  form: StrategyForm;
  metrics: Record<string, string | number>;
  monthlyBreakupRows: MonthlyBreakupRow[];
  localDailyRows: LocalDailyRow[];
  weeklyRows: Array<Record<string, unknown>>;
  monthlyFinalRows: Array<Record<string, unknown>>;
  yearlyRows: Array<Record<string, unknown>>;
  dailyDrawdownRows: DrawdownItem[];
  // Full backtest result fields — present when re-running from file inputs
  equity_curve_json?: EquityPoint[];
  monthly_roi?: MonthlyRoiItem[];
  daily_json?: Array<Record<string, unknown>>;
};

type MultiStrategyApiResponse = {
  status?: string;
  strategy_count?: number;
  processing_ms?: number;
  reports?: ParsedStrategyReport[];
  combined_report?: ParsedStrategyReport | null;
};




const METRIC_CARDS = [
  { key: "invested_capital", label: "Investment Capital" },
  { key: "final_capital", label: "Current Capital" },
  { key: "total_return", label: "Total Return", suffix: "%" },
  { key: "win_rate_percent", label: "Win Rate(%)", suffix: "%" },
  { key: "avg_winners_roi_percent", label: "Avg. Winners ROI(%)", suffix: "%" },
  { key: "avg_losers_roi_percent", label: "Avg. Losers ROI(%)", suffix: "%" },
  { key: "max_drawdown", label: "Max. DD(%)", suffix: "%" },
  { key: "gagr", label: "CAGR(%)", suffix: "%" },
  { key: "avg_trades_per_year", label: "Avg. trade per year" },
  { key: "risk_reward", label: "Risk To Reward" },
  { key: "biggest_winner_roi_percent", label: "Biggest Winner ROI(%)", suffix: "%" },
  { key: "biggest_loser_roi_percent", label: "Biggest Loser ROI(%)", suffix: "%" },
];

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

function formatCurrency(value: unknown) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return safe.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}

function formatPercent(value: unknown) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0.00";
  return numeric.toFixed(2);
}

function formatInt(value: unknown) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return safe.toLocaleString("en-IN");
}




function buildEquityChart(equityCurve: EquityPoint[], startingCapital: number) {
  const data = equityCurve || [];
  const baseNav = 1000;
  const portfolioRaw = data.map((item) => Number(item.portfolio || 0));
  const portfolioStart = portfolioRaw.find((v) => v > 0) ?? Math.max(startingCapital, 1);
  const indexRaw = data.map((item) => Number(item.index || 0));
  const indexStart = indexRaw.find((v) => v > 0) ?? 1;
  const startDate = data[0]?.date ? new Date(`${data[0].date}T00:00:00`) : null;

  const formatOrdinalDate = (date: Date | null) => {
    if (!date || Number.isNaN(date.getTime())) return "--";
    const day = date.getDate();
    const suffix = day % 10 === 1 && day % 100 !== 11 ? "st" : day % 10 === 2 && day % 100 !== 12 ? "nd" : day % 10 === 3 && day % 100 !== 13 ? "rd" : "th";
    return `${day}${suffix} ${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;
  };

  const portfolioCapital = portfolioRaw.map((v) => parseFloat(v.toFixed(2)));
  const benchmarkCapital = indexRaw.map((v) => parseFloat(((v / indexStart) * startingCapital).toFixed(2)));
  const portfolioNav = portfolioRaw.map((v) => parseFloat(((v / portfolioStart) * baseNav).toFixed(2)));
  const benchmarkNav = indexRaw.map((v) => parseFloat(((v / indexStart) * baseNav).toFixed(2)));

  const portfolioSeries = data.map((item, i) => ({ x: item.date, y: portfolioNav[i] }));
  const niftySeries = data.map((item, i) => ({ x: item.date, y: benchmarkNav[i] }));
  const allNavs = [...portfolioNav, ...benchmarkNav].filter((v) => Number.isFinite(v) && v > 0);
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
      { name: "Portfolio", data: portfolioSeries },
      { name: "Nifty 500", data: niftySeries },
    ],
    xaxis: {
      type: "datetime",
      labels: { datetimeUTC: false, style: { colors: "#555", fontSize: "11px" } },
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
    grid: { borderColor: "#e9ecef", strokeDashArray: 4 },
    legend: {
      position: "top",
      horizontalAlign: "right",
      fontSize: "13px",
      labels: { colors: "#333" },
      markers: { size: 8 } as any,
    },
    title: {
      text: "Portfolio performance",
      align: "left",
      style: { color: "#2a2a2a", fontWeight: "bold", fontSize: "16px" },
    },
    tooltip: {
      shared: true,
      intersect: false,
      x: { format: "dd MMM yyyy" },
      custom: ({ dataPointIndex }) => {
        const pNav = portfolioNav[dataPointIndex] ?? baseNav;
        const bNav = benchmarkNav[dataPointIndex] ?? baseNav;
        const pCapital = portfolioCapital[dataPointIndex] ?? startingCapital;
        const bCapital = benchmarkCapital[dataPointIndex] ?? startingCapital;
        const pReturn = ((pNav / baseNav) - 1) * 100;
        const bReturn = ((bNav / baseNav) - 1) * 100;
        const pPnl = pNav - baseNav;
        const bPnl = bNav - baseNav;
        return `
          <div style="min-width:230px;padding:14px 16px;background:var(--nx-card);border:1px solid var(--nx-border);border-radius:14px;box-shadow:0 12px 32px rgba(15,23,42,0.12);">
            <div style="display:flex;align-items:center;gap:10px;color:var(--nx-heading);font-size:13px;font-weight:700;">
              <span style="display:inline-block;width:12px;height:12px;background:var(--nx-primary);border-radius:2px;"></span>
              Combined NAV: ${pNav.toFixed(2)}
            </div>
            <div style="display:flex;align-items:center;gap:10px;color:var(--nx-heading);font-size:13px;font-weight:700;margin-top:10px;">
              <span style="display:inline-block;width:12px;height:12px;background:#8b5cf6;border-radius:2px;"></span>
              Nifty 500: ${bNav.toFixed(2)}
            </div>
            <div style="height:1px;background:var(--nx-surface-alt);margin:14px 0;"></div>
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:10px;">Since ${formatOrdinalDate(startDate)}</div>
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:6px;">
              Portfolio Current Capital: <span style="color:var(--nx-heading);font-weight:700;">₹${pCapital.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>
            </div>
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:10px;">
              Nifty 500 Current Capital: <span style="color:var(--nx-heading);font-weight:700;">₹${bCapital.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>
            </div>
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:6px;">
              Portfolio: <span style="color:${pReturn >= 0 ? "#10b981" : "#ef4444"};font-weight:700;">${pReturn.toFixed(2)}%</span>
            </div>
            <div style="color:var(--nx-body);font-size:12px;">
              Nifty 500: <span style="color:${bReturn >= 0 ? "#10b981" : "#ef4444"};font-weight:700;">${bReturn.toFixed(2)}%</span>
            </div>
            <div style="height:1px;background:var(--nx-surface-alt);margin:14px 0;"></div>
            <div style="color:var(--nx-body);font-size:12px;margin-bottom:6px;">
              Portfolio Cumulative PnL: <span style="color:${pPnl >= 0 ? "#10b981" : "#ef4444"};font-weight:700;">₹${pPnl.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>
            </div>
            <div style="color:var(--nx-body);font-size:12px;">
              Nifty 500 Cumulative PnL: <span style="color:${bPnl >= 0 ? "#10b981" : "#ef4444"};font-weight:700;">₹${bPnl.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}</span>
            </div>
          </div>
        `;
      },
    },
  };

  return { options, series: options.series || [] };
}

function buildDailyDrawdownFromEquity(equityCurve: EquityPoint[]) {
  let peak = 0;
  return equityCurve.map((point) => {
    peak = Math.max(peak, Number(point.portfolio || 0));
    const value = Number(point.portfolio || 0);
    const drawdownPct = peak > 0 ? ((value - peak) / peak) * 100 : 0;
    return {
      date: point.date,
      drawdown_pct: Number(drawdownPct.toFixed(4)),
      peak_value: peak,
      bottom_value: value,
      drawdown_rupee: Number((value - peak).toFixed(2)),
    };
  });
}

function getWeekBucketLabel(dateText: string) {
  const date = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateText;
  const start = new Date(date);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);
  return start.toISOString().slice(0, 10);
}

function buildWeeklyDrawdown(dailyDrawdown: DrawdownItem[]) {
  const weeklyMap = new Map<string, DrawdownItem>();
  dailyDrawdown.forEach((item) => {
    const bucket = getWeekBucketLabel(item.date);
    const current = weeklyMap.get(bucket);
    if (!current || Number(item.drawdown_pct || 0) < Number(current.drawdown_pct || 0)) {
      weeklyMap.set(bucket, { ...item, date: bucket });
    }
  });
  return Array.from(weeklyMap.values()).sort((left, right) => left.date.localeCompare(right.date));
}

function groupWeeklyByMonth(rows: Array<Record<string, unknown>>) {
  const grouped: Record<string, Array<Record<string, unknown>>> = {};
  (rows || []).forEach((row) => {
    const endDate = String(row.end_date || "");
    const date = endDate ? new Date(`${endDate}T00:00:00`) : null;
    if (!date || Number.isNaN(date.getTime())) return;
    const key = `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(row);
  });
  return grouped;
}

function createDrawdownChart(drawdownData: DrawdownItem[], title: string) {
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
      shared: false,
      x: { format: "dd MMM yyyy" },
      y: { formatter: (value) => `${Number(value).toFixed(2)}%` },
    },
    fill: {
      type: "gradient",
      gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.08, stops: [0, 90, 100] },
    },
    title: {
      text: title,
      align: "left",
      style: { color: "#b42318", fontWeight: "bold", fontSize: "16px" },
    },
  };
  return { options, series: options.series || [] };
}


function buildDetailedMonthlyBreakup(report: ParsedStrategyReport) {
  const startingCapital = Number(report.form.starting_capital || 0);
  const summaryMap = new Map<string, MonthlyBreakupRow>();
  report.monthlyBreakupRows.forEach((row) => summaryMap.set(row.year, row));

  // monthlyFinalRows used only for CC/OP/PnL detail — NOT for roi% (summaryMap is authoritative)
  const detailMap = new Map<string, Map<number, { cc: number; op: number; pnl: number }>>();
  report.monthlyFinalRows.forEach((row) => {
    const endDateText = String(row.end_date || "");
    const monthKey = String(row.month || (endDateText ? endDateText.slice(0, 7) : "")).trim();
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    const [year, monthText] = monthKey.split("-");
    const monthNumber = Number(monthText);
    if (!detailMap.has(year)) detailMap.set(year, new Map());
    const cc = Number(row.portfolio_start_value || 0);
    const pnl = Number(row.pnl_rupee || row.portfolio_return || 0);
    detailMap.get(year)?.set(monthNumber, { cc, op: cc - startingCapital, pnl });
  });

  const years = Array.from(summaryMap.keys()).sort((left, right) => Number(left) - Number(right));
  return years.map((year) => {
    const summary = summaryMap.get(year);
    const cells = Array.from({ length: 12 }, (_, index) => {
      const monthNumber = index + 1;
      const summaryCell = summary?.values[index];
      const detail = detailMap.get(year)?.get(monthNumber);
      if (!summaryCell || summaryCell.positive == null) return { roi: "-", positive: null } as MonthlyBreakupCell;
      return {
        roi: summaryCell.value,
        positive: summaryCell.positive,
        cc: detail?.cc,
        op: detail?.op,
        pnl: detail?.pnl,
        breakdown: summaryCell.breakdown,
      } as MonthlyBreakupCell;
    });
    const total = summary?.total || "-";
    const totalNumeric = Number(String(total).replace("%", "") || 0);
    return {
      year,
      cells,
      total,
      totalPositive: total === "-" ? null : totalNumeric >= 0,
    };
  });
}

async function readFileInputs(file: File): Promise<{ inputs: StrategyForm | null; error: string | null }> {
  try {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch(`${SIGMA_API_BASE}/parse_file_input`, { method: "POST", body: formData });
    if (!res.ok) {
      const detail = await res.json().then((j) => j?.detail || "").catch(() => "");
      return { inputs: null, error: detail || `Server error ${res.status}` };
    }
    const json = await res.json();
    const d = json?.inputs ?? {};
    return {
      inputs: {
        strategy_name: String(d.strategy_name ?? ""),
        starting_capital: String(d.starting_capital ?? ""),
        indexes: Array.isArray(d.indexes) ? d.indexes.map(String) : [],
        entry_rank: String(d.entry_rank ?? ""),
        exit_rank: String(d.exit_rank ?? ""),
        stock_price_min: d.stock_price_min != null ? String(d.stock_price_min) : "0",
        stock_price_max: d.stock_price_max != null ? String(d.stock_price_max) : "0",
        rebalance_frequency: String(d.rebalance_frequency ?? ""),
        rebalance_date: String(d.rebalance_date ?? ""),
        alternative_rebalance_day: String(d.alternative_rebalance_day ?? ""),
        start_date: String(d.start_date ?? ""),
        end_date: String(d.end_date ?? ""),
        regime_filter: String(d.regime_filter ?? ""),
        regime_filter_action: String(d.regime_filter_action ?? ""),
        regime_filter_indexes: String(d.regime_filter_indexes ?? ""),
        uncorrelated_asset_type: String(d.uncorrelated_asset_type ?? ""),
        uncorrelated_asset_allocation: String(d.uncorrelated_asset_allocation ?? ""),
        position_sizing: String(d.position_sizing ?? ""),
        formula: String(d.formula ?? ""),
      },
      error: null,
    };
  } catch {
    return { inputs: null, error: "Failed to read file." };
  }
}


function prepareMonthlyRoiMap(monthlyRoi: MonthlyRoiItem[], monthlyFinalRows: Array<Record<string, unknown>>, startingCapital: number) {
  const dataMap: Record<string, Record<number, number>> = {};
  const detailMap: Record<string, Record<number, { cc: number; op: number; pnl: number }>> = {};
  const years: string[] = [];

  const finalLookup: Record<string, Record<string, unknown>> = {};
  (monthlyFinalRows || []).forEach((row) => {
    const endDate = String(row.end_date || "");
    const date = endDate ? new Date(`${endDate}T00:00:00`) : null;
    if (!date || Number.isNaN(date.getTime())) return;
    const yyyy = String(date.getFullYear());
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    finalLookup[`${yyyy}-${mm}`] = row;
  });

  (monthlyRoi || []).forEach((item) => {
    const parts = String(item.month || "").split("-");
    if (parts.length !== 2) return;
    const year = parts[0];
    const month = Number(parts[1]);
    if (!dataMap[year]) { dataMap[year] = {}; detailMap[year] = {}; years.push(year); }
    dataMap[year][month] = Number(item.Monthly_ROI_Pct || 0);
    if (item.Start_Value != null || item.End_Value != null) {
      const startVal = Number(item.Start_Value ?? 0);
      const endVal = Number(item.End_Value ?? 0);
      detailMap[year][month] = { cc: startVal, op: startVal - startingCapital, pnl: endVal - startVal };
    } else if (item.Capital_Base != null) {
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
        detailMap[year][month] = { cc: startVal, op: startVal - startingCapital, pnl };
      }
    }
  });

  years.sort((a, b) => Number(a) - Number(b));
  return { dataMap, detailMap, years };
}


type TooltipState = { x: number; y: number; breakdown: BreakdownItem[] } | null;

function getReportMonthlyBreakdown(report: ParsedStrategyReport, displayName = report.strategyName) {
  const monthMap = new Map<string, Map<number, BreakdownItem>>();

  if (report.monthly_roi?.length) {
    report.monthly_roi.forEach((item) => {
      const [year, monthText] = String(item.month || "").split("-");
      const month = Number(monthText);
      const roi = Number(item.Monthly_ROI_Pct);
      if (!year || !Number.isFinite(month) || !Number.isFinite(roi)) return;
      if (!monthMap.has(year)) monthMap.set(year, new Map());
      monthMap.get(year)?.set(month, {
        name: displayName,
        value: `${roi.toFixed(2)}%`,
        positive: roi >= 0,
      });
    });
    return monthMap;
  }

  report.monthlyBreakupRows.forEach((row) => {
    const valueMap = new Map<number, BreakdownItem>();
    row.values.forEach((cell, index) => {
      const numeric = Number(String(cell.value || "").replace("%", "").trim());
      if (!Number.isFinite(numeric) || cell.value === "-") return;
      valueMap.set(index + 1, {
        name: displayName,
        value: String(cell.value),
        positive: numeric >= 0,
      });
    });
    if (valueMap.size) monthMap.set(row.year, valueMap);
  });

  return monthMap;
}

function buildFrontendBreakdownLookup(reports: ParsedStrategyReport[]) {
  const lookup = new Map<string, Map<number, BreakdownItem[]>>();

  reports.forEach((report, index) => {
    const reportBreakdown = getReportMonthlyBreakdown(report, `Strategy #${index + 1}`);
    reportBreakdown.forEach((monthMap, year) => {
      if (!lookup.has(year)) lookup.set(year, new Map());
      monthMap.forEach((item, month) => {
        const current = lookup.get(year)?.get(month) || [];
        lookup.get(year)?.set(month, [...current, item]);
      });
    });
  });

  return lookup;
}

function normalizeBreakdownNames(breakdown: BreakdownItem[] | undefined, reports: ParsedStrategyReport[]) {
  if (!breakdown?.length) return breakdown;
  return breakdown.map((item) => {
    const strategyIndex = reports.findIndex((strategyReport) => strategyReport.strategyName === item.name);
    return {
      ...item,
      name: strategyIndex >= 0 ? `Strategy #${strategyIndex + 1}` : item.name,
    };
  });
}

function showBreakupTooltip(event: MouseEvent<HTMLElement>, breakdown?: BreakdownItem[]) {
  if (!breakdown?.length) return null;
  const rect = event.currentTarget.getBoundingClientRect();
  const safeX = Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120);
  return {
    x: safeX,
    y: rect.bottom,
    breakdown,
  };
}

function formatTooltipMetricValue(value: unknown, suffix = "") {
  if (value == null || value === "") return "--";
  const text = String(value);
  if (!suffix || text.endsWith(suffix)) return text;
  return `${text}${suffix}`;
}

function getTooltipValuePositive(value: string) {
  const numeric = Number(value.replace(/[,%₹]/g, "").trim());
  return Number.isFinite(numeric) ? numeric >= 0 : true;
}

function buildMetricBreakdownLookup(reports: ParsedStrategyReport[]) {
  const lookup = new Map<string, BreakdownItem[]>();

  METRIC_CARDS.forEach((metric) => {
    const breakdown = reports.map((strategyReport, index) => {
      const value = formatTooltipMetricValue(strategyReport.metrics[metric.key], metric.suffix);
      return {
        name: `Strategy #${index + 1}`,
        value,
        positive: getTooltipValuePositive(value),
      };
    });
    if (breakdown.length) lookup.set(metric.key, breakdown);
  });

  return lookup;
}

function buildStatsBreakdown(reports: ParsedStrategyReport[], type: "winner" | "loser") {
  const prefix = type === "winner" ? "biggest_winner" : "biggest_loser";
  return reports.map((strategyReport, index) => {
    const stock = String(strategyReport.metrics[`${prefix}_stock`] ?? "--");
    const buy = String(strategyReport.metrics[`${prefix}_holding_buy_price`] ?? "--");
    const sell = String(strategyReport.metrics[`${prefix}_holding_sell_price`] ?? "--");
    const start = String(strategyReport.metrics[`${prefix}_holding_start_date`] ?? "--");
    const end = String(strategyReport.metrics[`${prefix}_holding_end_date`] ?? "--");
    const days = String(strategyReport.metrics[`${prefix}_holding_days`] ?? "--");
    return {
      name: `Strategy #${index + 1}`,
      value: `${stock} | Buy ${buy} | Sell ${sell} | ${start} to ${end} (${days} days)`,
      positive: type === "winner",
    };
  });
}

function StrategyReportView({ report, siblingReports = [] }: { report: ParsedStrategyReport; siblingReports?: ParsedStrategyReport[] }) {
  const [chartViewMode, setChartViewMode] = useState<"local" | "daily">("local");
  const [drawdownTab, setDrawdownTab] = useState<"weekly" | "daily">("weekly");
  const [breakupTooltip, setBreakupTooltip] = useState<TooltipState>(null);
  const startingCapital = Number(report.form.starting_capital || 0);
  const frontendBreakdownLookup = useMemo(() => buildFrontendBreakdownLookup(siblingReports), [siblingReports]);
  const metricBreakdownLookup = useMemo(() => buildMetricBreakdownLookup(siblingReports), [siblingReports]);
  const winnerStatsBreakdown = useMemo(() => buildStatsBreakdown(siblingReports, "winner"), [siblingReports]);
  const loserStatsBreakdown = useMemo(() => buildStatsBreakdown(siblingReports, "loser"), [siblingReports]);

  // Prefer equity_curve_json (from re-run backtest) — same data as /scanner/backtest page
  const equityCurve = useMemo<EquityPoint[]>(() => {
    if (report.equity_curve_json && report.equity_curve_json.length > 0) {
      return report.equity_curve_json;
    }
    return report.localDailyRows.map((row) => ({
      date: row.date,
      portfolio: row.portfolio_value,
      index: row.index_value,
    }));
  }, [report.equity_curve_json, report.localDailyRows]);

  // Use prepareMonthlyRoi when monthly_roi is present (re-run mode) — same as backtest page
  const roiMap = useMemo(() => {
    if (report.monthly_roi && report.monthly_roi.length > 0) {
      return prepareMonthlyRoiMap(report.monthly_roi, report.monthlyFinalRows, startingCapital);
    }
    return null;
  }, [report.monthly_roi, report.monthlyFinalRows, startingCapital]);

  const detailedMonthlyBreakup = useMemo(() => {
    // Build a breakdown lookup from monthlyBreakupRows (has per-strategy breakdown for combined reports)
    const breakdownMap = new Map<string, Map<number, BreakdownItem[]>>();
    report.monthlyBreakupRows.forEach((row) => {
      const mMap = new Map<number, BreakdownItem[]>();
      row.values.forEach((cell, idx) => {
        const normalizedBreakdown = normalizeBreakdownNames(cell.breakdown, siblingReports);
        if (normalizedBreakdown?.length) mMap.set(idx + 1, normalizedBreakdown);
      });
      if (mMap.size) breakdownMap.set(row.year, mMap);
    });

    if (roiMap) {
      return roiMap.years.map((year) => {
        const cells = Array.from({ length: 12 }, (_, idx) => {
          const month = idx + 1;
          const roi = roiMap.dataMap[year]?.[month];
          const detail = roiMap.detailMap[year]?.[month];
          if (roi == null) return { roi: "-", positive: null } as MonthlyBreakupCell;
          return {
            roi: `${Number(roi).toFixed(2)}%`,
            positive: roi >= 0,
            cc: detail?.cc,
            op: detail?.op,
            pnl: detail?.pnl,
            breakdown: breakdownMap.get(year)?.get(month) || frontendBreakdownLookup.get(year)?.get(month),
          } as MonthlyBreakupCell;
        });
        const yearTotal = cells.reduce((sum, c) => {
          const n = Number(String(c.roi).replace("%", ""));
          return sum + (Number.isFinite(n) && c.roi !== "-" ? n : 0);
        }, 0);
        return {
          year,
          cells,
          total: `${yearTotal.toFixed(2)}%`,
          totalPositive: yearTotal >= 0,
        };
      });
    }
    return buildDetailedMonthlyBreakup(report).map((row) => ({
      ...row,
      cells: row.cells.map((cell, index) => ({
        ...cell,
        breakdown: normalizeBreakdownNames(cell.breakdown, siblingReports) || frontendBreakdownLookup.get(row.year)?.get(index + 1),
      })),
    }));
  }, [frontendBreakdownLookup, roiMap, report, siblingReports]);

  const localDailyDrawdown = useMemo(() => buildDailyDrawdownFromEquity(equityCurve), [equityCurve]);
  const localWeeklyDrawdown = useMemo(() => buildWeeklyDrawdown(localDailyDrawdown), [localDailyDrawdown]);
  const backendDailyDrawdown = report.dailyDrawdownRows;
  const backendWeeklyDrawdown = useMemo(() => buildWeeklyDrawdown(report.dailyDrawdownRows), [report.dailyDrawdownRows]);
  const drawdownRows = chartViewMode === "local"
    ? (drawdownTab === "daily" ? localDailyDrawdown : localWeeklyDrawdown)
    : (drawdownTab === "daily" ? backendDailyDrawdown : backendWeeklyDrawdown);
  const drawdownChart = useMemo(
    () => createDrawdownChart(drawdownRows, `${chartViewMode === "local" ? "Local" : "Backend"} ${drawdownTab === "daily" ? "Daily" : "Weekly"} Drawdown Curve`),
    [chartViewMode, drawdownRows, drawdownTab],
  );
  const equityChart = useMemo(() => buildEquityChart(equityCurve, startingCapital), [equityCurve, startingCapital]);

  const maxLocalDrawdown = useMemo(
    () => localDailyDrawdown.reduce<DrawdownItem | null>((min, item) => (!min || item.drawdown_pct < min.drawdown_pct ? item : min), null),
    [localDailyDrawdown],
  );
  const maxBackendDrawdown = useMemo(
    () => backendDailyDrawdown.reduce<DrawdownItem | null>((min, item) => (!min || item.drawdown_pct < min.drawdown_pct ? item : min), null),
    [backendDailyDrawdown],
  );

  const weeklyGroups = useMemo(() => groupWeeklyByMonth(report.weeklyRows), [report.weeklyRows]);

  const monthlyFinalByYear = useMemo(() => {
    const grouped: Record<string, Array<Record<string, unknown> & { monthName: string; monthIndex: number }>> = {};
    report.monthlyFinalRows.forEach((row) => {
      const endDate = String(row.end_date || "");
      const date = new Date(`${endDate}T00:00:00`);
      if (Number.isNaN(date.getTime())) return;
      const year = String(date.getFullYear());
      if (!grouped[year]) grouped[year] = [];
      grouped[year].push({ ...row, monthName: MONTHS[date.getMonth()], monthIndex: date.getMonth() });
    });
    Object.keys(grouped).forEach((year) => grouped[year].sort((left, right) => left.monthIndex - right.monthIndex));
    return grouped;
  }, [report.monthlyFinalRows]);

  return (
    <section className="multi-report-card" onMouseLeave={() => setBreakupTooltip(null)}>
      {breakupTooltip && (
        <div
          className="breakup-tooltip-fixed"
          style={{ top: breakupTooltip.y + 12, left: breakupTooltip.x }}
        >
          {breakupTooltip.breakdown.map((b, bi) => (
            <div key={bi} className="breakup-tooltip-row">
              <span className="breakup-tooltip-name">{b.name}</span>
              <span className={b.positive ? "positive" : "negative"}>{b.value}</span>
            </div>
          ))}
        </div>
      )}
      <div className="multi-report-head">
        <div>
          <h2>{report.strategyName}</h2>
          <p>{report.fileName}</p>
        </div>
        <span className="multi-report-badge">{report.form.indexes.join(", ") || "Uploaded Strategy"}</span>
      </div>

      <div className="scanner-metrics-grid">
        {METRIC_CARDS.map((metric) => {
          const metricBreakdown = metricBreakdownLookup.get(metric.key);
          return (
            <div key={metric.key} className="scanner-metric-card">
              <div className="scanner-metric-label">
                <span className="scanner-metric-label-icon">₹</span>
                <span>{metric.label}</span>
              </div>
              <div className="scanner-metric-value">
                <span
                  className={metricBreakdown?.length ? "scanner-metric-value-text has-breakdown" : "scanner-metric-value-text"}
                  onMouseEnter={metricBreakdown?.length ? (e) => {
                    setBreakupTooltip(showBreakupTooltip(e, metricBreakdown));
                  } : undefined}
                  onMouseLeave={metricBreakdown?.length ? () => setBreakupTooltip(null) : undefined}
                >
                  {metric.key === "max_drawdown"
                    ? `${formatPercent(Math.abs(Number(chartViewMode === "local" ? maxLocalDrawdown?.drawdown_pct ?? 0 : report.metrics.max_drawdown ?? maxBackendDrawdown?.drawdown_pct ?? 0)))}${metric.suffix || ""}`
                    : `${report.metrics[metric.key] ?? "--"}${metric.suffix || ""}`}
                </span>
              </div>
              {metric.key === "max_drawdown" && (chartViewMode === "local" ? maxLocalDrawdown?.date : maxBackendDrawdown?.date) ? (
                <div className="scanner-metric-note">Date: {String(chartViewMode === "local" ? maxLocalDrawdown?.date : maxBackendDrawdown?.date)}</div>
              ) : null}
            </div>
          );
        })}

        <div
          className={`scanner-big-card${winnerStatsBreakdown.length ? " has-breakdown" : ""}`}
          onMouseEnter={winnerStatsBreakdown.length ? (e) => {
            setBreakupTooltip(showBreakupTooltip(e, winnerStatsBreakdown));
          } : undefined}
          onMouseLeave={winnerStatsBreakdown.length ? () => setBreakupTooltip(null) : undefined}
        >
          <div className="scanner-big-card-head">
            <span className="scanner-big-card-icon">▥</span>
            <span>Biggest Winner Stats - {String(report.metrics.biggest_winner_stock ?? "--")}</span>
          </div>
          <div className="scanner-big-card-stats">
            <h4>
              Buy Price - {String(report.metrics.biggest_winner_holding_buy_price ?? "--")} | Sell Price {String(report.metrics.biggest_winner_holding_sell_price ?? "--")}
            </h4>
            <h4>
              {String(report.metrics.biggest_winner_holding_start_date ?? "--")} to {String(report.metrics.biggest_winner_holding_end_date ?? "--")} ({String(report.metrics.biggest_winner_holding_days ?? "--")} days)
            </h4>
          </div>
        </div>

        <div
          className={`scanner-big-card${loserStatsBreakdown.length ? " has-breakdown" : ""}`}
          onMouseEnter={loserStatsBreakdown.length ? (e) => {
            setBreakupTooltip(showBreakupTooltip(e, loserStatsBreakdown));
          } : undefined}
          onMouseLeave={loserStatsBreakdown.length ? () => setBreakupTooltip(null) : undefined}
        >
          <div className="scanner-big-card-head">
            <span className="scanner-big-card-icon">▥</span>
            <span>Biggest Loser Stats - {String(report.metrics.biggest_loser_stock ?? "--")}</span>
          </div>
          <div className="scanner-big-card-stats">
            <h4>
              Buy Price - {String(report.metrics.biggest_loser_holding_buy_price ?? "--")} | Sell Price {String(report.metrics.biggest_loser_holding_sell_price ?? "--")}
            </h4>
            <h4>
              {String(report.metrics.biggest_loser_holding_start_date ?? "--")} to {String(report.metrics.biggest_loser_holding_end_date ?? "--")} ({String(report.metrics.biggest_loser_holding_days ?? "--")} days)
            </h4>
          </div>
        </div>
      </div>

      <section className="scanner-section">
        <h3 className="scanner-section-title">Monthly Breakup (Realized Profit%)</h3>
        <div className="scanner-table-wrap">
          <table className="scanner-table">
            <thead>
              <tr>
                <th>Year</th>
                {MONTHS.map((month) => <th key={month}>{month}</th>)}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {detailedMonthlyBreakup.map((row) => (
                <tr key={row.year}>
                  <td className="year-cell">{row.year}</td>
                  {row.cells.map((cell, index) => (
                    <td
                      key={`${row.year}-${index}`}
                      className={`scanner-breakup-cell${cell.breakdown?.length ? " has-breakdown" : ""}`}
                    >
                      {cell.roi === "-" ? (
                        <span className="scanner-breakup-empty">-</span>
                      ) : (
                        <>
                          <span
                            className={`scanner-breakup-hover ${cell.positive == null ? "scanner-breakup-roi" : cell.positive ? "positive scanner-breakup-roi" : "negative scanner-breakup-roi"}`}
                            onMouseEnter={cell.breakdown?.length ? (e) => {
                              setBreakupTooltip(showBreakupTooltip(e, cell.breakdown));
                            } : undefined}
                            onMouseLeave={cell.breakdown?.length ? () => setBreakupTooltip(null) : undefined}
                          >
                            {cell.roi}
                          </span>
                          {cell.cc != null ? <div className="scanner-breakup-meta"><span>CC:</span> ₹{formatInt(cell.cc)}</div> : null}
                          {cell.op != null ? <div className="scanner-breakup-meta"><span>OP:</span> ₹{formatInt(cell.op)}</div> : null}
                          {cell.pnl != null ? (
                            <div className={`scanner-breakup-meta ${cell.pnl >= 0 ? "positive" : "negative"}`}>
                              <span>P:</span> ₹{formatInt(cell.pnl)}
                            </div>
                          ) : null}
                        </>
                      )}
                    </td>
                  ))}
                  <td className={row.totalPositive == null ? "" : row.totalPositive ? "positive" : "negative"}>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="scanner-section scanner-section-chart">
        <div className="scanner-drawdown-tabs">
          <button type="button" className={`scanner-drawdown-tab ${chartViewMode === "local" ? "active" : ""}`} onClick={() => setChartViewMode("local")}>Local Compute</button>
          <button type="button" className={`scanner-drawdown-tab ${chartViewMode === "daily" ? "active" : ""}`} onClick={() => setChartViewMode("daily")}>Daily Compute</button>
        </div>
        <Chart options={equityChart.options} series={equityChart.series} type="area" height={350} />
      </section>

      <section className="scanner-section scanner-section-chart">
        <div className="scanner-drawdown-tabs">
          <button type="button" className={`scanner-drawdown-tab ${drawdownTab === "weekly" ? "active" : ""}`} onClick={() => setDrawdownTab("weekly")}>Weekly Drawdown</button>
          <button type="button" className={`scanner-drawdown-tab ${drawdownTab === "daily" ? "active" : ""}`} onClick={() => setDrawdownTab("daily")}>Daily Drawdown</button>
        </div>
        {drawdownChart.series.length ? (
          <Chart options={drawdownChart.options} series={drawdownChart.series} type="area" height={250} />
        ) : (
          <p className="scanner-empty">No drawdown data available.</p>
        )}
      </section>

      {chartViewMode === "daily" ? (
        <>
          <section className="scanner-section">
            <h3 className="scanner-section-title">Weekly Breakup</h3>
            {Object.keys(weeklyGroups).length ? (
              Object.entries(weeklyGroups).map(([month, rows]) => (
                <div key={month} className="scanner-month-group">
                  <div className="scanner-month-header">{month}</div>
                  <div className="scanner-table-wrap">
                    <table className="scanner-weekly-table">
                      <thead>
                        <tr>
                          <th>Week</th>
                          <th>Start Date</th>
                          <th>End Date</th>
                          <th>PnL (Rs)</th>
                          <th>ROI (%)</th>
                          <th>Start Value</th>
                          <th>End Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => {
                          const pnl = Number(row.pnl_rupee || 0);
                          const roi = Number(row.portfolio_roi || 0);
                          return (
                            <tr key={`${month}-${index}`}>
                              <td>{String(row.week || "--")}</td>
                              <td>{String(row.start_date || "--")}</td>
                              <td>{String(row.end_date || "--")}</td>
                              <td className={pnl >= 0 ? "positive" : "negative"}>{formatCurrency(pnl)}</td>
                              <td className={roi >= 0 ? "positive" : "negative"}>{formatPercent(roi)}</td>
                              <td>{formatCurrency(row.portfolio_start_value || 0)}</td>
                              <td>{formatCurrency(row.portfolio_end_value || 0)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            ) : (
              <p className="scanner-empty">No weekly breakup data available.</p>
            )}
          </section>

          <section className="scanner-section">
            <h3 className="scanner-section-title">Monthly Final Breakup</h3>
            {Object.entries(monthlyFinalByYear).map(([year, rows]) => {
              const totalPnl = rows.reduce((sum, row) => sum + Number(row.pnl_rupee || 0), 0);
              const totalRoi = rows.reduce((sum, row) => sum + Number(row.portfolio_roi || 0), 0);
              return (
                <div key={year} className="scanner-month-group">
                  <div className="scanner-month-header">{year}</div>
                  <div className="scanner-table-wrap">
                    <table className="scanner-weekly-table">
                      <thead>
                        <tr>
                          <th>Month</th>
                          <th>Start Date</th>
                          <th>End Date</th>
                          <th>PnL (Rs)</th>
                          <th>ROI (%)</th>
                          <th>Start Value</th>
                          <th>End Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => {
                          const pnl = Number(row.pnl_rupee || 0);
                          const roi = Number(row.portfolio_roi || 0);
                          return (
                            <tr key={`${year}-${index}`}>
                              <td>{row.monthName}</td>
                              <td>{String(row.start_date || "--")}</td>
                              <td>{String(row.end_date || "--")}</td>
                              <td className={pnl >= 0 ? "positive" : "negative"}>{formatCurrency(pnl)}</td>
                              <td className={roi >= 0 ? "positive" : "negative"}>{formatPercent(roi)}</td>
                              <td>{formatCurrency(row.portfolio_start_value || 0)}</td>
                              <td>{formatCurrency(row.portfolio_end_value || 0)}</td>
                            </tr>
                          );
                        })}
                        <tr>
                          <td className="year-cell">Total</td>
                          <td colSpan={2}>-</td>
                          <td className={totalPnl >= 0 ? "positive" : "negative"}>{formatCurrency(totalPnl)}</td>
                          <td className={totalRoi >= 0 ? "positive" : "negative"}>{formatPercent(totalRoi)}</td>
                          <td colSpan={2}>-</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </section>

          <section className="scanner-section">
            <h3 className="scanner-section-title">Year Report</h3>
            <div className="scanner-table-wrap">
              <table className="scanner-year-table">
                <thead>
                  <tr>
                    <th>Year</th>
                    <th>Start Date</th>
                    <th>End Date</th>
                    <th>PnL (Rs)</th>
                    <th>ROI (%)</th>
                    <th>Start Value</th>
                    <th>End Value</th>
                  </tr>
                </thead>
                <tbody>
                  {report.yearlyRows.map((row, index) => {
                    const pnl = Number(row.pnl_rupee || 0);
                    const roi = Number(row.portfolio_roi || 0);
                    return (
                      <tr key={`year-${index}`}>
                        <td className="year-cell">{String(row.year || row.Year || "--")}</td>
                        <td>{String(row.start_date || "--")}</td>
                        <td>{String(row.end_date || "--")}</td>
                        <td className={pnl >= 0 ? "positive" : "negative"}>{formatCurrency(pnl)}</td>
                        <td className={roi >= 0 ? "positive" : "negative"}>{formatPercent(roi)}</td>
                        <td>{formatCurrency(row.portfolio_start_value || 0)}</td>
                        <td>{formatCurrency(row.portfolio_end_value || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="scanner-section">
          <h3 className="scanner-section-title">Local Daily Report</h3>
          <div className="scanner-table-wrap">
            <table className="scanner-year-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Portfolio Value</th>
                  <th>Daily PnL (Rs)</th>
                  <th>Daily ROI (%)</th>
                  <th>Index Value</th>
                  <th>Index Daily PnL (Rs)</th>
                </tr>
              </thead>
              <tbody>
                {report.localDailyRows.map((row, index) => (
                  <tr key={`daily-${index}`}>
                    <td>{row.date}</td>
                    <td>{formatCurrency(row.portfolio_value)}</td>
                    <td className={row.daily_pnl >= 0 ? "positive" : "negative"}>{formatCurrency(row.daily_pnl)}</td>
                    <td className={row.daily_roi >= 0 ? "positive" : "negative"}>{formatPercent(row.daily_roi)}</td>
                    <td>{formatCurrency(row.index_value)}</td>
                    <td className={row.index_daily_pnl >= 0 ? "positive" : "negative"}>{formatCurrency(row.index_daily_pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}

const scopedStyles = scopeCss(`
  .multi-strategy-page {
    padding: 24px;
    background: linear-gradient(180deg, var(--nx-surface) 0%, var(--nx-surface) 100%);
    min-height: 100vh;
  }

  .multi-upload-shell,
  .multi-report-card,
  .scanner-section {
    border: 1px solid var(--nx-border);
    border-radius: 24px;
    background: var(--nx-card);
    box-shadow: 0 18px 40px rgba(15, 23, 42, 0.07);
  }

  .multi-upload-shell {
    padding: 26px 28px 30px;
    margin-bottom: 24px;
  }

  .multi-upload-title {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 10px;
  }

  .multi-upload-title i {
    width: 5px;
    height: 30px;
    border-radius: 999px;
    background: #16a34a;
    display: inline-block;
  }

  .multi-upload-title h2 {
    margin: 0;
    font-size: 2rem;
    color: var(--nx-heading);
    font-weight: 800;
  }

  .multi-upload-subtitle {
    margin: 0 0 20px;
    color: var(--nx-body);
    font-size: 1rem;
  }

  .multi-strategy-card {
    border: 1px solid var(--nx-border);
    border-radius: 18px;
    padding: 18px;
    margin-bottom: 18px;
    background: var(--nx-card);
  }

  .multi-strategy-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }

  .multi-strategy-top strong {
    color: #16a34a;
    font-size: 1rem;
    letter-spacing: 0.04em;
  }

  .multi-icon-btn {
    border: 0;
    background: transparent;
    color: #ef4444;
    font-size: 1.2rem;
    cursor: pointer;
  }

  .multi-form-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 18px;
  }

  .multi-field {
    grid-column: span 6;
  }

  .multi-field label {
    display: block;
    margin-bottom: 8px;
    font-size: 0.92rem;
    font-weight: 700;
    color: var(--nx-heading);
  }

  .multi-input,
  .multi-file {
    width: 100%;
    border: 1px solid var(--nx-border);
    border-radius: 14px;
    background: var(--nx-card);
    color: var(--nx-heading);
    padding: 13px 15px;
    font-size: 0.95rem;
    outline: none;
  }

  .multi-actions {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    margin-top: 10px;
  }

  .multi-btn {
    border: 0;
    border-radius: 12px;
    padding: 12px 18px;
    font-size: 0.95rem;
    font-weight: 700;
    cursor: pointer;
  }

  .multi-btn.add {
    background: #16a34a;
    color: #fff;
  }

  .multi-btn.submit {
    background: var(--nx-primary);
    color: #fff;
  }

  .multi-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .multi-mode-tabs {
    display: flex;
    gap: 10px;
    margin-bottom: 20px;
  }

  .multi-mode-tab {
    border: 1px solid var(--nx-border);
    border-radius: 999px;
    background: var(--nx-card);
    color: var(--nx-body);
    padding: 10px 20px;
    font-size: 0.9rem;
    font-weight: 700;
    cursor: pointer;
  }

  .multi-mode-tab.active {
    background: var(--nx-primary);
    border-color: var(--nx-primary);
    color: #fff;
  }

  .multi-guidelines {
    margin-top: 24px;
    border: 1px solid var(--nx-border);
    background: var(--nx-surface);
    border-radius: 18px;
    padding: 18px 20px;
    color: var(--nx-primary);
  }

  .multi-guidelines h4 {
    margin: 0 0 10px;
    font-size: 1rem;
    font-weight: 800;
  }

  .multi-guidelines ul {
    margin: 0;
    padding-left: 20px;
    display: grid;
    gap: 8px;
  }

  .multi-reports {
    display: grid;
    gap: 24px;
  }

  .multi-section-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 20px;
    border-radius: 14px;
    font-size: 1rem;
    font-weight: 800;
  }

  .multi-section-header--combined {
    background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary) 100%);
    color: #fff;
    box-shadow: 0 8px 24px rgba(15, 106, 223, 0.25);
  }

  .multi-section-header--individual {
    background: linear-gradient(135deg, #16a34a 0%, #22c55e 100%);
    color: #fff;
    box-shadow: 0 8px 24px rgba(22, 163, 74, 0.2);
  }

  .multi-section-icon {
    font-size: 1.2rem;
  }

  .multi-section-badge {
    margin-left: auto;
    background: rgba(255, 255, 255, 0.22);
    border-radius: 999px;
    padding: 4px 14px;
    font-size: 0.8rem;
    font-weight: 700;
  }

  .multi-tabs-bar {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 20px;
    border-bottom: 2px solid var(--nx-border);
    padding-bottom: 0;
  }

  .multi-tab-btn {
    padding: 10px 20px;
    border: none;
    background: none;
    cursor: pointer;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--nx-body);
    border-bottom: 3px solid transparent;
    margin-bottom: -2px;
    border-radius: 8px 8px 0 0;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
  }

  .multi-tab-btn:hover {
    color: var(--nx-primary);
    background: var(--nx-surface);
  }

  .multi-tab-btn.active {
    color: var(--nx-primary);
    border-bottom-color: var(--nx-primary);
    background: var(--nx-surface);
  }

  .multi-tab-btn.combined-tab.active {
    color: var(--nx-primary);
    border-bottom-color: var(--nx-primary);
    background: var(--nx-surface);
  }

  .multi-report-card {
    padding: 24px;
  }

  .multi-report-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    margin-bottom: 18px;
  }

  .multi-report-head h2 {
    margin: 0;
    font-size: 1.45rem;
    color: var(--nx-heading);
    font-weight: 800;
  }

  .multi-report-head p {
    margin: 6px 0 0;
    color: var(--nx-body);
  }

  .multi-report-badge {
    border-radius: 999px;
    background: var(--nx-surface);
    color: var(--nx-primary);
    padding: 9px 14px;
    font-size: 0.83rem;
    font-weight: 800;
  }

  .scanner-metrics-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 16px;
    margin-bottom: 24px;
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

  .scanner-metric-value-text.has-breakdown,
  .scanner-big-card.has-breakdown {
    cursor: pointer;
  }

  .scanner-metric-value-text {
    display: inline-block;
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
    margin-top: 28px;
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
    margin-top: 0;
    border-radius: 16px;
    background: var(--nx-card);
    padding: 20px;
    border: 1px solid var(--nx-border);
    box-shadow: 0 10px 26px rgba(15, 23, 42, 0.05);
    margin-bottom: 24px;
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

  .scanner-section-title::before {
    content: "📊";
    font-size: 1.2rem;
  }

  .scanner-section-chart {
    padding-top: 16px;
  }

  .scanner-table-wrap {
    overflow-x: auto;
  }

  .scanner-table,
  .scanner-year-table {
    width: 100%;
    min-width: 1280px;
    border-collapse: collapse;
    background: var(--nx-card);
  }

  .scanner-table {
    text-align: center;
    font-size: 14px;
  }

  .scanner-table th,
  .scanner-table td,
  .scanner-year-table th,
  .scanner-year-table td {
    border-bottom: 1px solid var(--nx-border);
    padding: 10px 8px;
    text-align: center;
    font-size: 14px;
    white-space: nowrap;
  }

  .scanner-table th {
    background: #009c3b;
    color: #ffffff;
    font-weight: 700;
  }

  .scanner-year-table th {
    background: var(--nx-primary);
    color: #fff;
    font-weight: 700;
  }

  .scanner-table td {
    color: var(--nx-heading);
    vertical-align: middle;
  }

  .scanner-table td.positive,
  .scanner-year-table td.positive {
    color: #009c3b;
    font-weight: 700;
  }

  .scanner-table td.negative,
  .scanner-year-table td.negative {
    color: #e53935;
    font-weight: 700;
  }

  .scanner-month-cell,
  .scanner-breakup-cell {
    min-width: 110px;
    text-align: center !important;
    vertical-align: middle;
    white-space: normal !important;
    position: relative;
  }

  .breakup-tooltip-fixed {
    position: fixed;
    z-index: 9999;
    transform: translateX(-50%);
    background: var(--nx-card);
    color: var(--nx-heading);
    border: 1px solid var(--nx-border);
    border-radius: 8px;
    padding: 8px 12px;
    min-width: 180px;
    max-width: min(720px, calc(100vw - 32px));
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
    white-space: normal;
    font-size: 0.8rem;
    pointer-events: none;
  }

  .breakup-tooltip-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 3px 0;
    border-bottom: 1px solid var(--nx-border);
    align-items: flex-start;
  }

  .breakup-tooltip-row:last-child {
    border-bottom: none;
  }

  .breakup-tooltip-name {
    color: var(--nx-heading);
    max-width: 120px;
    flex: 0 0 92px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
  }

  .breakup-tooltip-row span:last-child {
    text-align: right;
    word-break: break-word;
  }

  .scanner-month-roi,
  .scanner-breakup-roi {
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1.2;
    margin-bottom: 4px;
  }

  .scanner-breakup-hover {
    display: inline-block;
    cursor: pointer;
  }

  .scanner-month-meta,
  .scanner-breakup-meta {
    display: grid;
    gap: 2px;
    color: var(--nx-heading);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .scanner-month-meta span,
  .scanner-breakup-meta span {
    font-weight: 700;
    color: var(--nx-heading);
  }

  .scanner-month-empty,
  .scanner-breakup-empty {
    color: var(--nx-body);
    font-size: 0.95rem;
    font-weight: 700;
  }

  .scanner-weekly-table {
    width: 100%;
    border-collapse: collapse;
    background: var(--nx-card);
    margin-top: 6px;
    font-size: 13px;
  }

  .scanner-weekly-table th,
  .scanner-weekly-table td {
    border: 1px solid var(--nx-border);
    padding: 6px 8px;
    text-align: center;
    white-space: nowrap;
  }

  .scanner-weekly-table th {
    background: var(--nx-primary);
    color: #fff;
    font-weight: 700;
  }

  .year-cell {
    font-weight: 700;
    font-size: 1.05rem;
    color: var(--nx-heading);
  }

  .scanner-month-group + .scanner-month-group {
    margin-top: 16px;
  }

  .scanner-month-header {
    width: 100%;
    background: var(--nx-primary);
    color: #fff;
    padding: 8px 15px;
    font-weight: 700;
    font-size: 15px;
    margin-top: 18px;
    margin-bottom: 0;
    border-radius: 4px;
  }

  .scanner-drawdown-tabs {
    display: flex;
    gap: 10px;
    margin-bottom: 18px;
    flex-wrap: wrap;
  }

  .scanner-drawdown-tab {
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

  .scanner-drawdown-tab.active {
    background: linear-gradient(135deg, var(--nx-primary) 0%, var(--nx-primary) 100%);
    border-color: var(--nx-primary);
    color: #fff;
    box-shadow: 0 10px 20px rgba(15, 106, 223, 0.2);
  }

  .positive {
    color: #009c3b;
    font-weight: 600;
  }

  .negative {
    color: #e53935;
    font-weight: 600;
  }

  .year-cell {
    font-weight: 800;
    color: var(--nx-heading);
  }

  .scanner-empty {
    margin: 0;
    color: var(--nx-body);
    text-align: center;
    padding: 28px 0;
  }

  @media (max-width: 1280px) {
    .scanner-metric-card,
    .scanner-big-card {
      grid-column: span 12;
    }
  }

  .multi-parsed-inputs {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .multi-parsed-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .multi-parsed-grid-3 {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 8px;
  }

  .multi-parsed-card {
    background: var(--nx-surface);
    border: 1px solid var(--nx-border);
    border-radius: 8px;
    padding: 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .multi-parsed-formula-card {
    background: var(--nx-surface);
  }

  .multi-parsed-section-title {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--nx-primary);
    margin-bottom: 6px;
    border-bottom: 1px solid var(--nx-border);
    padding-bottom: 4px;
  }

  .multi-parsed-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12.5px;
    line-height: 1.45;
  }

  .multi-parsed-label {
    min-width: 100px;
    color: var(--nx-muted);
    font-weight: 600;
    flex-shrink: 0;
    font-size: 12px;
  }

  .multi-parsed-value {
    color: var(--nx-heading);
    font-weight: 700;
    word-break: break-word;
    font-size: 12.5px;
  }

  .multi-parsed-formula {
    background: var(--nx-primary-dark);
    color: var(--nx-muted);
    border-radius: 6px;
    padding: 10px 14px;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
    font-family: "Courier New", Courier, monospace;
  }

  .multi-parse-error {
    margin-top: 8px;
    background: rgb(239 68 68 / 0.12);
    border: 1px solid rgb(239 68 68 / 0.35);
    border-radius: 6px;
    padding: 8px 12px;
    color: #c0392b;
    font-size: 13px;
    font-weight: 600;
  }

  @media (max-width: 768px) {
    .multi-strategy-page {
      padding: 16px;
    }

    .multi-field {
      grid-column: span 12;
    }

    .multi-report-head,
    .multi-strategy-top,
    .scanner-big-card-stats {
      display: block;
    }

    .scanner-big-card-stats h4:last-child {
      text-align: left;
      margin-top: 8px;
    }
  }
`, ".multi-strategy-page");

export default function MultiStrategyPage() {
  const [mode, setMode] = useState<"parse" | "rerun">("rerun");
  const [uploads, setUploads] = useState<StrategyUpload[]>([{ id: crypto.randomUUID(), strategyName: "Strategy 1", file: null }]);
  const [reports, setReports] = useState<ParsedStrategyReport[]>([]);
  const [combinedReport, setCombinedReport] = useState<ParsedStrategyReport | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const [activeTab, setActiveTab] = useState<string>("combined");

  function showNotice(variant: ToastMessage["variant"], message: string, title?: string) {
    setNotice({ id: Date.now(), variant, message, title });
  }

  function updateUpload(id: string, patch: Partial<StrategyUpload>) {
    setUploads((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function addStrategy() {
    setUploads((current) => [...current, { id: crypto.randomUUID(), strategyName: `Strategy ${current.length + 1}`, file: null }]);
  }

  function removeStrategy(id: string) {
    setUploads((current) => current.length === 1 ? current : current.filter((item) => item.id !== id));
  }

  async function submitStrategies() {
    const trimmedNames = uploads.map((item) => item.strategyName.trim()).filter(Boolean);
    if (trimmedNames.length !== uploads.length) {
      showNotice("error", "Every strategy must have a name.");
      return;
    }

    if (new Set(trimmedNames.map((name) => name.toLowerCase())).size !== trimmedNames.length) {
      showNotice("error", "Each strategy name must be unique.");
      return;
    }

    if (uploads.some((item) => !item.file)) {
      showNotice("error", "Upload the backtest report file for every strategy.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      uploads.forEach((upload) => {
        if (!upload.file) return;
        formData.append("files", upload.file);
        formData.append("strategy_names", upload.strategyName.trim());
      });

      const endpoint = mode === "rerun" ? "rerun_backtest_from_files" : "multi_strategy_reports";
      // signed in: a re-run uses 1 of the user's daily backtest credits (scanner/credits.py)
      const response = await authFetch(`${SIGMA_API_BASE}/${endpoint}`, {
        method: "POST",
        body: formData,
      });
      void refreshScannerAccess();

      const json = await response.json().catch(() => ({})) as MultiStrategyApiResponse & { detail?: string };
      if (!response.ok) {
        throw new Error(json.detail || "Unable to process uploaded strategy files.");
      }

      const parsedReports = (json.reports || []).map((report, index) => ({
        ...report,
        id: report.id || uploads[index]?.id || `parsed-${index + 1}`,
      }));
      const parsedCombined = json.combined_report ? {
        ...json.combined_report,
        id: json.combined_report.id || "combined-report",
      } : null;
      setReports(parsedReports);
      setCombinedReport(parsedCombined);
      setActiveTab(parsedCombined ? "combined" : parsedReports[0]?.id || "combined");
      const count = Number(json.strategy_count || json.reports?.length || 0);
      const processingMs = Number(json.processing_ms || 0);
      showNotice("success", `${count} strategy report${count === 1 ? "" : "s"} processed in ${(processingMs / 1000).toFixed(2)}s.${count > 1 ? " Combined result also prepared." : ""}`);
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Unable to parse uploaded files.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageMeta title="FinEdge Scanner | Multi Strategy" description="Upload exported backtest reports and view analysis." />
      <style>{scopedStyles}</style>
      <StatusToast toast={notice} onClose={() => setNotice(null)} />

      <div className="multi-strategy-page">
        <PageBreadcrumb pageTitle="Multi Strategy" />

        <section className="multi-upload-shell">
          <div className="multi-upload-title">
            <i />
            <h2>Upload Strategies</h2>
          </div>
          <p className="multi-upload-subtitle">Add and manage multiple trading strategies with Excel file uploads.</p>

          <div className="multi-mode-tabs">
            <button
              type="button"
              className={`multi-mode-tab ${mode === "rerun" ? "active" : ""}`}
              onClick={() => setMode("rerun")}
            >
              Re-run Backtest
            </button>
            <button
              type="button"
              className={`multi-mode-tab ${mode === "parse" ? "active" : ""}`}
              onClick={() => setMode("parse")}
            >
              Parse Uploaded Results
            </button>
          </div>

          {uploads.map((upload, index) => (
            <div key={upload.id} className="multi-strategy-card">
              <div className="multi-strategy-top">
                <strong>STRATEGY #{index + 1}</strong>
                <button type="button" className="multi-icon-btn" onClick={() => removeStrategy(upload.id)} aria-label={`Remove strategy ${index + 1}`}>
                  🗑
                </button>
              </div>

              <div className="multi-form-grid">
                <div className="multi-field">
                  <label>Strategy Name *</label>
                  <input
                    className="multi-input"
                    value={upload.strategyName}
                    onChange={(event) => updateUpload(upload.id, { strategyName: event.target.value })}
                    placeholder={`Strategy ${index + 1}`}
                  />
                </div>
                <div className="multi-field">
                  <label>Upload Excel File *</label>
                  <input
                    className="multi-file"
                    type="file"
                    accept=".xls,.xml,application/vnd.ms-excel,text/xml,application/xml"
                    onChange={async (event) => {
                      const file = event.target.files?.[0] || null;
                      if (!file) {
                        updateUpload(upload.id, { file: null, parsedInputs: null, parseError: null });
                        return;
                      }
                      updateUpload(upload.id, { file, parsedInputs: null, parseError: null });
                      const { inputs, error } = await readFileInputs(file);
                      updateUpload(upload.id, {
                        parsedInputs: inputs,
                        parseError: error,
                        strategyName: inputs?.strategy_name && upload.strategyName === `Strategy ${index + 1}` ? inputs.strategy_name : upload.strategyName,
                      });
                    }}
                  />
                </div>
              </div>

              {upload.parseError ? (
                <div className="multi-parse-error">{upload.parseError}</div>
              ) : upload.parsedInputs ? (
                <div className="multi-parsed-inputs">

                  {/* Row 1 — 2 columns */}
                  <div className="multi-parsed-grid-2">
                    <div className="multi-parsed-card">
                      <div className="multi-parsed-section-title">Strategy Info</div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Strategy Name</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.strategy_name || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Start Date</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.start_date || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">End Date</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.end_date || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Starting Capital</span>
                        <span className="multi-parsed-value">₹{Number(upload.parsedInputs.starting_capital || 0).toLocaleString("en-IN")}</span>
                      </div>
                    </div>

                    <div className="multi-parsed-card">
                      <div className="multi-parsed-section-title">Universe & Portfolio</div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Universe</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.indexes.join(", ") || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">No. of Stocks</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.entry_rank || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Exit Rank</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.exit_rank || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Min Value</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.stock_price_min || "0"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Max Value</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.stock_price_max || "0"}</span>
                      </div>
                    </div>
                  </div>

                  {/* Row 2 — 3 columns */}
                  <div className="multi-parsed-grid-3">
                    <div className="multi-parsed-card">
                      <div className="multi-parsed-section-title">Rebalance</div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Frequency</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.rebalance_frequency || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Rebalance Date</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.rebalance_date || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Alt. Day</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.alternative_rebalance_day || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Position Sizing</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.position_sizing || "--"}</span>
                      </div>
                    </div>

                    <div className="multi-parsed-card">
                      <div className="multi-parsed-section-title">Regime Filter</div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Filter</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.regime_filter || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Action</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.regime_filter_action || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Filter Index</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.regime_filter_indexes || "--"}</span>
                      </div>
                    </div>

                    <div className="multi-parsed-card">
                      <div className="multi-parsed-section-title">Uncorrelated Asset</div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Asset Type</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.uncorrelated_asset_type || "--"}</span>
                      </div>
                      <div className="multi-parsed-row">
                        <span className="multi-parsed-label">Allocation</span>
                        <span className="multi-parsed-value">{upload.parsedInputs.uncorrelated_asset_allocation || "--"}%</span>
                      </div>
                    </div>
                  </div>

                  {/* Row 3 — Scoring Formula full width */}
                  {upload.parsedInputs.formula ? (
                    <div className="multi-parsed-card multi-parsed-formula-card">
                      <div className="multi-parsed-section-title">Scoring Formula</div>
                      <pre className="multi-parsed-formula">{upload.parsedInputs.formula}</pre>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}

          <div className="multi-actions">
            <button type="button" className="multi-btn add" onClick={addStrategy}>+ Add to Upload a Strategy</button>
            <button type="button" className="multi-btn submit" onClick={submitStrategies} disabled={submitting}>
              {submitting ? "Submitting..." : "Submit Strategies"}
            </button>
          </div>

          <div className="multi-guidelines">
            <h4>{mode === "rerun" ? "Re-run Backtest Mode:" : "Parse Uploaded Results Mode:"}</h4>
            <ul>
              {mode === "rerun" ? (
                <>
                  <li>Upload the exported backtest Excel file (.xls) from the backtest page.</li>
                  <li>The backend will read the <strong>Inputs</strong> sheet and re-run the backtest from scratch using the same configuration.</li>
                  <li>Results are freshly computed — no frontend calculation.</li>
                  <li>Multiple files: a combined strategy result will also be generated.</li>
                </>
              ) : (
                <>
                  <li>Use the backtest report file downloaded from the backtest page.</li>
                  <li>Uploaded file results will be parsed and displayed as-is.</li>
                  <li>Each strategy must have a unique name.</li>
                  <li>One file per strategy card.</li>
                </>
              )}
            </ul>
          </div>
        </section>

        {combinedReport || reports.length ? (
          <div className="multi-reports">
            <div className="multi-tabs-bar">
              {combinedReport && (
                <button
                  type="button"
                  className={`multi-tab-btn combined-tab${activeTab === "combined" ? " active" : ""}`}
                  onClick={() => setActiveTab("combined")}
                >
                  Multi Strategy Result
                </button>
              )}
              {reports.map((report, index) => (
                <button
                  key={report.id}
                  type="button"
                  className={`multi-tab-btn${activeTab === report.id ? " active" : ""}`}
                  onClick={() => setActiveTab(report.id)}
                >
                  Strategy #{index + 1}
                </button>
              ))}
            </div>

            {activeTab === "combined" && combinedReport && (
              <StrategyReportView report={combinedReport} siblingReports={reports} />
            )}
            {reports.map((report) =>
              activeTab === report.id ? (
                <StrategyReportView key={report.id} report={report} />
              ) : null
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
