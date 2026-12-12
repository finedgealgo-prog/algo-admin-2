// backtestCharts.tsx
// ──────────────────
// Result charts shared by the Backtest page and Portfolio Detail → Portfolio Trend:
// monthly breakup heatmap, NAV vs benchmark, drawdown, and the data builders behind them.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";
import { CalendarDays, LineChart, TrendingDown, TrendingUp } from "lucide-react";
import Select from "../form/Select";
import { ScannerSectionHead } from "./BacktestResultsOverview";
import { CHART_BENCHMARK, CHART_GREEN, CHART_RED, SCANNER_CARD_CLS, scannerChartLook } from "./styles";
import { useTheme } from "../../context/ThemeContext";

export type EquityPoint = { date: string; portfolio: number; index: number };

/** Bounce and tooltip styles; the charts must sit inside a `.scanner-backtest-page` element. */
export const CHART_STYLES = `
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
`;

export type MonthlyRoiItem = { month: string; Monthly_ROI_Pct: number; Start_Value?: number; End_Value?: number; Capital_Base?: number; CumBeforeMonth?: number; MonthPnL?: number };

export type DrawdownItem = { date: string; drawdown_pct: number; peak_value?: number; bottom_value?: number; drawdown_rupee?: number };

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatInt(value: unknown) {
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return safe.toLocaleString("en-IN");
}

export function formatPercent(value: unknown) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0.00";
  return numeric.toFixed(2);
}

export type MonthDetail = { cc: number; op: number; pnl: number };

