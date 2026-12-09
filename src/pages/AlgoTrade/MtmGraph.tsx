import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Modal } from "../../components/ui/modal";
import { authFetch } from "../../utils/authGuard";

// Group MTM Graph, ported from algo-admin's pages/AlgoTrade/FastForward2.tsx
// (handleGroupMtmGraph → /algo/mtm/historical-data, buildForwardGroupChartState,
// MtmGroupChart) for the AlgoTest positions. Same API call, time window, per-minute
// maths, drawdown and stats; the only adaptation is the per-leg PnL, which uses
// AlgoTest's own formula — (price − entry) × qty × the strategy's ₹ (or $) multiplier,
// the same one this page's live MTM and the backend risk engine use — and AlgoTest's
// entry/exit times, which are IST wall-clock and are converted to UTC like the history.

const API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";

interface MtmHistoricalEntry { timestamp: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }
interface GroupMtmStats { currentMtm: number; minMtm: number; minMtmTs: string; maxMtm: number; maxMtmTs: string; maxDrawdown: number }
interface GroupChartState {
  title: string; ticker: string; strategyCount: number;
  timestamps: string[]; mtmValues: number[]; drawdownValues: number[]; spotValues: Array<number | null>;
  stats: GroupMtmStats;
}

export interface MtmLeg {
  feed_token: string; side: "BUY" | "SELL"; quantity: number;
  entry_price: number | null; entry_time?: string; exit_price: number | null; exit_time?: string;
}
export interface MtmExecution {
  name: string; ticker: string; is_crypto: boolean; group_name: string;
  pnl_multiplier: number; usd_multiplier?: number | null; legs: MtmLeg[];
}

const fmtMoney = (n: number) => "₹ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtMoneyUsd = (n: number) => "$ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ── helpers copied from FastForward2 ──
function formatUtcTs(date: Date) { return date.toISOString().replace("T", " ").slice(0, 19); }
function nowIsoTs() { return formatUtcTs(new Date()); }
function toMinKey(ts: string): string {
  const s = String(ts ?? "").replace(" ", "T").slice(0, 19);
  const t = s.indexOf("T");
  if (t < 0) return s;
  const [h, m] = s.slice(t + 1).split(":");
  return `${s.slice(0, t)}T${h}:${m}:00`;
}
function fmtChartTime(ts: string, isCrypto: boolean): string {
  const raw = ts.replace("T", " ");
  const hasMarker = /[Zz]$|[+-]\d{2}:\d{2}$/.test(raw.trim());
  const dt = new Date((hasMarker ? raw : `${raw}Z`).replace(" ", "T"));
  if (isNaN(dt.getTime())) return raw.slice(11, 16);
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: isCrypto ? undefined : "Asia/Kolkata" });
}
function getSharedAxisBounds(values: number[]) {
  const safeValues = values.filter(v => Number.isFinite(v));
  const min = Math.min(...safeValues, 0);
  const max = Math.max(...safeValues, 0);
  const absExtent = Math.max(Math.abs(min), Math.abs(max), 1);
  const rawRange = absExtent * 2;
  const roughStep = rawRange / 5;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(roughStep, 1)));
  const normalized = roughStep / magnitude;
  const niceStep = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) * magnitude;
  const axisAbs = Math.ceil(absExtent / niceStep) * niceStep;
  const axisMin = -axisAbs;
  const axisMax = axisAbs;
  const tickAmount = Math.max(2, Math.round((axisMax - axisMin) / niceStep));
  return { min: axisMin, max: axisMax, tickAmount };
}
function getSeriesAxisBounds(values: number[]) {
  const safeValues = values.filter(v => Number.isFinite(v));
  if (!safeValues.length) return { min: 0, max: 1, tickAmount: 5 };
  const minBase = Math.min(...safeValues);
  const maxBase = Math.max(...safeValues);
  const rawRange = Math.max(maxBase - minBase, 1);
  const roughStep = rawRange / 5;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(roughStep, 1)));
  const normalized = roughStep / magnitude;
  const niceStep = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) * magnitude;
  const axisMin = Math.floor(minBase / niceStep) * niceStep - niceStep;
  const axisMax = Math.ceil(maxBase / niceStep) * niceStep + niceStep;
  const tickAmount = Math.max(2, Math.round((axisMax - axisMin) / niceStep));
  return { min: axisMin, max: axisMax, tickAmount };
}
function resolveSpotSeries(scanner: Record<string, MtmHistoricalEntry>, ticker: string): MtmHistoricalEntry {
  const empty = { timestamp: [], open: [], high: [], low: [], close: [], volume: [] };
  const tickerUpper = String(ticker ?? "").trim().toUpperCase();
  const entries = Object.entries(scanner);
  const nonVixEntries = entries.filter(([token]) => token.toUpperCase() !== "NSE_00");
  if (nonVixEntries.length === 1) return nonVixEntries[0][1] ?? empty;
  const preferredToken = entries.find(([token]) => /^NSE_0\d+$/i.test(token) && token.toUpperCase() !== "NSE_00")?.[0]
    ?? entries.find(([token]) => token.toUpperCase() === `SPOT_${tickerUpper}`)?.[0]
    ?? entries.find(([token]) => token.toUpperCase() === "NSE_0")?.[0]
    ?? entries.find(([token]) => token.toUpperCase().includes(tickerUpper) && token.toUpperCase() !== "NSE_00")?.[0]
    ?? "";
  return preferredToken ? (scanner[preferredToken] ?? empty) : empty;
}
type MtmWindowConfig = {
  nse: { start_hhmm: string; end_hhmm: string };
  crypto: { start_hhmm: string; start_day_offset: number; end_hhmm: string; end_day_offset: number };
};
let mtmWindowConfigCache: MtmWindowConfig | null = null;
async function getMtmWindowConfig(): Promise<MtmWindowConfig | null> {
  if (mtmWindowConfigCache) return mtmWindowConfigCache;
  try {
    const res = await authFetch(`${API_BASE}/mtm/window-config`);
    if (!res.ok) return null;
    mtmWindowConfigCache = await res.json();
    return mtmWindowConfigCache;
  } catch {
    return null;
  }
}

