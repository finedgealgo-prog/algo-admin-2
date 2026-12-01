import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import PageMeta from "../../components/common/PageMeta";
import { Modal } from "../../components/ui/modal";
import Collapse from "../../components/ui/Collapse";
import { AlgoTradeStatsBar2 } from "../../components/algotrade/AlgoTradeStatsBar2";
import StraddleAlertButton from "../../components/algotrade/StraddleAlertButton";
import StraddleAlertDeployedRows from "../../components/algotrade/StraddleAlertDeployedRows";
import StrategyConfigModal from "../../components/algotrade/StrategyConfigModal";
import StrategySetupModal from "../../components/algotrade/StrategySetupModal";
import StrategyEditModal from "../../components/algotrade/StrategyEditModal";
import StrategyAutoActivationModal, { type StrategyAutoActivationSettings } from "../../components/algotrade/StrategyAutoActivationModal";
import PortfolioActivation, { type PortfolioActivationSelection } from "../Common/PortfolioActivation";
import { useAuth } from "../../context/AuthContext";
import { authFetch, forceLogout } from "../../utils/authGuard";
import { computeLegLivePnl, computeLegPnlPercent, computeStrategyPnl, legQty, resolveLegLtp } from "../../utils/strategyLegPnl";
import { deltaContractValue, deltaRealizedPnlUsd, deltaUnrealizedPnlUsd, isDeltaUnderlying, toInr } from "../../utils/deltaPnl";

// algo-2_0, not the old algo.trade backend — user's explicit instruction:
// "socket ellame namma algo-2_0 intha folder kulla irukura socket la than
// connect agnum, all backend server ellame algo-2_0 kulla than irukanum rest
// api also" (everything, WS and REST, lives inside algo-2_0). buildWsUrl()
// below derives ws://.../algo/ws/... straight from this same constant
// (unmodified), which is exactly why api/routers/ws_live.py is mounted at
// `/algo/ws/...` on algo-2_0 (port 8010) instead of bare `/ws/...`.
const API_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010") + "/algo";
const ACTIVATION_MODE = "fast-forward";       // socket param
const POLL_INTERVAL_MS = 30_000;
const SELECTED_BROKER_STORAGE_KEY = "fast-forward-2:selected-broker";
// ─── Types ────────────────────────────────────────────────────────────────────

interface LtpItem {
  token?: string; ltp?: number; underlying?: string;
  option_type?: string; strike?: string;
  expiry?: string; expiry_date?: string;
}

interface EntryTrade {
  price?: number; trigger_price?: number;
  instrument_token?: string;
  traded_timestamp?: string; trigger_timestamp?: string;
  exit_reason?: string;
}

interface FeatureRow {
  current_sl_price?: number; trigger_price?: number; status?: string;
}

interface Leg {
  leg_id?: string; id?: string;
  token?: string; instrument_token?: string; symbol_token?: string;
  ticker?: string; underlying?: string;
  expiry_date?: string; expiry?: string;
  strike?: string; option?: string; option_type?: string;
  position?: string; quantity?: number; lot_size?: number;
  entry_trade?: EntryTrade;
  exit_trade?: EntryTrade | null;
  status?: number; pnl?: number;
  last_saw_price?: number; mark_price?: number; ltp?: number;
  feature_status_map?: { sl?: FeatureRow; target?: FeatureRow; trailSL?: FeatureRow; momentum_pending?: FeatureRow; reCost?: FeatureRow };
  active_trigger_descriptions?: string[];
  is_pending_feature_leg?: boolean; is_lazy?: boolean;
  lazy_leg_ref?: string; triggered_by?: string; parent_leg_id?: string; leg_type?: string;
  is_reentered_leg?: boolean; reentry_type?: string; reentry_reason?: string;
  leg_config_index?: number; lazy_config_index?: number;
  queued_at?: string; armed_at?: string;
  momentum_base_price?: number; momentum_target_price?: number;
}

interface StrategyFeatureRow {
  feature: string; trigger_value?: number; next_trigger_value?: number;
  cycle_number?: number; reentry_type?: string; reentry_done?: number;
  reentry_count?: number; status?: string; trigger_description?: string;
}

interface PortfolioMeta { group_id?: string; portfolio?: string; group_name?: string; trade_portfolio?: string; trade_group_portfolio?: string; strategy_group_id?: string; is_direct_strategy?: boolean }
interface BrokerDetails { alias?: string; display_name?: string; broker_name?: string; name?: string; title?: string; broker?: string; broker_icon?: string }
interface BrokerSettings {
  broker_id?: string; settings_active?: boolean; stop_loss?: number; target?: number;
  lock_and_trail?: { instrument_move?: number; stop_loss_move?: number };
  trail_sl?: { instrument_move?: number; stop_loss_move?: number };
  state?: { effective_sl?: number; lock_activated?: boolean; current_lock_floor?: number };
}
interface DeployedRecord {
  _id: string; trade_id?: string; name?: string; ticker?: string;
  status?: string; active_on_server?: boolean; broker?: string; activation_mode?: string;
  broker_label?: string; user_id?: string; open_legs_count?: number;
  legs?: Leg[]; pending_feature_legs?: Leg[];
  portfolio?: PortfolioMeta; broker_details?: BrokerDetails;
  strategy_group_id?: string; trade_group_portfolio?: string;
  position_refresh_trigger?: string;
  strategy_feature_status_rows?: StrategyFeatureRow[];
  overall_sl_reentry_done?: number; overall_tgt_reentry_done?: number;
  last_overall_event_reason?: string;
  entry_time?: string;
  entry_error?: { leg_id?: string; reason?: string; message?: string; at?: string } | null;
}
interface Group { group_id: string; group_name: string; portfolio_id: string; items: DeployedRecord[] }
interface BrokerEntry { key: string; label: string; icon: string; brokerId: string; userId: string; strategyCount: number; openLegCount: number; mtm: number }
interface MtmHistoricalEntry { timestamp: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }
interface AnalysisIndexOption { key: string; label: string; sublabel: string; tradePortfolioId: string; tradeGroupPortfolioId: string; strategyGroupId: string }
interface GroupMtmStats {
  currentMtm: number; minMtm: number; minMtmTs: string;
  maxMtm: number; maxMtmTs: string; maxDrawdown: number;
}
interface GroupChartState {
  title: string; ticker: string; strategyCount: number;
  timestamps: string[]; mtmValues: number[]; drawdownValues: number[]; spotValues: Array<number | null>;
  stats: GroupMtmStats;
}

// ─── Activation section types ─────────────────────────────────────────────────
interface StrategyItem {
  _id: string; name?: string; underlying?: string; execution_days?: number[]; strategy_type?: string;
  setup_complete?: boolean; deployed_count?: number;
  execution_config_base?: { Multiplier?: number; MonitoringMode?: string };
}
interface PortfolioItem { _id: string; name?: string; strategy_ids?: string[] }
type ActivationTab = "strategies" | "portfolios" | "ra-algos" | "cryptobazaar";

// ─── LTP snapshot helpers ─────────────────────────────────────────────────────

function getLtpSnapshotKey(item: LtpItem): string {
  const tok = String(item.token ?? "").trim();
  if (tok) return "token:" + tok;
  const und = String(item.underlying ?? "").trim().toUpperCase();
  if (und && String(item.option_type ?? "").trim().toUpperCase() === "SPOT") return "spot:" + und;
  const str = String(item.strike ?? "").trim();
  const exp = String(item.expiry ?? item.expiry_date ?? "").trim().slice(0, 10);
  const opt = String(item.option_type ?? "").trim().toUpperCase();
  if (str && exp && opt) return "contract:" + str + "_" + exp + "_" + opt;
  return "";
}

function mergeLtpItems(items: LtpItem[], map: Record<string, LtpItem>) {
  for (const item of items) {
    const key = getLtpSnapshotKey(item);
    if (key) map[key] = { ...(map[key] ?? {}), ...item };
  }
}

function sameNumberMap(a: Record<string, number>, b: Record<string, number>) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  }
  return true;
}

function sameBrokerEntries(a: BrokerEntry[], b: BrokerEntry[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.key !== y.key ||
      x.label !== y.label ||
      x.icon !== y.icon ||
      x.brokerId !== y.brokerId ||
      x.userId !== y.userId ||
      x.strategyCount !== y.strategyCount ||
      x.openLegCount !== y.openLegCount ||
      x.mtm !== y.mtm
    ) return false;
  }
  return true;
}

// ─── Generic helpers ──────────────────────────────────────────────────────────