export function buildFinalJsonLookup(monthlyFinalJson: Array<Record<string, unknown>> | undefined) {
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
export function prepareRealizedMonthlyRoi(
  monthlyStats: MonthlyRoiItem[] | undefined,
  monthlyFinalJson: Array<Record<string, unknown>> | undefined,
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
export function prepareMtmMonthlyRoi(dailyEquity: EquityPoint[] | undefined) {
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

export function hasMonthlyRoiEntry(
  dataMap: Record<string, Record<number, number>>,
  year: string,
  monthIndex: number,
) {
  return Object.prototype.hasOwnProperty.call(dataMap[year] || {}, monthIndex + 1);
}

export function createEquityChart(equityCurve: EquityPoint[] | undefined, startingCapital: number, benchmarkLabel = "Nifty 500") {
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

export function buildDailyPerformanceRows(equityCurve: EquityPoint[] | undefined, startingCapital: number) {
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
export function weekStartKey(dateText: string) {
  const d = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateText;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type ChartPeriod = "daily" | "weekly" | "monthly";
export const CHART_PERIOD_OPTIONS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
export const CHART_PERIOD_CAPTION: Record<ChartPeriod, string> = { daily: "daily values", weekly: "weekly closes", monthly: "monthly closes" };

/** One row per week / month: the period's last trading day (its close), for the NAV and drawdown charts */
export function periodCloses<T extends { date: string }>(rows: T[] | undefined, period: "weekly" | "monthly") {
  const byPeriod = new Map<string, T>();
  [...(rows || [])]
    .sort((x, y) => String(x.date).localeCompare(String(y.date)))
    .forEach((r) => byPeriod.set(period === "weekly" ? weekStartKey(String(r.date)) : String(r.date).slice(0, 7), r));
  return Array.from(byPeriod.values());
}

export function buildDailyDrawdownFromEquity(equityCurve: EquityPoint[] | undefined) {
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

export function createDrawdownChart(drawdownData: DrawdownItem[], periodLabel: string) {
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
export function resultId(result: object | null | undefined) {
  if (!result) return 0;
  let id = resultIds.get(result);
  if (id === undefined) {
    nextResultId += 1;
    id = nextResultId;
    resultIds.set(result, id);
  }
  return id;
}

export const worstDrawdown = (rows: DrawdownItem[]) =>
  rows.length ? rows.reduce((worst, item) => (Number(item.drawdown_pct || 0) < Number(worst.drawdown_pct || 0) ? item : worst)) : null;

// ── Monthly Breakup (Realized Profit%): heatmap table in the crypto Year-wise Returns style ──
export type MonthlyRoi = ReturnType<typeof prepareMtmMonthlyRoi>;
export type BreakupMode = "realized" | "mtm";

/** Without `realized` only the portfolio-value (MTM) view is shown. */
export function MonthlyBreakup({ realized, mtm }: { realized?: MonthlyRoi; mtm: MonthlyRoi }) {
  const [mode, setMode] = useState<BreakupMode>(realized ? "realized" : "mtm");
  const monthlyRoi = mode === "realized" && realized ? realized : mtm;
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
            {realized ? (
              <SegmentedToggle
                value={mode}
                onChange={(v) => setMode(v as BreakupMode)}
                options={[{ value: "realized", label: "Realized P&L" }, { value: "mtm", label: "Portfolio Value (MTM)" }]}
              />
            ) : null}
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
export function MonthTip({ label, value, detail, children }: {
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

export function SegmentedToggle({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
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

/** NAV chart (strategy vs benchmark) and drawdown chart, with a shared daily / weekly / monthly toggle. */
export function NavDrawdownCharts({ dailyEquity, startingCapital, benchmarkLabel, chartKey, className, benchmark }: {
  dailyEquity: EquityPoint[] | undefined;
  startingCapital: number;
  benchmarkLabel: string;
  /** when given, the NAV chart header has a dropdown that switches the benchmark line */
  benchmark?: { value: string; options: { label: string; value: string }[]; onChange: (value: string) => void; loading?: boolean };
  /** changes with every new result, so Apex builds fresh charts */
  chartKey: string;
  className?: string;
}) {
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("daily");
  // weekly / monthly views: each period's close, for both charts, so the NAV tooltip's drawdown
  // matches the drawdown chart
  const chartEquity = useMemo(
    () => (chartPeriod === "daily" ? dailyEquity : periodCloses(dailyEquity, chartPeriod)),
    [dailyEquity, chartPeriod],
  );
  const chartDrawdown = useMemo(() => buildDailyDrawdownFromEquity(chartEquity), [chartEquity]);
  const maxChartDrawdown = useMemo(() => worstDrawdown(chartDrawdown), [chartDrawdown]);
  const drawdownChart = useMemo(
    () => createDrawdownChart(chartDrawdown, CHART_PERIOD_OPTIONS.find((o) => o.value === chartPeriod)?.label ?? "Daily"),
    [chartDrawdown, chartPeriod],
  );
  const equityChart = useMemo(
    () => createEquityChart(chartEquity, startingCapital, benchmarkLabel),
    [chartEquity, startingCapital, benchmarkLabel],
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

  return (
    <>
        <div className={className}>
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
                  {benchmark ? (
                    <div className="flex items-center gap-2 text-[12.5px] text-muted">
                      Benchmark
                      <div className="w-[190px]">
                        <Select
                          className="h-8! min-h-8 rounded-lg! px-2.5! text-[12.5px] shadow-none!"
                          menuClassName="p-1"
                          optionClassName="rounded-md py-1.5"
                          selectedOptionClassName="rounded-md py-1.5"
                          options={benchmark.options}
                          value={benchmark.value}
                          onChange={benchmark.onChange}
                          disabled={benchmark.loading}
                        />
                      </div>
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
            <Chart key={`nav-${chartKey}-${benchmarkLabel}-${chartPeriod}-${theme}`} options={equityOptions} series={equityChart.series} type="area" height={320} />
          </div>
        </div>

        <div className={className}>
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
              <Chart key={`dd-${chartKey}-${chartPeriod}-${theme}`} options={drawdownOptions} series={drawdownChart.series} type="area" height={260} />
            ) : (
              <p className="py-10 text-center text-[13px] text-muted">No {chartPeriod} drawdown data available.</p>
            )}
          </div>
        </div>
    </>
  );
}