// AlgoTest timestamps are IST wall-clock with no zone marker → UTC minute key
function istToUtcKey(dateTime?: string): string {
  if (!dateTime) return "";
  const ms = new Date(dateTime.replace(" ", "T") + "+05:30").getTime();
  return isNaN(ms) ? "" : toMinKey(new Date(ms).toISOString());
}

// ── FastForward2's buildForwardGroupChartState, with AlgoTest's per-leg PnL ──
function buildAlgoTestChartState(
  records: MtmExecution[],
  history: Record<string, MtmHistoricalEntry>,
  currentMtmOverride: number | undefined,
  showUsd: boolean,
  titleOverride?: string,
): GroupChartState {
  const ticker = records[0]?.ticker || "NIFTY";
  const title = titleOverride ?? (records.length === 1 ? (records[0]?.name?.trim() || ticker) : (records[0]?.group_name?.trim() || "Group MTM"));

  type NormalizedLeg = { token: string; entryTs: string; entryAtMinuteOpen: boolean; exitTs: string | null; ep: number; xp: number; qty: number; isSell: boolean; mult: number };
  const normalizedLegs: NormalizedLeg[] = records
    .flatMap(rec => rec.legs.map(leg => ({ rec, leg })))
    .filter(({ leg }) => leg.feed_token && leg.entry_price != null)
    .map(({ rec, leg }) => ({
      token: String(leg.feed_token),
      entryTs: istToUtcKey(leg.entry_time),
      entryAtMinuteOpen: String(leg.entry_time ?? "").endsWith(":00"),
      exitTs: leg.exit_price != null && leg.exit_time ? istToUtcKey(leg.exit_time) : null,
      ep: Number(leg.entry_price),
      xp: Number(leg.exit_price ?? 0),
      qty: Number(leg.quantity) || 0,
      isSell: leg.side === "SELL",
      mult: showUsd && rec.usd_multiplier != null ? rec.usd_multiplier : rec.pnl_multiplier,
    }))
    .filter(leg => leg.token && leg.entryTs && leg.qty > 0);

  if (!normalizedLegs.length) {
    return { title, ticker, strategyCount: records.length, timestamps: [], mtmValues: [], drawdownValues: [], spotValues: [],
      stats: { currentMtm: 0, minMtm: 0, minMtmTs: "", maxMtm: 0, maxMtmTs: "", maxDrawdown: 0 } };
  }

  const spotSeries = resolveSpotSeries(history, ticker);
  const historyTimeline = Array.from(new Set(Object.values(history).flatMap(series => series.timestamp.map(toMinKey)))).sort();
  const timeline = historyTimeline.length ? historyTimeline : Array.from(new Set(spotSeries.timestamp.map(toMinKey))).sort();

  const closeOf: Record<string, Record<string, number>> = {};
  for (const [token, series] of Object.entries(history)) {
    const rawCloseOf: Record<string, number> = {};
    series.timestamp.forEach((ts, i) => { rawCloseOf[toMinKey(ts)] = Number(series.close[i]); });
    closeOf[token] = {};
    let lastKnownClose: number | undefined;
    timeline.forEach(tKey => {
      const nextClose = rawCloseOf[tKey];
      if (Number.isFinite(nextClose)) lastKnownClose = nextClose;
      if (lastKnownClose !== undefined) closeOf[token][tKey] = lastKnownClose;
    });
  }

  const rawSpotCloseAt: Record<string, number> = {};
  spotSeries.timestamp.forEach((ts, i) => { rawSpotCloseAt[toMinKey(ts)] = Number(spotSeries.close[i]); });
  const spotCloseAt: Record<string, number | null> = {};
  let lastSpotClose: number | null = null;
  timeline.forEach(tKey => {
    const nextSpotClose = rawSpotCloseAt[tKey];
    if (Number.isFinite(nextSpotClose)) lastSpotClose = nextSpotClose;
    spotCloseAt[tKey] = lastSpotClose;
  });

  const firstEntry = normalizedLegs.reduce((min, leg) => (leg.entryTs < min ? leg.entryTs : min), "9999-99-99T99:99");
  const latestHistoryTs = timeline.at(-1) ?? "0000";
  const hasOpenLeg = normalizedLegs.some(leg => !leg.exitTs);
  const lastExit = hasOpenLeg ? latestHistoryTs : normalizedLegs.reduce((max, leg) => { const v = leg.exitTs ?? leg.entryTs; return v > max ? v : max; }, "0000");

  const timestamps: string[] = [];
  const mtmValues: number[] = [];
  for (const tKey of timeline) {
    if (tKey < firstEntry || tKey > lastExit) continue;
    let total = 0;
    for (const leg of normalizedLegs) {
      if (leg.exitTs && tKey >= leg.exitTs) {
        total += (leg.isSell ? leg.ep - leg.xp : leg.xp - leg.ep) * leg.qty * leg.mult;
        continue;
      }
      if (tKey < leg.entryTs) continue;
      if (tKey === leg.entryTs && !leg.entryAtMinuteOpen) continue;
      const px = closeOf[leg.token]?.[tKey];
      if (px === undefined) continue;
      total += (leg.isSell ? leg.ep - px : px - leg.ep) * leg.qty * leg.mult;
    }
    timestamps.push(tKey);
    mtmValues.push(Math.round(total * 100) / 100);
  }

  // the live MTM is in ₹ — only pinned onto the last point in INR mode
  if (!showUsd && Number.isFinite(currentMtmOverride) && mtmValues.length) {
    mtmValues[mtmValues.length - 1] = Math.round(Number(currentMtmOverride) * 100) / 100;
  }

  let peak = -Infinity;
  const drawdownValues = mtmValues.map(value => { peak = Math.max(peak, value); return Math.round((value - peak) * 100) / 100; });
  const spotValues = timestamps.map(t => spotCloseAt[t] ?? null);

  let minMtm = Infinity, minMtmTs = "", maxMtm = -Infinity, maxMtmTs = "", maxDrawdown = 0;
  for (let i = 0; i < mtmValues.length; i++) {
    if (mtmValues[i] < minMtm) { minMtm = mtmValues[i]; minMtmTs = timestamps[i]; }
    if (mtmValues[i] > maxMtm) { maxMtm = mtmValues[i]; maxMtmTs = timestamps[i]; }
    if (drawdownValues[i] < maxDrawdown) maxDrawdown = drawdownValues[i];
  }
  return {
    title, ticker, strategyCount: records.length, timestamps, mtmValues, drawdownValues, spotValues,
    stats: { currentMtm: mtmValues[mtmValues.length - 1] ?? 0, minMtm: isFinite(minMtm) ? minMtm : 0, minMtmTs, maxMtm: isFinite(maxMtm) ? maxMtm : 0, maxMtmTs, maxDrawdown },
  };
}

