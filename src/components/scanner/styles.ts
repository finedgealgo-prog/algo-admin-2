// styles.ts
// ─────────
// Shared look for the finEdge Scanner result sections, matching Crypto → Strategy Backtest
// (card class, ApexCharts area styling). Chart data / tooltips stay with each page.
import type { ApexOptions } from "apexcharts";

export const SCANNER_CARD_CLS =
  "nx-fade-up rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05)]";

export const CHART_GREEN = "#22c55e";
export const CHART_RED = "#f43f5e";
export const CHART_BENCHMARK = "#8b5cf6";

type Look = { colors: string[]; filled?: boolean[] };

/** Restyle a page's ApexOptions like the crypto backtest charts; keeps series, axes formatters and tooltips. */
export function scannerChartLook(o: ApexOptions, isDark: boolean, look: Look): ApexOptions {
  const text = isDark ? "#9fb4b8" : "#3d4857";
  const muted = isDark ? "#6f878c" : "#7b8794";
  const filled = look.filled ?? look.colors.map(() => true);
  const stripColors = <T extends { labels?: { style?: Record<string, unknown> } }>(axis: T | undefined): T | undefined =>
    axis ? { ...axis, labels: { ...axis.labels, style: { ...(axis.labels?.style || {}), colors: undefined, fontSize: "12px" } } } : axis;
  const yaxis = Array.isArray(o.yaxis) ? o.yaxis.map((y) => stripColors(y)!) : stripColors(o.yaxis);
  const annotations = o.annotations?.yaxis
    ? {
        ...o.annotations,
        yaxis: o.annotations.yaxis.map((a) => ({
          ...a,
          borderColor: muted,
          label: a.label
            ? { ...a.label, borderColor: "transparent", style: { ...(a.label.style || {}), color: text, background: isDark ? "#04212a" : "#e6f8fb" } }
            : a.label,
        })),
      }
    : o.annotations;

  const styled: ApexOptions = {
    ...o,
    chart: {
      ...o.chart,
      fontFamily: "Inter, sans-serif",
      foreColor: text,
      background: "transparent",
      toolbar: {
        show: true,
        tools: { download: false, selection: false, zoom: true, zoomin: true, zoomout: true, pan: false, reset: true },
      },
      // toolbar zoom only: scrolling the page over a chart must not zoom it
      zoom: { enabled: true, type: "x", allowMouseWheelZoom: false },
      animations: { enabled: false },
    },
    colors: look.colors,
    stroke: { curve: "straight", width: look.colors.map((_, i) => (filled[i] ? 3 : 2)), dashArray: look.colors.map((_, i) => (filled[i] ? 0 : 5)) },
    fill: {
      type: look.colors.map((_, i) => (filled[i] ? "gradient" : "solid")),
      opacity: look.colors.map((_, i) => (filled[i] ? 1 : 0)),
      gradient: { shadeIntensity: 1, opacityFrom: isDark ? 0.35 : 0.28, opacityTo: 0.02, stops: [0, 95] },
    },
    grid: { borderColor: isDark ? "rgba(159,180,184,0.12)" : "rgba(127,140,150,0.18)", strokeDashArray: 4 },
    // legend on the left so it never sits under the zoom toolbar (top-right)
    legend: {
      show: look.colors.length > 1, position: "top", horizontalAlign: "left", offsetX: -8, fontSize: "12px",
      labels: { colors: text }, markers: { size: 5, offsetX: -2 }, itemMargin: { horizontal: 10, vertical: 0 },
    },
    xaxis: stripColors(o.xaxis),
    yaxis,
    annotations,
    title: { text: undefined },
    tooltip: { ...o.tooltip, theme: isDark ? "dark" : "light" },
  };
  // Never hand Apex a key set to undefined: on updateOptions (a re-run, a new date range) it replaces
  // its defaults with it, e.g. `annotations: undefined` makes Apex read annotations.images and throw,
  // leaving the chart without axes, toolbar or tooltip.
  (Object.keys(styled) as (keyof ApexOptions)[]).forEach((k) => {
    if (styled[k] === undefined) delete styled[k];
  });
  return styled;
}
