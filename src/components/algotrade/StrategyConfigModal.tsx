import { useEffect, useMemo, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import { SIGNAL_API_BASE } from "../../utils/commonApiBase";
import {
  FieldLabel,
  InfoIcon,
  ToggleSwitch,
  SegmentedControl,
  CompactSelect,
  NativeSelect,
  TextInput,
  LegSelect,
  LegCountSelect,
  LegCard,
  LazyLegCard,
  findTimeIndicator,
  legConfigToLegState,
  idleLegToLazyForm,
  indexOptions,
  overallMomentumTypeOptions,
  overallTgtSLTypeOptions,
  overallActionOptions,
  trailingTypeOptions,
  ResultValue,
  ResultSummaryTable,
  CumulativePnLChart,
  DrawdownChart,
  flattenToSubTrades,
  computeSummaryMetrics,
  computeYearWise,
  buildChartSeries,
  buildFullReportRows,
  formatMoneyCompact,
  type StrategyConfig,
  type LegState,
  type LazyLegForm,
  type BacktestTrade,
} from "../../pages/Backtest/Strategy";
import DateInput from "../ui/DateInput";

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;
// Routes only algo-2_0 (8010) serves — ported over from old algo.trade (8000).
const ALGO2_API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";
const noop = () => {};

// A signal-driven trade window sourced from the Signal Chart's own Test
// Signal entry/exit pairs (see Chart.tsx's Entry/Exit Logs pairing) — passed
// in so the backtest can trade at these exact timestamps instead of the
// strategy's own fixed daily EntryIndicators/ExitIndicators time.
export type SignalTradePair = { entryTime: number; exitTime: number | null };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function dateStrOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function timeStrOf(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Intraday semantics: if the paired exit signal lands on a later calendar
// day than its entry (or never fired), force the exit back to the
// strategy's own configured same-day exit time instead — same-day
// square-off, per the user's decision to model this as an Intraday
// strategy for now (BTST/Positional carry-forward not implemented yet).
//
// That same-day fallback can itself land at or before entry_time — e.g. the
// day's last Buy signal fires at 15:25 with no Sell yet, and the strategy's
// own configured exit is 15:15: falling back would produce an inverted
// window (entry 15:25, exit 15:15). There's no valid same-day trade left to
// take at that point, so the window is dropped instead of sent — a
// same-day square-off window can never have entry_time >= exit_time.
// Revisit this filter once Positional/BTST carry-forward exists, since a
// later entry may legitimately be fine there (see StrategyType above).
function buildSignalTradeWindows(
  signalTrades: SignalTradePair[] | undefined,
  fallbackExitTime: string | undefined,
): { date: string; entry_time: string; exit_time: string }[] | null {
  if (!signalTrades || signalTrades.length === 0) return null;
  const fallback = fallbackExitTime || "15:15";
  return signalTrades
    .map((t) => {
      const date = dateStrOf(t.entryTime);
      const entry_time = timeStrOf(t.entryTime);
      const sameDayExit = t.exitTime != null && dateStrOf(t.exitTime) === date;
      const exit_time = sameDayExit ? timeStrOf(t.exitTime as number) : fallback;
      return { date, entry_time, exit_time };
    })
    .filter((w) => w.entry_time < w.exit_time);
}

function signalDateRange(signalTrades: SignalTradePair[] | undefined): { start: string; end: string } | null {
  if (!signalTrades || signalTrades.length === 0) return null;
  let min = signalTrades[0].entryTime;
  let max = signalTrades[0].entryTime;
  for (const t of signalTrades) {
    if (t.entryTime < min) min = t.entryTime;
    if (t.entryTime > max) max = t.entryTime;
  }
  return { start: dateStrOf(min), end: dateStrOf(max) };
}

// ─── Parse the raw strategy config into the same shape Strategy.tsx uses ──────
// (mirrors the fetch handler in Strategy.tsx's useEffect — same defaults, same
// field mapping — so this popup renders identically to that page.)

function parseStrategyConfig(cfg: StrategyConfig) {
  const parsed = {
    selectedIndex: cfg.Ticker || "NIFTY",
    underlyingFrom: (cfg.TakeUnderlyingFromCashOrNot === "True" ? "Cash" : "Futures") as "Cash" | "Futures",
    trailSLBreakeven: cfg.TrailSLtoBreakeven === "True",
    squareOff: (cfg.SquareOffAllLegs === "True" ? "Complete" : "Partial") as "Partial" | "Complete",
    strategyType: "Intraday" as "Intraday" | "BTST" | "Positional",
    entryTime: "09:16",
    exitTime: "15:15",
    legs: [] as LegState[],
    lazyLegs: [] as LazyLegForm[],
    overallMomentumEnabled: false,
    overallMomentumType: "OverallMomentumType.PointsUp",
    overallMomentumValue: "",
    overallSLEnabled: false,
    overallSLType: "OverallTgtSLType.MTM",
    overallSLValue: "",
    overallSLReentryEnabled: false,
    overallSLReentryAction: "ReentryType.Immediate",
    overallSLReentryCount: "1",
    overallTgtEnabled: false,
    overallTgtType: "OverallTgtSLType.MTM",
    overallTgtValue: "",
    overallTgtReentryEnabled: false,
    overallTgtReentryAction: "ReentryType.Immediate",
    overallTgtReentryCount: "1",
    trailingEnabled: false,
    trailingType: "TrailingOption.Lock",
    trailingProfitReaches: "0",
    trailingLockProfit: "1",
    trailingIncreaseBy: "0",
    trailingTrailBy: "0",
  };

  if (cfg.StrategyType === "StrategyType.IntradaySameDay") parsed.strategyType = "Intraday";
  else if (cfg.StrategyType?.includes("BTST")) parsed.strategyType = "BTST";
  else if (cfg.StrategyType?.includes("Positional")) parsed.strategyType = "Positional";

  const entryT = findTimeIndicator(cfg.EntryIndicators);
  if (entryT) parsed.entryTime = `${String(entryT.Hour).padStart(2, "0")}:${String(entryT.Minute).padStart(2, "0")}`;
  const exitT = findTimeIndicator(cfg.ExitIndicators);
  if (exitT) parsed.exitTime = `${String(exitT.Hour).padStart(2, "0")}:${String(exitT.Minute).padStart(2, "0")}`;

  if (Array.isArray(cfg.ListOfLegConfigs)) {
    parsed.legs = cfg.ListOfLegConfigs.map((lc, i) => legConfigToLegState(lc, i + 1));
  }
  if (cfg.IdleLegConfigs && typeof cfg.IdleLegConfigs === "object") {
    parsed.lazyLegs = Object.entries(cfg.IdleLegConfigs).map(([name, lc]) => idleLegToLazyForm(name, lc));
  }

  const om = cfg.OverallMomentum;
  if (om?.Type && om.Type !== "None") {
    parsed.overallMomentumEnabled = true;
    parsed.overallMomentumType = om.Type;
    parsed.overallMomentumValue = String(om.Value ?? "");
  }

  const osl = cfg.OverallSL;
  if (osl?.Type && osl.Type !== "None") {
    parsed.overallSLEnabled = true;
    parsed.overallSLType = osl.Type;
    parsed.overallSLValue = String(osl.Value ?? "");
  }

  const otgt = cfg.OverallTgt;
  if (otgt?.Type && otgt.Type !== "None") {
    parsed.overallTgtEnabled = true;
    parsed.overallTgtType = otgt.Type;
    parsed.overallTgtValue = String(otgt.Value ?? "");
  }

  const orsl = cfg.OverallReentrySL;
  if (orsl?.Type && orsl.Type !== "None") {
    parsed.overallSLReentryEnabled = true;
    parsed.overallSLReentryAction = orsl.Type;
    parsed.overallSLReentryCount = String((orsl.Value as { ReentryCount?: unknown } | undefined)?.ReentryCount ?? "1");
  }

  const ortgt = cfg.OverallReentryTgt;
  if (ortgt?.Type && ortgt.Type !== "None") {
    parsed.overallTgtReentryEnabled = true;
    parsed.overallTgtReentryAction = ortgt.Type;
    parsed.overallTgtReentryCount = String((ortgt.Value as { ReentryCount?: unknown } | undefined)?.ReentryCount ?? "1");
  }

  const lat = cfg.LockAndTrail;
  const otrail = cfg.OverallTrailSL;
  if (lat?.Type && lat.Type !== "None") {
    parsed.trailingEnabled = true;
    parsed.trailingType = lat.Type;
    if (lat.Value && typeof lat.Value === "object") {
      const v = lat.Value as { ProfitReaches?: unknown; LockProfit?: unknown; IncreaseBy?: unknown; TrailBy?: unknown };
      parsed.trailingProfitReaches = String(v.ProfitReaches ?? "0");
      parsed.trailingLockProfit = String(v.LockProfit ?? "1");
      parsed.trailingIncreaseBy = String(v.IncreaseBy ?? "0");
      parsed.trailingTrailBy = String(v.TrailBy ?? "0");
    }
  } else if (otrail?.Type && otrail.Type !== "None") {
    parsed.trailingEnabled = true;
    parsed.trailingType = "TrailingOption.OverallTrailSL";
    if (otrail.Value && typeof otrail.Value === "object") {
      const v = otrail.Value as { ProfitReaches?: unknown; LockProfit?: unknown; TrailBy?: unknown };
      parsed.trailingProfitReaches = String(v.ProfitReaches ?? "0");
      parsed.trailingLockProfit = String(v.LockProfit ?? "1");
      parsed.trailingTrailBy = String(v.TrailBy ?? "0");
    }
  }

  return parsed;
}

// ─── Modal ───────────────────────────────────────────────────────────────────

export default function StrategyConfigModal({
  strategyId,
  activationMode = "fast-forward",
  config: preloadedConfig,
  name: preloadedName,
  inline = false,
  signalTrades,
  onClose,
}: {
  strategyId: string | null;
  activationMode?: string;
  // Already-fetched config (e.g. a saved strategy's own full_config.strategy —
  // there's no execution to look up for those) — when provided, skips the
  // exec-history fetch below entirely instead of calling it with strategyId
  // as if it were an exec id.
  config?: StrategyConfig | null;
  name?: string;
  // Renders as a plain block that fills its parent (a "Back to strategy
  // list" link instead of an X, no fixed-backdrop/centered-card chrome) —
  // for swapping a caller's own list view in place, rather than stacking a
  // separate overlay on top of it. FastForward's own usage (the default)
  // keeps the original centered-overlay modal.
  inline?: boolean;
  // The Signal Chart's own Test Signal entry/exit pairs (Chart.tsx) — when
  // provided (and non-empty), the backtest trades at these exact
  // timestamps instead of the strategy's own EntryIndicators/ExitIndicators
  // time. FastForward's overlay usage never passes this.
  signalTrades?: SignalTradePair[];
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<StrategyConfig | null>(preloadedConfig ?? null);
  const [name, setName] = useState(preloadedName ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!strategyId) return;
    // `config` prop presence (even null — e.g. a saved strategy with no
    // full_config yet) means the caller already knows there's no execution
    // to look up here; only fall through to the exec-history fetch when the
    // caller never passed the prop at all (FastForward's usage).
    if (preloadedConfig !== undefined) {
      setCfg(preloadedConfig);
      setName(preloadedName ?? "");
      return;
    }
    setLoading(true);
    setError("");
    setCfg(null);
    authFetch(`${API_BASE}/strategy-trade-history/${encodeURIComponent(strategyId)}?status=${encodeURIComponent(activationMode)}`)
      .then((r) => { if (!r.ok) throw new Error("Failed to load strategy configuration"); return r.json(); })
      .then((data) => {
        setCfg((data?.trade?.strategy as StrategyConfig) ?? {});
        setName(data?.trade?.name ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load strategy configuration"))
      .finally(() => setLoading(false));
  }, [strategyId, activationMode, preloadedConfig, preloadedName]);

  const p = useMemo(() => (cfg ? parseStrategyConfig(cfg) : null), [cfg]);

  // Backtest — only wired up for the inline view (the Signal panel's own
  // Strategy Configuration tab); FastForward's overlay usage is a pure
  // read-only preview and never sets inline, so runBacktest/the date
  // pickers below simply never render there.
  const today = new Date();
  const defaultEnd = today.toISOString().slice(0, 10);
  const defaultStart = new Date(today.getTime() - 30 * 86400_000).toISOString().slice(0, 10);
  // When signal-driven, default the range to span the actual signals found
  // (Test Signal can run 180 days back) rather than the last-30-days
  // default, which would silently drop older signals from the backtest.
  // Lazy initializers see the prop as it was at mount — fine here since
  // StrategyConfigModal remounts fresh each time Chart.tsx swaps a saved
  // strategy into view (see the ternary that renders this component).
  const [startDate, setStartDate] = useState(() => signalDateRange(signalTrades)?.start ?? defaultStart);
  const [endDate, setEndDate] = useState(() => signalDateRange(signalTrades)?.end ?? defaultEnd);
  const signalTradeWindows = useMemo(
    () => buildSignalTradeWindows(signalTrades, p?.exitTime),
    [signalTrades, p],
  );
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestStatusText, setBacktestStatusText] = useState("");
  const [backtestError, setBacktestError] = useState("");
  // Raw trades, same shape Backtest/Strategy.tsx's own backtestTrades state
  // holds — everything below (charts, summary tables, year-wise, full
  // report) is derived from this exactly the way that page derives it,
  // reusing its own exported compute functions rather than reimplementing
  // them.
  const [backtestTrades, setBacktestTrades] = useState<BacktestTrade[]>([]);

  const flattenedTrades = useMemo(() => flattenToSubTrades(backtestTrades), [backtestTrades]);
  const chartSeries = useMemo(() => buildChartSeries(flattenedTrades), [flattenedTrades]);
  const summaryMetrics = useMemo(() => computeSummaryMetrics(flattenedTrades), [flattenedTrades]);
  const yearWiseRows = useMemo(() => computeYearWise(flattenedTrades), [flattenedTrades]);
  const fullReportRows = useMemo(() => buildFullReportRows(backtestTrades), [backtestTrades]);

  // Live signal-driven trading — activate/stop/poll against algo.signals'
  // own /signal/live/* endpoints (a fully separate service/collection from
  // this backtest section's algo.trade calls above). Only wired up for the
  // inline view, same reasoning as the backtest section.
  type SignalLiveLeg = {
    leg_index: number; position: string; option_type: string; expiry: string; strike: number;
    symbol: string; quantity: number; entry_price: number; exit_price?: number; pnl?: number;
  };
  type SignalLiveTrade = { entry_time: string; exit_time: string; exit_reason: string; total_pnl: number; legs: SignalLiveLeg[] };
  type SignalLiveSession = {
    _id: string; status: string; mode: "paper" | "live"; in_position: boolean;
    current_position: { entry_time: string; legs: SignalLiveLeg[] } | null;
    trades: SignalLiveTrade[]; last_error: string | null;
  };
  const [liveMode, setLiveMode] = useState<"paper" | "live">("paper");
  const [brokerConfigs, setBrokerConfigs] = useState<{ _id: string; name: string }[]>([]);
  const [selectedBrokerId, setSelectedBrokerId] = useState("");
  const [liveActivating, setLiveActivating] = useState(false);
  const [liveError, setLiveError] = useState("");
  const [liveSession, setLiveSession] = useState<SignalLiveSession | null>(null);

  useEffect(() => {
    if (liveMode !== "live") return;
    authFetch(`${API_BASE}/broker-configurations?broker_type=live`)
      .then((r) => (r.ok ? r.json() : { records: [] }))
      .then((data: { records?: { _id: string; name: string }[] }) => setBrokerConfigs(Array.isArray(data?.records) ? data.records : []))
      .catch(() => setBrokerConfigs([]));
  }, [liveMode]);

  useEffect(() => {
    if (!liveSession || liveSession.status !== "running") return;
    const id = window.setInterval(() => {
      authFetch(`${SIGNAL_API_BASE}/signal/live/status/${liveSession._id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (data) setLiveSession(data); })
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [liveSession?._id, liveSession?.status]);

  const activateSignalLive = async () => {
    if (!strategyId) return;
    setLiveActivating(true);
    setLiveError("");
    try {
      const response = await authFetch(`${SIGNAL_API_BASE}/signal/live/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategy_id: strategyId,
          mode: liveMode,
          broker_configuration_id: liveMode === "live" ? selectedBrokerId : undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Failed to activate");
      setLiveSession(data);
    } catch (e) {
      setLiveError(e instanceof Error ? e.message : "Failed to activate live trading.");
    } finally {
      setLiveActivating(false);
    }
  };

  const stopSignalLive = async () => {
    if (!liveSession) return;
    try {
      await authFetch(`${SIGNAL_API_BASE}/signal/live/stop/${liveSession._id}`, { method: "POST" });
      setLiveSession((prev) => (prev ? { ...prev, status: "stopped" } : prev));
    } catch {
      // best-effort — status poll (while it was still "running") would have
      // surfaced a network issue already; nothing further to show here.
    }
  };

  const runBacktest = async () => {
    if (!cfg) return;
    setBacktestLoading(true);
    setBacktestError("");
    setBacktestTrades([]);
    setBacktestStatusText("Starting…");
    try {
      const startResponse = await authFetch(`${ALGO2_API_BASE}/backtest/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategy_id: strategyId,
          name: name || null,
          start_date: startDate,
          end_date: endDate,
          strategy: signalTradeWindows ? { ...cfg, SignalTradeWindows: signalTradeWindows } : cfg,
          attributes: { template: "Custom", positional: "False" },
          source: "WEB",
        }),
      });
      const startData = await startResponse.json().catch(() => ({}));
      if (!startResponse.ok) {
        throw new Error(typeof startData?.detail === "string" ? startData.detail : "Failed to start backtest");
      }
      const jobId = startData.job_id;
      if (!jobId) throw new Error("Backtest job id missing.");

      while (true) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        const statusResponse = await authFetch(`${ALGO2_API_BASE}/backtest/status/${jobId}`);
        const statusData = await statusResponse.json().catch(() => ({}));
        if (statusData.status === "running") {
          const pct = statusData.percent || 0;
          const completed = statusData.completed || 0;
          const total = statusData.total || 0;
          setBacktestStatusText(`Running… ${pct}% (${completed}/${total} days)`);
          continue;
        }
        if (statusData.status === "error") {
          throw new Error(statusData.error || "Backtest failed");
        }

        setBacktestStatusText("Fetching result…");
        const resultResponse = await authFetch(`${ALGO2_API_BASE}/backtest/result/${jobId}`);
        const resultData = await resultResponse.json().catch(() => ({}));
        if (!resultResponse.ok) {
          throw new Error(typeof resultData?.detail === "string" ? resultData.detail : "Failed to fetch backtest result");
        }
        const trades: BacktestTrade[] = Array.isArray(resultData.trades)
          ? resultData.trades
          : Array.isArray(resultData.data)
            ? resultData.data
            : Array.isArray(resultData)
              ? resultData
              : [];
        setBacktestTrades(trades);
        setBacktestStatusText("");
        break;
      }
    } catch (e) {
      setBacktestError(e instanceof Error ? e.message : "Backtest failed.");
      setBacktestStatusText("");
    } finally {
      setBacktestLoading(false);
    }
  };

  if (!strategyId) return null;

  return (
    <div
      className={inline ? "flex h-full w-full flex-col" : "fixed inset-0 z-[100001] flex items-center justify-center p-6"}
      style={inline ? undefined : { background: "rgba(15, 23, 42, 0.45)" }}
      onClick={inline ? undefined : onClose}
    >
      <div
        className={
          inline
            ? "flex h-full w-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card"
            : "flex w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-card"
        }
        style={inline ? undefined : { maxHeight: "88vh", boxShadow: "0 20px 48px rgba(15, 23, 42, 0.28)" }}
        onClick={inline ? undefined : (e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-bold text-heading">{name || "Strategy Configuration"}</span>
          {inline ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline"
            >
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                <path d="M12 5l-5 5 5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Back to strategy list
            </button>
          ) : (
            <button type="button" onClick={onClose} className="text-muted hover:text-body">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-4.5 w-4.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {inline && (
          <div className="border-b border-border bg-card px-5 py-3">
            {!liveSession || liveSession.status !== "running" ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[13px] font-semibold text-body">Signal Live Trading</span>
                <div className="flex items-center overflow-hidden rounded-md border border-border text-[13px]">
                  <button
                    type="button"
                    onClick={() => setLiveMode("paper")}
                    className={`px-3 py-1.5 font-medium ${liveMode === "paper" ? "bg-primary text-white" : "bg-card text-body"}`}
                  >
                    Paper
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveMode("live")}
                    className={`px-3 py-1.5 font-medium ${liveMode === "live" ? "bg-red-600 text-white" : "bg-card text-body"}`}
                  >
                    Live (real orders)
                  </button>
                </div>
                {liveMode === "live" && (
                  <select
                    value={selectedBrokerId}
                    onChange={(e) => setSelectedBrokerId(e.target.value)}
                    className="rounded border border-border px-2 py-1.5 text-[13px] text-body"
                  >
                    <option value="">Select broker…</option>
                    {brokerConfigs.map((b) => (
                      <option key={b._id} value={b._id}>{b.name}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={activateSignalLive}
                  disabled={liveActivating || !cfg || (liveMode === "live" && !selectedBrokerId)}
                  className={`rounded-md px-4 py-1.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 ${liveMode === "live" ? "bg-red-600 hover:bg-red-600" : "bg-primary hover:bg-primary"}`}
                >
                  {liveActivating ? "Starting…" : liveMode === "live" ? "Start Live" : "Start Paper Trade"}
                </button>
                {liveError && <span className="text-[13px] text-red-600">{liveError}</span>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-[13px]">
                <span className={`rounded-full px-2.5 py-1 font-medium ${liveSession.mode === "live" ? "bg-red-500/10 text-red-600" : "bg-primary/10 text-primary"}`}>
                  {liveSession.mode === "live" ? "Live" : "Paper"} · Running
                </span>
                {liveSession.in_position && liveSession.current_position ? (
                  <span className="text-body">
                    In position since{" "}
                    {new Date(liveSession.current_position.entry_time).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}
                    {" · "}{liveSession.current_position.legs.length} leg{liveSession.current_position.legs.length === 1 ? "" : "s"}
                  </span>
                ) : (
                  <span className="text-muted">Waiting for entry signal…</span>
                )}
                <span className="text-muted">
                  {liveSession.trades.length} trade{liveSession.trades.length === 1 ? "" : "s"} today
                  {liveSession.trades.length > 0 && (
                    <> · P&L {liveSession.trades.reduce((sum, t) => sum + t.total_pnl, 0).toFixed(2)}</>
                  )}
                </span>
                {liveSession.last_error && <span className="text-red-600">{liveSession.last_error}</span>}
                <button
                  type="button"
                  onClick={stopSignalLive}
                  className="ml-auto rounded-md border border-border px-3 py-1.5 font-medium text-body hover:bg-surface-alt/60"
                >
                  Stop
                </button>
              </div>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto bg-surface-alt/60 px-4 py-5 xl:px-5 xl:py-6">
          {loading && <p className="text-sm text-muted">Loading configuration…</p>}
          {error && !loading && <p className="text-sm text-red-500">{error}</p>}

          {!loading && !error && p && (
            <div className="pointer-events-none space-y-5">
              {/* Instrument (left) + Entry (right, row-span-2) + Legwise (left below) */}
              <div className="grid grid-cols-10 gap-5">
                {/* Left column: Instrument + Legwise stacked */}
                <div className="col-span-10 flex flex-col justify-between gap-5 md:col-span-4">
                  {/* Instrument settings */}
                  <div className="flex flex-col gap-2">
                    <h6 className="text-base font-medium leading-7 text-heading">Instrument settings</h6>
                    <div className="flex h-full flex-col items-center justify-center gap-10 rounded-md border border-border bg-card py-6">
                      <div className="flex w-full max-w-sm flex-wrap items-center justify-between gap-5 px-6">
                        <FieldLabel>Index</FieldLabel>
                        <div className="min-w-32 flex-1">
                          <CompactSelect value={p.selectedIndex} options={indexOptions} onChange={noop} wide />
                        </div>
                      </div>
                      <div className="flex w-full max-w-sm flex-wrap items-center justify-between gap-5 px-6">
                        <div className="flex items-center gap-2">
                          <FieldLabel>Underlying from</FieldLabel>
                          <InfoIcon />
                        </div>
                        <SegmentedControl
                          options={[{ label: "Cash", value: "Cash" }, { label: "Futures", value: "Futures" }]}
                          value={p.underlyingFrom}
                          onChange={noop}
                          compact
                        />
                      </div>
                    </div>
                  </div>

                  {/* Legwise settings */}
                  <div className="flex flex-col gap-2">
                    <h6 className="text-base font-medium leading-7 text-heading">Legwise settings</h6>
                    <div className="flex h-full flex-col items-center justify-center gap-8 rounded-md border border-border bg-card p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-sm font-normal text-body">
                          Square Off
                          <InfoIcon />
                        </label>
                        <SegmentedControl
                          options={[{ label: "Partial", value: "Partial" }, { label: "Complete", value: "Complete" }]}
                          value={p.squareOff}
                          onChange={noop}
                          compact
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2 text-sm text-body">
                          <input type="checkbox" checked={p.trailSLBreakeven} readOnly
                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary" />
                          Trail SL to Break-even price
                          <InfoIcon />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right column: Entry settings spanning both rows */}
                <div className="col-span-10 md:col-span-6">
                  <div className="flex h-full flex-col gap-2">
                    <h6 className="text-base font-medium leading-7 text-heading">Entry settings</h6>
                    <div className="flex h-full flex-col items-center justify-center gap-8 rounded-md border border-border bg-card p-6">
                      <div className="flex w-full max-w-sm items-center justify-between">
                        <FieldLabel>Strategy Type</FieldLabel>
                        <SegmentedControl
                          options={[{ label: "Intraday", value: "Intraday" }, { label: "BTST", value: "BTST" }, { label: "Positional", value: "Positional" }]}
                          value={p.strategyType}
                          onChange={noop}
                          compact
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-10">
                        <div className="flex items-center gap-3">
                          <FieldLabel>Entry Time</FieldLabel>
                          <TextInput value={p.entryTime} type="time" className="min-w-[90px]" />
                        </div>
                        <div className="flex items-center gap-3">
                          <FieldLabel>Exit Time</FieldLabel>
                          <TextInput value={p.exitTime} type="time" className="min-w-[90px]" />
                        </div>
                      </div>

                      <div className="flex w-full flex-col items-center justify-center gap-8 md:flex-row">
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <FieldLabel>No re-entry after</FieldLabel>
                            <ToggleSwitch enabled={false} />
                          </div>
                          <div className="pointer-events-none opacity-40">
                            <TextInput value="" type="time" className="min-w-[110px]" />
                          </div>
                        </div>

                        <div className="hidden h-12 w-px bg-surface-alt md:block" />

                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <FieldLabel>Overall Momentum</FieldLabel>
                            <InfoIcon />
                            <ToggleSwitch enabled={p.overallMomentumEnabled} />
                          </div>
                          <div className={`flex items-center gap-2 transition ${p.overallMomentumEnabled ? "" : "opacity-40"}`}>
                            <div className="w-[170px]">
                              <CompactSelect
                                value={p.overallMomentumType}
                                options={overallMomentumTypeOptions}
                                onChange={noop}
                                wide
                                className="rounded-[4px] border-primary bg-primary text-white focus:border-primary focus:ring-0"
                                menuClassName="rounded-none border-primary bg-primary py-0 shadow-none"
                                optionClassName="border-b border-primary/20 bg-primary py-1.5 text-white hover:bg-primary"
                                selectedOptionClassName="border-b border-primary/20 bg-primary py-1.5 font-semibold text-white"
                                iconClassName="text-white"
                              />
                            </div>
                            <TextInput value={p.overallMomentumValue} type="number" className="min-w-[70px]" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Legs / Lazy Legs */}
              {(p.legs.length > 0 || p.lazyLegs.length > 0) && (
                <section>
                  {p.legs.length > 0 && (
                    <div className="flex flex-col gap-4">
                      <h6 className="text-base font-medium leading-7 text-body">Legs</h6>
                      {p.legs.map((leg, idx) => (
                        <LegCard key={leg.id} leg={leg} index={idx} onUpdate={noop} onRemove={noop} onCopy={noop} onAddLazyLeg={noop} lazyLegs={p.lazyLegs} />
                      ))}
                    </div>
                  )}

                  {p.lazyLegs.length > 0 && (
                    <div className="mt-4 flex flex-col gap-4">
                      <h6 className="text-base font-medium leading-7 text-body">Lazy Legs</h6>
                      {p.lazyLegs.map((form, idx) => (
                        <LazyLegCard key={idx} form={form} onRemove={noop} onCopy={noop} lazyLegs={p.lazyLegs} onAddLazyLeg={noop} />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Overall strategy settings */}
              <section>
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="text-[15px] font-medium text-heading">Overall strategy settings</h3>
                  <InfoIcon />
                </div>

                <div className="flex flex-wrap gap-4">
                  {/* Overall Stop Loss */}
                  <div className="rounded-md border border-border bg-card p-5 min-w-[240px]">
                    <div className="flex items-center justify-between gap-4">
                      <FieldLabel>Overall Stop Loss</FieldLabel>
                      <ToggleSwitch enabled={p.overallSLEnabled} />
                    </div>
                    <div className={`mt-4 flex flex-col gap-4 ${p.overallSLEnabled ? "" : "opacity-40"}`}>
                      <div className="flex items-center gap-2">
                        <LegSelect value={p.overallSLType} options={overallTgtSLTypeOptions} onChange={noop} enabled={p.overallSLEnabled} className="min-w-[140px]" />
                        <input type="number" value={p.overallSLValue} readOnly
                          className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                      </div>
                      <div className="border-t border-border pt-4">
                        <div className="flex items-center gap-2">
                          <FieldLabel>Re-entry on SL</FieldLabel>
                          <InfoIcon />
                          <ToggleSwitch enabled={p.overallSLReentryEnabled} />
                        </div>
                        <div className={`mt-2 flex items-center gap-2 ${p.overallSLReentryEnabled ? "" : "opacity-40"}`}>
                          <LegSelect value={p.overallSLReentryAction} options={overallActionOptions} onChange={noop} enabled={p.overallSLReentryEnabled} className="min-w-[110px]" />
                          <LegCountSelect value={p.overallSLReentryCount} onChange={noop} enabled={p.overallSLReentryEnabled} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Overall Target */}
                  <div className="rounded-md border border-border bg-card p-5 min-w-[240px]">
                    <div className="flex items-center justify-between gap-4">
                      <FieldLabel>Overall Target</FieldLabel>
                      <ToggleSwitch enabled={p.overallTgtEnabled} />
                    </div>
                    <div className={`mt-4 flex flex-col gap-4 ${p.overallTgtEnabled ? "" : "opacity-40"}`}>
                      <div className="flex items-center gap-2">
                        <LegSelect value={p.overallTgtType} options={overallTgtSLTypeOptions} onChange={noop} enabled={p.overallTgtEnabled} className="min-w-[140px]" />
                        <input type="number" value={p.overallTgtValue} readOnly
                          className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                      </div>
                      <div className="border-t border-border pt-4">
                        <div className="flex items-center gap-2">
                          <FieldLabel>Re-entry on Tgt</FieldLabel>
                          <InfoIcon />
                          <ToggleSwitch enabled={p.overallTgtReentryEnabled} />
                        </div>
                        <div className={`mt-2 flex items-center gap-2 ${p.overallTgtReentryEnabled ? "" : "opacity-40"}`}>
                          <LegSelect value={p.overallTgtReentryAction} options={overallActionOptions} onChange={noop} enabled={p.overallTgtReentryEnabled} className="min-w-[110px]" />
                          <LegCountSelect value={p.overallTgtReentryCount} onChange={noop} enabled={p.overallTgtReentryEnabled} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Trailing Options */}
                  <div className="rounded-md border border-border bg-card p-5 min-w-[300px]">
                    <div className="flex items-center justify-between gap-4">
                      <FieldLabel>Trailing Options</FieldLabel>
                      <ToggleSwitch enabled={p.trailingEnabled} />
                    </div>
                    <div className={`mt-4 flex flex-col gap-4 ${p.trailingEnabled ? "" : "opacity-40"}`}>
                      <NativeSelect value={p.trailingType} options={trailingTypeOptions} onChange={noop} className="min-w-[180px]" />
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2">
                          <FieldLabel>If profit reaches</FieldLabel>
                          <input type="number" value={p.trailingProfitReaches} readOnly
                            className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                        </div>
                        <div className="flex items-center gap-2">
                          <FieldLabel>Lock profit</FieldLabel>
                          <input type="number" value={p.trailingLockProfit} readOnly
                            className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                        </div>
                      </div>
                      {p.trailingType === "TrailingOption.LockAndTrail" && (
                        <div className="flex flex-wrap items-center gap-4">
                          <div className="flex items-center gap-2">
                            <FieldLabel>Increase profit by</FieldLabel>
                            <input type="number" value={p.trailingIncreaseBy} readOnly
                              className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                          </div>
                          <div className="flex items-center gap-2">
                            <FieldLabel>Trail profit by</FieldLabel>
                            <input type="number" value={p.trailingTrailBy} readOnly
                              className="w-20 rounded border border-border px-2 py-1.5 text-sm text-body focus:outline-none" />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {inline && backtestTrades.length > 0 && (
            <div className="mt-8 space-y-5 border-t border-border pt-6">
              <div className="flex flex-col gap-2 md:w-full md:flex-row md:overflow-auto">
                <ResultSummaryTable rows={summaryMetrics.left} />
                <ResultSummaryTable rows={summaryMetrics.middle} />
                <ResultSummaryTable rows={summaryMetrics.right} />
              </div>

              <div className="flex flex-col gap-5">
                <CumulativePnLChart days={chartSeries.days} values={chartSeries.cumulative} />
                <DrawdownChart days={chartSeries.days} values={chartSeries.drawdowns} />
              </div>

              {yearWiseRows.length > 0 && (
                <div>
                  <h4 className="mb-3 text-lg font-medium text-heading">Year-wise Returns</h4>
                  <div className="w-full overflow-x-auto text-sm">
                    <table className="w-full table-auto border-separate border-spacing-y-2 border-spacing-x-0">
                      <thead className="whitespace-nowrap bg-surface-alt text-xs font-semibold text-body">
                        <tr>
                          {["Year", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Total", "Max Drawdown", "Days for MDD", "R/MDD"].map((head) => (
                            <th key={head} className="border-r border-border bg-surface-alt px-3 py-2 text-left font-medium last:border-r-0">
                              {head}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="bg-card text-center text-xs font-medium text-body">
                        {yearWiseRows.map((row) => (
                          <tr key={row.year}>
                            <td className="bg-card px-3 py-2 text-left font-semibold">{row.year}</td>
                            {row.months.map((month, idx) => (
                              <td key={`${row.year}-${idx}`} className={`bg-card px-3 py-2 text-left ${month < 0 ? "text-red-500" : "text-emerald-600"}`}>
                                {formatMoneyCompact(month)}
                              </td>
                            ))}
                            <td className="bg-card px-3 py-2 text-left font-semibold text-emerald-600">{formatMoneyCompact(row.total)}</td>
                            <td className="bg-card px-3 py-2 text-left font-semibold text-red-500">{formatMoneyCompact(row.maxDrawdown)}</td>
                            <td className="bg-card px-3 py-2 text-left">{row.days}</td>
                            <td className="bg-card px-3 py-2 text-left">{row.ratio}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <h4 className="mb-3 text-lg font-medium text-heading">Full Report</h4>
                <div className="w-full overflow-auto">
                  <table className="w-full overflow-auto text-center text-xs">
                    <thead className="border-2 border-border bg-surface-alt">
                      <tr>
                        {["Index", "Entry Date", "Entry Time", "Exit Date", "Exit Time", "Type", "Strike", "B/S", "Qty", "Entry Type", "Entry Price", "Exit Type", "Exit Price", "Leg Type", "Reentry", "Reentry Reason", "P/L"].map((head) => (
                          <th key={head} className="border-2 border-border p-1.5 text-body">
                            {head}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="bg-surface-alt/60">
                      {fullReportRows.map((row) => (
                        <tr key={row.index} className="border-b border-card">
                          <td className="border-2 border-border p-2 text-body">{row.index}</td>
                          <td className="border-2 border-border p-2 text-body">{row.entryDate}</td>
                          <td className="border-2 border-border p-2 text-body">{row.entryTime}</td>
                          <td className="border-2 border-border p-2 text-body">{row.exitDate}</td>
                          <td className="border-2 border-border p-2 text-body">{row.exitTime}</td>
                          <td className="border-2 border-border p-2 text-body">{row.type}</td>
                          <td className="border-2 border-border p-2 text-body">{row.strike}</td>
                          <td className="border-2 border-border p-2 text-body">{row.side}</td>
                          <td className="border-2 border-border p-2 text-body">{row.qty}</td>
                          <td className="border-2 border-border p-2 text-body">{row.entryType}</td>
                          <td className="border-2 border-border p-2 text-body">{row.entryPrice}</td>
                          <td className="border-2 border-border p-2 text-body">{row.exitType}</td>
                          <td className="border-2 border-border p-2 text-body">{row.exitPrice}</td>
                          <td className="border-2 border-border p-2 text-body">{row.legType}</td>
                          <td className="border-2 border-border p-2 text-body">{row.reentry}</td>
                          <td className="border-2 border-border p-2 text-body">{row.reentryReason}</td>
                          <td className="border-2 border-border p-2 font-semibold">
                            <ResultValue value={String(row.pnl)} tone={row.pnlTone as "positive" | "negative" | "neutral"} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {inline && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-5 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-1.5 text-body">
                From
                <DateInput
                  value={startDate}
                  max={endDate || undefined}
                  onChange={setStartDate}
                  disabled={backtestLoading}
                  className="min-w-[170px] rounded border border-border px-2 py-1 text-sm text-body"
                />
              </label>
              <label className="flex items-center gap-1.5 text-body">
                To
                <DateInput
                  value={endDate}
                  min={startDate || undefined}
                  onChange={setEndDate}
                  disabled={backtestLoading}
                  className="min-w-[170px] rounded border border-border px-2 py-1 text-sm text-body"
                />
              </label>
              {signalTradeWindows && signalTradeWindows.length > 0 && (
                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  Signal-driven · {signalTradeWindows.length} trade{signalTradeWindows.length === 1 ? "" : "s"}
                </span>
              )}
              {backtestStatusText && <span className="text-muted">{backtestStatusText}</span>}
              {backtestError && <span className="text-red-600">{backtestError}</span>}
            </div>
            <button
              type="button"
              onClick={runBacktest}
              disabled={backtestLoading || !cfg}
              className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                <path d="M6 4l10 6-10 6V4z" />
              </svg>
              {backtestLoading ? "Running Backtest" : "Start Backtest"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