// ── FastForward2's handleGroupMtmGraph fetch: same window + single API call ──
async function fetchMtmHistory(records: MtmExecution[]): Promise<Record<string, MtmHistoricalEntry> | null> {
  const valid = records.filter(rec => rec.legs.some(l => l.entry_price != null));
  const legTokens = [...new Set(valid.flatMap(rec => rec.legs.map(l => String(l.feed_token ?? "").trim()).filter(Boolean)))];
  if (!legTokens.length) return null;
  const candle = nowIsoTs();
  const underlying = String(valid[0]?.ticker ?? "NIFTY").trim().toUpperCase();
  const allTokens = [...legTokens, underlying];
  const todayDatePart = candle.slice(0, 10);
  const windowConfig = await getMtmWindowConfig();
  let startDt: string;
  let endDt: string;
  if (valid.some(rec => rec.is_crypto)) {
    // crypto trades 24/7: rolling last 24h up to now (true UTC)
    const nowMs = Date.now();
    startDt = new Date(nowMs - 24 * 3600 * 1000).toISOString().slice(0, 16);
    endDt = new Date(nowMs).toISOString().slice(0, 16);
  } else {
    const startHhmm = windowConfig?.nse.start_hhmm ?? "03:46";
    startDt = `${todayDatePart}T${startHhmm}`;
    endDt = candle;
  }
  // start from whichever strategy entered first (extend back, never forward)
  const earliestEntryTs = valid.flatMap(rec => rec.legs).map(l => istToUtcKey(l.entry_time).slice(0, 16)).filter(Boolean).sort()[0];
  if (earliestEntryTs && earliestEntryTs < startDt) startDt = earliestEntryTs;
  const res = await authFetch(`${API_BASE}/mtm/historical-data?tokens=${encodeURIComponent(allTokens.join(","))}&start_dt=${encodeURIComponent(startDt)}&end_dt=${encodeURIComponent(endDt)}`);
  if (!res.ok) throw new Error(`MTM API error ${res.status}`);
  return res.json();
}