function isObjectId(v: unknown) { return /^[a-f0-9]{24}$/i.test(String(v ?? "")); }
function humanize(v: unknown) {
  const n = String(v ?? "").replace(/^Broker\./i, "").replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
  if (!n) return "";
  return n.split(" ").map(p => p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "").join(" ");
}
function getBrokerName(rec: DeployedRecord) {
  const d = rec.broker_details ?? {};
  for (const c of [humanize(d.alias), humanize(d.display_name), humanize(d.broker_name), humanize(d.name), humanize(d.title), !isObjectId(rec.broker_label) ? rec.broker_label ?? "" : "", !isObjectId(rec.broker) ? humanize(rec.broker) : ""])
    if (String(c).trim()) return String(c).trim();
  return "Unknown";
}
function getBrokerIcon(rec: DeployedRecord) {
  const ic = rec.broker_details?.broker_icon?.trim() ?? "";
  if (!ic) return "";
  if (/^https?:\/\//i.test(ic)) return ic;
  return `${API_BASE.replace(/\/+$/, "")}/broker-icon/${encodeURIComponent(ic)}`;
}
function normalizeStatus(rec: DeployedRecord): { text: string; cls: string } {
  const s = rec.status ?? "";
  if (rec.active_on_server === false || s.includes("SquaredOff")) return { text: "SQD OFF", cls: "squared-off" };
  if (s.includes("Paused")) return { text: "PAUSED", cls: "paused" };
  if (s.includes("Stopped")) return { text: "STOPPED", cls: "stopped" };
  if (s.includes("Running") || s.includes("Live") || rec.active_on_server) return { text: "RUNNING", cls: "running" };
  return { text: "STOPPED", cls: "stopped" };
}
function groupRecords(records: DeployedRecord[]): Group[] {
  const map: Record<string, Group> = {};
  for (const rec of records) {
    const pm = rec.portfolio ?? {};
    const gid = pm.group_id ?? pm.portfolio ?? rec._id ?? "";
    if (!map[gid]) map[gid] = { group_id: gid, group_name: pm.group_name ?? rec.name ?? "Portfolio", portfolio_id: pm.portfolio ?? "", items: [] };
    map[gid].items.push(rec);
  }
  return Object.values(map);
}
function normalizeUnderlyingLabel(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}
function getRecordUnderlying(rec: DeployedRecord) {
  return normalizeUnderlyingLabel(rec.ticker ?? rec.legs?.find(l => l.underlying)?.underlying ?? "");
}
// No market/exchange field exists on DeployedRecord/PortfolioMeta to distinguish a crypto
// (Delta Exchange) position from an NSE/BSE one — ticker-based heuristic. Delegates to
// deltaPnl.ts's isDeltaUnderlying (the single source of truth also used by the PnL math
// below) instead of keeping a second, separately-maintained "BTC"/"ETH"/"...USD" check
// here — this file used to have its own copy that never learned to strip the "DELTA_"
// prefix Algo-Test-imported strategies carry (see deltaBareUnderlying's docstring), so a
// strategy with ticker "DELTA_BTCUSD" silently fell through as "not crypto" here even
// after deltaPnl.ts itself got fixed, still opening the wrong Analysis page/PnL formula.
function isCryptoUnderlying(underlying: string) {
  return isDeltaUnderlying(normalizeUnderlyingLabel(underlying));
}
function isCryptoRecordSet(records: DeployedRecord[]) {
  return records.some(rec => isCryptoUnderlying(getRecordUnderlying(rec)));
}
// ── MTM historical graph window config (DB-backed, see backend features/
// mtm_window_config.py) — NSE has a fixed 09:16-15:40 trading session;
// crypto (24/7) has no such concept and instead uses a fixed daily
// rollover boundary (previous day 17:31 through today 17:29, by default).
// Fetched once per page session and cached here rather than hardcoded, so
// a pure time-window change (either side) never needs a frontend rebuild —
// only the Mongo doc changes, picked up on algo.trade's next restart.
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
function getRecordTradePortfolioId(rec: DeployedRecord) {
  return String(rec.portfolio?.trade_portfolio ?? "").trim();
}
function getRecordTradeGroupPortfolioId(rec: DeployedRecord) {
  return String(rec.portfolio?.trade_group_portfolio ?? (rec as DeployedRecord & { trade_group_portfolio?: string }).trade_group_portfolio ?? "").trim();
}
function getRecordStrategyGroupId(rec: DeployedRecord) {
  return String(rec.portfolio?.strategy_group_id ?? rec.strategy_group_id ?? "").trim();
}
function getUnderlyingMeta(underlying: string) {
  const normalized = normalizeUnderlyingLabel(underlying);
  const map: Record<string, { label: string; sublabel: string; badge: string; badgeClass: string }> = {
    NIFTY: { label: "NIFTY", sublabel: "NIFTY 50", badge: "50", badgeClass: "bg-primary text-white" },
    BANKNIFTY: { label: "BANKNIFTY", sublabel: "NIFTY BANK", badge: "B", badgeClass: "bg-primary-dark text-white" },
    FINNIFTY: { label: "FINNIFTY", sublabel: "NIFTY FIN SERVICE", badge: "F", badgeClass: "bg-primary text-white" },
    MIDCPNIFTY: { label: "MIDCPNIFTY", sublabel: "NIFTY MIDCAP SELECT", badge: "M", badgeClass: "bg-primary text-white" },
    SENSEX: { label: "SENSEX", sublabel: "SENSEX", badge: "S", badgeClass: "bg-amber-500 text-white" },
    BANKEX: { label: "BANKEX", sublabel: "BANKEX", badge: "B", badgeClass: "bg-amber-500 text-white" },
    // Stored ticker for a crypto position is "BTCUSD"/"ETHUSD" (see isCryptoUnderlying above),
    // not the bare "BTC"/"ETH" — matched here so the Analysis dropdown reads cleanly instead
    // of falling through to the generic "BTCUSD" fallback label below.
    BTCUSD: { label: "BTC", sublabel: "Bitcoin (Delta Exchange)", badge: "₿", badgeClass: "bg-amber-500 text-white" },
    ETHUSD: { label: "ETH", sublabel: "Ethereum (Delta Exchange)", badge: "Ξ", badgeClass: "bg-primary text-white" },
  };
  const fallbackBadge = normalized ? normalized.slice(0, 1) : "?";
  return map[normalized] ?? { label: normalized || "UNKNOWN", sublabel: normalized || "Unknown", badge: fallbackBadge, badgeClass: "bg-surface-alt text-body" };
}
function buildAnalysisIndexOptions(records: DeployedRecord[]): AnalysisIndexOption[] {
  const seen = new Set<string>();
  const result: AnalysisIndexOption[] = [];
  for (const rec of records) {
    const underlying = getRecordUnderlying(rec);
    const tradePortfolioId = getRecordTradePortfolioId(rec);
    const tradeGroupPortfolioId = getRecordTradeGroupPortfolioId(rec);
    const strategyGroupId = getRecordStrategyGroupId(rec);
    if (!underlying || !tradePortfolioId || seen.has(underlying)) continue;
    const meta = getUnderlyingMeta(underlying);
    result.push({ key: underlying, label: meta.label, sublabel: meta.sublabel, tradePortfolioId, tradeGroupPortfolioId, strategyGroupId });
    seen.add(underlying);
  }
  return result;
}
function getCommonTradeGroupPortfolioId(records: DeployedRecord[]) {
  const ids = [...new Set(records.map(getRecordTradeGroupPortfolioId).filter(Boolean))];
  return ids.length ? ids[0] : "";
}
// Per-strategy portfolio id (rec.portfolio.trade_portfolio) — NOT the same as
// getCommonTradeGroupPortfolioId's trade_group_portfolio, which is shared by
// every strategy in the group. A single strategy row's Analyse/Replay click
// must resolve to this so it scopes to that one strategy instead of quietly
// landing on the whole group's aggregate (see MtmIcons' analysisTarget
// "tradePortfolio" branches — this is what they're actually supposed to use).
function getCommonTradePortfolioId(records: DeployedRecord[]) {
  const ids = [...new Set(records.map(getRecordTradePortfolioId).filter(Boolean))];
  return ids.length ? ids[0] : "";
}
function getCommonStrategyGroupId(records: DeployedRecord[]) {
  const ids = [...new Set(records.map(getRecordStrategyGroupId).filter(Boolean))];
  return ids.length ? ids[0] : "";
}
function fmtMoney(n: number) {
  return "₹ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
// USD($) counterpart to fmtMoney — only ever used for a crypto leg's P&L when the
// per-strategy INR/USD toggle (StrategyDetails) is switched to USD; NSE P&L always
// uses fmtMoney (no $ equivalent).
function fmtMoneyUsd(n: number) {
  return "$ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDetail(v: number | undefined | null, fallback = "-") {
  if (v == null || !isFinite(Number(v))) return fallback;
  return "₹ " + Math.abs(Number(v)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
// CRYPTO: matches Delta's own position table exactly (see the real Delta Exchange
// screenshot this was verified against) — Entry Price/Mark Price/SL/Target show as
// plain raw points, no currency symbol at all (their own UI never prefixes these
// with $ or ₹). Only Notional/Margin/UPNL get a currency symbol — P&L itself already
// comes out of computeLegLivePnl/computeStrategyPnl (utils/strategyLegPnl.ts) as real
// ₹, so plain fmtMoney handles that; no separate crypto formatter needed here.
function fmtDetailPoints(v: number | undefined | null, fallback = "-") {
  if (v == null || !isFinite(Number(v))) return fallback;
  return Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtRs(n: number | undefined) {
  const v = Math.round((parseFloat(String(n ?? 0)) || 0) * 100) / 100;
  return "₹ " + v.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
function mergeRecord(incoming: DeployedRecord, existing: DeployedRecord | undefined): DeployedRecord {
  if (!existing) return incoming;
  const m = { ...existing, ...incoming };
  if (incoming.broker_details == null) m.broker_details = existing.broker_details;
  return m;
}
// listen_timestamp/current_datetime represent "what time is it right now" for
// the fast-forward polling loop — like creation_ts, a plain instant with no
// market-hour semantics, so (unlike entry_time/exit_time) a real UTC instant
// via toISOString() is correct here, matching what the backend's
// algo_backtest_simulator "live" branch now returns as listen_timestamp.
function formatUtcTs(date: Date) {
  return date.toISOString().replace("T", " ").slice(0, 19);
}
function nowIsoTs() { return formatUtcTs(new Date()); }
function toMinKey(ts: string): string {
  const s = String(ts ?? "").replace(" ", "T").slice(0, 19);
  const t = s.indexOf("T");
  if (t < 0) return s;
  const [h, m] = s.slice(t + 1).split(":");
  return `${s.slice(0, t)}T${h}:${m}:00`;
}
// /algo/mtm/historical-data now returns true-UTC timestamps for every
// token — NSE (option_chain_historical_data) and crypto (stock_data.
// option_chain) alike, per the platform-wide UTC-standardization plan —
// but not every writer stamps a trailing 'Z' marker on the stored string.
// The backend guarantees UTC regardless, so treat any unmarked string as
// UTC explicitly here rather than doing zero conversion (the old behavior,
// which showed the raw stored digits verbatim — correct by accident only
// when the viewer happened to be in UTC). NSE candles are display-relevant
// only in IST market hours (09:15-15:30), so always render them in
// Asia/Kolkata regardless of the viewer's browser timezone; crypto trades
// 24/7 with no market-hours anchor, so it's shown in the viewer's own
// browser timezone (IST for a viewer in India).
function fmtChartTime(ts: string, isCrypto: boolean): string {
  const raw = ts.replace("T", " ");
  const hasMarker = /[Zz]$|[+-]\d{2}:\d{2}$/.test(raw.trim());
  const dt = new Date((hasMarker ? raw : `${raw}Z`).replace(" ", "T"));
  if (isNaN(dt.getTime())) return raw.slice(11, 16);
  return dt.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: isCrypto ? undefined : "Asia/Kolkata",
  });
}
function getSharedAxisBounds(values: number[]) {
  const safeValues = values.filter(v => Number.isFinite(v));
  const min = Math.min(...safeValues, 0);
  const max = Math.max(...safeValues, 0);
  // Symmetric around zero — Math.max(...values, 0)/Math.min(...values, 0) only
  // guaranteed 0 stayed somewhere *inside* the range, not centered: an
  // all-negative MTM/drawdown series (min well below 0, max clamped to
  // exactly 0) pinned the 0 line to the very top of the chart instead of
  // the middle. Using the larger of the two magnitudes on both sides keeps
  // 0 vertically centered no matter whether the series is all-negative,
  // all-positive, or straddles zero.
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
  const tickerUpper = String(ticker ?? "").trim().toUpperCase();
  const entries = Object.entries(scanner);
  const nonVixEntries = entries.filter(([token]) => token.toUpperCase() !== "NSE_00");
  if (nonVixEntries.length === 1) {
    return nonVixEntries[0][1] ?? { timestamp: [], open: [], high: [], low: [], close: [], volume: [] };
  }
  const preferredToken = entries.find(([token]) => /^NSE_0\d+$/i.test(token) && token.toUpperCase() !== "NSE_00")?.[0]
    ?? entries.find(([token]) => token.toUpperCase() === `SPOT_${tickerUpper}`)?.[0]
    ?? entries.find(([token]) => token.toUpperCase() === "NSE_0")?.[0]
    ?? entries.find(([token]) => token.toUpperCase().includes(tickerUpper) && token.toUpperCase() !== "NSE_00")?.[0]
    ?? "";
  return preferredToken ? (scanner[preferredToken] ?? { timestamp: [], open: [], high: [], low: [], close: [], volume: [] }) : { timestamp: [], open: [], high: [], low: [], close: [], volume: [] };
}
// Self-contained SVG replacement for the old ApexCharts-driven Group MTM
// Graph — same data/logic (buildForwardGroupChartState's output is passed in
// unchanged), but this component owns 100% of the rendering, including the
// hover tooltip. ApexCharts' native `tooltip.custom` hook turned out to be
// unreliable in this app's react-apexcharts@1.7/apexcharts@4 combo (the
// custom render function fires — confirmed via logging — but its returned
// markup never reaches the DOM, ApexCharts keeps painting its own default
// tooltip template instead), and the hand-rolled overlay before that had a
// laggy chase (see CumulativePnLChart in Backtest/Strategy.tsx, which uses
// this same plain-SVG + instant-position-tooltip approach and tracks the
// cursor correctly) — so tracking is done directly here: mousemove -> index
// -> instantly-positioned tooltip div, no library mouse-tracking layer.
function MtmGroupChart({
  timestamps, mtmValues, drawdownValues, spotValues,
  showSpot, ticker, isCrypto, showUsd, currentMtm,
}: {
  timestamps: string[];
  mtmValues: number[];
  drawdownValues: number[];
  spotValues: Array<number | null>;
  showSpot: boolean;
  ticker: string;
  isCrypto: boolean;
  showUsd: boolean;
  currentMtm: number;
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
  const spotAxis = useMemo(
    () => getSeriesAxisBounds(spotValues.filter((v): v is number => typeof v === "number" && Number.isFinite(v))),
    [spotValues],
  );

  const xForIndex = (i: number) => padding.left + (n > 1 ? (i / (n - 1)) * innerWidth : innerWidth / 2);
  const yForShared = (v: number) => padding.top + ((sharedAxis.max - v) / Math.max(sharedAxis.max - sharedAxis.min, 1)) * innerHeight;
  const yForSpot = (v: number) => padding.top + ((spotAxis.max - v) / Math.max(spotAxis.max - spotAxis.min, 1)) * innerHeight;

  const mtmPoints = mtmValues.map((v, i) => `${xForIndex(i)},${yForShared(v)}`).join(" ");
  const zeroY = yForShared(0);
  const drawdownAreaPoints = n
    ? `${xForIndex(0)},${zeroY} ${drawdownValues.map((v, i) => `${xForIndex(i)},${yForShared(v)}`).join(" ")} ${xForIndex(n - 1)},${zeroY}`
    : "";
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
    <div
      ref={wrapRef}
      className="relative w-full"
      style={{ aspectRatio: `${width} / ${height}` }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverIndex(null)}
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full">
        {sharedTicks.map(tick => {
          const y = yForShared(tick);
          return (
            <g key={`y-${tick}`}>
              <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#e5e7eb" strokeWidth="1" />
              <text x={padding.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7280">
                {Math.round(tick).toLocaleString("en-IN")}
              </text>
            </g>
          );
        })}
        {showSpot && spotTicks.map(tick => (
          <text key={`ys-${tick}`} x={width - padding.right + 6} y={yForSpot(tick) + 4} textAnchor="start" fontSize="10" fill="#6b7280">
            {Math.round(tick).toLocaleString("en-IN")}
          </text>
        ))}
        {labels.map((label, i) => {
          if (i !== 0 && i !== n - 1 && i % labelStep !== 0) return null;
          return (
            <text key={`x-${i}`} x={xForIndex(i)} y={height - 10} textAnchor="middle" fontSize="10" fill="#9ca3af">
              {label}
            </text>
          );
        })}
        <polygon points={drawdownAreaPoints} fill="rgba(238,150,156,0.68)" stroke="none" />
        {showSpot && (
          <polyline points={spotPolylinePoints} fill="none" stroke="#b57600" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
        )}
        <polyline points={mtmPoints} fill="none" stroke="#0b78ff" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        {activeIndex != null && (
          <line x1={activeX} y1={padding.top} x2={activeX} y2={height - padding.bottom} stroke="#9aa8bd" strokeWidth="1" strokeDasharray="4 4" />
        )}
      </svg>
      <div
        className={`pointer-events-none absolute z-20 rounded-xl border border-primary/25 bg-card px-4 py-3 shadow-[0_10px_30px_rgba(15,23,42,0.12)] transition-[opacity,transform] duration-150 ease-out ${
          activeIndex != null ? "scale-100 opacity-100" : "scale-95 opacity-0"
        }`}
        style={{
          left: `${(tooltipLeft / width) * 100}%`,
          top: `${(tooltipTop / height) * 100}%`,
          minWidth: tooltipWidth,
        }}
      >
        {activeIndex != null && (
          <>
            <p className="mb-2 text-xs font-medium text-heading">{labels[activeIndex] ?? ""}</p>
            <div className="flex items-center gap-2 text-sm text-heading">
              <span className="inline-block h-3 w-3 rounded-full bg-red-500/20" />
              <span>Drawdown:</span>
              <span className="font-medium">{fmt(drawdownValues[activeIndex] ?? 0)}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-sm text-heading">
              <span className="inline-block h-3 w-3 rounded-full bg-primary" />
              <span>MTM:</span>
              <span className="font-medium">{fmt(mtmValues[activeIndex] ?? 0)}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-sm text-heading">
              <span className="inline-block h-3 w-3 rounded-full bg-emerald-600" />
              <span>Today's MTM:</span>
              <span className={`font-semibold ${currentMtm >= 0 ? "text-emerald-600" : "text-red-600"}`}>{fmt(currentMtm)}</span>
            </div>
            {showSpot && (
              <div className="mt-2 flex items-center gap-2 text-sm text-heading">
                <span className="inline-block h-3 w-3 rounded-full bg-amber-600" />
                <span>{ticker}:</span>
                <span className="font-medium">
                  {typeof activeSpotVal === "number" && Number.isFinite(activeSpotVal)
                    ? activeSpotVal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    : "-"}
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function buildForwardGroupChartState(
  records: DeployedRecord[],
  history: Record<string, MtmHistoricalEntry>,
  spotHistory: Record<string, MtmHistoricalEntry>,
  currentMtmOverride?: number,
  showUsd: boolean = false,
): GroupChartState {
  const ticker = records[0]?.ticker ?? records[0]?.legs?.find(l => l.underlying)?.underlying ?? "NIFTY";
  const title = records.length === 1
    ? (records[0]?.name?.trim() || records[0]?.ticker?.trim() || "Fast Forward MTM")
    : (records[0]?.portfolio?.group_name?.trim() || "Fast Forward Group MTM");

  // isCrypto/contractValue ride on each leg so the per-minute loop below can
  // branch to Delta's own PnL formula (deltaPnl.ts) instead of the plain NSE
  // (price - entry) * qty math — a crypto leg's entry_trade.price and this
  // collector's stored historical `close` are both Delta's raw (unscaled)
  // per-1-BTC/ETH points (see crypto_live_option_chain_collector.py's
  // mark_raw comment), so contractValue conversion has to happen in the PnL
  // formula itself, exactly like computeStrategyPnl already does for live MTM.
  type NormalizedLeg = {
    token: string; entryTs: string; entryAtMinuteOpen: boolean; exitTs: string | null;
    ep: number; xp: number; qty: number; isSell: boolean;
    isCrypto: boolean; contractValue: number;
  };

  const normalizedLegs: NormalizedLeg[] = records
    .flatMap(rec => rec.legs ?? [])
    .filter(leg => leg.token && leg.entry_trade?.price != null)
    .map(leg => {
      const entryRaw = String(leg.entry_trade?.traded_timestamp ?? leg.entry_trade?.trigger_timestamp ?? "").replace(" ", "T").slice(0, 19);
      const exitRaw = String(leg.exit_trade?.traded_timestamp ?? leg.exit_trade?.trigger_timestamp ?? "").replace(" ", "T").slice(0, 19);
      const legTicker = leg.ticker ?? leg.underlying;
      const isCrypto = isDeltaUnderlying(legTicker);
      return {
        token: String(leg.token),
        entryTs: toMinKey(entryRaw),
        entryAtMinuteOpen: entryRaw.endsWith(":00"),
        exitTs: exitRaw ? toMinKey(exitRaw) : null,
        ep: Number(leg.entry_trade?.price ?? leg.entry_trade?.trigger_price ?? 0),
        xp: Number(leg.exit_trade?.price ?? leg.exit_trade?.trigger_price ?? 0),
        qty: legQty(leg, isCrypto),
        isSell: String(leg.position ?? "").toLowerCase().includes("sell"),
        isCrypto,
        contractValue: deltaContractValue(legTicker),
      };
    })
    .filter(leg => leg.token && leg.entryTs && leg.qty > 0);

  if (!normalizedLegs.length) {
    return {
      title, ticker, strategyCount: records.length,
      timestamps: [], mtmValues: [], drawdownValues: [], spotValues: [],
      stats: { currentMtm: 0, minMtm: 0, minMtmTs: "", maxMtm: 0, maxMtmTs: "", maxDrawdown: 0 },
    };
  }

  const mergedSpotHistory = { ...history, ...spotHistory };
  const spotSeriesFromSpotHistory = resolveSpotSeries(spotHistory, ticker);
  const spotSeries = spotSeriesFromSpotHistory.timestamp.length ? spotSeriesFromSpotHistory : resolveSpotSeries(mergedSpotHistory, ticker);
  const historyTimeline = Array.from(new Set(
    Object.values(history).flatMap(series => series.timestamp.map(toMinKey))
  )).sort();
  const timeline = historyTimeline.length
    ? historyTimeline
    : Array.from(new Set(spotSeries.timestamp.map(toMinKey))).sort();

  const closeOf: Record<string, Record<string, number>> = {};
  for (const [token, series] of Object.entries(history)) {
    const rawCloseOf: Record<string, number> = {};
    series.timestamp.forEach((ts, i) => {
      rawCloseOf[toMinKey(ts)] = Number(series.close[i]);
    });
    closeOf[token] = {};
    let lastKnownClose: number | undefined;
    timeline.forEach((tKey) => {
      const nextClose = rawCloseOf[tKey];
      if (Number.isFinite(nextClose)) lastKnownClose = nextClose;
      if (lastKnownClose !== undefined) closeOf[token][tKey] = lastKnownClose;
    });
  }

  const rawSpotCloseAt: Record<string, number> = {};
  spotSeries.timestamp.forEach((ts, i) => {
    rawSpotCloseAt[toMinKey(ts)] = Number(spotSeries.close[i]);
  });
  const spotCloseAt: Record<string, number | null> = {};
  let lastSpotClose: number | null = null;
  timeline.forEach((tKey) => {
    const nextSpotClose = rawSpotCloseAt[tKey];
    if (Number.isFinite(nextSpotClose)) lastSpotClose = nextSpotClose;
    spotCloseAt[tKey] = lastSpotClose;
  });

  const firstEntry = normalizedLegs.reduce((min, leg) => leg.entryTs < min ? leg.entryTs : min, "9999-99-99T99:99");
  const latestHistoryTs = timeline.at(-1) ?? "0000";
  const hasOpenLeg = normalizedLegs.some(leg => !leg.exitTs);
  const lastExit = hasOpenLeg
    ? latestHistoryTs
    : normalizedLegs.reduce((max, leg) => {
        const value = leg.exitTs ?? leg.entryTs;
        return value > max ? value : max;
      }, "0000");

  const timestamps: string[] = [];
  const mtmValues: number[] = [];
  for (const tKey of timeline) {
    if (tKey < firstEntry || tKey > lastExit) continue;
    let total = 0;
    console.groupCollapsed(`[MTM debug] ${tKey}`);
    for (const leg of normalizedLegs) {
      const side = leg.isSell ? "sell" : "buy";
      if (leg.exitTs && tKey >= leg.exitTs) {
        const realizedUsd = deltaRealizedPnlUsd({ side, entryPrice: leg.ep, exitPrice: leg.xp, lots: leg.qty, contractValue: leg.contractValue });
        const legPnl = leg.isCrypto
          ? (showUsd ? realizedUsd : toInr(realizedUsd))
          : (leg.isSell ? (leg.ep - leg.xp) * leg.qty : (leg.xp - leg.ep) * leg.qty);
        total += legPnl;
        console.log(`  ${leg.token} (exited) close=${leg.xp} pnl=${legPnl.toFixed(2)}`);
        continue;
      }
      if (tKey < leg.entryTs) continue;
      if (tKey === leg.entryTs && !leg.entryAtMinuteOpen) continue;
      const px = closeOf[leg.token]?.[tKey];
      if (px === undefined) continue;
      let legPnl = 0;
      if (leg.isCrypto) {
        const usd = deltaUnrealizedPnlUsd({ side, entryPrice: leg.ep, lots: leg.qty, contractValue: leg.contractValue, markPrice: px });
        if (usd != null) legPnl = showUsd ? usd : toInr(usd);
      } else {
        legPnl = leg.isSell ? (leg.ep - px) * leg.qty : (px - leg.ep) * leg.qty;
      }
      total += legPnl;
      console.log(`  ${leg.token} close=${px} pnl=${legPnl.toFixed(2)}`);
    }
    console.log(`  → minute total pnl = ${total.toFixed(2)}`);
    console.groupEnd();
    timestamps.push(tKey);
    mtmValues.push(Math.round(total * 100) / 100);
  }

  // currentMtmOverride always arrives in ₹ (computeStrategyPnl's own default) —
  // only applied in INR mode, so a $ view isn't overwritten with a ₹ number.
  if (!showUsd && Number.isFinite(currentMtmOverride) && mtmValues.length) {
    mtmValues[mtmValues.length - 1] = Math.round(Number(currentMtmOverride) * 100) / 100;
  }

  console.log(
    `[MTM debug] FINAL strategy pnl @ ${timestamps[timestamps.length - 1] ?? "n/a"}:`,
    mtmValues[mtmValues.length - 1] ?? 0,
  );

  let peak = -Infinity;
  const drawdownValues = mtmValues.map(value => {
    peak = Math.max(peak, value);
    return Math.round((value - peak) * 100) / 100;
  });
  const spotValues = timestamps.map(t => spotCloseAt[t] ?? null);

  let minMtm = Infinity, minMtmTs = "", maxMtm = -Infinity, maxMtmTs = "", maxDrawdown = 0;
  for (let i = 0; i < mtmValues.length; i++) {
    if (mtmValues[i] < minMtm) { minMtm = mtmValues[i]; minMtmTs = timestamps[i]; }
    if (mtmValues[i] > maxMtm) { maxMtm = mtmValues[i]; maxMtmTs = timestamps[i]; }
    if (drawdownValues[i] < maxDrawdown) maxDrawdown = drawdownValues[i];
  }

  return {
    title, ticker, strategyCount: records.length, timestamps, mtmValues, drawdownValues, spotValues,
    stats: {
      currentMtm: mtmValues[mtmValues.length - 1] ?? 0,
      minMtm: isFinite(minMtm) ? minMtm : 0, minMtmTs,
      maxMtm: isFinite(maxMtm) ? maxMtm : 0, maxMtmTs,
      maxDrawdown,
    },
  };
}

// ─── Brokerage & Taxes ───────────────────────────────────────────────────────

const NSE_STT = 0.001, NSE_EXCHANGE = 0.00053, NSE_STAMP = 0.00003, NSE_SEBI = 0.0000010, NSE_GST = 0.18;

interface TaxBucket { stt: number; exchange: number; stamp: number; sebi: number; gst: number; total: number }
interface BtChargeLeg { lots: number; lot_size: number; position: string; entry_price: number; exit_price: number }
interface BtChargeTrade { legs: BtChargeLeg[] }

function buildChargeLeg(leg: Leg): BtChargeLeg {
  const qty = Number(leg.quantity) || 0;
  const lotSize = Number(leg.lot_size) || 1;
  return { lots: qty / lotSize || 1, lot_size: lotSize, position: String(leg.position ?? "sell"), entry_price: Number(leg.entry_trade?.price ?? leg.entry_trade?.trigger_price ?? 0) || 0, exit_price: Number(leg.exit_trade?.price ?? leg.exit_trade?.trigger_price ?? 0) || 0 };
}
function buildAllChargeTrades(records: DeployedRecord[]): BtChargeTrade[] {
  return records.map(rec => ({ legs: (rec.legs ?? []).filter(l => l.entry_trade).map(buildChargeLeg) })).filter(t => t.legs.length > 0);
}
function calcBtBrokerage(trades: BtChargeTrade[], rate: number, rateType: string): number {
  if (rate <= 0) return 0;
  return trades.reduce((s, t) => { const lots = t.legs.reduce((ls, l) => ls + l.lots, 0) || 1; return s + (rateType === "per_lot" ? rate * lots : rate * (t.legs.length || 1)); }, 0);
}
function calcBtTaxes(trades: BtChargeTrade[]): TaxBucket {
  let stt = 0, exchange = 0, stamp = 0, sebi = 0;
  for (const t of trades) {
    for (const leg of t.legs) {
      const isSell = !leg.position.toLowerCase().includes("buy");
      const qty = leg.lots * leg.lot_size;
      const entryT = leg.entry_price * qty; const exitT = leg.exit_price * qty;
      if (isSell) { stt += entryT * NSE_STT; stamp += exitT * NSE_STAMP; } else { stamp += entryT * NSE_STAMP; stt += exitT * NSE_STT; }
      exchange += (entryT + exitT) * NSE_EXCHANGE; sebi += (entryT + exitT) * NSE_SEBI;
    }
  }
  const gst = (exchange + sebi) * NSE_GST;
  return { stt, exchange, stamp, sebi, gst, total: stt + exchange + stamp + sebi + gst };
}
const ZERO_TAX: TaxBucket = { stt: 0, exchange: 0, stamp: 0, sebi: 0, gst: 0, total: 0 };

// ─── Broker Settings types ─────────────────────────────────────────────────────

type TrailingTab = "lock" | "lock-trail" | "trail-stop-loss";
interface BsModalState {
  stopLossOpen: boolean; stopLoss: number;
  targetOpen: boolean; target: number;
  trailingOpen: boolean; trailingTab: TrailingTab;
  lock: { trigger: number; profit: number };
  lockTrail: { trigger: number; profit: number; trailTrigger: number; trailProfit: number };
  trailSL: { trigger: number; stopLoss: number };
}
interface BsDisplay { stopLoss: number | null; target: number | null; trailing: string }

function fmtBsCurrency(v: number | null) {
  if (v == null) return "-";
  return "₹ " + (parseInt(String(v), 10) || 0).toLocaleString("en-IN");
}

const DEFAULT_MODAL: BsModalState = {
  stopLossOpen: false, stopLoss: 4900,
  targetOpen: false, target: 2000,
  trailingOpen: false, trailingTab: "lock",
  lock: { trigger: 100, profit: 0 },
  lockTrail: { trigger: 100, profit: 0, trailTrigger: 1, trailProfit: 1 },
  trailSL: { trigger: 1, stopLoss: 1 },
};

// Saved risk settings (old algo_borker_stoploss_settings shape — used by the
// broker settings AND the per-strategy / per-portfolio runtime risk) <-> modal.
interface RiskSettingsDoc {
  StopLoss?: number | null; Target?: number | null;
  LockAndTrail?: { InstrumentMove?: number; StopLossMove?: number } | null;
  OverallTrailSL?: { InstrumentMove?: number; StopLossMove?: number } | null;
}
function settingsToModal(s: RiskSettingsDoc | null | undefined): BsModalState {
  const next: BsModalState = { ...DEFAULT_MODAL };
  if (!s) return next;
  if (s.StopLoss != null) { next.stopLossOpen = true; next.stopLoss = s.StopLoss; }
  if (s.Target != null) { next.targetOpen = true; next.target = s.Target; }
  if (s.LockAndTrail && s.OverallTrailSL) {
    next.trailingOpen = true; next.trailingTab = "lock-trail";
    next.lockTrail = { trigger: s.LockAndTrail.InstrumentMove ?? 100, profit: s.LockAndTrail.StopLossMove ?? 0, trailTrigger: s.OverallTrailSL.InstrumentMove ?? 1, trailProfit: s.OverallTrailSL.StopLossMove ?? 1 };
  } else if (s.LockAndTrail) {
    next.trailingOpen = true; next.trailingTab = "lock";
    next.lock = { trigger: s.LockAndTrail.InstrumentMove ?? 100, profit: s.LockAndTrail.StopLossMove ?? 0 };
  } else if (s.OverallTrailSL) {
    next.trailingOpen = true; next.trailingTab = "trail-stop-loss";
    next.trailSL = { trigger: s.OverallTrailSL.InstrumentMove ?? 1, stopLoss: s.OverallTrailSL.StopLossMove ?? 1 };
  }
  return next;
}
function modalToSettings(m: BsModalState): RiskSettingsDoc {
  const out: RiskSettingsDoc = {
    StopLoss: m.stopLossOpen ? m.stopLoss : null,
    Target: m.targetOpen ? m.target : null,
    OverallTrailSL: null, LockAndTrail: null,
  };
  if (m.trailingOpen) {
    if (m.trailingTab === "lock") out.LockAndTrail = { InstrumentMove: m.lock.trigger, StopLossMove: m.lock.profit };
    else if (m.trailingTab === "lock-trail") { out.LockAndTrail = { InstrumentMove: m.lockTrail.trigger, StopLossMove: m.lockTrail.profit }; out.OverallTrailSL = { InstrumentMove: m.lockTrail.trailTrigger, StopLossMove: m.lockTrail.trailProfit }; }
    else out.OverallTrailSL = { InstrumentMove: m.trailSL.trigger, StopLossMove: m.trailSL.stopLoss };
  }
  return out;
}

// Post-activation risk for one running strategy / portfolio group
// (algo-2_0 /algo/runtime-risk, risk/runtime_risk.py).
type RiskScope = "strategy" | "group";
interface RuntimeRiskDoc {
  _id: string; scope: RiskScope; target_id: string; name?: string;
  settings?: RiskSettingsDoc; status?: "ACTIVE" | "HIT" | "OFF"; hit_reason?: string;
  state?: { lock_activated?: boolean; current_lock_floor?: number; effective_sl?: number | null; mtm?: number };
}
// Same chip look as the broker strip.
function runtimeRiskAsBrokerSettings(r: RuntimeRiskDoc): BrokerSettings {
  const st = r.settings ?? {};
  return {
    stop_loss: st.StopLoss ?? undefined,
    target: st.Target ?? undefined,
    lock_and_trail: st.LockAndTrail?.InstrumentMove ? { instrument_move: st.LockAndTrail.InstrumentMove, stop_loss_move: st.LockAndTrail.StopLossMove } : undefined,
    trail_sl: st.OverallTrailSL?.InstrumentMove ? { instrument_move: st.OverallTrailSL.InstrumentMove, stop_loss_move: st.OverallTrailSL.StopLossMove } : undefined,
    state: { lock_activated: r.state?.lock_activated, current_lock_floor: r.state?.current_lock_floor, effective_sl: r.state?.effective_sl ?? undefined },
  };
}

// ─── Socket URL ───────────────────────────────────────────────────────────────
// No user_id in the URL (or anywhere in a server log) — the backend
// authenticates the connection from the JWT sent as the first message
// instead (see connectExecOrds/connectUpd onopen).
function buildWsUrl(channel: string) {
  const base = (API_BASE || "").replace(/\/+$/, "").replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://");
  return `${base}/ws/${channel}?activation_mode=${encodeURIComponent(ACTIVATION_MODE)}`;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function BrokerSettingsStrip({ bs, inline = false }: { bs: BrokerSettings; inline?: boolean }) {
  const chips: React.ReactNode[] = [];
  if (bs.stop_loss != null) {
    const eff = bs.state?.effective_sl ?? bs.stop_loss;
    chips.push(<span key="sl" className="inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap bg-red-500/10 text-red-600 border border-red-500/30">SL {fmtRs(eff)}</span>);
  }
  if (bs.target != null) chips.push(<span key="tgt" className="inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">TGT {fmtRs(bs.target)}</span>);
  const lat = bs.lock_and_trail;
  if (lat?.instrument_move != null) {
    const on = bs.state?.lock_activated;
    chips.push(<span key="lock" className={`inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap border ${on ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" : "bg-amber-500/10 text-amber-600 border-amber-500/30"}`}>{on ? `Lock ✓ ${fmtRs(bs.state?.current_lock_floor ?? lat.stop_loss_move)}` : `Lock @ ${fmtRs(lat.instrument_move)} → ${fmtRs(lat.stop_loss_move)}`}</span>);
  } else if (bs.trail_sl?.instrument_move != null)
    chips.push(<span key="trail" className="inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap bg-primary/10 text-primary border border-primary/25">Trail {fmtRs(bs.trail_sl.stop_loss_move)}</span>);
  if (!chips.length) return null;
  return <div className={inline ? "flex flex-wrap gap-1 mt-1" : "flex flex-wrap gap-1 mt-2 pt-2 border-t border-primary/25"}>{chips}</div>;
}

function RuntimeRiskChips({ risk }: { risk?: RuntimeRiskDoc }) {
  if (!risk || (risk.status !== "ACTIVE" && risk.status !== "HIT")) return null;
  if (risk.status === "HIT") {
    return (
      <div className="flex flex-wrap gap-1 mt-1">
        <span className="inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap bg-surface-alt text-body border border-border">
          Risk hit: {(risk.hit_reason || "").replace(/_/g, " ")} @ {fmtRs(risk.state?.mtm)}
        </span>
      </div>
    );
  }
  return <BrokerSettingsStrip bs={runtimeRiskAsBrokerSettings(risk)} inline />;
}

// entry_time arrives as a true UTC instant ("YYYY-MM-DD HH:MM:SS", no
// timezone marker). A marker-less string is parsed by JS as the browser's
// local time, not UTC, so it must be tagged explicitly before parsing —
// otherwise the countdown is off by the local/UTC offset (e.g. 5:30 in IST).
function toUtcMs(dateTime: string): number {
  const iso = dateTime.replace(" ", "T");
  return new Date(/[Zz]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : iso + "Z").getTime();
}

function CountdownOrMtm({ entryTime, pnl }: { entryTime?: string; pnl: number }) {
  const [remaining, setRemaining] = useState<number>(() => {
    if (!entryTime) return 0;
    return toUtcMs(entryTime) - Date.now();
  });

  useEffect(() => {
    if (!entryTime) return;
    const target = toUtcMs(entryTime);
    const tick = () => setRemaining(target - Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [entryTime]);

  if (remaining > 0) {
    const totalSecs = Math.ceil(remaining / 1000);
    const h = Math.floor(totalSecs / 3600).toString().padStart(2, "0");
    const m = Math.floor((totalSecs % 3600) / 60).toString().padStart(2, "0");
    const s = (totalSecs % 60).toString().padStart(2, "0");
    return (
      <div className="inline-flex w-fit justify-self-start items-center gap-1.5 whitespace-nowrap text-[13px]">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-amber-500">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <span className="font-medium text-amber-600 dark:text-amber-400">Entry in</span>
        <span className="font-heading font-bold tabular-nums text-primary">{h}:{m}:{s}</span>
      </div>
    );
  }

  return (
    <div className="text-[14px] font-bold whitespace-nowrap tabular-nums" style={{ color: pnl >= 0 ? "#16a34a" : "#ef4444" }}>
      {fmtMoney(pnl)}
    </div>
  );
}

function StatusBadge({ text, cls }: { text: string; cls: string }) {
  const map: Record<string, string> = {
    running: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600",
    paused: "border-amber-500/40 bg-amber-500/10 text-amber-600",
    stopped: "border-border bg-card text-muted",
    "squared-off": "border-border bg-card text-muted",
  };
  return <span className={`inline-flex items-center justify-center px-2 py-[2px] rounded-md border text-[11px] font-semibold uppercase whitespace-nowrap ${map[cls] ?? map.stopped}`}>{text}</span>;
}

function EntryErrorBanner({ entryError }: { entryError?: DeployedRecord["entry_error"] }) {
  const message = entryError?.message?.trim();
  if (!message) return null;
  return (
    <div className="mx-3 mb-3 -mt-1 px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-[12px] text-red-600 flex items-start gap-2">
      <span className="font-semibold shrink-0">Entry not taken:</span>
      <span className="min-w-0">{message}</span>
    </div>
  );
}

function BrokerCell({ rec }: { rec: DeployedRecord }) {
  const name = getBrokerName(rec); const icon = getBrokerIcon(rec);
  return (
    <div className="inline-flex items-center gap-2 text-heading text-sm min-w-0">
      {icon ? <img src={icon} alt="" className="w-[18px] h-[18px] object-contain flex-none" onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} /> : <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded bg-primary/10 text-primary text-[8px] font-bold flex-none">FT</span>}
      <span className="truncate">{name}</span>
    </div>
  );
}

// ─── Strategy detail panel ────────────────────────────────────────────────────

function DetailMetric({ label, value, pnl, featureEnabled, distance }: { label: string; value: string; pnl?: boolean; featureEnabled?: boolean; distance?: string | null }) {
  const valColor = pnl && isFinite(Number(value.replace(/[₹ ,\-]/g, "")))
    ? (value.includes("-") ? "text-red-500" : "text-emerald-600")
    : "text-heading";
  return (
    <div className="p-[10px_12px] border border-primary/25 rounded-lg bg-card">
      <div className="text-[11px] font-semibold text-body uppercase tracking-wide mb-[6px]">
        {label}
        {featureEnabled !== undefined && <span className={`ml-1 ${featureEnabled ? "text-emerald-600" : "text-muted"}`}>({featureEnabled ? "Enabled" : "Disabled"})</span>}
      </div>
      <div className="flex items-baseline gap-1.5 flex-wrap">
        <div className={`text-[13px] font-bold ${valColor}`}>{value}</div>
        {distance && <div className="text-[11px] font-semibold text-muted">{distance}</div>}
      </div>
    </div>
  );
}

// LTP → target distance, e.g. "-9.42 (-11.8%)" — how many points and what
// percentage the trigger price sits from the current LTP, signed so a
// negative value always means "target is below current LTP".
function fmtLtpDistance(ltp: number | null, target: number | null | undefined): string | null {
  if (ltp === null || target === null || target === undefined || !isFinite(ltp) || !isFinite(target)) return null;
  const diff = target - ltp;
  const pct = ltp !== 0 ? (diff / ltp) * 100 : 0;
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)`;
}

// How many "_re_<timestamp>" hops a leg's own id carries — one hop per
// completed re-entry cycle for that lineage.
function reentryHopCount(leg: Leg): number {
  const legId = String(leg.leg_id ?? leg.id ?? "").trim();
  return (legId.match(/_re_/gi) ?? []).length;
}

// Re-entry type -> display label, matching AlgoTest's own naming:
// ReentryType.Immediate (RE-ASAP) -> "Re-entry", ReentryType.AtCost (RE-COST)
// -> "Re-cost", ReentryType.LikeOriginal (RE-MOMENTUM) -> "Re-momentum".
function reentryTypeLabel(reentryType: string): string {
  const t = reentryType.toLowerCase();
  if (t.includes("atcost")) return "Re-cost";
  if (t.includes("likeoriginal")) return "Re-momentum";
  return "Re-entry";
}

// 'sl' -> "(SL)", 'target' -> "(TP)" — which exit condition triggered this
// particular re-entry cycle, prefixed onto its label.
function reentryReasonPrefix(reentryReason: string): string {
  const r = reentryReason.toLowerCase();
  if (r === "sl" || r === "stoploss") return "(SL) ";
  if (r === "target" || r === "tp") return "(TP) ";
  return "";
}

// ── Build leg title, e.g. "77600 CE • Leg 1 • (SL) Re-entry 2" or
// "77600 CE • Leg 3 • Lazy-leg 1 • (TP) Re-cost 1" ────────────────────────────
// leg_config_index/lazy_config_index come from the backend (execution_socket.py
// _attach_leg_feature_statuses), which resolves each leg back to its stable
// position in ListOfLegConfigs/IdleLegConfigs — so every one of a strategy's
// N legs gets a consistent 1..N serial number instead of an opaque config id.
// The re-entry sequence number is simply how many "_re_<timestamp>" hops this
// leg's own id carries — one hop per completed re-entry cycle.
function getLegTitle(leg: Leg): string {
  const strike = String(leg.strike ?? "-").trim();
  const opt    = String(leg.option ?? leg.option_type ?? "").toUpperCase();
  const prefix = `${strike}${opt ? " " + opt : ""}`;

  const reentryHops = reentryHopCount(leg);

  const parts: string[] = [];
  if (leg.leg_config_index) parts.push(`Leg ${leg.leg_config_index}`);
  if (leg.lazy_config_index) parts.push(`Lazy-leg ${leg.lazy_config_index}`);
  if (reentryHops > 0) {
    const reasonPrefix = reentryReasonPrefix(String(leg.reentry_reason ?? ""));
    parts.push(`${reasonPrefix}${reentryTypeLabel(String(leg.reentry_type ?? ""))} ${reentryHops}`);
  }
  if (parts.length === 0) parts.push("Parent Leg");

  return `${prefix} • ${parts.join(" • ")}`;
}

function StrategyDetails({ record, ltpMap }: { record: DeployedRecord; ltpMap: Record<string, LtpItem> }) {
  const featureRows = record.strategy_feature_status_rows ?? [];
  // open legs = status 1 (same logic as HTML dashboard)
  const openLegs   = (record.legs ?? []).filter(l => l && Number(l.status) === 1);
  const pendingLegs = (record.pending_feature_legs ?? []).filter(l => l?.is_pending_feature_leg);
  // A parent leg (leg_config_index) whose re-entry budget is exhausted has no
  // open leg left — it used to just vanish from the list entirely once its
  // last re-entry closed, even though the trade still tracks it. Show the
  // last (deepest-re-entered) leg of any such lineage as a "Closed" card
  // instead, so every configured leg stays visible somewhere.
  const openConfigIndices = new Set(
    openLegs.map(l => l.leg_config_index).filter((n): n is number => n != null)
  );
  const closedTipByConfigIndex = new Map<number, Leg>();
  for (const leg of (record.legs ?? [])) {
    if (!leg || Number(leg.status) === 1) continue;
    const idx = leg.leg_config_index;
    if (idx == null || openConfigIndices.has(idx)) continue;
    const existing = closedTipByConfigIndex.get(idx);
    if (!existing || reentryHopCount(leg) > reentryHopCount(existing)) {
      closedTipByConfigIndex.set(idx, leg);
    }
  }
  const closedTipLegs = [...closedTipByConfigIndex.values()].sort(
    (a, b) => (a.leg_config_index ?? 0) - (b.leg_config_index ?? 0)
  );
  const allLegs = [...openLegs, ...closedTipLegs, ...pendingLegs];
  // CRYPTO: this whole page otherwise assumes NSE ₹ semantics — a Delta leg's
  // entry_trade.price/ltp/sl/target are raw points (see delta_event._get_delta_ltp's
  // comment on the backend), not rupees, so they need Delta's own display convention
  // (fmtDetailPoints: plain points, no currency symbol) instead of fmtDetail's ₹ prefix
  // — verified against a real Delta Exchange position table screenshot (Entry/Mark
  // Price shown as plain "8.0"/"13.1", only Margin/UPNL get a currency symbol).
  const isCrypto = isCryptoUnderlying(getRecordUnderlying(record));
  const fmtPrice = isCrypto ? fmtDetailPoints : fmtDetail;
  // CRYPTO: INR/USD($) toggle for this strategy's own P&L cards — off by default (₹ via
  // computeLegLivePnl's fixed ×85, matching every other crypto page's default). Only
  // rendered when this strategy is actually crypto (NSE has no $ equivalent, always ₹).
  // Local to this one strategy, not page-wide — the page-level "Total MTM"/title MTM
  // (refreshMtm/refreshTitleFromRefs) sums computeStrategyPnl across every strategy on
  // the page, NSE and crypto together, so that grand total must stay ₹ always regardless
  // of any single strategy's own toggle — mixing $ and ₹ into one sum would be meaningless.
  const [showUsd, setShowUsd] = useState(false);
  const fmtLegPnl = showUsd ? fmtMoneyUsd : fmtMoney;

  return (
    <div className="mt-0 px-4 py-4 border-t border-primary/25 bg-surface-alt/60 rounded-b-lg">
      {isCrypto && (
        <button
          type="button"
          onClick={() => setShowUsd(v => !v)}
          title={showUsd ? "Showing USD ($) — click for INR" : "Showing INR (₹) — click for USD ($)"}
          className="mb-3 inline-flex items-center gap-1.5 rounded-[7px] border border-primary/25 bg-card px-2.5 py-1.5 text-xs font-medium text-body hover:bg-primary/10"
        >
          <span className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition ${showUsd ? "bg-primary" : "bg-surface-alt"}`}>
            <span className={`inline-block h-3 w-3 transform rounded-full bg-card transition ${showUsd ? "translate-x-3.5" : "translate-x-0.5"}`} />
          </span>
          {showUsd ? "USD ($)" : "INR (₹)"}
        </button>
      )}

      {/* Overall SL / TGT feature rows */}
      {featureRows.map((row, i) => {
        const title = row.feature === "overall_sl" ? "Overall Stop Loss" : "Overall Target";
        return (
          <div key={i} className={`${i > 0 ? "mt-4 pt-4 border-t border-dashed border-primary/25" : ""}`}>
            <div className="text-[13px] font-bold text-heading mb-[10px]">{title}</div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[10px]">
              <DetailMetric label="Current Value" value={fmtDetail(row.trigger_value)} />
              <DetailMetric label="Next Value" value={fmtDetail(row.next_trigger_value)} />
              <DetailMetric label="Cycle" value={`Cycle ${row.cycle_number ?? 1}`} />
              <DetailMetric label="Re-entry Type" value={row.reentry_type ?? "None"} />
              <DetailMetric label="Re-entry Used" value={`${row.reentry_done ?? 0}/${row.reentry_count ?? 0}`} />
              <DetailMetric label="Status" value={row.status ?? "active"} />
            </div>
            <div className="mt-3 text-[12px] font-bold text-heading uppercase tracking-wide">Feature Status</div>
            {row.trigger_description
              ? <div className="mt-2 pl-3 border-l-4 border-primary bg-card rounded text-[12px] text-heading py-[10px] px-3">{row.trigger_description}</div>
              : <div className="mt-1 text-[12px] text-muted">No overall feature status available.</div>}
          </div>
        );
      })}

      {/* Per-leg detail cards */}
      {allLegs.map((leg, idx) => {
        const legTitle = getLegTitle(leg);

        // ── Live LTP + live P&L calculation ──────────────────────────────────
        const ltp = resolveLegLtp(leg, ltpMap);
        const ltpDisplay = ltp !== null ? fmtPrice(ltp) : fmtPrice(leg.last_saw_price ?? leg.mark_price ?? leg.ltp);
        const entryPrice = fmtPrice(leg.entry_trade?.price);
        // compute current MTM from LTP (same formula as computeStrategyPnl) — points-scale
        // for a crypto leg (entry/ltp above are never converted), so fmtLegPnl converts to $/₹
        // here specifically, matching Delta's own UPNL column, not the raw points diff.
        const livePnl = computeLegLivePnl(leg, ltp, showUsd);
        const pnlColor = livePnl >= 0 ? "text-emerald-600" : "text-red-500";
        const livePnlPercent = computeLegPnlPercent(leg, ltp);
        const livePnlPercentDisplay = livePnlPercent !== null
          ? `${livePnlPercent > 0 ? "+" : ""}${livePnlPercent.toFixed(2)}%`
          : null;

        const slRow = leg.feature_status_map?.sl;
        const tgtRow = leg.feature_status_map?.target;
        const trailRow = leg.feature_status_map?.trailSL;
        const slNum = slRow ? Number(slRow.current_sl_price ?? slRow.trigger_price) : null;
        const tgtNum = tgtRow ? Number(tgtRow.trigger_price) : null;
        const trailNum = trailRow ? Number(trailRow.current_sl_price ?? trailRow.trigger_price) : null;
        const slVal = slNum !== null && isFinite(slNum) ? fmtPrice(slNum) : "-";
        const tgtVal = tgtNum !== null && isFinite(tgtNum) ? fmtPrice(tgtNum) : "-";
        const trailVal = trailNum !== null && isFinite(trailNum) ? fmtPrice(trailNum) : "-";
        const ltpNum = ltp !== null ? ltp : Number(leg.last_saw_price ?? leg.mark_price ?? leg.ltp);
        const ltpForDistance = isFinite(ltpNum) ? ltpNum : null;
        const slDistance = fmtLtpDistance(ltpForDistance, slNum);
        const tgtDistance = fmtLtpDistance(ltpForDistance, tgtNum);
        const trailDistance = fmtLtpDistance(ltpForDistance, trailNum);
        const descs = leg.active_trigger_descriptions?.filter(Boolean) ?? [];

        // Pending feature leg (momentum queue)
        if (leg.is_pending_feature_leg) {
          return (
            <div key={idx} className="mt-4 pt-4 border-t border-dashed border-primary/25">
              <div className="text-[13px] font-bold text-heading mb-[10px]">{legTitle} • Momentum Queue</div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[10px]">
                <DetailMetric label="Queued At" value={String(leg.queued_at ?? "").replace("T", " ") || "-"} />
                <DetailMetric label="Armed At" value={String(leg.armed_at ?? "").replace("T", " ") || "-"} />
                <DetailMetric label="LTP" value={ltpDisplay} />
                <DetailMetric label="Base Price" value={fmtPrice(leg.momentum_base_price)} />
                <DetailMetric label="Target Price" value={fmtPrice(leg.momentum_target_price)} />
                <DetailMetric label="Status" value="Active" />
              </div>
              <FeatureStatusSection descs={descs} />
            </div>
          );
        }

        // Closed leg whose re-entry budget is exhausted — nothing open left
        // for this parent leg, shown with its realized exit P&L instead of
        // live LTP/SL/TG so it doesn't just disappear from the list.
        if (Number(leg.status) !== 1) {
          const exitPriceRaw = leg.exit_trade?.price ?? leg.exit_trade?.trigger_price;
          const exitPriceNum = exitPriceRaw != null ? Number(exitPriceRaw) : null;
          const exitPriceDisplay = exitPriceNum !== null ? fmtPrice(exitPriceNum) : "-";
          const closedPnl = computeLegLivePnl(leg, exitPriceNum, showUsd);
          const closedPnlColor = closedPnl >= 0 ? "text-emerald-600" : "text-red-500";
          const closedPnlPercent = computeLegPnlPercent(leg, exitPriceNum);
          const closedPnlPercentDisplay = closedPnlPercent !== null
            ? `${closedPnlPercent > 0 ? "+" : ""}${closedPnlPercent.toFixed(2)}%`
            : null;
          return (
            <div key={idx} className={`opacity-75 ${featureRows.length > 0 || idx > 0 ? "mt-4 pt-4 border-t border-dashed border-primary/25" : ""}`}>
              <div className="text-[13px] font-bold text-body mb-[10px]">{legTitle} • Closed</div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[10px]">
                <DetailMetric label="Entry Price" value={entryPrice} />
                <DetailMetric label="Exit Price" value={exitPriceDisplay} />
                <div className="p-[10px_12px] border border-primary/25 rounded-lg bg-card">
                  <div className="text-[11px] font-semibold text-body uppercase tracking-wide mb-[6px]">P&L (Realized)</div>
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <div className={`text-[13px] font-bold ${closedPnlColor}`}>{fmtLegPnl(closedPnl)}</div>
                    {closedPnlPercentDisplay && <div className={`text-[11px] font-semibold ${closedPnlColor}`}>({closedPnlPercentDisplay})</div>}
                  </div>
                </div>
                <DetailMetric label="Exit Reason" value={leg.exit_trade?.exit_reason ?? "-"} />
              </div>
              <FeatureStatusSection descs={descs} />
            </div>
          );
        }

        return (
          <div key={idx} className={`${featureRows.length > 0 || idx > 0 ? "mt-4 pt-4 border-t border-dashed border-primary/25" : ""}`}>
            <div className="text-[13px] font-bold text-heading mb-[10px]">{legTitle}</div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[10px]">
              <DetailMetric label="Entry Price" value={entryPrice} />
              <DetailMetric label="LTP" value={ltpDisplay} />
              <div className="p-[10px_12px] border border-primary/25 rounded-lg bg-card">
                <div className="text-[11px] font-semibold text-body uppercase tracking-wide mb-[6px]">P&L</div>
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <div className={`text-[13px] font-bold ${pnlColor}`}>{fmtLegPnl(livePnl)}</div>
                  {livePnlPercentDisplay && <div className={`text-[11px] font-semibold ${pnlColor}`}>({livePnlPercentDisplay})</div>}
                </div>
              </div>
              <DetailMetric label="SL" value={slVal} featureEnabled={!!slRow} distance={slDistance} />
              <DetailMetric label="TG" value={tgtVal} featureEnabled={!!tgtRow} distance={tgtDistance} />
              <DetailMetric label="TSL" value={trailVal} featureEnabled={!!trailRow} distance={trailDistance} />
            </div>
            <FeatureStatusSection descs={descs} />
          </div>
        );
      })}

      {!featureRows.length && !allLegs.length && (
        <div className="text-[12px] text-muted">No open leg details available.</div>
      )}
    </div>
  );
}

function FeatureStatusSection({ descs }: { descs: string[] }) {
  return (
    <>
      <div className="mt-3 text-[12px] font-bold text-heading uppercase tracking-wide">Feature Status</div>
      {descs.length > 0
        ? <div className="mt-2 flex flex-col gap-2">{descs.map((d, i) => <div key={i} className="pl-3 border-l-4 border-primary bg-card rounded text-[12px] text-heading py-[10px] px-3">{d}</div>)}</div>
        : <div className="mt-1 text-[12px] text-muted">No active feature status available.</div>}
    </>
  );
}

// ─── Toggle switch ─────────────────────────────────────────────────────────────

function ToggleSwitch({ id, checked, onChange }: { id: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className={`relative inline-flex items-center rounded-full h-3 w-6 transition-colors ${checked ? "bg-primary" : "bg-muted"}`}>
      <span className={`inline-block w-1.5 h-1.5 rounded-full bg-card transition-transform ${checked ? "translate-x-3.5" : "translate-x-1"}`} />
    </button>
  );
}

// ─── Broker Settings Modal ─────────────────────────────────────────────────────

function BrokerSettingsModal({ open, brokerName, title, modal, saving, loading, onClose, onChange, onSave }: {
  open: boolean; brokerName: string; title?: string; modal: BsModalState; saving: boolean; loading?: boolean;
  onClose: () => void; onChange: (next: BsModalState) => void; onSave: () => void;
}) {
  function toggleBtn(isOpen: boolean, onClick: () => void) {
    return (
      <button type="button" onClick={onClick}
        className="inline-flex items-center justify-center w-5 h-5 rounded border border-border text-body text-sm font-bold hover:bg-surface-alt/60 shrink-0">
        {isOpen ? "−" : "+"}
      </button>
    );
  }
  function numInput(label: string, val: number, onVal: (n: number) => void) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted">{label}</span>
        <div className="flex items-center gap-1 rounded border border-border px-3 py-1.5 bg-card focus-within:ring-1 focus-within:ring-primary/60">
          <span className="text-muted text-sm shrink-0">₹</span>
          <input type="text" inputMode="numeric" value={String(val)}
            onChange={e => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onVal(isNaN(n) ? 0 : n); }}
            className="flex-1 bg-transparent border-0 outline-none text-sm text-body font-medium w-0 min-w-0" />
        </div>
      </div>
    );
  }
  const tabs: { key: TrailingTab; label: string }[] = [
    { key: "lock", label: "Lock" },
    { key: "lock-trail", label: "Lock and Trail" },
    { key: "trail-stop-loss", label: "Trail Stop Loss" },
  ];
  return (
    <Modal isOpen={open} onClose={onClose} className="max-w-[540px] m-4 p-0">
      <div>
        <div className="flex items-center justify-between border-b border-border px-7 py-5">
          <h2 className="text-lg font-semibold text-heading">{title ?? `${brokerName || "Broker"} Broker Settings`}</h2>
        </div>
        <div className="flex flex-col gap-5 px-7 pb-6 pt-5 relative">
          {loading && <div className="absolute inset-0 z-10 flex items-center justify-center bg-card/80"><span className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>}
          <div className="grid grid-cols-2 gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-body">Stop Loss</span>
                {toggleBtn(modal.stopLossOpen, () => onChange({ ...modal, stopLossOpen: !modal.stopLossOpen }))}
              </div>
              {modal.stopLossOpen && (
                <div className="flex items-center gap-1.5 rounded border border-border px-3 py-1.5 bg-card focus-within:ring-1 focus-within:ring-primary/60">
                  <span className="text-muted text-sm shrink-0">₹</span>
                  <input type="text" inputMode="numeric" value={String(modal.stopLoss)}
                    onChange={e => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onChange({ ...modal, stopLoss: isNaN(n) ? 0 : n }); }}
                    className="flex-1 bg-transparent border-0 outline-none text-sm text-body font-medium w-0 min-w-0" />
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-body">Target Profit</span>
                {toggleBtn(modal.targetOpen, () => onChange({ ...modal, targetOpen: !modal.targetOpen }))}
              </div>
              {modal.targetOpen && (
                <div className="flex items-center gap-1.5 rounded border border-border px-3 py-1.5 bg-card focus-within:ring-1 focus-within:ring-primary/60">
                  <span className="text-muted text-sm shrink-0">₹</span>
                  <input type="text" inputMode="numeric" value={String(modal.target)}
                    onChange={e => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onChange({ ...modal, target: isNaN(n) ? 0 : n }); }}
                    className="flex-1 bg-transparent border-0 outline-none text-sm text-body font-medium w-0 min-w-0" />
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-body">Trailing Options</span>
              {toggleBtn(modal.trailingOpen, () => onChange({ ...modal, trailingOpen: !modal.trailingOpen }))}
            </div>
            {modal.trailingOpen && (
              <div className="rounded-xl border border-border p-4 flex flex-col gap-4">
                <div className="flex gap-2">
                  {tabs.map(t => (
                    <button key={t.key} type="button" onClick={() => onChange({ ...modal, trailingTab: t.key })}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${modal.trailingTab === t.key ? "bg-primary text-white border-primary" : "bg-card text-body border-border hover:bg-surface-alt/60"}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
                {modal.trailingTab === "lock" && (
                  <div className="grid grid-cols-2 gap-4">
                    {numInput("If profit reaches", modal.lock.trigger, v => onChange({ ...modal, lock: { ...modal.lock, trigger: v } }))}
                    {numInput("Lock profit", modal.lock.profit, v => onChange({ ...modal, lock: { ...modal.lock, profit: v } }))}
                  </div>
                )}
                {modal.trailingTab === "lock-trail" && (
                  <div className="grid grid-cols-2 gap-4">
                    {numInput("If profit reaches", modal.lockTrail.trigger, v => onChange({ ...modal, lockTrail: { ...modal.lockTrail, trigger: v } }))}
                    {numInput("Lock profit", modal.lockTrail.profit, v => onChange({ ...modal, lockTrail: { ...modal.lockTrail, profit: v } }))}
                    {numInput("For every increase in profit by", modal.lockTrail.trailTrigger, v => onChange({ ...modal, lockTrail: { ...modal.lockTrail, trailTrigger: v } }))}
                    {numInput("Trail profit by", modal.lockTrail.trailProfit, v => onChange({ ...modal, lockTrail: { ...modal.lockTrail, trailProfit: v } }))}
                  </div>
                )}
                {modal.trailingTab === "trail-stop-loss" && (
                  <div className="grid grid-cols-2 gap-4">
                    {numInput("For every increase in Profit by", modal.trailSL.trigger, v => onChange({ ...modal, trailSL: { ...modal.trailSL, trigger: v } }))}
                    {numInput("Trail Stop Loss by", modal.trailSL.stopLoss, v => onChange({ ...modal, trailSL: { ...modal.trailSL, stopLoss: v } }))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 border-t border-border">
          <button type="button" onClick={onClose} className="py-3 text-sm font-medium text-body hover:bg-surface-alt/60 border-r border-border transition-colors rounded-bl-3xl">Cancel</button>
          <button type="button" onClick={onSave} disabled={saving} className="py-3 text-sm font-medium text-white bg-primary hover:bg-primary disabled:opacity-50 transition-colors rounded-br-3xl">{saving ? "Saving…" : "Setup"}</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Broker Settings Row ───────────────────────────────────────────────────────

function BrokerSettingsRow({
  display, includeBrokerage, includeTaxes,
  onOpenEdit, onToggleBrokerage, onToggleTaxes,
  totalMtm, onMtmClick, onAnalysisClick, onReplayClick,
  analysisMenuOpen, analysisOptions, analysisSearch, onAnalysisSearchChange, onSelectAnalysisOption,
  replayMenuOpen, replayOptions, replaySearch, onReplaySearchChange, onSelectReplayOption,
  brokerageTotal, taxAgg,
  brokerageRate, brokerageRateType, onBrokerageRateChange, onBrokerageRateTypeChange,
  marginBlocked, netDebitCredit,
}: {
  display: BsDisplay; includeBrokerage: boolean; includeTaxes: boolean;
  onOpenEdit: () => void; onToggleBrokerage: (v: boolean) => void; onToggleTaxes: (v: boolean) => void;
  totalMtm: number; onMtmClick: () => void; onAnalysisClick?: () => void; onReplayClick?: () => void;
  analysisMenuOpen?: boolean; analysisOptions?: AnalysisIndexOption[]; analysisSearch?: string;
  onAnalysisSearchChange?: (v: string) => void; onSelectAnalysisOption?: (option: AnalysisIndexOption) => void;
  replayMenuOpen?: boolean; replayOptions?: AnalysisIndexOption[]; replaySearch?: string;
  onReplaySearchChange?: (v: string) => void; onSelectReplayOption?: (option: AnalysisIndexOption) => void;
  brokerageTotal: number; taxAgg: TaxBucket;
  brokerageRate: number; brokerageRateType: "per_order" | "per_lot";
  onBrokerageRateChange: (v: number) => void; onBrokerageRateTypeChange: (v: "per_order" | "per_lot") => void;
  marginBlocked?: number | null; netDebitCredit?: number;
}) {
  const [showBrokerageEdit, setShowBrokerageEdit] = useState(false);
  const [taxTooltipOpen, setTaxTooltipOpen] = useState(false);
  const brokeragePopupRef = useRef<HTMLDivElement>(null);
  const analysisMenuRef = useRef<HTMLDivElement>(null);
  const replayMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (brokeragePopupRef.current && !brokeragePopupRef.current.contains(e.target as Node)) setShowBrokerageEdit(false);
      if (analysisMenuOpen && analysisMenuRef.current && !analysisMenuRef.current.contains(e.target as Node)) onAnalysisClick?.();
      if (replayMenuOpen && replayMenuRef.current && !replayMenuRef.current.contains(e.target as Node)) onReplayClick?.();
    }
    if (showBrokerageEdit || analysisMenuOpen || replayMenuOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [analysisMenuOpen, onAnalysisClick, onReplayClick, replayMenuOpen, showBrokerageEdit]);

  const filteredAnalysisOptions = useMemo(() => {
    const q = String(analysisSearch ?? "").trim().toLowerCase();
    const list = analysisOptions ?? [];
    if (!q) return list;
    return list.filter(option => option.label.toLowerCase().includes(q) || option.sublabel.toLowerCase().includes(q));
  }, [analysisOptions, analysisSearch]);

  const filteredReplayOptions = useMemo(() => {
    const q = String(replaySearch ?? "").trim().toLowerCase();
    const list = replayOptions ?? [];
    if (!q) return list;
    return list.filter(option => option.label.toLowerCase().includes(q) || option.sublabel.toLowerCase().includes(q));
  }, [replayOptions, replaySearch]);

  return (
    <div className="flex flex-wrap items-stretch justify-between gap-6 w-full px-5 py-4 mb-5 bg-card rounded-xl border border-border shadow-[0_2px_8px_0_rgba(16,24,40,0.07)]">
      {/* Broker Settings card */}
      <div className="shrink-0">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-1.5 pb-2.5 border-b border-border">
            <p className="text-[18px] font-medium leading-tight tracking-tight text-heading">Broker Settings</p>
            <span className="inline-flex items-center justify-center w-[14px] h-[14px] rounded-full border border-border text-body">
              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
            </span>
          </div>
          <div className="flex flex-wrap items-stretch gap-0">
            {[
              { label: "Stop Loss", value: fmtBsCurrency(display.stopLoss) },
              { label: "Target Profit", value: fmtBsCurrency(display.target) },
              { label: "Trailing Options", value: display.trailing || "-" },
            ].map((m, i) => (
              <div key={m.label} className={`min-w-[96px] px-4 ${i === 0 ? "pl-0" : ""} ${i === 2 ? "border-r-0" : "border-r border-border"}`}>
                <div className="mb-1.5 text-[11px] font-medium text-body">{m.label}</div>
                <div className="text-[18px] font-medium leading-none tracking-tight text-heading">{m.value}</div>
              </div>
            ))}
            <button type="button" onClick={onOpenEdit}
              className="h-8 px-5 rounded-md border border-primary bg-card text-primary text-xs font-medium hover:bg-primary/10 transition-colors whitespace-nowrap shrink-0 ml-4">
              Edit
            </button>
          </div>
        </div>
      </div>

      {/* Total MTM + icons */}
      <div className="flex flex-1 items-center gap-4 border-x border-border px-6">
        <div className="flex items-center gap-2">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-body shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
          <span className="text-[14px] font-semibold text-heading">Total MTM</span>
        </div>
        <span className="text-[15px] font-bold tabular-nums whitespace-nowrap" style={{ color: totalMtm >= 0 ? "#16a34a" : "#ef4444" }}>{fmtMoney(totalMtm)}</span>
        <div className="flex items-center gap-1">
          <button type="button" title="MTM" onClick={onMtmClick} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-surface-alt/60 transition-colors">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="#4b5563" viewBox="0 0 16 16"><path fillRule="evenodd" d="M0 0h1v15h15v1H0zm10 3.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V4.9l-3.613 4.417a.5.5 0 0 1-.74.037L7.06 6.767l-3.656 5.027a.5.5 0 0 1-.808-.588l4-5.5a.5.5 0 0 1 .758-.06l2.609 2.61L13.445 4H10.5a.5.5 0 0 1-.5-.5"/></svg>
          </button>
          <div className="relative" ref={analysisMenuRef}>
            <button type="button" title="Analysis" onClick={onAnalysisClick} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-surface-alt/60 transition-colors">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1.334 1.333V12.666c0 1.107.893 2 2 2H14.667" stroke="#4b5563" strokeWidth="1" strokeMiterlimit="10" strokeLinecap="round" strokeLinejoin="round"/><path d="M13.932 7.171L11.255 3.696a1 1 0 0 0-1.585.298L7.612 5.113a1 1 0 0 1-1.586-.19L4.572 2.714" stroke="#4b5563" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/><path d="M13.932 12.457L11.255 8.982a1 1 0 0 0-1.585.298L7.612 10.4a1 1 0 0 1-1.586-.19L4.572 8" stroke="#4b5563" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
            {analysisMenuOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[260px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_35px_rgba(15,23,42,0.16)]">
                <div className="border-b border-primary/25 px-4 py-3">
                  <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" className="text-muted"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" /></svg>
                    <input
                      value={analysisSearch ?? ""}
                      onChange={e => onAnalysisSearchChange?.(e.target.value)}
                      placeholder="Search"
                      className="w-full border-0 bg-transparent p-0 text-[14px] text-heading placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-[240px] overflow-y-auto py-2">
                  {filteredAnalysisOptions.length ? filteredAnalysisOptions.map(option => {
                    const meta = getUnderlyingMeta(option.key);
                    return (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => onSelectAnalysisOption?.(option)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-primary/10 transition-colors"
                      >
                        <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${meta.badgeClass}`}>{meta.badge}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-heading">{option.label}</span>
                          <span className="block truncate text-[12px] text-body">{option.sublabel}</span>
                        </span>
                      </button>
                    );
                  }) : (
                    <div className="px-4 py-6 text-center text-[13px] text-body">No index found.</div>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="relative" ref={replayMenuRef}>
            <button type="button" title="Replay" onClick={onReplayClick} className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-surface-alt/60 transition-colors">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 20.75a7.25 7.25 0 0 1-7.25-7.25.75.75 0 0 1 1.5 0A5.75 5.75 0 1 0 12 7.75H9.5a.75.75 0 0 1 0-1.5H12a7.25 7.25 0 0 1 0 14.5Z" fill="#4b5563"/><path d="M12 10.75a.75.75 0 0 1-.53-.22l-3-3a.75.75 0 0 1 1.06-1.06L12 9.94l2.47-2.47a.75.75 0 1 1 1.06 1.06l-3 3a.75.75 0 0 1-.53.22Z" fill="#4b5563"/></svg>
            </button>
            {replayMenuOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[260px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_35px_rgba(15,23,42,0.16)]">
                <div className="border-b border-primary/25 px-4 py-3">
                  <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" className="text-muted"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" /></svg>
                    <input
                      value={replaySearch ?? ""}
                      onChange={e => onReplaySearchChange?.(e.target.value)}
                      placeholder="Search"
                      className="w-full border-0 bg-transparent p-0 text-[14px] text-heading placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-[240px] overflow-y-auto py-2">
                  {filteredReplayOptions.length ? filteredReplayOptions.map(option => {
                    const meta = getUnderlyingMeta(option.key);
                    return (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => onSelectReplayOption?.(option)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-primary/10 transition-colors"
                      >
                        <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${meta.badgeClass}`}>{meta.badge}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-heading">{option.label}</span>
                          <span className="block truncate text-[12px] text-body">{option.sublabel}</span>
                        </span>
                      </button>
                    );
                  }) : (
                    <div className="px-4 py-6 text-center text-[13px] text-body">No index found.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Toggles + metrics */}
      <div className="flex items-center gap-7 flex-wrap py-1">
        {/* Include Brokerage */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-heading">Include Brokerage</span>
            <ToggleSwitch id="ft-brokerage-toggle" checked={includeBrokerage} onChange={onToggleBrokerage} />
          </div>
          <div className="relative flex items-center gap-1.5">
            <span className={`text-sm font-medium ${includeBrokerage ? "text-heading" : "text-muted"}`}>{fmtMoney(brokerageTotal)}</span>
            {includeBrokerage && (
              <button type="button" onClick={() => setShowBrokerageEdit(v => !v)} className="text-muted hover:text-body">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5"><path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L6.75 6.774a2.75 2.75 0 0 0-.718 1.272l-.351 1.406a.75.75 0 0 0 .913.913l1.406-.351a2.75 2.75 0 0 0 1.272-.718l4.261-4.263a1.75 1.75 0 0 0 0-2.475ZM3.75 12.5a.75.75 0 0 0 0 1.5h8.5a.75.75 0 0 0 0-1.5h-8.5Z" /></svg>
              </button>
            )}
            {showBrokerageEdit && (
              <div ref={brokeragePopupRef} className="absolute top-full left-0 z-50 mt-2 w-max rounded-xl border border-border bg-card p-3 shadow-lg">
                <p className="mb-2.5 text-xs font-semibold text-heading">Brokerage</p>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} value={brokerageRate} onChange={e => onBrokerageRateChange(Math.max(0, Number(e.target.value)))}
                    className="w-20 rounded border border-border bg-card px-2.5 py-1.5 text-sm text-heading focus:border-primary focus:outline-none" />
                  <select value={brokerageRateType} onChange={e => onBrokerageRateTypeChange(e.target.value as "per_order" | "per_lot")}
                    className="rounded border border-border bg-card px-2 py-1.5 text-sm text-heading focus:border-primary focus:outline-none">
                    <option value="per_order">per order</option>
                    <option value="per_lot">per lot</option>
                  </select>
                  <button type="button" onClick={() => setShowBrokerageEdit(false)} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary transition-colors">Done</button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Taxes & charges */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-heading">Taxes &amp; charges</span>
            <ToggleSwitch id="ft-taxes-toggle" checked={includeTaxes} onChange={onToggleTaxes} />
          </div>
          <div className="relative flex items-center gap-1.5">
            <span className={`text-sm font-medium ${includeTaxes ? "text-heading" : "text-muted"}`}>{fmtMoney(taxAgg.total)}</span>
            {includeTaxes && (
              <button type="button" onMouseEnter={() => setTaxTooltipOpen(true)} onMouseLeave={() => setTaxTooltipOpen(false)} className="text-muted hover:text-body">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5"><path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L6.75 6.774a2.75 2.75 0 0 0-.718 1.272l-.351 1.406a.75.75 0 0 0 .913.913l1.406-.351a2.75 2.75 0 0 0 1.272-.718l4.261-4.263a1.75 1.75 0 0 0 0-2.475ZM3.75 12.5a.75.75 0 0 0 0 1.5h8.5a.75.75 0 0 0 0-1.5h-8.5Z" /></svg>
              </button>
            )}
            {taxTooltipOpen && includeTaxes && (
              <div className="absolute top-full left-0 z-50 mt-2 w-52 rounded-xl border border-border bg-card p-3 shadow-lg">
                <p className="mb-2 text-xs font-semibold text-heading">Taxes &amp; charges</p>
                <div className="space-y-1.5 text-xs text-muted">
                  {([{ label: "STT", val: taxAgg.stt }, { label: "Exchange transaction charges", val: taxAgg.exchange }, { label: "Stamp charges", val: taxAgg.stamp }, { label: "SEBI turnover fees", val: taxAgg.sebi }, { label: "GST", val: taxAgg.gst }] as { label: string; val: number }[]).map(({ label, val }) => (
                    <div key={label} className="flex items-center justify-between gap-2"><span>{label}</span><span className="whitespace-nowrap font-medium text-body">{fmtMoney(val)}</span></div>
                  ))}
                  <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5"><span className="font-semibold text-heading">Total</span><span className="whitespace-nowrap font-semibold text-heading">{fmtMoney(taxAgg.total)}</span></div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Margin Blocked */}
        <div className="flex flex-col justify-center gap-2.5">
          <span className="text-[13px] text-body">Margin Blocked&nbsp;(approx)</span>
          <span className="text-[15px] font-medium text-heading tabular-nums">{marginBlocked != null ? fmtMoney(marginBlocked) : "₹ 0"}</span>
        </div>

        {/* Net Debit/Credit */}
        <div className="flex flex-col justify-center gap-2.5">
          <span className="flex items-center gap-1 text-[13px] text-body">
            Net Debit/Credit
            <span className="inline-flex items-center justify-center w-[14px] h-[14px] rounded-full border border-border text-body">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" /></svg>
            </span>
          </span>
          <span className="text-[15px] font-medium text-heading tabular-nums">{netDebitCredit != null ? fmtMoney(netDebitCredit) : "₹ 0"}</span>
        </div>
      </div>
    </div>
  );
}

function MtmIcons({
  legs: _legs,
  currentMtm: _currentMtm = 0,
  navUrl,
  replayUrl,
  onMtmClick,
  analysisRecords,
  onOpenAnalysisTarget,
  analysisTarget = "tradePortfolio",
  onOpenReplayTarget,
  replayTarget = "tradePortfolio",
}: {
  legs: Leg[];
  currentMtm?: number;
  navUrl?: string;
  replayUrl?: string;
  onMtmClick?: () => void;
  analysisRecords?: DeployedRecord[];
  onOpenAnalysisTarget: (targetId: string, isCrypto: boolean) => void;
  analysisTarget?: "tradePortfolio" | "strategyGroup";
  onOpenReplayTarget?: (targetId: string, isCrypto: boolean) => void;
  replayTarget?: "tradePortfolio" | "strategyGroup";
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [replayMenuOpen, setReplayMenuOpen] = useState(false);
  const [replaySearch, setReplaySearch] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const replayMenuRef = useRef<HTMLDivElement>(null);
  const analysisOptions = useMemo(() => buildAnalysisIndexOptions(analysisRecords ?? []), [analysisRecords]);
  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return analysisOptions;
    return analysisOptions.filter(option => option.label.toLowerCase().includes(q) || option.sublabel.toLowerCase().includes(q));
  }, [analysisOptions, search]);
  const filteredReplayOptions = useMemo(() => {
    const q = replaySearch.trim().toLowerCase();
    if (!q) return analysisOptions;
    return analysisOptions.filter(option => option.label.toLowerCase().includes(q) || option.sublabel.toLowerCase().includes(q));
  }, [analysisOptions, replaySearch]);

  useEffect(() => {
    if (!menuOpen && !replayMenuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setSearch("");
      }
      if (replayMenuRef.current && !replayMenuRef.current.contains(e.target as Node)) {
        setReplayMenuOpen(false);
        setReplaySearch("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen, replayMenuOpen]);

  const handleAnalysisClick = () => {
    // navUrl is pre-built by the caller with the exact right entity (a strategy
    // row passes /analyse/strategy/{strategy_id}, a group row passes
    // /analyse/group/{group_id}) — prefer it whenever there's nothing to
    // disambiguate (only 1 underlying), instead of re-deriving a portfolio/
    // group id from analysisRecords, which used to silently resolve to the
    // wrong scope (see getCommonTradePortfolioId's own history). Only when
    // there are multiple distinct underlyings on this row does a dropdown of
    // per-underlying options make sense, since navUrl only ever points at one.
    if (analysisOptions.length <= 1) {
      if (navUrl) { window.open(navUrl, "_blank"); return; }
      if (!analysisRecords?.length) return;
      onOpenAnalysisTarget(
        analysisTarget === "strategyGroup"
          ? getCommonStrategyGroupId(analysisRecords)
          : getCommonTradePortfolioId(analysisRecords),
        isCryptoRecordSet(analysisRecords)
      );
      return;
    }
    setMenuOpen(prev => {
      const next = !prev;
      if (!next) setSearch("");
      return next;
    });
  };

  const handleSelectOption = (option: AnalysisIndexOption) => {
    onOpenAnalysisTarget(
      analysisTarget === "strategyGroup"
        ? option.strategyGroupId
        : option.tradePortfolioId,
      isCryptoUnderlying(option.key)
    );
    setMenuOpen(false);
    setSearch("");
  };

  const handleReplayClick = () => {
    if (analysisOptions.length <= 1) {
      if (replayUrl) { window.open(replayUrl, "_blank"); return; }
      if (!analysisRecords?.length) return;
      onOpenReplayTarget?.(
        replayTarget === "strategyGroup"
          ? getCommonStrategyGroupId(analysisRecords)
          : getCommonTradePortfolioId(analysisRecords),
        isCryptoRecordSet(analysisRecords)
      );
      return;
    }
    setReplayMenuOpen(prev => {
      const next = !prev;
      if (!next) setReplaySearch("");
      return next;
    });
  };

  const handleSelectReplayOption = (option: AnalysisIndexOption) => {
    onOpenReplayTarget?.(
      replayTarget === "strategyGroup"
        ? option.strategyGroupId
        : option.tradePortfolioId,
      isCryptoUnderlying(option.key)
    );
    setReplayMenuOpen(false);
    setReplaySearch("");
  };

  return (
    <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <button type="button" title="MTM Graph" onClick={() => onMtmClick?.()}
        className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-alt/60 transition-colors">
        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" fill="#4b5563" viewBox="0 0 16 16"><path fillRule="evenodd" d="M0 0h1v15h15v1H0zm10 3.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-1 0V4.9l-3.613 4.417a.5.5 0 0 1-.74.037L7.06 6.767l-3.656 5.027a.5.5 0 0 1-.808-.588l4-5.5a.5.5 0 0 1 .758-.06l2.609 2.61L13.445 4H10.5a.5.5 0 0 1-.5-.5"/></svg>
      </button>
      <div className="relative" ref={menuRef}>
        <button type="button" title="Analysis" onClick={handleAnalysisClick}
          className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-alt/60 transition-colors">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1.334 1.333V12.666c0 1.107.893 2 2 2H14.667" stroke="#4b5563" strokeWidth="1" strokeMiterlimit="10" strokeLinecap="round" strokeLinejoin="round"/><path d="M13.932 7.171L11.255 3.696a1 1 0 0 0-1.585.298L7.612 5.113a1 1 0 0 1-1.586-.19L4.572 2.714" stroke="#4b5563" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/><path d="M13.932 12.457L11.255 8.982a1 1 0 0 0-1.585.298L7.612 10.4a1 1 0 0 1-1.586-.19L4.572 8" stroke="#4b5563" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-full z-50 mt-2 w-[260px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_35px_rgba(15,23,42,0.16)]">
            <div className="border-b border-primary/25 px-4 py-3">
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" className="text-muted"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" /></svg>
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search"
                  className="w-full border-0 bg-transparent p-0 text-[14px] text-heading placeholder:text-muted focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-[240px] overflow-y-auto py-2">
              {filteredOptions.length ? filteredOptions.map(option => {
                const meta = getUnderlyingMeta(option.key);
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => handleSelectOption(option)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-primary/10 transition-colors"
                  >
                    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${meta.badgeClass}`}>{meta.badge}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium text-heading">{option.label}</span>
                      <span className="block truncate text-[12px] text-body">{option.sublabel}</span>
                    </span>
                  </button>
                );
              }) : (
                <div className="px-4 py-6 text-center text-[13px] text-body">No index found.</div>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="relative" ref={replayMenuRef}>
        <button type="button" title="Replay" onClick={handleReplayClick}
          className="w-7 h-7 flex items-center justify-center rounded hover:bg-surface-alt/60 transition-colors">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 20.75a7.25 7.25 0 0 1-7.25-7.25.75.75 0 0 1 1.5 0A5.75 5.75 0 1 0 12 7.75H9.5a.75.75 0 0 1 0-1.5H12a7.25 7.25 0 0 1 0 14.5Z" fill="#4b5563"/><path d="M12 10.75a.75.75 0 0 1-.53-.22l-3-3a.75.75 0 0 1 1.06-1.06L12 9.94l2.47-2.47a.75.75 0 1 1 1.06 1.06l-3 3a.75.75 0 0 1-.53.22Z" fill="#4b5563"/></svg>
        </button>
        {replayMenuOpen && (
          <div className="absolute right-0 top-full z-50 mt-2 w-[260px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_35px_rgba(15,23,42,0.16)]">
            <div className="border-b border-primary/25 px-4 py-3">
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" className="text-muted"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" /></svg>
                <input
                  value={replaySearch}
                  onChange={e => setReplaySearch(e.target.value)}
                  placeholder="Search"
                  className="w-full border-0 bg-transparent p-0 text-[14px] text-heading placeholder:text-muted focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-[240px] overflow-y-auto py-2">
              {filteredReplayOptions.length ? filteredReplayOptions.map(option => {
                const meta = getUnderlyingMeta(option.key);
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => handleSelectReplayOption(option)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-primary/10 transition-colors"
                  >
                    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${meta.badgeClass}`}>{meta.badge}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium text-heading">{option.label}</span>
                      <span className="block truncate text-[12px] text-body">{option.sublabel}</span>
                    </span>
                  </button>
                );
              }) : (
                <div className="px-4 py-6 text-center text-[13px] text-body">No index found.</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const COLS = "grid grid-cols-[minmax(240px,1fr)_200px_150px_190px_420px] gap-6 items-center";

// ─── Main component ───────────────────────────────────────────────────────────

export default function FastForward() {
  const { token } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(new Set());
  const [socketStatus, setSocketStatus] = useState<"connecting" | "connected" | "disconnected" | "error">("connecting");
  const [brokerEntries, setBrokerEntries] = useState<BrokerEntry[]>([]);
  const [pnlMap, setPnlMap] = useState<Record<string, number>>({});
  const [groupPnlMap, setGroupPnlMap] = useState<Record<string, number>>({});
  const [totalMtm, setTotalMtm] = useState(0);
  const [openPos, setOpenPos] = useState({ open: 0, total: 0 });
  const [, setLtpRenderVersion] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [brokerSettingsCache, setBrokerSettingsCache] = useState<Record<string, BrokerSettings>>({});
  // broker settings row
  const [bsDisplay, setBsDisplay] = useState<BsDisplay>({ stopLoss: null, target: null, trailing: "-" });
  const [bsModalOpen, setBsModalOpen] = useState(false);
  const [activateTarget, setActivateTarget] = useState<{ portfolioId: string; status: string; currentDatetime: string } | null>(null);
  const [bsModal, setBsModal] = useState<BsModalState>(DEFAULT_MODAL);
  const [bsSaving, setBsSaving] = useState(false);
  // Per-strategy / per-portfolio runtime risk (keyed "strategy:<id>" / "group:<id>").
  const [runtimeRisks, setRuntimeRisks] = useState<Record<string, RuntimeRiskDoc>>({});
  const [riskTarget, setRiskTarget] = useState<{ scope: RiskScope; id: string; name: string } | null>(null);
  const [riskModal, setRiskModal] = useState<BsModalState>(DEFAULT_MODAL);
  const [riskSaving, setRiskSaving] = useState(false);
  const [bsLoadingModal, setBsLoadingModal] = useState(false);
  const [selectedBrokerEntry, setSelectedBrokerEntry] = useState<BrokerEntry | null>(null);
  // mtm graph
  const [mtmGraphOpen, setMtmGraphOpen] = useState(false);
  const [mtmGraphData, _setMtmGraphData] = useState<Record<string, MtmHistoricalEntry> | null>(null);
  const [mtmGraphLoading, _setMtmGraphLoading] = useState(false);
  const [mtmGraphError, _setMtmGraphError] = useState("");
  const [mtmHoverIdx, setMtmHoverIdx] = useState<number | null>(null);
  const [mtmGraphLegs, _setMtmGraphLegs] = useState<Leg[]>([]);
  const [mtmGraphCurrentMtm, _setMtmGraphCurrentMtm] = useState<number>(0);
  const mtmSvgRef = useRef<SVGSVGElement>(null);
  const [groupMtmOpen, setGroupMtmOpen] = useState(false);
  const [groupMtmLoading, setGroupMtmLoading] = useState(false);
  const [groupMtmError, setGroupMtmError] = useState("");
  const [groupMtmShowIndex, setGroupMtmShowIndex] = useState(false);
  // ₹/$ toggle for the Group MTM graph — crypto legs only (an NSE leg is
  // already ₹, deltaContractValue/toInr are no-ops for it), same convention
  // as the per-strategy showUsd toggle above. Defaults to INR. Recomputing
  // on toggle just re-runs buildForwardGroupChartState against the already-
  // fetched history (cached in groupMtmLastFetchRef) — no new API call.
  const [groupMtmShowUsd, setGroupMtmShowUsd] = useState(false);
  const groupMtmLastFetchRef = useRef<{
    records: DeployedRecord[]; histData: Record<string, MtmHistoricalEntry>; currentMtmOverride?: number; titleOverride?: string;
  } | null>(null);
  const [groupMtmChart, setGroupMtmChart] = useState<GroupChartState | null>(null);
  const [includeBrokerage, setIncludeBrokerage] = useState(false);
  const [includeTaxes, setIncludeTaxes] = useState(false);
  const [brokerageRate, setBrokerageRate] = useState(0);
  const [brokerageRateType, setBrokerageRateType] = useState<"per_order" | "per_lot">("per_order");
  // control bar

  // ── Activation section
  const [activationTab, setActivationTab] = useState<ActivationTab>("strategies");
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [portfolios, setPortfolios] = useState<PortfolioItem[]>([]);
  const [activationSearch, setActivationSearch] = useState("");
  const [activationLoading, setActivationLoading] = useState(false);
  const [dayFilter, setDayFilter] = useState<number | null>(null); // 1=M 2=T 3=W 4=Th 5=F 6=Sa 0=Su
  const [activationPage, setActivationPage] = useState(1);
  const ACTIVATION_PAGE_SIZE = 15;
  const [openActionRowKey, setOpenActionRowKey] = useState<string | null>(null);
  const [configModalStrategyId, setConfigModalStrategyId] = useState<string | null>(null);
  const [setupModalStrategyId, setSetupModalStrategyId] = useState<string | null>(null);
  // Strategies tab edit icon -> /algo/strategy builder in a popup.
  const [editStrategyModalId, setEditStrategyModalId] = useState<string | null>(null);
  const [activatingStrategyId, setActivatingStrategyId] = useState<string | null>(null);
  // Strategies/Portfolios list: the row whose action buttons are shown —
  // tap a row to show them (no hover on mobile); desktop also shows on hover.
  const [openActivationRowId, setOpenActivationRowId] = useState<string | null>(null);
  const [analysisMenuOpen, setAnalysisMenuOpen] = useState(false);
  const [analysisSearch, setAnalysisSearch] = useState("");
  const [replayMenuOpen, setReplayMenuOpen] = useState(false);
  const [replaySearch, setReplaySearch] = useState("");

  // ── refs
  const executionMapRef    = useRef<Record<string, DeployedRecord>>({});
  const currentRecordsRef  = useRef<DeployedRecord[]>([]);
  const ltpSnapshotMapRef  = useRef<Record<string, LtpItem>>({});   // 'token:TOKEN' → LtpItem
  const brokerStaticMapRef = useRef<Record<string, BrokerEntry>>({});
  const mtmTimerRef        = useRef<number | null>(null);
  const renderPulseRef     = useRef<number | null>(null);
  const exOrdWsRef         = useRef<WebSocket | null>(null);
  const updWsRef           = useRef<WebSocket | null>(null);
  const exOrdReconnRef     = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updReconnRef       = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestListenTsRef  = useRef("");
  const userIdRef          = useRef(localStorage.getItem("user_id") ?? "");

  const allItems = useMemo(() => groups.flatMap(g => g.items), [groups]);

  // Deployed list filter — a broker card click shows only that broker's
  // strategies/portfolios; the sidebar "Total MTM" card clears it (all).
  // Same broker key the sidebar cards/MTM use (getBrokerName, lowercased).
  const [brokerFilter, setBrokerFilter] = useState<string | null>(null);
  const visibleGroups = useMemo(() => {
    if (!brokerFilter) return groups;
    return groups
      .map(g => ({ ...g, items: g.items.filter(i => getBrokerName(i).toLowerCase() === brokerFilter) }))
      .filter(g => g.items.length > 0);
  }, [groups, brokerFilter]);
  const filteredBrokerEntry = brokerFilter ? brokerEntries.find(e => e.key === brokerFilter) ?? null : null;
  // Items behind the Broker Settings row's "Total MTM" — the filtered
  // broker's only (all brokers when the sidebar "Total MTM" card is active).
  const visibleItems = useMemo(() => visibleGroups.flatMap(g => g.items), [visibleGroups]);
  const visibleMtm = visibleItems.reduce((sum, i) => sum + (pnlMap[i._id] ?? 0), 0);
  const analysisIndexOptions = useMemo(() => buildAnalysisIndexOptions(allItems), [allItems]);

  // Lock and Trail label value, from the broker state the backend saves to
  // the DB and pushes via the "broker-settings" socket message:
  //   - lock not reached yet  -> the configured lock profit, i.e. the floor
  //                              the lock will set once hit ("Lock and Trail (₹ 70)")
  //   - lock reached          -> the locked floor, which only ever moves up
  //                              ("₹ 70" at profit 100, "₹ 71" at 110, and it
  //                              stays ₹ 71 if profit falls back to 100/90).
  const bsDisplayLive = useMemo(() => {
    const bs = selectedBrokerEntry ? brokerSettingsCache[selectedBrokerEntry.brokerId] : undefined;
    const state = bs?.state;
    if (bsDisplay.trailing === "Lock and Trail") {
      if (state?.lock_activated) {
        return { ...bsDisplay, trailing: `Lock and Trail (${fmtRs(state.current_lock_floor ?? state.effective_sl)})` };
      }
      const lockProfit = bs?.lock_and_trail?.stop_loss_move;
      if (lockProfit != null) return { ...bsDisplay, trailing: `Lock and Trail (${fmtRs(lockProfit)})` };
    }
    return bsDisplay;
  }, [bsDisplay, selectedBrokerEntry, brokerSettingsCache]);

  // Strategies deployed stat is computed inside AlgoTradeStatsBar itself now, from
  // SubscriptionContext's algoTierBalances (balance_fast_forward = still-free slots) —
  // no separate per-page deploy-status fetch needed.

  // ── update title directly from refs (works even in background tabs) ─────
  const refreshTitleFromRefs = useCallback(() => {
    const ltp = ltpSnapshotMapRef.current;
    const recMap = executionMapRef.current;
    let totalPnl = 0;
    for (const rec of Object.values(recMap)) totalPnl += computeStrategyPnl(rec, ltp);
    const mtm = Math.round(totalPnl * 100) / 100;
    document.title = `${mtm >= 0 ? "▲" : "▼"} ${fmtMoney(mtm)} | Fast Forward`;
  }, []);

  // ── refresh all MTM from snapshot map ────────────────────────────────────
  const refreshMtm = useCallback(() => {
    const ltp = ltpSnapshotMapRef.current;
    const recMap = executionMapRef.current;
    const newPnl: Record<string, number> = {};
    const newGroupPnl: Record<string, number> = {};
    const newBrokerMtm: Record<string, number> = {};
    let totalPnl = 0, totalOpen = 0, totalCount = 0;

    for (const rid of Object.keys(recMap)) {
      const rec = recMap[rid];
      const pnl = computeStrategyPnl(rec, ltp);
      newPnl[rid] = pnl;
      const gid = rec.portfolio?.group_id ?? "";
      if (gid) newGroupPnl[gid] = (newGroupPnl[gid] ?? 0) + pnl;
      const bk = getBrokerName(rec).toLowerCase();
      newBrokerMtm[bk] = (newBrokerMtm[bk] ?? 0) + pnl;
      const openLegs = Array.isArray(rec.legs) ? rec.legs.filter(l => l && !l.exit_trade).length : (rec.open_legs_count ?? 0);
      totalOpen += openLegs; totalCount += 1;
    }
    for (const v of Object.values(newPnl)) totalPnl += v;

    const nextTotalMtm = Math.round(totalPnl * 100) / 100;
    const nextOpenPos = { open: totalOpen, total: totalCount };
    const nextBrokerEntries = Object.values(brokerStaticMapRef.current).map(e => ({ ...e, mtm: newBrokerMtm[e.key] ?? 0 }));

    setPnlMap(prev => sameNumberMap(prev, newPnl) ? prev : newPnl);
    setGroupPnlMap(prev => sameNumberMap(prev, newGroupPnl) ? prev : newGroupPnl);
    setTotalMtm(prev => prev === nextTotalMtm ? prev : nextTotalMtm);
    setOpenPos(prev => prev.open === nextOpenPos.open && prev.total === nextOpenPos.total ? prev : nextOpenPos);
    setBrokerEntries(prev => sameBrokerEntries(prev, nextBrokerEntries) ? prev : nextBrokerEntries);
  }, []);

  const scheduleMtmRefresh = useCallback(() => {
    if (mtmTimerRef.current) return;
    mtmTimerRef.current = window.requestAnimationFrame(() => {
      mtmTimerRef.current = null;
      refreshMtm();
    });
  }, [refreshMtm]);

  const scheduleRenderPulse = useCallback(() => {
    if (renderPulseRef.current) return;
    renderPulseRef.current = window.requestAnimationFrame(() => {
      renderPulseRef.current = null;
      setLtpRenderVersion((version) => version + 1);
    });
  }, []);

  const buildBrokerStaticMap = useCallback((records: DeployedRecord[]) => {
    const map: Record<string, BrokerEntry> = {};
    for (const rec of records) {
      const label = getBrokerName(rec); const bk = label.toLowerCase();
      if (!map[bk]) map[bk] = { key: bk, label, icon: getBrokerIcon(rec), brokerId: rec.broker ?? "", userId: rec.user_id ?? "", strategyCount: 0, openLegCount: 0, mtm: 0 };
      map[bk].strategyCount += 1;
      map[bk].openLegCount += Array.isArray(rec.legs) ? rec.legs.filter(l => l && !l.exit_trade).length : (rec.open_legs_count ?? 0);
    }
    brokerStaticMapRef.current = map;
  }, []);

  const applyRecords = useCallback((records: DeployedRecord[]) => {
    currentRecordsRef.current = records;
    for (const rec of records) {
      const rid = rec._id ?? rec.trade_id ?? ""; if (rid) executionMapRef.current[rid] = rec;
      if (!userIdRef.current && rec.user_id) userIdRef.current = rec.user_id;
    }
    buildBrokerStaticMap(records);
    startTransition(() => {
      setGroups(groupRecords(records));
      setLoadError("");
    });
    refreshMtm();
  }, [buildBrokerStaticMap, refreshMtm]);

  // ── process execute-orders message ────────────────────────────────────────
  const processExecOrds = useCallback((payload: Record<string, unknown>) => {
    if (payload.type === "runtime-risk") {
      const list = ((payload.data as Record<string, unknown>)?.risks ?? []) as RuntimeRiskDoc[];
      if (Array.isArray(list)) setRuntimeRisks(prev => { const n = { ...prev }; for (const r of list) if (r?._id) n[r._id] = r; return n; });
      return;
    }
    if (payload.type === "broker-settings") {
      const bsList = ((payload.data as Record<string, unknown>)?.brokers ?? []) as BrokerSettings[];
      if (Array.isArray(bsList)) setBrokerSettingsCache(prev => { const n = { ...prev }; for (const bs of bsList) { const bid = String(bs.broker_id ?? "").trim(); if (bid) n[bid] = bs; } return n; });
      return;
    }
    // Handle: { data: { records: [] } }  |  { data: [] }  |  { records: [] }  |  { data: singleRec }
    const d = payload.data as Record<string, unknown> | undefined;
    const allRecs: DeployedRecord[] = Array.isArray(payload.data) ? (payload.data as DeployedRecord[])
      : Array.isArray(d?.records) ? (d!.records as DeployedRecord[])
      : d?._id ? [d as unknown as DeployedRecord]
      : Array.isArray(payload.records) ? (payload.records as DeployedRecord[])
      : [];
    // The execute-orders socket is a per-user room shared across every open tab
    // (live-trade, forward-test, ...) — a broadcast for one activation_mode
    // reaches every tab's socket. Drop anything that isn't ours.
    const recs = allRecs.filter(rec => String(rec.activation_mode ?? "") === ACTIVATION_MODE);
    if (!recs.length) return;
    let needFull = false;
    for (const rec of recs) {
      const rid = String(rec._id ?? rec.trade_id ?? ""); if (!rid) continue;
      if (!userIdRef.current && rec.user_id) userIdRef.current = rec.user_id;
      const existing = executionMapRef.current[rid];
      const merged = mergeRecord(rec, existing);
      executionMapRef.current[rid] = merged;
      let found = false;
      currentRecordsRef.current = currentRecordsRef.current.map(r => { const id = String(r._id ?? r.trade_id ?? ""); if (id === rid) { found = true; return merged; } return r; });
      if (!found) {
        // Brand-new strategy/group — add to list and rebuild groups
        currentRecordsRef.current.push(merged);
        needFull = true;
      } else if (
        !existing ||
        existing.status !== rec.status ||
        existing.active_on_server !== rec.active_on_server ||
        existing.open_legs_count !== rec.open_legs_count
      ) {
        // Meaningful structural change — rebuild so badges/counts update
        needFull = true;
      }
      const t = rec.position_refresh_trigger ?? "";
      if (t === "cancel-deployment" || t === "squared-off") needFull = true;
    }
    if (needFull) {
      buildBrokerStaticMap(currentRecordsRef.current);
      startTransition(() => setGroups(groupRecords(currentRecordsRef.current)));
    }
    scheduleMtmRefresh();
  }, [buildBrokerStaticMap, scheduleMtmRefresh]);

  // ── process update/ltp message ─────────────────────────────────────────────
  const processUpd = useCallback((payload: Record<string, unknown>) => {
    const type = payload.type as string | undefined;
    if (type === "ltp_update") {
      const d = (payload.data as Record<string, unknown>) ?? {};
      // LTP comes as ARRAY of {token, ltp, underlying, option_type, ...}
      if (Array.isArray(d.ltp)) mergeLtpItems(d.ltp as LtpItem[], ltpSnapshotMapRef.current);
      if (Array.isArray(d.instrument_ltp)) mergeLtpItems(d.instrument_ltp as LtpItem[], ltpSnapshotMapRef.current);
      const ts = String(d.listen_timestamp ?? d.listen_time ?? "").trim();
      if (ts) latestListenTsRef.current = ts;
      refreshTitleFromRefs();
      scheduleRenderPulse();
      scheduleMtmRefresh(); return;
    }
    if (type === "runtime-risk") {
      const list = ((payload.data as Record<string, unknown>)?.risks ?? []) as RuntimeRiskDoc[];
      if (Array.isArray(list)) setRuntimeRisks(prev => { const n = { ...prev }; for (const r of list) if (r?._id) n[r._id] = r; return n; });
      return;
    }
    if (type === "broker-settings") {
      const bsList = ((payload.data as Record<string, unknown>)?.brokers ?? []) as BrokerSettings[];
      if (Array.isArray(bsList)) setBrokerSettingsCache(prev => { const n = { ...prev }; for (const bs of bsList) { const bid = String(bs.broker_id ?? "").trim(); if (bid) n[bid] = bs; } return n; });
      return;
    }
    if (type === "update") {
      const positions = ((payload.data as Record<string, unknown>)?.open_positions as Array<Record<string, unknown>>) ?? [];
      for (const pos of positions) {
        const tid = String(pos.trade_id ?? ""), lid = String(pos.leg_id ?? "");
        if (!tid || !lid || !executionMapRef.current[tid]) continue;
        for (const leg of executionMapRef.current[tid].legs ?? []) {
          if (String(leg.leg_id ?? leg.id ?? "") !== lid) continue;
          if (pos.current_price != null) { leg.last_saw_price = Number(pos.current_price); leg.ltp = Number(pos.current_price); }
        }
      }
      refreshTitleFromRefs();
      scheduleRenderPulse();
      scheduleMtmRefresh();
    }
  }, [scheduleMtmRefresh, refreshTitleFromRefs, scheduleRenderPulse]);

  // ── fetch portfolios ───────────────────────────────────────────────────────
  const fetchPortfolios = useCallback(async () => {
    // TODO: re-enable after testing
    // if (fetchInFlightRef.current) return;
    // fetchInFlightRef.current = true;
    // try {
    //   const res = await fetch(`${API_BASE}/executions?environment=${EXEC_ENV}&is_signal=false&trade_status=1`);
    //   if (!res.ok) throw new Error(`HTTP ${res.status}`);
    //   const data = await res.json();
    //   applyRecords(Array.isArray(data.records) ? data.records : []);
    // } catch (err) { setLoadError("Unable to load deployed portfolios. Retrying…"); console.error("[FastForward] fetch:", err); }
    // finally { fetchInFlightRef.current = false; }
  }, [applyRecords]);

  // ── keep latest handlers in refs so socket callbacks never go stale ───────
  const processExecOrdsRef = useRef(processExecOrds);
  const processUpdRef      = useRef(processUpd);
  const tokenRef           = useRef(token);
  useEffect(() => { processExecOrdsRef.current = processExecOrds; }, [processExecOrds]);
  useEffect(() => { processUpdRef.current      = processUpd;       }, [processUpd]);
  useEffect(() => { tokenRef.current           = token;            }, [token]);

  useEffect(() => {
    const id = window.setInterval(() => {
      refreshTitleFromRefs();
      refreshMtm();
      setLtpRenderVersion((version) => version + 1);
    }, 500);
    return () => window.clearInterval(id);
  }, [refreshMtm, refreshTitleFromRefs]);

  // ── sockets  (stable deps = [] — guards prevent duplicate connections) ────
  const connectExecOrds = useCallback(() => {
    // Auth token hasn't loaded from storage yet (AuthContext starts as null
    // and restores it in its own effect) — connecting now would send an
    // empty auth frame, the backend closes with 4401, and the deployed
    // list silently never populates. Skip; the token-watch effect below
    // retries as soon as a token is available.
    if (!tokenRef.current) return;
    const cur = exOrdWsRef.current;
    // Already connecting (0) or open (1) → do nothing
    if (cur && (cur.readyState === WebSocket.CONNECTING || cur.readyState === WebSocket.OPEN)) return;
    const ws = new WebSocket(buildWsUrl("execute-orders"));
    exOrdWsRef.current = ws;
    ws.onopen = () => {
      setSocketStatus("connected");
      ws.send(JSON.stringify({ type: "auth", token: tokenRef.current }));
      ws.send(JSON.stringify({ activation_mode: ACTIVATION_MODE, status: ACTIVATION_MODE, autoload: false, reason: "subscribe" }));
    };
    ws.onmessage = e => { let p: Record<string, unknown>; try { p = JSON.parse(e.data); } catch { return; } processExecOrdsRef.current(p); };
    ws.onclose  = (event) => {
      // Stale socket (replaced or cleaned up) — do not reconnect
      if (exOrdWsRef.current !== ws) return;
      setSocketStatus("disconnected");
      // 4401 = the backend's _ws_authenticate rejected the token itself (present but
      // expired/invalid, not just missing — the !tokenRef.current guard above only
      // catches the empty case) — retrying with the same bad token every second forever
      // just hammers the server with an endless connect/reject loop. forceLogout() is the
      // one already-built, project-wide handler for exactly this (see its own comment in
      // authGuard.ts).
      if (event.code === 4401) { forceLogout(); return; }
      if (exOrdReconnRef.current) clearTimeout(exOrdReconnRef.current);
      exOrdReconnRef.current = setTimeout(connectExecOrds, 1000);
    };
    ws.onerror  = () => setSocketStatus("error");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const connectUpd = useCallback(() => {
    if (!tokenRef.current) return;
    const cur = updWsRef.current;
    if (cur && (cur.readyState === WebSocket.CONNECTING || cur.readyState === WebSocket.OPEN)) return;
    const ws = new WebSocket(buildWsUrl("update"));
    updWsRef.current = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token: tokenRef.current }));
      ws.send(JSON.stringify({ activation_mode: ACTIVATION_MODE, status: ACTIVATION_MODE, autoload: false, reason: "subscribe" }));
    };
    ws.onmessage = e => {
      let p: Record<string, unknown>; try { p = JSON.parse(e.data); } catch { return; }
      if (p.type === "connection_established") { setSocketStatus("connected"); ws.send(JSON.stringify({ activation_mode: ACTIVATION_MODE, status: ACTIVATION_MODE, autoload: false, reason: "connection_established" })); return; }
      if (p.type === "subscription_ack") { setSocketStatus("connected"); return; }
      processUpdRef.current(p);
    };
    ws.onclose = (event) => {
      // Stale socket (replaced or cleaned up) — do not reconnect
      if (updWsRef.current !== ws) return;
      // 4401 = the backend's _ws_authenticate rejected the token — see connectExecOrds'
      // matching comment above.
      if (event.code === 4401) { forceLogout(); return; }
      if (updReconnRef.current) clearTimeout(updReconnRef.current);
      updReconnRef.current = setTimeout(connectUpd, 1000);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps


  // ── broker settings computed values ───────────────────────────────────────
  const chargeTrades = useMemo(() => buildAllChargeTrades(allItems), [allItems]);
  const brokerageTotal = useMemo(() => includeBrokerage ? calcBtBrokerage(chargeTrades, brokerageRate, brokerageRateType) : 0, [includeBrokerage, chargeTrades, brokerageRate, brokerageRateType]);
  const taxAgg = useMemo(() => includeTaxes ? calcBtTaxes(chargeTrades) : ZERO_TAX, [includeTaxes, chargeTrades]);
  const netDebitCredit = useMemo(() => allItems.reduce((total, rec) => {
    const openLegs = (rec.legs ?? []).filter(l => l && Number(l.status) === 1);
    return openLegs.reduce((s, leg) => {
      const ePrice = Number(leg.entry_trade?.price ?? leg.entry_trade?.trigger_price ?? 0) || 0;
      const qty = (Number(leg.quantity) || 0) * (Number(leg.lot_size) || 1);
      const isSell = String(leg.position ?? "").toLowerCase().includes("sell");
      return isSell ? s + ePrice * qty : s - ePrice * qty;
    }, total);
  }, 0), [allItems]);

  // ── broker settings handlers ──────────────────────────────────────────────
  function syncBsDisplay(m: BsModalState) {
    const sl = m.stopLossOpen ? m.stopLoss : null;
    const tgt = m.targetOpen ? m.target : null;
    let trailing = "-";
    if (m.trailingOpen) {
      if (m.trailingTab === "lock") trailing = "Lock";
      else if (m.trailingTab === "lock-trail") trailing = "Lock and Trail";
      else trailing = "Trail Stop Loss";
    }
    setBsDisplay({ stopLoss: sl, target: tgt, trailing });
  }

  const fetchBrokerModalState = useCallback(async (entry: BrokerEntry): Promise<BsModalState> => {
    const userId = entry.userId || userIdRef.current;
    const brokerId = entry.brokerId;
    let next: BsModalState = { ...DEFAULT_MODAL };
    if (!userId || !brokerId) { syncBsDisplay(next); return next; }
    setBsLoadingModal(true);
    try {
      const r = await authFetch(`${API_BASE}/get_broker_stoploss_settings/${encodeURIComponent(userId)}/${encodeURIComponent(brokerId)}/${ACTIVATION_MODE}`);
      if (r.ok) {
        const data = await r.json();
        if (data?.found && data?.settings) next = settingsToModal(data.settings);
      }
    } catch { /* use defaults */ }
    finally { setBsLoadingModal(false); }
    // Always sync the visible card — falls back to DEFAULT_MODAL ("-") when
    // this broker has no saved settings, instead of leaving the previously
    // selected broker's values on screen.
    syncBsDisplay(next);
    return next;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Broker SL/Target/Lock/Trail hit -> backend disables AND empties the
  // saved settings and pushes "broker-settings" (settings_active false):
  // blank the Broker Settings card/modal right away instead of showing the
  // spent values until the next manual re-select.
  // Only on the active -> inactive transition (a hit), never while the user
  // is editing in the modal — the socket re-pushes broker-settings often,
  // and resetting on every push wiped the form mid-edit.
  const selectedBrokerSettings = selectedBrokerEntry ? brokerSettingsCache[selectedBrokerEntry.brokerId] : undefined;
  const prevSettingsActiveRef = useRef<{ brokerId: string; active: boolean } | null>(null);
  useEffect(() => {
    const brokerId = selectedBrokerEntry?.brokerId ?? "";
    const active = selectedBrokerSettings?.settings_active;
    const prev = prevSettingsActiveRef.current;
    if (active === undefined) return;
    prevSettingsActiveRef.current = { brokerId, active };
    if (prev && prev.brokerId === brokerId && prev.active && !active && !bsModalOpen) {
      syncBsDisplay(DEFAULT_MODAL);
      setBsModal({ ...DEFAULT_MODAL });
    }
  }, [selectedBrokerSettings]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectBroker = useCallback(async (entry: BrokerEntry) => {
    setSelectedBrokerEntry(entry);
    try { localStorage.setItem(SELECTED_BROKER_STORAGE_KEY, entry.key); } catch { /* storage unavailable */ }
    const next = await fetchBrokerModalState(entry);
    setBsModal(next);
  }, [fetchBrokerModalState]);

  const openBrokerSettings = useCallback(async () => {
    const entry = selectedBrokerEntry ?? brokerEntries[0];
    if (!entry) return;
    setSelectedBrokerEntry(entry);
    const next = await fetchBrokerModalState(entry);
    setBsModal(next);
    setBsModalOpen(true);
  }, [selectedBrokerEntry, brokerEntries, fetchBrokerModalState]);

  const saveBrokerSettings = useCallback(async () => {
    setBsSaving(true);
    const entry = selectedBrokerEntry ?? brokerEntries[0];
    const userId = entry?.userId || userIdRef.current;
    const brokerId = entry?.brokerId ?? "";
    const m = bsModal;
    const payload: Record<string, unknown> = { ...modalToSettings(m), activation_mode: ACTIVATION_MODE };
    if (userId) payload.user_id = userId;
    if (brokerId) payload.broker = brokerId;
    try {
      const res = await authFetch(`${API_BASE}/broker-stoploss-settings/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) {
        // 400 = refused by the engine (e.g. Stop Loss already crossed by the
        // broker's overall MTM); its `detail` says why.
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.detail === "string" ? body.detail : `HTTP ${res.status}`);
      }
    } catch (e) {
      // Keep the modal open so the user can retry — a silently dropped save
      // left the broker's settings disabled with no sign anything went wrong.
      console.error("[BrokerSettings] save failed:", e);
      alert(`Broker settings save failed (${e instanceof Error ? e.message : "network error"}). Please try again.`);
      setBsSaving(false);
      return;
    }
    syncBsDisplay(m);
    setBsModalOpen(false);
    setBsSaving(false);
  }, [bsModal, brokerEntries, selectedBrokerEntry]); // eslint-disable-line react-hooks/exhaustive-deps


  // ── per-strategy / per-portfolio runtime risk ─────────────────────────────
  const loadRuntimeRisks = useCallback(async () => {
    try {
      const res = await authFetch(`${API_BASE}/runtime-risk/list`);
      if (!res.ok) return;
      const data = await res.json();
      const map: Record<string, RuntimeRiskDoc> = {};
      for (const r of (Array.isArray(data?.risks) ? data.risks : []) as RuntimeRiskDoc[]) if (r?._id) map[r._id] = r;
      setRuntimeRisks(map);
    } catch { /* keep the last known */ }
  }, []);

  useEffect(() => { if (token) loadRuntimeRisks(); }, [token, loadRuntimeRisks]);

  // ── Portfolio Auto Activate (algo-2_0 /algo/auto-activation) ─────────────
  // Enabled portfolios are activated by the backend every day at 5:31 PM IST
  // with the strategies scheduled for that day (services/auto_activation.py).
  interface AutoActivationDoc {
    target_type?: "portfolio" | "strategy"; target_id?: string; portfolio_id?: string; strategy_id?: string;
    enabled?: boolean; broker_scope_id?: string; portfolio_qty?: number; qty_multiplier?: number; slippage_pct?: number;
    excluded_strategy_ids?: string[];
    last_run_date?: string; last_result?: { ok?: number; failed?: number; skipped?: number };
  }
  const [autoActivations, setAutoActivations] = useState<Record<string, AutoActivationDoc>>({});
  const [autoTargetPortfolioId, setAutoTargetPortfolioId] = useState<string | null>(null);
  // Short non-blocking confirmation after enable/update (instead of alert()).
  const [autoNotice, setAutoNotice] = useState("");
  useEffect(() => {
    if (!autoNotice) return;
    const t = window.setTimeout(() => setAutoNotice(""), 5000);
    return () => window.clearTimeout(t);
  }, [autoNotice]);
  // When the next automatic activation happens (backend runs at 17:31 IST).
  const nextAutoRunLabel = (cfg: AutoActivationDoc) => {
    const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
    const today = ist.toISOString().slice(0, 10);
    const pastRunTime = ist.getUTCHours() * 60 + ist.getUTCMinutes() >= 17 * 60 + 31;
    return cfg.last_run_date === today || pastRunTime ? "Tomorrow 5:31 PM" : "Today 5:31 PM";
  };
  const autoTooltip = (cfg: AutoActivationDoc) => {
    const r = cfg.last_result;
    return `Auto activates every day at 5:31 PM IST with that day's strategies.`
      + (cfg.last_run_date ? `\nLast run ${cfg.last_run_date}: ${r?.ok ?? 0} activated, ${r?.failed ?? 0} failed, ${r?.skipped ?? 0} not scheduled.` : "\nNot run yet.");
  };
  const loadAutoActivations = useCallback(async () => {
    try {
      const res = await authFetch(`${API_BASE}/auto-activation/list?activation_mode=${encodeURIComponent(ACTIVATION_MODE)}`);
      if (!res.ok) return;
      const data = await res.json() as { items?: AutoActivationDoc[] };
      const map: Record<string, AutoActivationDoc> = {};
      for (const d of data.items ?? []) {
        const id = d.target_id ?? d.portfolio_id ?? d.strategy_id ?? "";
        if (d.enabled && id) map[id] = d;
      }
      setAutoActivations(map);
    } catch { /* keep the last known */ }
  }, []);
  useEffect(() => { if (token) loadAutoActivations(); }, [token, loadAutoActivations]);

  const enableAutoActivation = useCallback(async (sel: PortfolioActivationSelection) => {
    try {
      const res = await authFetch(`${API_BASE}/auto-activation/save`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portfolio_id: sel.portfolioId, activation_mode: ACTIVATION_MODE, broker_scope_id: sel.broker._id,
          slippage_pct: sel.slippagePct, portfolio_qty: sel.portfolioQty,
          strategy_qty: Object.fromEntries(sel.allStrategies.map(r => [r.id, r.qty_multiplier])),
          // Unticked rows are left out of every day's auto activation.
          excluded_strategy_ids: sel.allStrategies.filter(r => !sel.strategies.some(t => t.id === r.id)).map(r => r.id),
        }),
      });
      const data = await res.json().catch(() => ({})) as { detail?: string };
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setAutoTargetPortfolioId(null);
      await loadAutoActivations();
      setAutoNotice(`Auto Activation ON for "${sel.portfolioName}" — it is not activated now; it activates every day at 5:31 PM IST with that day's strategies.`);
    } catch (e) {
      alert(`Auto Activate failed (${e instanceof Error ? e.message : "network error"}).`);
    }
  }, [loadAutoActivations]);

  // Single-strategy Auto Activate (Strategies tab).
  const [autoTargetStrategy, setAutoTargetStrategy] = useState<{ id: string; name: string } | null>(null);
  const enableStrategyAutoActivation = useCallback(async (settings: StrategyAutoActivationSettings) => {
    if (!autoTargetStrategy) return;
    const res = await authFetch(`${API_BASE}/auto-activation/save`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ strategy_id: autoTargetStrategy.id, activation_mode: ACTIVATION_MODE, ...settings }),
    });
    const data = await res.json().catch(() => ({})) as { detail?: string };
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    setAutoTargetStrategy(null);
    await loadAutoActivations();
    setAutoNotice(`Auto Activation ON for "${autoTargetStrategy.name}" — it is not activated now; it activates at 5:31 PM IST on its execution days.`);
  }, [autoTargetStrategy, loadAutoActivations]);

  const disableAutoActivation = useCallback(async (targetType: "portfolio" | "strategy", targetId: string, name: string) => {
    if (!window.confirm(`Turn off Auto Activate for "${name}"?`)) return;
    try {
      const res = await authFetch(`${API_BASE}/auto-activation/disable`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [targetType === "portfolio" ? "portfolio_id" : "strategy_id"]: targetId, activation_mode: ACTIVATION_MODE }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await loadAutoActivations();
    } catch (e) {
      alert(`Could not turn off Auto Activate (${e instanceof Error ? e.message : "network error"}).`);
    }
  }, [loadAutoActivations]);

  const openRiskSettings = useCallback((scope: RiskScope, id: string, name: string) => {
    const existing = runtimeRisks[`${scope}:${id}`];
    setRiskModal(existing?.status === "ACTIVE" ? settingsToModal(existing.settings) : { ...DEFAULT_MODAL });
    setRiskTarget({ scope, id, name });
  }, [runtimeRisks]);

  const saveRiskSettings = useCallback(async () => {
    if (!riskTarget) return;
    setRiskSaving(true);
    try {
      const res = await authFetch(`${API_BASE}/runtime-risk/save`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: riskTarget.scope, target_id: riskTarget.id, name: riskTarget.name, ...modalToSettings(riskModal) }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { detail?: string }).detail || `HTTP ${res.status}`);
      }
      await loadRuntimeRisks();
      setRiskTarget(null);
    } catch (e) {
      alert(`Risk settings save failed (${e instanceof Error ? e.message : "network error"}). Please try again.`);
    } finally {
      setRiskSaving(false);
    }
  }, [riskTarget, riskModal, loadRuntimeRisks]);

  // titleOverride: header text for the Total MTM graph (broker name / all
  // brokers) instead of the first record's group name.
  const handleGroupMtmGraph = useCallback(async (records: DeployedRecord[], currentMtmOverride?: number, titleOverride?: string) => {
    const validRecords = records.filter(rec => Array.isArray(rec.legs) && rec.legs.some(leg => leg.entry_trade));
    const legTokens = [...new Set(validRecords.flatMap(rec => (rec.legs ?? []).map(leg => String(leg.token ?? "").trim()).filter(Boolean)))];
    if (!legTokens.length) return;
    const candle = latestListenTsRef.current || nowIsoTs();
    const underlying = String(validRecords[0]?.ticker ?? validRecords[0]?.legs?.find(l => l.underlying)?.underlying ?? "NIFTY").trim().toUpperCase();
    // One combined tokens= list (legs + underlying), one call — same
    // contract as prices.algotest.in/historical?tokens=...&start_dt=...&end_dt=...
    const allTokens = [...legTokens, underlying];
    setGroupMtmOpen(true);
    setGroupMtmLoading(true);
    setGroupMtmError("");
    setGroupMtmChart(null);
    try {
      const todayDatePart = candle.slice(0, 10);
      const windowConfig = await getMtmWindowConfig();
      let startDt: string;
      let endDt: string;
      if (isCryptoRecordSet(validRecords)) {
        // Crypto trades 24/7: rolling last 24h up to now (true UTC). The
        // fixed 17:31→17:29 UTC config window ended at 17:29 UTC (22:59
        // IST), so anything entered after that showed an empty graph until
        // the next UTC day. Extended back to the earliest entry below.
        const nowMs = Date.now();
        startDt = new Date(nowMs - 24 * 3600 * 1000).toISOString().slice(0, 16);
        endDt = new Date(nowMs).toISOString().slice(0, 16);
      } else {
        // True UTC (03:46 = 09:16 IST market open + 1min buffer), matching
        // mtm_window_config.py's default and /mtm/historical-data's contract
        // — this fallback only fires if /mtm/window-config itself failed.
        const startHhmm = windowConfig?.nse.start_hhmm ?? "03:46";
        startDt = `${todayDatePart}T${startHhmm}`;
        endDt = candle; // still show progress up to "now" intraday, same as before
      }
      // Group MTM must start from whichever strategy in the group entered
      // FIRST, not the configured session-open default — a group's earliest
      // leg entering before that default (e.g. 09:11 when the default is
      // 09:16) would otherwise have its own opening minutes silently never
      // fetched at all, making the graph start later than the strategy
      // actually did. Extend the window back (never forward) to cover it.
      const earliestEntryTs = validRecords
        .flatMap(rec => rec.legs ?? [])
        .map(leg => String(leg.entry_trade?.traded_timestamp ?? leg.entry_trade?.trigger_timestamp ?? "").replace(" ", "T").slice(0, 16))
        .filter(Boolean)
        .sort()[0];
      if (earliestEntryTs && earliestEntryTs < startDt) {
        startDt = earliestEntryTs;
      }
      const histRes = await authFetch(`${API_BASE}/mtm/historical-data?tokens=${encodeURIComponent(allTokens.join(","))}&start_dt=${encodeURIComponent(startDt)}&end_dt=${encodeURIComponent(endDt)}`);
      if (!histRes.ok) throw new Error(`MTM API error ${histRes.status}`);
      const histData: Record<string, MtmHistoricalEntry> = await histRes.json();
      groupMtmLastFetchRef.current = { records: validRecords, histData, currentMtmOverride, titleOverride };
      setGroupMtmShowUsd(false); // reset to the ₹ default on every fresh open
      const nextChart = buildForwardGroupChartState(validRecords, histData, histData, currentMtmOverride, false);
      setGroupMtmChart(titleOverride ? { ...nextChart, title: titleOverride } : nextChart);
    } catch (e: unknown) {
      setGroupMtmError(e instanceof Error ? e.message : "Failed to load group MTM graph data");
    } finally {
      setGroupMtmLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Recomputes the already-open Group MTM chart in the other currency —
  // reuses the cached fetch (no new API call, history data doesn't change,
  // only which currency the crypto legs' PnL is expressed in).
  const handleToggleGroupMtmCurrency = useCallback(() => {
    const cached = groupMtmLastFetchRef.current;
    if (!cached) return;
    setGroupMtmShowUsd(prev => {
      const next = !prev;
      const nextChart = buildForwardGroupChartState(cached.records, cached.histData, cached.histData, cached.currentMtmOverride, next);
      setGroupMtmChart(cached.titleOverride ? { ...nextChart, title: cached.titleOverride } : nextChart);
      return next;
    });
  }, []);

  // ── fetch activation data (strategies / portfolios list) ──────────────────
  const fetchActivationData = useCallback(async (tab: ActivationTab) => {
    if (tab !== "strategies" && tab !== "portfolios") return;
    setActivationLoading(true);
    try {
      const url = tab === "portfolios"
        ? `${API_BASE}/portfolio/list`
        : `${API_BASE}/strategy/list-with-status?activation_mode=${encodeURIComponent(ACTIVATION_MODE)}`;
      const res = await authFetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (tab === "portfolios") {
        setPortfolios(Array.isArray(data?.portfolios) ? data.portfolios : []);
      } else {
        setStrategies(Array.isArray(data?.strategies) ? data.strategies : []);
      }
    } catch (err) {
      console.error("[Activation] fetch error:", err);
    } finally {
      setActivationLoading(false);
    }
  }, [token]);

  // AuthContext's token starts as null and is restored (from storage) in its
  // own effect after mount. If that restore lands after this page's mount
  // effect already tried to connect, connectExecOrds/connectUpd above just
  // no-op (no token yet) — this effect re-fires the connect attempt the
  // moment a real token shows up, instead of waiting for the 1s onclose
  // reconnect timer (which never even starts since nothing was opened).
  useEffect(() => {
    if (!token) return;
    connectExecOrds();
    connectUpd();
  }, [token, connectExecOrds, connectUpd]);

  // ── lifecycle — runs exactly once on mount ─────────────────────────────────
  useEffect(() => {
    // Connect sockets first, then fetch (so we don't miss any events)
    connectExecOrds();
    connectUpd();
    fetchPortfolios();
    fetchActivationData("strategies");
    const poll = setInterval(fetchPortfolios, POLL_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        connectExecOrds();
        connectUpd();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(poll);
      if (mtmTimerRef.current)    cancelAnimationFrame(mtmTimerRef.current);
      if (renderPulseRef.current) cancelAnimationFrame(renderPulseRef.current);
      if (exOrdReconnRef.current) clearTimeout(exOrdReconnRef.current);
      if (updReconnRef.current)   clearTimeout(updReconnRef.current);
      // Null refs before closing so onclose guards skip reconnect
      const exOrd = exOrdWsRef.current; exOrdWsRef.current = null; exOrd?.close();
      const upd = updWsRef.current;     updWsRef.current   = null; upd?.close();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // auto-select when entries first appear — the broker picked last time
  // (survives a page reload), else the first one.
  useEffect(() => {
    if (brokerEntries.length > 0 && !selectedBrokerEntry) {
      let savedKey: string | null = null;
      try { savedKey = localStorage.getItem(SELECTED_BROKER_STORAGE_KEY); } catch { /* storage unavailable */ }
      selectBroker(brokerEntries.find(e => e.key === savedKey) ?? brokerEntries[0]);
    }
  }, [brokerEntries]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleGroup = (gid: string) => setExpandedGroups(p => { const n = new Set(p); n.has(gid) ? n.delete(gid) : n.add(gid); return n; });
  const toggleDetails = (sid: string) => setExpandedDetails(p => { const n = new Set(p); n.has(sid) ? n.delete(sid) : n.add(sid); return n; });
  const toggleActionRow = (rowKey: string) => setOpenActionRowKey(prev => prev === rowKey ? null : rowKey);

  // ── Confirm modal state ───────────────────────────────────────────────────
  const [confirmModal, setConfirmModal] = useState<{
    type: "squared-off" | "cancel-deployment" | "overall-squared-off";
    strategy_id: string;
    group_id: string;
  } | null>(null);

  // ── Send square-off / cancel-deployment via execute-orders socket ─────────
  const sendDeploymentAction = useCallback((
    type: "squared-off" | "cancel-deployment" | "overall-squared-off",
    strategyId: string,
    groupId: string
  ) => {
    if (exOrdWsRef.current?.readyState !== WebSocket.OPEN) {
      console.warn("[FastForward] execute-orders socket not open");
      return;
    }
    const wsType = type === "overall-squared-off" ? "squared-off" : type;
    const payload: Record<string, string> = {
      type: wsType,
      strategy_id: strategyId,
      group_id: groupId,
    };
    if (type === "squared-off" || type === "overall-squared-off") {
      payload.listen_timestamp = latestListenTsRef.current || nowIsoTs();
    }
    if (userIdRef.current) payload.user_id = userIdRef.current;
    exOrdWsRef.current.send(JSON.stringify(payload));
  }, []);

  // Archive: hide squared-off strategies (one card, or every member of a
  // portfolio card) from this page for good — backend marks them archived so
  // the next load skips them too (algo-2_0 POST /algo/execute-orders/archive).
  // Their P&L leaves every MTM total (strategy / group / broker / page) too.
  const archiveRecords = useCallback(async (ids: string[], label: string) => {
    const clean = ids.filter(Boolean);
    if (!clean.length || !window.confirm(`Archive ${label}? It will be removed from this page.`)) return;
    try {
      const res = await authFetch(`${API_BASE}/execute-orders/archive`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strategy_ids: clean }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json().catch(() => ({})) as { skipped_running?: string[] };
      const stillRunning = new Set(data.skipped_running ?? []);
      const gone = new Set(clean.filter(id => !stillRunning.has(id)));
      currentRecordsRef.current = currentRecordsRef.current.filter(r => !gone.has(String(r._id ?? r.trade_id ?? "")));
      for (const id of gone) delete executionMapRef.current[id];
      buildBrokerStaticMap(currentRecordsRef.current);
      startTransition(() => setGroups(groupRecords(currentRecordsRef.current)));
      scheduleMtmRefresh();
    } catch (e) {
      alert(`Archive failed (${e instanceof Error ? e.message : "network error"}). Please try again.`);
    }
  }, [buildBrokerStaticMap, scheduleMtmRefresh]);

  const totalMtmColor = totalMtm >= 0 ? "text-emerald-500" : "text-red-500";
  const groupChartIsCrypto = isCryptoUnderlying(groupMtmChart?.ticker ?? "NIFTY");
  const groupShowSpot = groupMtmShowIndex;
  const groupTicker = groupMtmChart?.ticker ?? "NIFTY";

  useEffect(() => {
    const mtm = Math.round(Object.values(pnlMap).reduce((s, v) => s + v, 0) * 100) / 100;
    document.title = `${mtm >= 0 ? "▲" : "▼"} ${fmtMoney(mtm)} | Fast Forward`;
    return () => { document.title = "Fast Forward | Algo Trade"; };
  }, [pnlMap]);

  // ── filtered activation items ─────────────────────────────────────────────
  const filteredActivationItems: (StrategyItem | PortfolioItem)[] = (() => {
    const q = activationSearch.trim().toLowerCase();
    const list: (StrategyItem | PortfolioItem)[] = activationTab === "portfolios" ? portfolios : strategies;
    return list.filter(item => {
      if (q && !(item.name ?? "").toLowerCase().includes(q)) return false;
      if (dayFilter !== null && activationTab === "strategies") {
        const days = (item as StrategyItem).execution_days ?? [1, 2, 3, 4, 5];
        if (!days.includes(dayFilter)) return false;
      }
      return true;
    });
  })();

  const activationTotalPages = Math.max(1, Math.ceil(filteredActivationItems.length / ACTIVATION_PAGE_SIZE));
  const activationPageSafe = Math.min(activationPage, activationTotalPages);
  const paginatedActivationItems = filteredActivationItems.slice(
    (activationPageSafe - 1) * ACTIVATION_PAGE_SIZE,
    activationPageSafe * ACTIVATION_PAGE_SIZE,
  );

  useEffect(() => {
    setActivationPage(1);
  }, [activationTab, activationSearch, dayFilter]);

  const openAnalysisPortfolio = useCallback((portfolioId: string, isCrypto: boolean) => {
    const pid = String(portfolioId ?? "").trim();
    if (!pid) return;
    // Crypto has its own purpose-built analyse page (AnalyseCryptoPaperTrade.tsx,
    // routed via /analyse-crypto/:entityType/:entityId) with real Delta Exchange
    // chain/spot-price fetching — NSE's AnalysePaperTrade.tsx has none.
    const base = isCrypto ? "/analyse-crypto" : "/analyse";
    window.open(`${base}/portfolio/${encodeURIComponent(pid)}`, "_blank");
  }, []);

  const openAnalysisGroup = useCallback((groupId: string, isCrypto: boolean) => {
    const gid = String(groupId ?? "").trim();
    if (!gid) return;
    const base = isCrypto ? "/analyse-crypto" : "/analyse";
    window.open(`${base}/group/${encodeURIComponent(gid)}`, "_blank");
  }, []);

  const openReplayPortfolio = useCallback((portfolioId: string, isCrypto: boolean) => {
    const pid = String(portfolioId ?? "").trim();
    if (!pid) return;
    // Crypto's Bar Replay is its own page (ReplayNewGroup.tsx/CryptoReplayView.tsx,
    // routed via /crypto_replay/:entityType/:entityId) — its timeline crosses
    // midnight (17:31→17:29 next day) and drives a crypto-specific leg view,
    // neither of which BarReplay.tsx's NSE-only /replay page supports.
    const base = isCrypto ? "/crypto_replay" : "/replay";
    window.open(`${base}/portfolio/${encodeURIComponent(pid)}`, "_blank");
  }, []);

  const openReplayGroup = useCallback((groupId: string, isCrypto: boolean) => {
    const gid = String(groupId ?? "").trim();
    if (!gid) return;
    const base = isCrypto ? "/crypto_replay" : "/replay";
    window.open(`${base}/group/${encodeURIComponent(gid)}`, "_blank");
  }, []);

  const handleTotalAnalysisClick = useCallback(() => {
    if (analysisIndexOptions.length <= 1) {
      openAnalysisPortfolio(getCommonTradeGroupPortfolioId(allItems), isCryptoRecordSet(allItems));
      setAnalysisMenuOpen(false);
      setAnalysisSearch("");
      return;
    }
    setAnalysisMenuOpen(prev => {
      const next = !prev;
      if (!next) setAnalysisSearch("");
      return next;
    });
  }, [allItems, analysisIndexOptions, openAnalysisPortfolio]);

  const handleSelectAnalysisOption = useCallback((option: AnalysisIndexOption) => {
    openAnalysisPortfolio(option.tradePortfolioId, isCryptoUnderlying(option.key));
    setAnalysisMenuOpen(false);
    setAnalysisSearch("");
  }, [openAnalysisPortfolio]);

  const handleTotalReplayClick = useCallback(() => {
    if (analysisIndexOptions.length <= 1) {
      openReplayPortfolio(getCommonTradeGroupPortfolioId(allItems), isCryptoRecordSet(allItems));
      setReplayMenuOpen(false);
      setReplaySearch("");
      return;
    }
    setReplayMenuOpen(prev => {
      const next = !prev;
      if (!next) setReplaySearch("");
      return next;
    });
  }, [allItems, analysisIndexOptions, openReplayPortfolio]);

  const handleSelectReplayOption = useCallback((option: AnalysisIndexOption) => {
    openReplayPortfolio(option.tradePortfolioId, isCryptoUnderlying(option.key));
    setReplayMenuOpen(false);
    setReplaySearch("");
  }, [openReplayPortfolio]);

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      <style>{`
        .apx-tooltip-no-pointer{pointer-events:none!important;}
      `}</style>
      <PageMeta title="Fast Forward | Algo Trade" description="Live deployed fast-forward portfolios" />

      {/* MTM Historical Graph Modal */}
      {mtmGraphOpen && (() => {
        const allLegs = mtmGraphLegs;
        const hist = mtmGraphData ?? {};
        const tsSet = new Set<string>();
        for (const e of Object.values(hist)) e.timestamp.forEach(t => tsSet.add(t));
        const timestamps = [...tsSet].sort();
        const closeAt: Record<string, Record<string, number>> = {};
        for (const [tk, e] of Object.entries(hist)) { closeAt[tk] = {}; e.timestamp.forEach((t, i) => { closeAt[tk][t] = e.close[i]; }); }
        const mtmValues = timestamps.map(ts => {
          let total = 0;
          for (const leg of allLegs) {
            const tk = String(leg.token ?? "").trim(); if (!tk || !closeAt[tk]) continue;
            const entryTs = (leg.entry_trade?.traded_timestamp ?? leg.entry_trade?.trigger_timestamp ?? "").slice(0, 19);
            const exitTs  = (leg.exit_trade?.traded_timestamp  ?? leg.exit_trade?.trigger_timestamp  ?? "").slice(0, 19);
            if (entryTs && ts < entryTs) continue;
            const entryPx = Number(leg.entry_trade?.price ?? 0);
            const exitPx  = Number(leg.exit_trade?.price  ?? 0);
            const qty = (Number(leg.quantity) || 0) * (Number(leg.lot_size) || 1);
            const isSell = String(leg.position ?? "").toLowerCase().includes("sell");
            if (!entryPx || !qty) continue;
            const curPx = (exitTs && ts >= exitTs && exitPx > 0) ? exitPx : (closeAt[tk][ts] ?? 0);
            if (!curPx) continue;
            total += isSell ? (entryPx - curPx) * qty : (curPx - entryPx) * qty;
          }
          return total;
        });
        const isUp = mtmGraphCurrentMtm >= 0;
        const minMtm = Math.min(...mtmValues, 0), maxMtm = Math.max(...mtmValues, 0);
        const range = maxMtm - minMtm || 1;
        const W = 700, H = 220, PL = 72, PR = 16, PT = 20, PB = 28;
        const plotW = W - PL - PR, plotH = H - PT - PB, n = timestamps.length;
        const toX = (i: number) => PL + (i / Math.max(n - 1, 1)) * plotW;
        const toY = (v: number) => PT + (1 - (v - minMtm) / range) * plotH;
        const zeroY = toY(0);
        const linePoints = mtmValues.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
        const fillPath = n > 0 ? `M${toX(0).toFixed(1)},${zeroY.toFixed(1)} ` + mtmValues.map((v, i) => `L${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ") + ` L${toX(n - 1).toFixed(1)},${zeroY.toFixed(1)} Z` : "";
        const fmtMtmV = (v: number) => { const abs = Math.abs(v), s = v < 0 ? "-" : ""; if (abs >= 1e5) return `${s}${(abs / 1e5).toFixed(1)}L`; if (abs >= 1e3) return `${s}${(abs / 1e3).toFixed(1)}K`; return v.toFixed(0); };
        const xTicks = n <= 7 ? mtmValues.map((_, i) => i) : [0, Math.floor(n * 0.25), Math.floor(n * 0.5), Math.floor(n * 0.75), n - 1];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-heading/50 px-4">
            <div className="relative w-full max-w-3xl rounded-2xl border border-border bg-card p-6 shadow-xl">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-base font-semibold text-heading">Today's MTM Graph</span>
                  <span className={`text-sm font-bold tabular-nums ${isUp ? "text-emerald-600" : "text-red-500"}`}>{fmtMoney(mtmGraphCurrentMtm)}</span>
                </div>
                <button type="button" onClick={() => { setMtmGraphOpen(false); setMtmHoverIdx(null); }}
                  className="rounded-lg p-1 text-muted hover:bg-surface-alt hover:text-body">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-5 w-5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
              {mtmGraphLoading && <div className="flex items-center justify-center py-16 text-muted"><span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />Loading historical data…</div>}
              {mtmGraphError && !mtmGraphLoading && <div className="rounded border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600">{mtmGraphError}</div>}
              {!mtmGraphLoading && !mtmGraphError && (
                n === 0 ? <div className="py-10 text-center text-sm text-muted">No historical data found for active tokens.</div>
                : (() => {
                    const hi = mtmHoverIdx;
                    const hx = hi !== null ? toX(hi) : null;
                    const hy = hi !== null ? toY(mtmValues[hi]) : null;
                    const hMtm = hi !== null ? mtmValues[hi] : null;
                    const hTs  = hi !== null ? timestamps[hi] : null;
                    const hIsUp = hMtm !== null ? hMtm >= 0 : isUp;
                    const tipX = hx !== null ? (hx > W - PL - 80 ? hx - 110 : hx + 10) : 0;
                    const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
                      const svg = mtmSvgRef.current; if (!svg || n === 0) return;
                      const rect = svg.getBoundingClientRect();
                      const svgX = ((e.clientX - rect.left) / rect.width) * W;
                      const idx = Math.round(((svgX - PL) / plotW) * (n - 1));
                      setMtmHoverIdx(Math.max(0, Math.min(n - 1, idx)));
                    };
                    return (
                      <svg ref={mtmSvgRef} viewBox={`0 0 ${W} ${H}`} className="w-full cursor-crosshair" style={{ height: 260 }}
                        onMouseMove={handleMouseMove} onMouseLeave={() => setMtmHoverIdx(null)}>
                        <defs><clipPath id="ft-plot-clip"><rect x={PL} y={PT} width={plotW} height={plotH} /></clipPath></defs>
                        <line x1={PL} y1={zeroY} x2={W - PR} y2={zeroY} stroke="#d1d5db" strokeWidth="1" strokeDasharray="4,3" />
                        {fillPath && <path d={fillPath} clipPath="url(#ft-plot-clip)" fill={isUp ? "rgba(22,163,74,0.12)" : "rgba(239,68,68,0.15)"} />}
                        <polyline points={linePoints} clipPath="url(#ft-plot-clip)" fill="none" stroke="#2563eb" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
                        {[maxMtm, 0, minMtm].map((v, i) => <text key={i} x={PL - 6} y={toY(v) + 4} textAnchor="end" fontSize="10" fill="#9ca3af">{fmtMtmV(v)}</text>)}
                        {xTicks.map(i => <text key={i} x={toX(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#9ca3af">{timestamps[i]?.slice(11, 16)}</text>)}
                        <line x1={PL} y1={PT} x2={PL} y2={PT + plotH} stroke="#e5e7eb" strokeWidth="1" />
                        <line x1={PL} y1={PT + plotH} x2={W - PR} y2={PT + plotH} stroke="#e5e7eb" strokeWidth="1" />
                        {hx !== null && hy !== null && hMtm !== null && hTs && (
                          <>
                            <line x1={hx} y1={PT} x2={hx} y2={PT + plotH} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3,2" />
                            <circle cx={hx} cy={hy} r={4} fill="#2563eb" stroke="#fff" strokeWidth="1.5" />
                            <rect x={tipX} y={hy - 30} width={100} height={38} rx={5} fill="white" stroke="#e2e8f0" strokeWidth="1" filter="drop-shadow(0 1px 3px rgba(0,0,0,0.12))" />
                            <text x={tipX + 8} y={hy - 14} fontSize="10" fill="#64748b">{hTs.slice(11, 16)}</text>
                            <text x={tipX + 8} y={hy + 2} fontSize="11" fontWeight="600" fill={hIsUp ? "#16a34a" : "#ef4444"}>{hIsUp ? "+" : ""}{hMtm.toFixed(0)}</text>
                          </>
                        )}
                      </svg>
                    );
                  })()
              )}
            </div>
          </div>
        );
      })()}

      <div className="min-h-screen overflow-x-auto overflow-y-hidden">
      <div className="flex h-full min-h-screen min-w-[1440px] gap-5">

        {/* ── Sidebar ─────────────────────────────────────────────────── */}
        <aside className="nx-fade-up w-[250px] min-w-[250px] self-start overflow-hidden rounded-2xl border border-border bg-card flex flex-col shrink-0 shadow-[0_20px_50px_-30px_rgba(31,41,55,0.35)]">
          <div className="flex items-center gap-2.5 px-4 pb-3 pt-4">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="h-8 w-8 shrink-0 rounded-xl bg-gradient-to-br from-primary to-[#4cc3d6] p-2 text-white shadow-[0_8px_18px_-8px_rgb(var(--nx-primary-rgb)/0.8)]"><path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" /></svg>
            <span className="font-heading text-[15px] font-bold text-heading">Portfolio Monitor</span>
          </div>

          <div onClick={() => setBrokerFilter(null)} title="Show all strategies and portfolios"
            className={`mx-3 mb-1 flex items-start justify-between gap-2 px-3.5 py-3 border rounded-xl cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_30px_-18px_rgb(var(--nx-primary-rgb)/0.6)] ${brokerFilter === null ? "border-primary" : "border-border"}`}>
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold text-heading">Total MTM</span>
              <span className={`text-[15px] font-bold tabular-nums ${totalMtmColor}`}>{fmtMoney(totalMtm)}</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="text-[11px] text-muted font-medium">{openPos.open}/{openPos.total}</span>
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>
            </div>
          </div>

          <div className={`mx-3 mt-2 flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide ${socketStatus === "connected" ? "bg-emerald-500/10 text-emerald-600" : socketStatus === "error" ? "bg-red-500/10 text-red-600" : "bg-amber-500/10 text-amber-600"}`}>
            <span className={`w-2 h-2 rounded-full shrink-0 ${socketStatus === "connected" ? "bg-emerald-500" : socketStatus === "error" ? "bg-red-500" : "bg-amber-500"}`} />
            {socketStatus === "connected" ? "Live" : socketStatus === "error" ? "Error" : socketStatus === "disconnected" ? "Reconnecting…" : "Connecting…"}
          </div>

          <div className="flex flex-col gap-2 px-3 pb-3 pt-3 overflow-y-auto">
            {brokerEntries.length === 0
              ? <p className="text-[11px] text-muted px-1 py-2">No brokers loaded.</p>
              : brokerEntries.map(entry => {
                const mc = entry.mtm >= 0 ? "#16a34a" : "#ef4444";
                const bs = brokerSettingsCache[entry.brokerId];
                const isSelected = brokerFilter === entry.key;
                return (
                  <div key={entry.key} onClick={() => { setBrokerFilter(entry.key); selectBroker(entry); }} className={`relative flex flex-col overflow-hidden rounded-xl border px-3 py-2.5 cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_30px_-18px_rgb(var(--nx-primary-rgb)/0.6)] ${isSelected ? "border-primary bg-primary/[0.07]" : "border-border bg-card"}`}>
                    <div className="flex items-start gap-2">
                      {entry.icon && <img src={entry.icon} alt="" className="w-4 h-4 object-contain mt-[2px] shrink-0" onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[13px] font-semibold text-heading truncate">{entry.label}</span>
                          <span className="text-[13px] font-bold whitespace-nowrap shrink-0 tabular-nums" style={{ color: mc }}>{fmtMoney(entry.mtm)}</span>
                        </div>
                        <p className="text-[11px] text-body mt-[2px]">{entry.strategyCount} strateg{entry.strategyCount === 1 ? "y" : "ies"} • {entry.openLegCount} open legs</p>
                      </div>
                    </div>
                    {bs?.settings_active && <BrokerSettingsStrip bs={bs} />}
                  </div>
                );
              })}
          </div>
        </aside>

        {/* ── Main ──────────────────────────────────────────────────────── */}
        <div className="flex-1 min-w-0 overflow-auto">

          {/* Control bar */}
          <div className="nx-fade-up flex flex-wrap items-center gap-2 mb-5 rounded-2xl border border-border bg-card p-3 shadow-[0_20px_50px_-30px_rgba(31,41,55,0.35)]">
            <AlgoTradeStatsBar2 tier="fast_forward" />
            <StraddleAlertButton />
          </div>

          {/* Broker Settings Row */}
          <BrokerSettingsRow
            display={bsDisplayLive}
            includeBrokerage={includeBrokerage}
            includeTaxes={includeTaxes}
            onOpenEdit={openBrokerSettings}
            onToggleBrokerage={setIncludeBrokerage}
            onToggleTaxes={setIncludeTaxes}
            totalMtm={visibleMtm}
            onMtmClick={() => handleGroupMtmGraph(visibleItems, visibleMtm, `${filteredBrokerEntry ? filteredBrokerEntry.label : "All brokers"} — Total MTM`)}
            onAnalysisClick={handleTotalAnalysisClick}
            onReplayClick={handleTotalReplayClick}
            analysisMenuOpen={analysisMenuOpen}
            analysisOptions={analysisIndexOptions}
            analysisSearch={analysisSearch}
            onAnalysisSearchChange={setAnalysisSearch}
            onSelectAnalysisOption={handleSelectAnalysisOption}
            replayMenuOpen={replayMenuOpen}
            replayOptions={analysisIndexOptions}
            replaySearch={replaySearch}
            onReplaySearchChange={setReplaySearch}
            onSelectReplayOption={handleSelectReplayOption}
            brokerageTotal={brokerageTotal}
            taxAgg={taxAgg}
            brokerageRate={brokerageRate}
            brokerageRateType={brokerageRateType}
            onBrokerageRateChange={setBrokerageRate}
            onBrokerageRateTypeChange={setBrokerageRateType}
            marginBlocked={null}
            netDebitCredit={netDebitCredit}
          />
          <BrokerSettingsModal
            open={bsModalOpen}
            brokerName={(selectedBrokerEntry ?? brokerEntries[0])?.label ?? ""}
            modal={bsModal}
            saving={bsSaving}
            loading={bsLoadingModal}
            onClose={() => setBsModalOpen(false)}
            onChange={setBsModal}
            onSave={saveBrokerSettings}
          />
          <BrokerSettingsModal
            open={!!riskTarget}
            brokerName=""
            title={riskTarget ? `${riskTarget.name} — ${riskTarget.scope === "group" ? "Portfolio" : "Strategy"} Risk Settings` : ""}
            modal={riskModal}
            saving={riskSaving}
            onClose={() => setRiskTarget(null)}
            onChange={setRiskModal}
            onSave={saveRiskSettings}
          />
          <Modal isOpen={groupMtmOpen} onClose={() => setGroupMtmOpen(false)} showCloseButton={false} className="max-w-6xl mx-4">
            <div className="p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-heading">{(groupMtmChart?.strategyCount ?? 0) <= 1 ? "MTM Graph" : "Group MTM Graph"}</h2>
                  <div className="mt-1 flex items-center gap-4">
                    <p className="text-xs text-body">{groupMtmChart?.title || "Fast-forward MTM chart"}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-body">Strategies</span>
                      <span className="text-sm font-semibold text-heading">{groupMtmChart?.strategyCount ?? 0}</span>
                    </div>
                  </div>
                </div>
                <button onClick={() => setGroupMtmOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full text-body hover:bg-surface-alt">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path fillRule="evenodd" clipRule="evenodd" d="M6.04289 16.5413C5.65237 16.9318 5.65237 17.565 6.04289 17.9555C6.43342 18.346 7.06658 18.346 7.45711 17.9555L11.9987 13.4139L16.5408 17.956C16.9313 18.3466 17.5645 18.3466 17.955 17.956C18.3455 17.5655 18.3455 16.9323 17.955 16.5418L13.4129 11.9997L17.955 7.4576C18.3455 7.06707 18.3455 6.43391 17.955 6.04338C17.5645 5.65286 16.9313 5.65286 16.5408 6.04338L11.9987 10.5855L7.45711 6.0439C7.06658 5.65338 6.43342 5.65338 6.04289 6.0439C5.65237 6.43442 5.65237 7.06759 6.04289 7.45811L10.5845 11.9997L6.04289 16.5413Z" fill="currentColor" /></svg>
                </button>
              </div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-6">
                <div className="flex flex-wrap items-start gap-6">
                  <div>
                    <p className="text-xs leading-tight text-body">Today's MTM</p>
                    <p className={`text-[21px] font-semibold ${(groupMtmChart?.stats.currentMtm ?? 0) >= 0 ? "text-emerald-600" : "text-red-600"}`}>{groupMtmChart ? (groupMtmShowUsd ? fmtMoneyUsd : fmtMoney)(groupMtmChart.stats.currentMtm) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-body">Min MTM</p>
                    <p className="text-sm font-semibold text-red-600">{groupMtmChart ? (groupMtmShowUsd ? fmtMoneyUsd : fmtMoney)(groupMtmChart.stats.minMtm) : "—"}</p>
                    <p className="text-xs text-body">{groupMtmChart?.stats.minMtmTs ? `at ${fmtChartTime(groupMtmChart.stats.minMtmTs, groupChartIsCrypto)}` : ""}</p>
                  </div>
                  <div>
                    <p className="text-xs text-body">Max MTM</p>
                    <p className="text-sm font-semibold text-emerald-600">{groupMtmChart ? (groupMtmShowUsd ? fmtMoneyUsd : fmtMoney)(groupMtmChart.stats.maxMtm) : "—"}</p>
                    <p className="text-xs text-body">{groupMtmChart?.stats.maxMtmTs ? `at ${fmtChartTime(groupMtmChart.stats.maxMtmTs, groupChartIsCrypto)}` : ""}</p>
                  </div>
                  <div>
                    <p className="text-xs text-body">Max Drawdown</p>
                    <p className="text-sm font-semibold text-red-600">{groupMtmChart ? (groupMtmShowUsd ? fmtMoneyUsd : fmtMoney)(groupMtmChart.stats.maxDrawdown) : "—"}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-5 text-xs text-body pt-1">
                  <span className="flex items-center gap-1.5"><span className="inline-block h-[14px] w-[14px] rounded-sm bg-primary" />MTM</span>
                  <span className="flex items-center gap-1.5"><span className="inline-block h-[14px] w-[14px] rounded-sm" style={{ background: "rgba(238,150,156,0.82)" }} />Drawdown</span>
                  {isCryptoRecordSet(groupMtmLastFetchRef.current?.records ?? []) && (
                    <button type="button" onClick={handleToggleGroupMtmCurrency} aria-pressed={groupMtmShowUsd}
                      title={groupMtmShowUsd ? "Showing USD ($) — click for INR" : "Showing INR (₹) — click for USD ($)"}
                      className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-[12px] font-medium text-heading">
                      <span className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition ${groupMtmShowUsd ? "bg-primary" : "bg-surface-alt"}`}>
                        <span className={`inline-block h-3 w-3 transform rounded-full bg-card transition ${groupMtmShowUsd ? "translate-x-3.5" : "translate-x-0.5"}`} />
                      </span>
                      {groupMtmShowUsd ? "USD ($)" : "INR (₹)"}
                    </button>
                  )}
                  <span className="flex items-center gap-3">
                    <button type="button" onClick={() => setGroupMtmShowIndex(prev => !prev)} aria-pressed={groupMtmShowIndex}
                      className={`inline-flex h-6 w-10 items-center rounded-full px-[2px] transition-colors duration-200 ${groupMtmShowIndex ? "bg-primary" : "bg-primary/20"}`}>
                      <span className={`block h-5 w-5 rounded-full bg-card shadow-[0_1px_3px_rgba(15,23,42,0.22)] transition-transform duration-200 ${groupMtmShowIndex ? "translate-x-4" : "translate-x-0"}`} />
                    </button>
                    <span className="inline-block h-[14px] w-[10px] rounded-sm bg-amber-600" />
                    <span className="rounded-md border border-border px-3 py-[6px] text-[13px] font-medium text-heading leading-none">{groupTicker}</span>
                  </span>
                </div>
              </div>
              <div className="relative min-h-[380px] w-full">
                {groupMtmLoading && <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-card/80"><span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />Loading historical data…</div>}
                {groupMtmError && !groupMtmLoading && <div className="flex min-h-[380px] items-center justify-center text-sm text-red-500">{groupMtmError}</div>}
                {!groupMtmLoading && !groupMtmError && !groupMtmChart && <div className="flex min-h-[380px] items-center justify-center text-sm text-muted">No data</div>}
                {!groupMtmLoading && !groupMtmError && groupMtmChart && (
                  <MtmGroupChart
                    timestamps={groupMtmChart.timestamps}
                    mtmValues={groupMtmChart.mtmValues}
                    drawdownValues={groupMtmChart.drawdownValues}
                    spotValues={groupMtmChart.spotValues}
                    showSpot={groupShowSpot}
                    ticker={groupTicker}
                    isCrypto={groupChartIsCrypto}
                    showUsd={groupMtmShowUsd}
                    currentMtm={groupMtmChart.stats.currentMtm}
                  />
                )}
              </div>
            </div>
          </Modal>

          {/* Section header — covers both the Strategies and Portfolios
              sub-sections below (individually-activated strategies are
              tagged portfolio.is_direct_strategy at activation time, see
              /strategy/{strategy_id}/activate on the backend) */}
          <div className="flex items-center gap-3 mb-4 text-heading">
            <span className="font-heading text-xl font-bold">Deployed</span>
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className="w-[22px] h-[22px] text-heading shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
            <button type="button" onClick={() => setConfirmModal({ type: "overall-squared-off", strategy_id: "", group_id: "" })} className="nx-btn nx-btn-danger ml-auto h-[38px] px-5 text-[13px]">
              Overall Square Off
            </button>
          </div>

          {/* Table */}
          <div className="overflow-x-auto pb-2 pl-4 dark:[color-scheme:dark]">
            <div className="min-w-full w-max">
            <div className={`${COLS} w-full pl-[14px] pr-[18px] py-3 rounded-xl bg-surface-alt text-body text-xs font-semibold uppercase tracking-wide`}>
              <span>Name</span><span>Broker</span><span>Status</span><span>MTM</span><span>Actions</span>
            </div>

            {/* Straddle alerts still waiting for their trigger */}
            <StraddleAlertDeployedRows cols={COLS} brokerId={filteredBrokerEntry?.brokerId ?? null} />

            {loadError && !groups.length
              ? <div className="mt-4 px-[14px] py-[18px] border border-dashed border-border rounded-2xl bg-card text-body text-[13px] text-center">{loadError}</div>
              : !groups.length
              ? <div className="mt-4 px-[14px] py-[18px] border border-dashed border-border rounded-2xl bg-card text-body text-[13px] text-center">Loading deployed portfolios…</div>
              : (() => {
                // Individually-activated strategies (via the Strategies tab's
                // Activate button) are tagged portfolio.is_direct_strategy on
                // the backend — list them under a "Strategies" heading, ahead
                // of real (possibly multi-strategy) portfolios.
                const strategyGroups = visibleGroups.filter(g => g.items[0]?.portfolio?.is_direct_strategy);
                const portfolioGroups = visibleGroups.filter(g => !g.items[0]?.portfolio?.is_direct_strategy);
                if (!visibleGroups.length) {
                  return <div className="mt-4 px-[14px] py-[18px] border border-dashed border-border rounded-2xl bg-card text-body text-[13px] text-center">No strategies or portfolios on {filteredBrokerEntry?.label ?? "this broker"}.</div>;
                }
                const ordered = [
                  ...strategyGroups.map(g => ({ group: g, section: "Strategies" as const })),
                  ...portfolioGroups.map(g => ({ group: g, section: "Portfolios" as const })),
                ];
                return ordered.map(({ group, section }, orderedIndex) => {
                const isFirstOfSection = orderedIndex === 0 || ordered[orderedIndex - 1].section !== section;
                const activeCount = group.items.filter(i => i.active_on_server).length;
                const primary = group.items[0] ?? ({} as DeployedRecord);
                const pStatus = activeCount > 0 ? { text: "RUNNING", cls: "running" }
                  : group.items.every(i => i.active_on_server === false || (i.status ?? "").includes("SquaredOff")) ? { text: "SQD OFF", cls: "squared-off" }
                  : normalizeStatus(primary);
                const totalOpenPos = group.items.reduce((s, i) => s + (typeof i.open_legs_count === "number" ? i.open_legs_count : 0), 0);
                const gid = group.group_id;
                const isExpanded = expandedGroups.has(gid);
                const gPnl = groupPnlMap[gid] ?? 0;
                // Strategies tab activations are always single-item "shadow"
                // portfolios (see is_direct_strategy) — show them as one flat
                // row, not the group-summary + expandable-children look real
                // (possibly multi-strategy) portfolios get below.
                const isStrategySection = section === "Strategies";

                return (
                  <div key={gid}>
                  {isFirstOfSection && (
                    <div className="mt-6 mb-1 px-1 text-[13px] font-semibold text-body">{section}</div>
                  )}
                  <div className={isStrategySection ? "mt-3 w-full" : `nx-acc-item nx-fade-up relative mt-4 w-full ${isExpanded ? "open" : ""}`}>
                    {!isStrategySection && (
                    <>
                    {/* Group row */}
                    <div
                      className={`group ${COLS} min-h-[52px] pl-7 pr-[17px] py-1.5 cursor-pointer`}
                      onClick={() => {
                        toggleGroup(gid);
                        toggleActionRow(`group:${gid}`);
                      }}
                    >
                      <div className="flex items-center gap-[10px] min-w-0">
                        <input type="checkbox" onClick={e => e.stopPropagation()} disabled={activeCount === 0} className="w-[18px] h-[18px] accent-primary cursor-pointer shrink-0" />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <span aria-hidden className={`nx-acc-icon sm nx-tree-toggle parent ${isExpanded ? "open" : ""}`} />
                            <span className={`font-heading text-[15px] font-bold truncate transition-colors duration-300 ${isExpanded ? "text-primary" : "text-heading"}`}>{group.group_name}</span>
                            <span className="shrink-0 whitespace-nowrap text-[12px] text-muted">Open Pos: {totalOpenPos}</span>
                          </div>
                          <RuntimeRiskChips risk={runtimeRisks[`group:${gid}`]} />
                        </div>
                      </div>
                      <BrokerCell rec={primary} />
                      <div><StatusBadge text={`${pStatus.text} ${activeCount}/${group.items.length}`} cls={pStatus.cls} /></div>
                      <div className="text-[14px] font-bold whitespace-nowrap tabular-nums" style={{ color: gPnl >= 0 ? "#16a34a" : "#ef4444" }}>{fmtMoney(gPnl)}</div>
                      {/* Group actions — visible on hover only */}
                      <div className={`flex justify-end items-center gap-2 pr-2 transition-opacity duration-150 ${
                        openActionRowKey === `group:${gid}`
                          ? "opacity-100 pointer-events-auto"
                          : "opacity-0 pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto"
                      }`}
                        onClick={e => e.stopPropagation()}>
                        <MtmIcons
                          legs={group.items.flatMap(i => i.legs ?? [])}
                          currentMtm={gPnl}
                          navUrl={`${isCryptoRecordSet(group.items) ? "/analyse-crypto" : "/analyse"}/group/${encodeURIComponent(gid)}`}
                          replayUrl={`${isCryptoRecordSet(group.items) ? "/crypto_replay" : "/replay"}/group/${encodeURIComponent(gid)}`}
                          onMtmClick={() => handleGroupMtmGraph(group.items, gPnl)}
                          analysisRecords={group.items}
                          onOpenAnalysisTarget={openAnalysisGroup}
                          analysisTarget="strategyGroup"
                          onOpenReplayTarget={openReplayGroup}
                          replayTarget="strategyGroup"
                        />
                        <div className="w-px h-5 bg-surface-alt" />
                        {activeCount === 0 && (
                          <button type="button"
                            onClick={() => archiveRecords(group.items.map(i => String(i._id ?? i.trade_id ?? "")), `"${group.group_name}"`)}
                            className="nx-btn nx-btn-outline h-8 px-4 text-xs">
                            Archive
                          </button>
                        )}
                        {activeCount > 0 && (
                          <button type="button"
                            onClick={() => setConfirmModal({ type: "squared-off", strategy_id: "", group_id: gid })}
                            className="nx-btn nx-btn-warn h-8 px-4 text-xs">
                            Square Off
                          </button>
                        )}
                          {activeCount > 0 && (
                            <button type="button" onClick={() => openRiskSettings("group", gid, group.group_name)}
                              className="nx-btn nx-btn-outline h-8 px-4 text-xs">
                              Risk
                            </button>
                          )}
                          <button type="button"
                            onClick={() => window.open(`/execution/group/${encodeURIComponent(gid)}?mode=fast-forward`, "_blank")}
                            className="nx-btn nx-btn-primary h-8 px-4 text-xs">
                            View
                          </button>
                      </div>
                    </div>
                    </>
                    )}

                    {/* Child strategy rows — always shown for a standalone
                        strategy (isStrategySection), only when expanded for
                        a real portfolio group */}
                    <Collapse open={isExpanded || isStrategySection}>
                      <div className={isStrategySection ? "" : "nx-tree pr-4 pt-1 pb-4"}>
                        {group.items.map(rec => {
                          const sid = rec._id;
                          const sStatus = normalizeStatus(rec);
                          const legCount = typeof rec.open_legs_count === "number" ? rec.open_legs_count : 0;
                          const isActive = !!rec.active_on_server;
                          const recPnl = pnlMap[sid] ?? 0;
                          const detailOpen = expandedDetails.has(sid);

                          return (
                            <div key={sid} className={`nx-acc-item child ${isStrategySection ? "" : "nx-tree-item"} group/row mt-3 first:mt-0 w-full ${recPnl > 0 ? "profit" : recPnl < 0 ? "loss" : ""} ${detailOpen ? "open" : ""}`}>
                              {/* Strategy main row */}
                              <div
                                className={`${COLS} min-h-[48px] pl-7 pr-0 py-1.5 cursor-pointer`}
                                onClick={() => toggleActionRow(`strategy:${sid}`)}
                              >
                                <div className="flex items-center gap-[10px] min-w-0">
                                  <input type="checkbox" disabled={!isActive} className="w-[18px] h-[18px] accent-primary cursor-pointer shrink-0" />
                                  <div className="min-w-0">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <button type="button" aria-label={detailOpen ? "Hide Details" : "Show Details"} className={`nx-acc-icon sm nx-tree-toggle ${detailOpen ? "open" : ""}`}
                                        onClick={e => { e.stopPropagation(); toggleDetails(sid); }} />
                                      <span className={`text-[13px] font-semibold truncate transition-colors duration-300 ${detailOpen ? "text-primary" : "text-heading"}`}>{rec.name ?? "Untitled"}</span>
                                      <button type="button" title="View strategy configuration"
                                        onClick={e => { e.stopPropagation(); setConfigModalStrategyId(sid); }}
                                        className="shrink-0 text-muted hover:text-primary transition-colors">
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} className="w-4 h-4">
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                                        </svg>
                                      </button>
                                      <span className="shrink-0 whitespace-nowrap text-[12px] text-muted">{rec.ticker ? `${rec.ticker} • ` : ""}Open Pos: {legCount}</span>
                                    </div>
                                    <RuntimeRiskChips risk={runtimeRisks[`strategy:${sid}`]} />
                                  </div>
                                </div>
                                <BrokerCell rec={rec} />
                                <div><StatusBadge text={sStatus.text} cls={sStatus.cls} /></div>
                                <CountdownOrMtm entryTime={rec.entry_time} pnl={recPnl} />
                                {/* Actions — visible on row hover only */}
                                <div
                                  className={`flex justify-end items-center gap-2 pr-2 transition-opacity duration-150 ${
                                    openActionRowKey === `strategy:${sid}`
                                      ? "opacity-100 pointer-events-auto"
                                      : "opacity-0 pointer-events-none md:group-hover/row:opacity-100 md:group-hover/row:pointer-events-auto"
                                  }`}
                                  onClick={e => e.stopPropagation()}
                                >
                                  <MtmIcons
                                    legs={rec.legs ?? []}
                                    currentMtm={recPnl}
                                    navUrl={`${isCryptoUnderlying(getRecordUnderlying(rec)) ? "/analyse-crypto" : "/analyse"}/strategy/${encodeURIComponent(sid)}`}
                                    replayUrl={`${isCryptoUnderlying(getRecordUnderlying(rec)) ? "/crypto_replay" : "/replay"}/strategy/${encodeURIComponent(sid)}`}
                                    onMtmClick={() => handleGroupMtmGraph([rec], recPnl)}
                                    analysisRecords={[rec]}
                                    onOpenAnalysisTarget={openAnalysisPortfolio}
                                    onOpenReplayTarget={openReplayPortfolio}
                                  />
                                  <div className="w-px h-5 bg-surface-alt" />
                                  <button type="button" onClick={() => toggleDetails(sid)}
                                    className="nx-btn nx-btn-outline h-8 px-4 text-xs">
                                    {detailOpen ? "Hide Details" : "Show Details"}
                                  </button>
                                  {isActive && (
                                    <button type="button"
                                      onClick={() => setConfirmModal({
                                        type: legCount > 0 ? "squared-off" : "cancel-deployment",
                                        strategy_id: sid,
                                        group_id: group.group_id,
                                      })}
                                      className={`nx-btn h-8 px-4 text-xs ${
                                        legCount > 0
                                          ? "nx-btn-warn"
                                          : "nx-btn-outline"
                                      }`}>
                                      {legCount > 0 ? "Square Off" : "Cancel"}
                                    </button>
                                  )}
                                  {!isActive && (
                                    <button type="button"
                                      onClick={() => archiveRecords([String(sid ?? "")], `"${rec.name ?? "strategy"}"`)}
                                      className="nx-btn nx-btn-outline h-8 px-4 text-xs">
                                      Archive
                                    </button>
                                  )}
                                  {isActive && (
                                    <button type="button" onClick={() => openRiskSettings("strategy", sid, rec.name ?? "Strategy")}
                                      className="nx-btn nx-btn-outline h-8 px-4 text-xs">
                                      Risk
                                    </button>
                                  )}
                                  <button type="button"
                                    onClick={() => window.open(`/execution/strategy/${encodeURIComponent(sid)}?mode=fast-forward`, "_blank")}
                                    className="nx-btn nx-btn-primary h-8 px-4 text-xs">
                                    View
                                  </button>
                                </div>
                              </div>

                              {/* Entry-skip error, if entry hasn't been taken yet */}
                              {legCount === 0 && <EntryErrorBanner entryError={rec.entry_error} />}

                              {/* Strategy details panel */}
                              <Collapse open={detailOpen}>
                                <StrategyDetails
                                  record={executionMapRef.current[sid] ?? rec}
                                  ltpMap={ltpSnapshotMapRef.current}
                                />
                              </Collapse>
                            </div>
                          );
                        })}
                      </div>
                    </Collapse>
                  </div>
                  </div>
                );
                });
              })()}
            </div>
          </div>

          {/* ── Activation Section ──────────────────────────────────────── */}
          <div className="mt-8">
            {/* Section header */}
            <div className="flex items-center gap-4 mb-5 text-heading">
              <hr className="flex-1 border-border" />
              <span className="text-xl font-medium whitespace-nowrap">Activation</span>
              <hr className="flex-1 border-border" />
            </div>

            {/* Tab bar + search + filters */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {/* Tabs */}
              <div className="flex border border-primary/25 rounded-lg overflow-hidden text-[13px] font-medium shrink-0">
                {(["strategies", "portfolios", "ra-algos", "cryptobazaar"] as const).map((t, i) => {
                  const labels: Record<string, string> = { strategies: "Strategies", portfolios: "Portfolios", "ra-algos": "RA Algos", cryptobazaar: "CryptoBazaar Algos" };
                  const isActive = activationTab === t;
                  const isFirst = i === 0; const isLast = i === 3;
                  return (
                    <button key={t} type="button"
                      onClick={() => { setActivationTab(t as ActivationTab); if (t === "strategies" || t === "portfolios") fetchActivationData(t as ActivationTab); }}
                      className={`px-4 py-[7px] whitespace-nowrap transition-colors ${isFirst ? "rounded-l-lg" : ""} ${isLast ? "rounded-r-lg" : "border-r border-primary/25"} ${isActive ? "bg-primary/10 text-primary font-semibold" : "bg-card text-body hover:bg-surface-alt/60"}`}>
                      {labels[t]}
                    </button>
                  );
                })}
              </div>

              {/* Search */}
              <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                <svg className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
                <input value={activationSearch} onChange={e => setActivationSearch(e.target.value)} placeholder="Search Strategies"
                  className="w-full pl-7 pr-3 py-[7px] border border-primary/25 rounded-lg text-[13px] text-heading placeholder:text-muted outline-none focus:border-primary bg-card" />
              </div>

              {/* Selected count */}
              <div className="inline-flex items-center gap-1 h-[34px] px-3 border border-primary/25 rounded-lg bg-card text-[13px] text-body font-medium cursor-pointer hover:bg-surface-alt/60 shrink-0">
                0 Selected
                <svg className="w-4 h-4 text-muted" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
              </div>

              {/* Execution Days filter */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12px] text-body">Filter Execution Days</span>
                <div className="flex border border-primary/25 rounded-lg overflow-hidden text-[12px] font-medium">
                  <button type="button" className="px-3 py-[5px] bg-primary/10 text-primary font-semibold rounded-l-lg">Weekdays</button>
                  <button type="button" className="px-3 py-[5px] bg-card text-body hover:bg-surface-alt/60 border-l border-primary/25 rounded-r-lg">DTE</button>
                </div>
                {/* Day chips */}
                {[{label:"M",val:1},{label:"T",val:2},{label:"W",val:3},{label:"Th",val:4},{label:"F",val:5},{label:"Sa",val:6},{label:"Su",val:0}].map(d => (
                  <button key={d.val} type="button"
                    onClick={() => setDayFilter(prev => prev === d.val ? null : d.val)}
                    className={`w-7 h-7 rounded-full border text-[11px] font-semibold transition-colors ${dayFilter === d.val ? "border-primary bg-primary/10 text-primary" : "border-primary/25 bg-card text-body hover:border-primary hover:text-primary"}`}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Table */}
            <div>
              {/* Table header */}
              <div className="hidden md:grid grid-cols-[repeat(4,minmax(0,1fr))_400px] gap-4 px-3 py-[10px] rounded bg-surface-alt/60 text-body text-xs font-medium">
                <span>{activationTab === "portfolios" ? `Portfolio (${filteredActivationItems.length})` : `Strategy (${filteredActivationItems.length})`}</span>
                <span>Status</span>
                <span>Instances</span>
                <span>Execution On</span>
                <span></span>
              </div>

              {activationLoading ? (
                <div className="mt-4 px-3 py-8 text-center text-[13px] text-muted">Loading…</div>
              ) : filteredActivationItems.length === 0 ? (
                <div className="mt-4 px-3 py-8 text-center text-[13px] text-muted border border-dashed border-primary/25 rounded-lg bg-card">
                  No {activationTab === "portfolios" ? "portfolios" : "strategies"} found.
                </div>
              ) : paginatedActivationItems.map((item: StrategyItem | PortfolioItem) => {
                const isPortfolio = activationTab === "portfolios";
                const name = (item as StrategyItem).name ?? "Untitled";
                const metaPrimary = isPortfolio ? "PORTFOLIO" : ((item as StrategyItem).underlying ?? "—");
                const metaSecondary = isPortfolio
                  ? `${((item as PortfolioItem).strategy_ids?.length ?? 0)} Strategies`
                  : "INTRADAY";
                const execDays = (item as StrategyItem).execution_days ?? [1, 2, 3, 4, 5];
                const setupComplete = isPortfolio || !!(item as StrategyItem).setup_complete;
                const deployedCount = isPortfolio ? 0 : ((item as StrategyItem).deployed_count ?? 0);
                const isActivating = !isPortfolio && activatingStrategyId === item._id;
                return (
                  <div key={item._id}
                    onClick={() => setOpenActivationRowId(prev => (prev === item._id ? null : item._id))}
                    className={`group mt-2 grid grid-cols-1 gap-2 md:grid-cols-[repeat(4,minmax(0,1fr))_400px] md:gap-4 md:items-center px-3 py-[14px] border rounded-lg cursor-pointer transition-colors ${
                      openActivationRowId === item._id ? "border-primary bg-primary/10" : "border-primary/25 bg-card hover:bg-surface-alt/60"
                    }`}>
                    {/* Name */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-medium text-heading truncate">{name}</span>
                        {!isPortfolio && (
                          <button type="button" title="Edit strategy configuration"
                            onClick={e => { e.stopPropagation(); setEditStrategyModalId(item._id); }}
                            className="shrink-0 p-0.5 rounded text-muted hover:text-primary hover:bg-primary/10 transition-colors">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} className="w-[15px] h-[15px]">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
                            </svg>
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] text-body mt-[2px]">{metaPrimary} • {metaSecondary}</div>
                    </div>
                    {/* Status */}
                    <div className="flex flex-col items-start">
                      {setupComplete ? (
                        <span className="inline-flex items-center px-3 py-[4px] rounded border border-emerald-500 bg-emerald-500/10 text-emerald-600 text-[11px] font-semibold whitespace-nowrap">
                          Ready to deploy
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-3 py-[4px] rounded border border-amber-500 bg-amber-500/10 text-amber-600 text-[11px] font-semibold whitespace-nowrap">
                          Setup Pending
                        </span>
                      )}
                      {(() => {
                        const autoCfg = autoActivations[item._id];
                        if (!autoCfg) return null;
                        const qty = isPortfolio ? (autoCfg.portfolio_qty ?? 1) : (autoCfg.qty_multiplier ?? 1);
                        return (
                          <span title={autoTooltip(autoCfg)}
                            className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-[3px] rounded-full border border-emerald-500 bg-emerald-500/10 text-emerald-600 text-[11px] font-medium whitespace-nowrap">
                            Auto ON
                            <span className="text-heading font-semibold">×{qty}</span>
                            <span className="text-body">· {nextAutoRunLabel(autoCfg)}</span>
                            <button type="button" title="Edit auto activation settings"
                              onClick={e => { e.stopPropagation(); if (isPortfolio) setAutoTargetPortfolioId(item._id); else setAutoTargetStrategy({ id: item._id, name }); }}
                              className="text-emerald-600 hover:text-emerald-600">
                              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} className="w-[13px] h-[13px]">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
                              </svg>
                            </button>
                          </span>
                        );
                      })()}
                    </div>
                    {/* Instances */}
                    <div>
                      <span className="inline-flex items-center px-3 py-[4px] rounded border border-primary/25 bg-surface-alt/60 text-body text-[11px] font-medium whitespace-nowrap">
                        {isPortfolio ? "0 Deployed" : `${deployedCount} Deployed`}
                      </span>
                    </div>
                    {/* Execution On days */}
                    <div className="flex items-center gap-1">
                      {[{label:"M",val:1},{label:"T",val:2},{label:"W",val:3},{label:"TH",val:4},{label:"F",val:5},{label:"-",val:6},{label:"-",val:0}].map((d, idx) => {
                        const active = d.label !== "-" && execDays.includes(d.val);
                        return (
                          <span key={idx} className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[10px] font-semibold border ${active ? "border-primary bg-primary/10 text-primary" : "border-primary/25 bg-card text-muted"}`}>
                            {d.label}
                          </span>
                        );
                      })}
                    </div>
                    {/* Actions */}
                    <div onClick={e => e.stopPropagation()}
                      className={`flex-wrap items-center gap-2 justify-start md:justify-end min-w-0 transition-opacity ${
                        openActivationRowId === item._id
                          ? "flex opacity-100"
                          : "hidden md:flex md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto"
                      }`}>
                      {(() => {
                        const autoCfg = autoActivations[item._id];
                        const openAuto = () => (isPortfolio ? setAutoTargetPortfolioId(item._id) : setAutoTargetStrategy({ id: item._id, name }));
                        if (!autoCfg) {
                          return (
                            <button type="button" onClick={openAuto}
                              className="h-8 px-3 rounded-md border border-primary bg-card text-primary text-xs font-medium hover:bg-primary/10 transition-colors whitespace-nowrap">
                              Enable Auto Activation
                            </button>
                          );
                        }
                        return (
                          <>
                            <button type="button" onClick={() => disableAutoActivation(isPortfolio ? "portfolio" : "strategy", item._id, name)}
                              className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-semibold hover:bg-surface-alt/60 transition-colors whitespace-nowrap">
                              Disable Auto Activation
                            </button>
                          </>
                        );
                      })()}
                      <button type="button"
                        onClick={() => { if (!isPortfolio) setSetupModalStrategyId(item._id); }}
                        disabled={isPortfolio}
                        className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap">
                        Edit Setup
                      </button>
                      <button type="button"
                        disabled={!isPortfolio && (!setupComplete || isActivating)}
                        onClick={async () => {
                          if (isPortfolio) {
                            const dt = latestListenTsRef.current || nowIsoTs();
                            setActivateTarget({ portfolioId: item._id, status: ACTIVATION_MODE, currentDatetime: dt });
                            return;
                          }
                          setActivatingStrategyId(item._id);
                          try {
                            const dt = latestListenTsRef.current || nowIsoTs();
                            const res = await authFetch(`${API_BASE}/strategy/${encodeURIComponent(item._id)}/activate`, {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ activation_mode: ACTIVATION_MODE, current_datetime: dt }),
                            });
                            if (!res.ok) {
                              const d = await res.json().catch(() => ({}));
                              throw new Error((d as { detail?: string }).detail || "Activation failed");
                            }
                            fetchActivationData("strategies");
                          } catch (e) {
                            console.error("[Activation] strategy activate error:", e);
                            alert(e instanceof Error ? e.message : "Activation failed");
                          } finally {
                            setActivatingStrategyId(null);
                          }
                        }}
                        className="h-8 px-3 rounded-md bg-primary text-white text-xs font-medium hover:bg-primary disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap">
                        {isActivating ? "Activating…" : "Activate"}
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Pagination — 15 per page */}
              {filteredActivationItems.length > ACTIVATION_PAGE_SIZE && (
                <div className="flex items-center justify-between mt-4 px-1">
                  <span className="text-[12px] text-body">
                    Showing {(activationPageSafe - 1) * ACTIVATION_PAGE_SIZE + 1}
                    –{Math.min(activationPageSafe * ACTIVATION_PAGE_SIZE, filteredActivationItems.length)} of {filteredActivationItems.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button type="button"
                      onClick={() => setActivationPage(p => Math.max(1, p - 1))}
                      disabled={activationPageSafe <= 1}
                      className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
                      Prev
                    </button>
                    {Array.from({ length: activationTotalPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === activationTotalPages || Math.abs(p - activationPageSafe) <= 1)
                      .reduce<(number | "ellipsis")[]>((acc, p) => {
                        const prev = acc[acc.length - 1];
                        if (typeof prev === "number" && p - prev > 1) acc.push("ellipsis");
                        acc.push(p);
                        return acc;
                      }, [])
                      .map((p, idx) => p === "ellipsis" ? (
                        <span key={`e${idx}`} className="px-1 text-[12px] text-muted">…</span>
                      ) : (
                        <button key={p} type="button"
                          onClick={() => setActivationPage(p)}
                          className={`h-8 min-w-8 px-2 rounded-md text-xs font-medium transition-colors ${
                            p === activationPageSafe
                              ? "bg-primary text-white"
                              : "border border-primary/25 bg-card text-heading hover:bg-surface-alt/60"
                          }`}>
                          {p}
                        </button>
                      ))}
                    <button type="button"
                      onClick={() => setActivationPage(p => Math.min(activationTotalPages, p + 1))}
                      disabled={activationPageSafe >= activationTotalPages}
                      className="h-8 px-3 rounded-md border border-primary/25 bg-card text-heading text-xs font-medium hover:bg-surface-alt/60 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* ── Confirm modal (Square Off / Cancel Deployment) ──────────── */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-heading/40" onClick={() => setConfirmModal(null)} />

          {/* Dialog */}
          <div className="relative w-full max-w-sm mx-4 rounded-2xl border border-border bg-card shadow-2xl p-6">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-heading">
                {confirmModal.type === "overall-squared-off" ? "Overall Square Off" : confirmModal.type === "squared-off" ? "Square Off" : "Cancel Deployment"}
              </h3>
              <button type="button" onClick={() => setConfirmModal(null)}
                className="flex items-center justify-center w-7 h-7 rounded-lg text-muted hover:text-body hover:bg-surface-alt transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Message */}
            <p className="text-sm text-body mb-6">
              {confirmModal.type === "overall-squared-off"
                ? "Are you sure you want to square off ALL active strategies? This will close all open positions and cancel all SL/TP orders across all groups."
                : confirmModal.type === "squared-off"
                ? "Are you sure you want to square off this strategy? This will close all open positions."
                : "Are you sure you want to cancel this deployment?"}
            </p>

            {/* Actions */}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setConfirmModal(null)}
                className="h-9 px-4 rounded-lg border border-border bg-card text-sm font-medium text-body hover:bg-surface-alt/60 transition-colors">
                Cancel
              </button>
              <button type="button"
                onClick={() => {
                  sendDeploymentAction(confirmModal.type, confirmModal.strategy_id, confirmModal.group_id);
                  setConfirmModal(null);
                }}
                className={`h-9 px-4 rounded-lg text-sm font-medium text-white transition-colors ${
                  confirmModal.type === "overall-squared-off"
                    ? "bg-red-600 hover:bg-red-600"
                    : confirmModal.type === "squared-off"
                    ? "bg-amber-500 hover:bg-amber-600"
                    : "bg-red-500 hover:bg-red-600"
                }`}>
                {confirmModal.type === "overall-squared-off" ? "Square Off All" : confirmModal.type === "squared-off" ? "Square Off" : "Cancel Deployment"}
              </button>
            </div>
          </div>
        </div>
      )}

      <StrategyConfigModal
        strategyId={configModalStrategyId}
        activationMode={ACTIVATION_MODE}
        onClose={() => setConfigModalStrategyId(null)}
      />

      <StrategyEditModal
        strategyId={editStrategyModalId}
        onClose={() => setEditStrategyModalId(null)}
        onUpdated={() => fetchActivationData("strategies")}
      />

      {setupModalStrategyId && (
        <StrategySetupModal
          strategyId={setupModalStrategyId}
          strategyName={strategies.find(s => s._id === setupModalStrategyId)?.name ?? "Strategy"}
          activationMode={ACTIVATION_MODE}
          onClose={() => setSetupModalStrategyId(null)}
          onSaved={() => fetchActivationData("strategies")}
          apiBase={API_BASE}
        />
      )}

      {autoTargetStrategy && (
        <StrategyAutoActivationModal
          strategyId={autoTargetStrategy.id}
          strategyName={autoTargetStrategy.name}
          activationMode={ACTIVATION_MODE}
          apiBase={API_BASE}
          existing={autoActivations[autoTargetStrategy.id] ? {
            broker_scope_id: autoActivations[autoTargetStrategy.id].broker_scope_id,
            qty_multiplier: autoActivations[autoTargetStrategy.id].qty_multiplier,
            slippage_pct: autoActivations[autoTargetStrategy.id].slippage_pct,
          } : null}
          onClose={() => setAutoTargetStrategy(null)}
          onSave={enableStrategyAutoActivation}
        />
      )}

      {autoNotice && (
        <div className="fixed top-20 right-4 z-[100000] max-w-sm rounded-lg border border-emerald-500 bg-emerald-500/10 px-4 py-3 text-[13px] text-emerald-600 shadow-lg">
          <div className="flex items-start gap-3">
            <span>{autoNotice}</span>
            <button type="button" onClick={() => setAutoNotice("")} className="text-emerald-600 hover:text-emerald-600">✕</button>
          </div>
        </div>
      )}

      {/* ── Auto Activate setup popup (same screen, saves instead of activating) ── */}
      {autoTargetPortfolioId && (
        <Modal isOpen onClose={() => setAutoTargetPortfolioId(null)} isFullscreen showCloseButton={false} className="p-0">
          <PortfolioActivation
            portfolioId={autoTargetPortfolioId}
            status={ACTIVATION_MODE}
            currentDatetime={latestListenTsRef.current || nowIsoTs()}
            embedded
            onClose={() => setAutoTargetPortfolioId(null)}
            apiBase={API_BASE}
            onSelect={enableAutoActivation}
            selectLabel={autoActivations[autoTargetPortfolioId] ? "Update Auto Activate" : "Enable Auto Activate"}
            allowEmptySelection
            checkAllRows
            initialUncheckedIds={autoActivations[autoTargetPortfolioId]?.excluded_strategy_ids}
          />
        </Modal>
      )}

      {/* ── Portfolio activation popup (Activate button) ────────────── */}
      {activateTarget && (
        <Modal isOpen onClose={() => setActivateTarget(null)} isFullscreen showCloseButton={false} className="p-0">
          <PortfolioActivation
            portfolioId={activateTarget.portfolioId}
            status={activateTarget.status}
            currentDatetime={activateTarget.currentDatetime}
            embedded
            onClose={() => setActivateTarget(null)}
            apiBase={API_BASE}
          />
        </Modal>
      )}
    </>
  );
}