// ── FastForward2's MtmGroupChart (SVG + instant hover tooltip), in the FinEdgeAlgo colours ──
function MtmGroupChart({ timestamps, mtmValues, drawdownValues, spotValues, showSpot, ticker, isCrypto, showUsd, currentMtm }: {
  timestamps: string[]; mtmValues: number[]; drawdownValues: number[]; spotValues: Array<number | null>;
  showSpot: boolean; ticker: string; isCrypto: boolean; showUsd: boolean; currentMtm: number;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const width = 1100;
  const height = 380;
  const padding = { top: 16, right: showSpot ? 56 : 16, bottom: 30, left: 56 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const n = timestamps.length;
  const labels = useMemo(() => timestamps.map(ts => fmtChartTime(ts, isCrypto)), [timestamps, isCrypto]);
  const labelStep = Math.max(1, Math.ceil(n / 8));
  const sharedAxis = useMemo(() => getSharedAxisBounds([...mtmValues, ...drawdownValues, 0]), [mtmValues, drawdownValues]);
  const spotAxis = useMemo(() => getSeriesAxisBounds(spotValues.filter((v): v is number => typeof v === "number" && Number.isFinite(v))), [spotValues]);

  const xForIndex = (i: number) => padding.left + (n > 1 ? (i / (n - 1)) * innerWidth : innerWidth / 2);
  const yForShared = (v: number) => padding.top + ((sharedAxis.max - v) / Math.max(sharedAxis.max - sharedAxis.min, 1)) * innerHeight;
  const yForSpot = (v: number) => padding.top + ((spotAxis.max - v) / Math.max(spotAxis.max - spotAxis.min, 1)) * innerHeight;

  const mtmPoints = mtmValues.map((v, i) => `${xForIndex(i)},${yForShared(v)}`).join(" ");
  const zeroY = yForShared(0);
  const drawdownAreaPoints = n ? `${xForIndex(0)},${zeroY} ${drawdownValues.map((v, i) => `${xForIndex(i)},${yForShared(v)}`).join(" ")} ${xForIndex(n - 1)},${zeroY}` : "";
  const mtmAreaPoints = n ? `${xForIndex(0)},${zeroY} ${mtmPoints} ${xForIndex(n - 1)},${zeroY}` : "";
  const spotPolylinePoints = showSpot
    ? spotValues.map((v, i) => (typeof v === "number" && Number.isFinite(v) ? `${xForIndex(i)},${yForSpot(v)}` : null)).filter((p): p is string => p !== null).join(" ")
    : "";
  const sharedTicks = Array.from({ length: sharedAxis.tickAmount + 1 }, (_, i) => sharedAxis.min + (i * (sharedAxis.max - sharedAxis.min)) / sharedAxis.tickAmount);
  const spotTicks = Array.from({ length: spotAxis.tickAmount + 1 }, (_, i) => spotAxis.min + (i * (spotAxis.max - spotAxis.min)) / spotAxis.tickAmount);

  const handleMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!wrapRef.current || n === 0) return;
    const rect = wrapRef.current.getBoundingClientRect();
    if (!rect.width) return;
    const relativeX = ((event.clientX - rect.left) / rect.width) * width;
    const idx = Math.round(((relativeX - padding.left) / innerWidth) * Math.max(n - 1, 0));
    setHoverIndex(Math.max(0, Math.min(n - 1, idx)));
  };

  const activeIndex = hoverIndex != null ? Math.max(0, Math.min(n - 1, hoverIndex)) : null;
  const activeX = activeIndex != null ? xForIndex(activeIndex) : 0;
  const fmt = showUsd ? fmtMoneyUsd : fmtMoney;
  const tooltipWidth = showSpot ? 190 : 170;
  const tooltipHeight = showSpot ? 152 : 118;
  const flipLeft = activeX + 18 + tooltipWidth > width - 8;
  const tooltipLeft = activeIndex != null ? (flipLeft ? activeX - tooltipWidth - 18 : activeX + 18) : 0;
  const tooltipTop = activeIndex != null ? Math.max(8, Math.min(height - tooltipHeight - 8, height / 2 - tooltipHeight / 2)) : 0;
  const activeSpotVal = activeIndex != null ? spotValues[activeIndex] : null;

  return (
    <div ref={wrapRef} className="relative w-full" style={{ aspectRatio: `${width} / ${height}` }} onMouseMove={handleMouseMove} onMouseLeave={() => setHoverIndex(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="nx-mtm-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--nx-primary)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--nx-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {sharedTicks.map(tick => {
          const y = yForShared(tick);
          return (
            <g key={`y-${tick}`}>
              <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="var(--nx-border)" strokeWidth="1" strokeDasharray={tick === 0 ? undefined : "3 5"} />
              <text x={padding.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="var(--nx-muted)">{Math.round(tick).toLocaleString("en-IN")}</text>
            </g>
          );
        })}
        {showSpot && spotTicks.map(tick => (
          <text key={`ys-${tick}`} x={width - padding.right + 6} y={yForSpot(tick) + 4} textAnchor="start" fontSize="10" fill="var(--nx-muted)">{Math.round(tick).toLocaleString("en-IN")}</text>
        ))}
        {labels.map((label, i) => {
          if (i !== 0 && i !== n - 1 && i % labelStep !== 0) return null;
          return <text key={`x-${i}`} x={xForIndex(i)} y={height - 10} textAnchor="middle" fontSize="10" fill="var(--nx-muted)">{label}</text>;
        })}
        <polygon points={mtmAreaPoints} fill="url(#nx-mtm-area)" stroke="none" />
        <polygon points={drawdownAreaPoints} fill="rgba(239,68,68,0.28)" stroke="none" />
        {showSpot && <polyline points={spotPolylinePoints} fill="none" stroke="#d97706" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />}
        <polyline points={mtmPoints} fill="none" stroke="var(--nx-primary)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        {activeIndex != null && (
          <>
            <line x1={activeX} y1={padding.top} x2={activeX} y2={height - padding.bottom} stroke="var(--nx-muted)" strokeWidth="1" strokeDasharray="4 4" />
            <circle cx={activeX} cy={yForShared(mtmValues[activeIndex] ?? 0)} r="4.5" fill="var(--nx-card)" stroke="var(--nx-primary)" strokeWidth="2.4" />
          </>
        )}
      </svg>
      <div
        className={`pointer-events-none absolute z-20 rounded-xl border border-border bg-card px-4 py-3 shadow-[0_20px_50px_-20px_rgba(1,19,22,0.45)] transition-[opacity,transform] duration-150 ease-out ${activeIndex != null ? "scale-100 opacity-100" : "scale-95 opacity-0"}`}
        style={{ left: `${(tooltipLeft / width) * 100}%`, top: `${(tooltipTop / height) * 100}%`, minWidth: tooltipWidth }}
      >
        {activeIndex != null && (
          <>
            <p className="mb-2 text-xs font-semibold text-heading">{labels[activeIndex] ?? ""}</p>
            <div className="flex items-center gap-2 text-sm text-body"><span className="inline-block h-2.5 w-2.5 rounded-full bg-red-400" /><span>Drawdown:</span><span className="font-semibold text-heading">{fmt(drawdownValues[activeIndex] ?? 0)}</span></div>
            <div className="mt-1.5 flex items-center gap-2 text-sm text-body"><span className="inline-block h-2.5 w-2.5 rounded-full bg-primary" /><span>MTM:</span><span className="font-semibold text-heading">{fmt(mtmValues[activeIndex] ?? 0)}</span></div>
            <div className="mt-1.5 flex items-center gap-2 text-sm text-body"><span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" /><span>Today's MTM:</span><span className={`font-semibold ${currentMtm >= 0 ? "text-emerald-600" : "text-red-500"}`}>{fmt(currentMtm)}</span></div>
            {showSpot && (
              <div className="mt-1.5 flex items-center gap-2 text-sm text-body"><span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" /><span>{ticker}:</span>
                <span className="font-semibold text-heading">{typeof activeSpotVal === "number" && Number.isFinite(activeSpotVal) ? activeSpotVal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-"}</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── the popup: fetch on open (FastForward2's handleGroupMtmGraph), INR/USD recompute from the cached fetch ──
export function MtmGraphModal({ open, onClose, records, currentMtm, title }: {
  open: boolean; onClose: () => void; records: MtmExecution[]; currentMtm: number; title: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Record<string, MtmHistoricalEntry> | null>(null);
  const [showUsd, setShowUsd] = useState(false);
  const [showIndex, setShowIndex] = useState(false);
  // freeze what was clicked: the graph is for the records / MTM at the moment it was opened
  const snapshot = useRef<{ records: MtmExecution[]; currentMtm: number; title: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    snapshot.current = { records, currentMtm, title };
    setLoading(true);
    setError("");
    setHistory(null);
    setShowUsd(false); // reset to the ₹ default on every fresh open
    fetchMtmHistory(records)
      .then(h => { if (!cancelled) setHistory(h); })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load group MTM graph data"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // only on open: records / MTM keep ticking while the popup is up
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const snap = snapshot.current;
  const chart = useMemo(
    () => (history && snap ? buildAlgoTestChartState(snap.records, history, snap.currentMtm, showUsd, snap.title) : null),
    [history, snap, showUsd],
  );
  const isCrypto = !!snap?.records.some(r => r.is_crypto);
  const fmt = showUsd ? fmtMoneyUsd : fmtMoney;
  return (
    <Modal isOpen={open} onClose={onClose} className="m-4 max-w-6xl"
      closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
      <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <svg viewBox="0 0 16 16" fill="currentColor" className="h-[17px] w-[17px]"><path fillRule="evenodd" d="M0 0h1v15h15v1H0zm10 3.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V4.9l-3.613 4.417a.5.5 0 0 1-.74.037L7.06 6.767l-3.656 5.027a.5.5 0 0 1-.808-.588l4-5.5a.5.5 0 0 1 .758-.06l2.609 2.61L13.445 4H10.5a.5.5 0 0 1-.5-.5" /></svg>
          </span>
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">{(chart?.strategyCount ?? snap?.records.length ?? 0) <= 1 ? "MTM Graph" : "Group MTM Graph"}</div>
            <h2 className="truncate font-heading text-[17px] font-bold leading-tight text-heading">{chart?.title || snap?.title || "MTM"}</h2>
          </div>
          <span className="ml-auto mr-6 rounded-full bg-surface-alt px-3 py-1 text-[12px] text-body">Strategies <b className="text-heading">{chart?.strategyCount ?? snap?.records.length ?? 0}</b></span>
        </div>
      </div>

      <div className="px-6 pb-6 pt-5">
        {/* hero + stats strip */}
        <div className="flex flex-wrap items-stretch gap-4">
          <div className={`relative min-w-[220px] overflow-hidden rounded-2xl px-5 py-4 ${(chart?.stats.currentMtm ?? 0) >= 0 ? "bg-emerald-500/10" : "bg-red-500/10"}`}>
            <span aria-hidden className={`absolute -right-6 -top-6 h-24 w-24 rounded-full blur-2xl ${(chart?.stats.currentMtm ?? 0) >= 0 ? "bg-emerald-400/30" : "bg-red-400/30"}`} />
            <p className="relative text-[11px] font-bold uppercase tracking-[0.14em] text-body">Today's MTM</p>
            <div className="relative mt-1 flex items-center gap-2">
              <span className={`font-heading text-[28px] font-extrabold leading-none tabular-nums ${(chart?.stats.currentMtm ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>{chart ? fmt(chart.stats.currentMtm) : "—"}</span>
              {chart && (
                <span className={`flex h-7 w-7 items-center justify-center rounded-full text-white ${chart.stats.currentMtm >= 0 ? "bg-emerald-500" : "bg-red-500"}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${chart.stats.currentMtm >= 0 ? "" : "rotate-180"}`}><path d="M7 17L17 7M9 7h8v8" /></svg>
                </span>
              )}
            </div>
          </div>

          <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-border rounded-2xl border border-border">
            {[
              { label: "Min MTM", value: chart ? fmt(chart.stats.minMtm) : "—", sub: chart?.stats.minMtmTs ? `at ${fmtChartTime(chart.stats.minMtmTs, isCrypto)}` : "", tone: "text-red-500", icon: "bg-red-500/10 text-red-500", d: "M12 5v14M6 13l6 6 6-6" },
              { label: "Max MTM", value: chart ? fmt(chart.stats.maxMtm) : "—", sub: chart?.stats.maxMtmTs ? `at ${fmtChartTime(chart.stats.maxMtmTs, isCrypto)}` : "", tone: "text-emerald-600 dark:text-emerald-400", icon: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400", d: "M12 19V5M6 11l6-6 6 6" },
              { label: "Max Drawdown", value: chart ? fmt(chart.stats.maxDrawdown) : "—", sub: "from the peak", tone: "text-red-500", icon: "bg-amber-500/10 text-amber-600 dark:text-amber-400", d: "M3 7l6 6 4-4 8 8M21 11v6h-6" },
            ].map(c => (
              <div key={c.label} className="flex items-center gap-3 px-4 py-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${c.icon}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d={c.d} /></svg>
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{c.label}</p>
                  <p className={`font-heading text-[16px] font-bold leading-tight tabular-nums ${c.tone}`}>{c.value}</p>
                  {c.sub && <p className="text-[11px] text-muted">{c.sub}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* chart panel with its own toolbar */}
        <div className="mt-4 rounded-2xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-4 text-[12px] font-medium text-body">
              <span className="flex items-center gap-1.5"><i className="h-[3px] w-4 rounded-full bg-primary" />MTM</span>
              <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-red-400/50" />Drawdown</span>
              {showIndex && <span className="flex items-center gap-1.5"><i className="h-[3px] w-4 rounded-full bg-amber-600" />{chart?.ticker}</span>}
            </div>
            <div className="flex items-center gap-2">
              {isCrypto && (
                <div className="relative grid grid-cols-2 rounded-full border border-border bg-surface-alt p-0.5 text-[12px] font-bold">
                  <span aria-hidden className="absolute bottom-0.5 left-0.5 top-0.5 w-[calc(50%-2px)] rounded-full bg-primary transition-transform duration-300"
                    style={{ transform: `translateX(${showUsd ? 100 : 0}%)` }} />
                  {[false, true].map(usd => (
                    <button key={String(usd)} type="button" onClick={() => setShowUsd(usd)} title={usd ? "Show in USD ($)" : "Show in INR (₹)"}
                      className={`relative z-10 h-7 w-10 rounded-full transition-colors ${showUsd === usd ? "text-white" : "text-body hover:text-primary"}`}>{usd ? "$" : "₹"}</button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => setShowIndex(v => !v)} aria-pressed={showIndex} title="Show the underlying on the chart"
                className={`flex h-8 items-center gap-2 rounded-full border px-3 text-[12px] font-bold transition-colors ${showIndex ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-border bg-card text-heading hover:border-primary"}`}>
                <i className={`h-2 w-2 rounded-full transition-colors ${showIndex ? "bg-amber-500" : "bg-border"}`} />
                {chart?.ticker || snap?.records[0]?.ticker || "Index"}
              </button>
            </div>
          </div>

          <div className="relative min-h-[380px] w-full p-3">
            {loading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-b-2xl bg-card/80 text-[13px] text-body">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />Loading historical data…
              </div>
            )}
            {error && !loading && <div className="flex min-h-[380px] items-center justify-center text-sm text-red-500">{error}</div>}
            {!loading && !error && (!chart || !chart.timestamps.length) && <div className="flex min-h-[380px] items-center justify-center text-sm text-muted">No data</div>}
            {!loading && !error && chart && chart.timestamps.length > 0 && (
              <MtmGroupChart timestamps={chart.timestamps} mtmValues={chart.mtmValues} drawdownValues={chart.drawdownValues} spotValues={chart.spotValues}
                showSpot={showIndex} ticker={chart.ticker} isCrypto={isCrypto} showUsd={showUsd} currentMtm={chart.stats.currentMtm} />
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
