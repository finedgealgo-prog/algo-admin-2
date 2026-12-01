import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import Collapse from "../../components/ui/Collapse";
import { useAuth } from "../../context/AuthContext";
import InvestorFilter from "./InvestorFilter";
import CryptoDayTicker from "../../components/common/CryptoDayTicker";
import { AlgoTestPositionsView, AlgoTestSummaryBar, MtmTools, ViewSwitch, type ViewMode } from "./AlgoTestSummary";
import { Modal } from "../../components/ui/modal";
import { authFetch, forceLogout, getAuthToken } from "../../utils/authGuard";

// AlgoTest positions in FastForward2's layout (Broker Settings row, Deployed
// → portfolio group → strategy rows). Backend: algo-2_0 /algo/algotest
// (api/routers/algotest.py) logs into algotest.in, lists its live /
// forward-test strategies with ₹ MTM (Delta contract value × ₹85, same as
// utils/deltaPnl.ts), and runs our own SL / Target / Lock / Trail SL at
// overall / group / strategy level — squared off via AlgoTest when hit
// (AlgoTest itself can't trail SL at broker level for crypto).
//
// AlgoTest is only asked for POSITION data (entries/exits), every 10s —
// live prices come from our own /algo/ws/update socket (ltp_update), and
// MTM is recomputed here on every tick with the backend's own multiplier.
const ALGO2_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const API_BASE = ALGO2_BASE + "/algo/algotest";
const WS_UPDATE_URL = ALGO2_BASE.replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://") + "/algo/ws/update";
const POSITIONS_POLL_MS = 10000;
const LTP_FLUSH_MS = 500;
const COLS = "grid grid-cols-[minmax(240px,1fr)_200px_150px_190px_440px] gap-6 items-center";

type Env = "live" | "paper";
type Scope = "all" | "broker" | "group" | "strategy";

interface SessionStatus {
  logged_in: boolean;
  has_credentials: boolean;
  phone: string;
  expires_in_seconds?: number | null;
  last_error?: string;
}

interface LegView {
  id: string;
  symbol: string;
  feed_token: string;
  option?: string;
  strike?: number;
  side: "BUY" | "SELL";
  quantity: number;
  entry_price: number | null;
  entry_time?: string;
  exit_price: number | null;
  exit_time?: string;
  ltp: number | null;
  ltp_source: string;
  pnl: number;
  pnl_usd?: number | null;
  is_open: boolean;
  exit_pending?: boolean;
  entered: boolean;
}

interface ExecutionView {
  id: string;
  name: string;
  ticker: string;
  is_crypto: boolean;
  status: string;
  active_on_server: boolean;
  broker_type: string;
  broker_id: string;
  broker_name: string;
  group_id: string;
  group_name: string;
  entry_time?: string;
  exit_time?: string;
  legs: LegView[];
  open_legs: number;
  is_open: boolean;
  fully_priced: boolean;
  pnl_multiplier: number;
  usd_multiplier?: number | null;
  mtm: number;
}

interface RiskSettings {
  StopLoss?: number | null;
  Target?: number | null;
  LockAndTrail?: { InstrumentMove?: number; StopLossMove?: number } | null;
  OverallTrailSL?: { InstrumentMove?: number; StopLossMove?: number } | null;
}

interface RiskRule {
  key: string;
  scope: Scope;
  target_id: string;
  status: "ACTIVE" | "SQUARING" | "HIT" | "FAILED" | "CLOSED" | "DISABLED";
  settings: RiskSettings;
  peak_pnl: number;
  current_floor: number;
  trailing_activated: boolean;
  last_mtm?: number | null;
  last_error?: string;
  hit?: { decision: string; mtm: number; threshold: number; at: string; squared_off?: string[]; already_squared_off?: string[] } | null;
  // computed + stored by the backend (services/algotest_risk.py compute_lock_state)
  lock_state?: { kind: "locked" | "waiting" | "trail-sl"; amount: number; peak: number; next_at?: number; next_value?: number; progress_pct?: number } | null;
  last_eval_at?: string;
}

interface PositionsResponse {
  environment: Env;
  fetched_at?: string;
  error?: string;
  executions: ExecutionView[];
  total_mtm: number;
  risks: Record<string, RiskRule>;
  archived_count?: number;
  brokers: { id: string; name: string; broker_type: string; logged_until?: string | null }[];
}

interface Group {
  group_id: string;
  group_name: string;
  items: ExecutionView[];
}

type TrailTab = "none" | "lock" | "lock-trail" | "trail-sl";

interface RiskForm {
  stopLoss: string;
  target: string;
  tab: TrailTab;
  lockTrigger: string;
  lockProfit: string;
  trailEvery: string;
  trailBy: string;
}

interface RiskTarget { scope: Scope; targetId: string; name: string; mtm: number }
interface ConfirmTarget { scope: Scope; targetId: string; label: string }

const EMPTY_FORM: RiskForm = { stopLoss: "", target: "", tab: "none", lockTrigger: "", lockProfit: "", trailEvery: "", trailBy: "" };

// ─── helpers ──────────────────────────────────────────────────────────────────

function formFromSettings(s?: RiskSettings | null): RiskForm {
  if (!s) return { ...EMPTY_FORM };
  const str = (v?: number | null) => (v == null || v === 0 ? "" : String(v));
  const f: RiskForm = { ...EMPTY_FORM, stopLoss: str(s.StopLoss), target: str(s.Target) };
  if (s.LockAndTrail?.InstrumentMove) {
    f.lockTrigger = str(s.LockAndTrail.InstrumentMove);
    f.lockProfit = str(s.LockAndTrail.StopLossMove);
    f.tab = s.OverallTrailSL?.InstrumentMove ? "lock-trail" : "lock";
  } else if (s.OverallTrailSL?.InstrumentMove) {
    f.tab = "trail-sl";
  }
  if (s.OverallTrailSL?.InstrumentMove) {
    f.trailEvery = str(s.OverallTrailSL.InstrumentMove);
    f.trailBy = str(s.OverallTrailSL.StopLossMove);
  }
  return f;
}

function settingsFromForm(f: RiskForm): RiskSettings {
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const out: RiskSettings = { StopLoss: num(f.stopLoss), Target: num(f.target), LockAndTrail: null, OverallTrailSL: null };
  if (f.tab === "lock" || f.tab === "lock-trail") out.LockAndTrail = { InstrumentMove: Number(f.lockTrigger || 0), StopLossMove: Number(f.lockProfit || 0) };
  if (f.tab === "lock-trail" || f.tab === "trail-sl") out.OverallTrailSL = { InstrumentMove: Number(f.trailEvery || 0), StopLossMove: Number(f.trailBy || 0) };
  return out;
}

function trailingLabel(s?: RiskSettings | null): string {
  if (!s) return "-";
  const lock = s.LockAndTrail?.InstrumentMove ? s.LockAndTrail : null;
  const trail = s.OverallTrailSL?.InstrumentMove ? s.OverallTrailSL : null;
  if (lock && trail) return `Lock ${lock.StopLossMove} @ ${lock.InstrumentMove}, Trail ${trail.StopLossMove}/${trail.InstrumentMove}`;
  if (lock) return `Lock ${lock.StopLossMove} @ ${lock.InstrumentMove}`;
  if (trail) return `Trail SL ${trail.StopLossMove}/${trail.InstrumentMove}`;
  return "-";
}

// Live lock state of an armed rule (not its configuration):
//  - Lock / Lock & Trail: locked yet? -> the profit currently locked (floor)
//  - Trail SL only: the stop loss as currently trailed
interface LockState { kind: "locked" | "waiting" | "trail-sl"; amount: number; note: string; next?: { at: number; value: number } }
function lockState(risk?: RiskRule | null): LockState | null {
  if (!risk || (risk.status !== "ACTIVE" && risk.status !== "SQUARING")) return null;
  // backend is the source of truth (same value on every system / browser)
  const b = risk.lock_state;
  if (b) {
    const next = b.next_at != null && b.next_value != null ? { at: b.next_at, value: b.next_value } : undefined;
    return { kind: b.kind, amount: b.amount, note: b.kind === "waiting" ? `locks at ${fmtMoney(b.amount)}` : `peak ${fmtMoney(b.peak)}`, next };
  }
  // fallback until the backend has evaluated this rule once
  const s = risk.settings;
  if (s.LockAndTrail?.InstrumentMove) {
    if (risk.trailing_activated) {
      // same step maths as risk/evaluator.py LOCK_AND_TRAIL: floor rises
      // by `by` for every full `every` of peak profit above the lock point
      const every = s.OverallTrailSL?.InstrumentMove ?? 0, by = s.OverallTrailSL?.StopLossMove ?? 0;
      const activation = s.LockAndTrail.InstrumentMove;
      const steps = every > 0 ? Math.floor(Math.max(0, risk.peak_pnl - activation) / every) : 0;
      const next = every > 0 && by > 0 ? { at: activation + (steps + 1) * every, value: risk.current_floor + by } : undefined;
      return { kind: "locked", amount: risk.current_floor, note: `peak ${fmtMoney(risk.peak_pnl)}`, next };
    }
    return { kind: "waiting", amount: s.LockAndTrail.InstrumentMove, note: `locks at ${fmtMoney(s.LockAndTrail.InstrumentMove)}` };
  }
  if (s.OverallTrailSL?.InstrumentMove && s.StopLoss) {
    const every = s.OverallTrailSL.InstrumentMove, by = s.OverallTrailSL.StopLossMove ?? 0;
    const sl = s.StopLoss - Math.floor(Math.max(0, risk.peak_pnl) / every) * by;
    return { kind: "trail-sl", amount: -sl, note: `peak ${fmtMoney(risk.peak_pnl)}` };
  }
  return null;
}

function fmtRound(n: number) {
  return "₹" + (n < 0 ? "-" : "") + Math.round(Math.abs(n)).toLocaleString("en-IN");
}

// What the user configured, in words (sidebar cards) — not live state.
function RiskConfigDetails({ risk }: { risk?: RiskRule | null }) {
  if (!risk || (risk.status !== "ACTIVE" && risk.status !== "SQUARING")) return null;
  const s = risk.settings;
  const lock = s.LockAndTrail?.InstrumentMove ? s.LockAndTrail : null;
  const trail = s.OverallTrailSL?.InstrumentMove ? s.OverallTrailSL : null;
  const rows: [string, string][] = [];
  if (s.StopLoss) rows.push(["Stop loss", fmtRound(-s.StopLoss)]);
  if (s.Target) rows.push(["Target", fmtRound(s.Target)]);
  if (lock) rows.push(["Lock", `${fmtRound(lock.StopLossMove ?? 0)} @ ${fmtRound(lock.InstrumentMove ?? 0)}`]);
  if (trail) rows.push([lock ? "Trail lock" : "Trail SL", `+${fmtRound(trail.StopLossMove ?? 0)} / every ${fmtRound(trail.InstrumentMove ?? 0)}`]);
  if (!rows.length) return null;
  return (
    <div className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-[1px] text-[10.5px] leading-[15px]">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <span className="text-muted">{k}</span>
          <span className="text-right font-medium tabular-nums text-body">{v}</span>
        </Fragment>
      ))}
    </div>
  );
}

// Full-width status pill under an MTM figure (sidebar cards).
function LockPill({ state, mtm }: { state: LockState | null; mtm: number }) {
  if (!state) return null;
  if (state.kind === "locked") {
    return (
      <div className="mt-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-[5px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">🔒 Profit locked</span>
          <span className="text-[12px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{fmtRound(state.amount)}</span>
        </div>
        {state.next && (
          <div className="mt-[2px] flex items-center justify-between gap-2 text-[10.5px] text-emerald-700/80 dark:text-emerald-300/80">
            <span>Next {fmtRound(state.next.value)}</span>
            <span className="tabular-nums">at peak {fmtRound(state.next.at)}</span>
          </div>
        )}
      </div>
    );
  }
  if (state.kind === "waiting") {
    const pct = state.amount > 0 ? Math.max(0, Math.min(100, (mtm / state.amount) * 100)) : 0;
    return (
      <div className="mt-2 rounded-md border border-border bg-card px-2 py-[5px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-body">Not locked</span>
          <span className="text-[11px] font-semibold tabular-nums text-body">Lock at {fmtRound(state.amount)}</span>
        </div>
        <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-surface-alt">
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-red-500/20 bg-red-500/5 px-2 py-[5px]">
      <span className="text-[11px] font-semibold text-body">Trail SL</span>
      <span className="text-[12px] font-bold tabular-nums" style={{ color: pnlColor(state.amount) }}>{fmtRound(state.amount)}</span>
    </div>
  );
}

function fmtMoney(n: number) {
  return "₹ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtMoneyUsd(n: number) {
  return "$ " + (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtBsCurrency(v?: number | null) {
  if (v == null || v === 0) return "-";
  return "₹ " + Math.round(v).toLocaleString("en-IN");
}
function fmtPrice(v: number | null | undefined) {
  return v == null || !isFinite(v) ? "-" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const pnlColor = (v: number) => (v >= 0 ? "#16a34a" : "#ef4444");
const timeOnly = (ts?: string) => (ts ? ts.slice(11, 19) : "-");

// AlgoTest timestamps are IST wall-clock with no zone marker.
function istToMs(dateTime: string): number {
  return new Date(dateTime.replace(" ", "T") + "+05:30").getTime();
}

function formatExpiry(seconds?: number | null): string {
  if (seconds == null) return "";
  if (seconds <= 0) return "expired";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return typeof body?.detail === "string" ? body.detail : JSON.stringify(body?.detail ?? body);
  } catch {
    return `HTTP ${res.status}`;
  }
}

function strategyStatus(ex: ExecutionView): { text: string; cls: string } {
  if (!ex.active_on_server || ex.status === "SquaredOff") return { text: "SQD OFF", cls: "squared-off" };
  if (ex.status === "Stopped" || ex.status === "Error") return { text: ex.status.toUpperCase(), cls: "stopped" };
  if (ex.status === "PendingLive") return { text: "PENDING", cls: "paused" };
  return { text: "RUNNING", cls: "running" };
}

// 0 = open position, 1 = running but flat (waiting for entry/re-entry),
// 2 = closed (squared off / stopped)
function openRank(ex: ExecutionView): number {
  if (ex.is_open) return 0;
  return ex.active_on_server ? 1 : 2;
}

// Open first, closed last — for groups (by their best member) and for the
// strategies inside each group. Stable within the same rank.
function groupExecutions(list: ExecutionView[]): Group[] {
  const map = new Map<string, Group>();
  for (const ex of list) {
    if (!map.has(ex.group_id)) map.set(ex.group_id, { group_id: ex.group_id, group_name: ex.group_name, items: [] });
    map.get(ex.group_id)!.items.push(ex);
  }
  const groups = [...map.values()];
  for (const g of groups) g.items = g.items.map((ex, i) => ({ ex, i })).sort((a, b) => openRank(a.ex) - openRank(b.ex) || a.i - b.i).map(x => x.ex);
  return groups
    .map((g, i) => ({ g, i, rank: Math.min(...g.items.map(openRank)) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(x => x.g);
}

// Re-price open legs from socket ticks — same formula as the backend
// (services/algotest_risk.py _leg_view), so page MTM == risk-engine MTM.
function withLivePrices(ex: ExecutionView, ltp: Record<string, number>): ExecutionView {
  let changed = false;
  const legs = ex.legs.map(leg => {
    if (!leg.is_open || leg.entry_price == null) return leg;
    const price = ltp[leg.feed_token];
    if (price == null) return leg;
    changed = true;
    const perUnit = leg.side === "SELL" ? leg.entry_price - price : price - leg.entry_price;
    return {
      ...leg,
      ltp: price,
      ltp_source: "live",
      pnl: perUnit * leg.quantity * ex.pnl_multiplier,
      pnl_usd: ex.usd_multiplier != null ? perUnit * leg.quantity * ex.usd_multiplier : leg.pnl_usd,
    };
  });
  if (!changed) return ex;
  return {
    ...ex,
    legs,
    fully_priced: legs.every(l => !l.is_open || l.ltp != null),
    mtm: legs.reduce((s, l) => s + l.pnl, 0),
  };
}

// ─── small components (FastForward2 look) ─────────────────────────────────────

function StatusBadge({ text, cls }: { text: string; cls: string }) {
  const map: Record<string, string> = {
    running: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    paused: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    stopped: "border-border bg-card text-muted",
    "squared-off": "border-border bg-card text-muted",
  };
  return <span className={`inline-flex items-center justify-center px-[6px] py-[2px] rounded-sm border text-[11px] font-semibold uppercase whitespace-nowrap ${map[cls] ?? map.stopped}`}>{text}</span>;
}

function BrokerCell({ ex, env }: { ex: ExecutionView; env: Env }) {
  const name = ex.broker_name || (env === "paper" ? "Forward" : ex.broker_type || "-");
  return (
    <div className="inline-flex items-center gap-2 text-heading text-sm min-w-0">
      <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded bg-primary/10 text-primary text-[8px] font-bold flex-none">{env === "paper" ? "FT" : "AT"}</span>
      <span className="truncate">{name}</span>
    </div>
  );
}

function CountdownOrMtm({ entryTime, pnl, hasEntered }: { entryTime?: string; pnl: number; hasEntered: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const target = entryTime ? istToMs(entryTime) : 0;
  const waiting = !hasEntered && target > now;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [waiting]);

  if (waiting) {
    const secs = Math.ceil((target - now) / 1000);
    const h = Math.floor(secs / 3600).toString().padStart(2, "0");
    const m = Math.floor((secs % 3600) / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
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
  return <div className="text-[14px] font-bold whitespace-nowrap tabular-nums" style={{ color: pnlColor(pnl) }}>{fmtMoney(pnl)}</div>;
}

function RiskChips({ risk }: { risk?: RiskRule }) {
  if (!risk || risk.status === "DISABLED") return null;
  const chip = "inline-flex items-center px-[7px] py-[2px] rounded text-[10px] font-semibold whitespace-nowrap border";
  if (risk.status === "HIT" || risk.status === "FAILED" || risk.status === "CLOSED") {
    const cls = risk.status === "FAILED" ? "bg-red-500/10 text-red-500 border-red-500/30" : "bg-surface-alt text-body border-border";
    const text = risk.status === "HIT" && risk.hit
      ? `Risk hit: ${risk.hit.decision.replace(/_/g, " ")} @ ${fmtMoney(risk.hit.mtm)} · ${timeOnly(risk.hit.at.replace("T", " "))} UTC`
      : risk.status === "FAILED" ? `Square off FAILED — ${risk.last_error ?? ""}`.slice(0, 120)
      : risk.hit ? `Risk hit: ${risk.hit.decision.replace(/_/g, " ")} @ ${fmtMoney(risk.hit.mtm)} — already squared off on AlgoTest`
      : "Risk closed (exited on AlgoTest)";
    return <div className="flex flex-wrap gap-1 mt-1"><span className={`${chip} ${cls}`}>{text}</span></div>;
  }
  const s = risk.settings;
  const blue = "bg-primary/10 text-primary border-primary/25";
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {!!s.StopLoss && <span className={`${chip} bg-red-500/10 text-red-500 border-red-500/30`}>SL {fmtBsCurrency(s.StopLoss)}</span>}
      {!!s.Target && <span className={`${chip} bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30`}>TGT {fmtBsCurrency(s.Target)}</span>}
      {trailingLabel(s) !== "-" && <span className={`${chip} ${blue}`}>{trailingLabel(s)}</span>}
      {risk.trailing_activated && <span className={`${chip} ${blue}`}>Floor {fmtMoney(risk.current_floor)}</span>}
      {risk.status === "SQUARING" && <span className={`${chip} bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/40`}>Squaring off…</span>}
    </div>
  );
}

function StrategyDetails({ ex }: { ex: ExecutionView }) {
  const [usd, setUsd] = useState(false);
  return (
    <div className="mx-3 mb-3 rounded-xl border border-border bg-surface-alt/40 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-body">Positions</span>
        {ex.is_crypto && (
          <div className="flex overflow-hidden rounded-full border border-border text-[11px] font-semibold">
            {(["INR", "USD"] as const).map(c => (
              <button key={c} type="button" onClick={() => setUsd(c === "USD")}
                className={`px-2.5 py-0.5 ${(c === "USD") === usd ? "bg-primary text-white" : "bg-card text-body"}`}>{c}</button>
            ))}
          </div>
        )}
      </div>
      <div className="overflow-x-auto dark:[color-scheme:dark]">
        <table className="w-full min-w-[720px] text-[12px]">
          <thead>
            <tr className="text-left text-body">
              <th className="py-1.5 pr-3 font-medium">Instrument</th>
              <th className="py-1.5 pr-3 font-medium">Side</th>
              <th className="py-1.5 pr-3 text-right font-medium">Qty</th>
              <th className="py-1.5 pr-3 text-right font-medium">Entry</th>
              <th className="py-1.5 pr-3 text-right font-medium">LTP</th>
              <th className="py-1.5 pr-3 text-right font-medium">Exit</th>
              <th className="py-1.5 text-right font-medium">P&amp;L</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ex.legs.map(leg => {
              const pnl = usd && leg.pnl_usd != null ? leg.pnl_usd : leg.pnl;
              return (
                <tr key={leg.id} className={leg.is_open ? "text-heading" : "text-muted"}>
                  <td className="py-1.5 pr-3 font-medium">{leg.symbol}</td>
                  <td className="py-1.5 pr-3">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${leg.side === "SELL" ? "bg-red-500/10 text-red-500" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"}`}>{leg.side}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{leg.quantity}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{fmtPrice(leg.entry_price)} <span className="text-muted">{timeOnly(leg.entry_time)}</span></td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {leg.is_open ? fmtPrice(leg.ltp) : "-"}
                    {leg.is_open && leg.ltp_source && <span className="ml-1 text-[10px] text-muted">{leg.ltp_source}</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {leg.exit_price != null ? <>{fmtPrice(leg.exit_price)} {leg.exit_pending ? <span className="text-[10px] text-amber-600 dark:text-amber-400">exit pending</span> : <span className="text-muted">{timeOnly(leg.exit_time)}</span>}</> : "-"}
                  </td>
                  <td className="py-1.5 text-right font-semibold tabular-nums" style={{ color: pnlColor(pnl) }}>{usd && leg.pnl_usd != null ? fmtMoneyUsd(pnl) : fmtMoney(pnl)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const btnOutline = "nx-btn nx-btn-outline h-8 px-4 text-xs";
const btnSquare = "nx-btn nx-btn-warn h-8 px-4 text-xs";
const inputCls = "mt-1.5 w-full h-11 rounded-xl border border-border bg-surface-alt/50 px-3.5 text-sm text-heading transition focus:border-primary focus:bg-card focus:ring-4 focus:ring-primary/15 focus:outline-none";

// ─── page ─────────────────────────────────────────────────────────────────────

export default function AlgoTestPositions() {
  // investor logins: read-only view of their one linked AlgoTest broker (the backend scopes the
  // data and refuses every action; this just hides the controls they can't use)
  const { user } = useAuth();
  const readOnly = user?.role === "investor";
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [saveCreds, setSaveCreds] = useState(true);
  const [showManual, setShowManual] = useState(false);
  const [manualCookie, setManualCookie] = useState("");
  const [manualCsrf, setManualCsrf] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [env, setEnv] = useState<Env>("live");
  const [data, setData] = useState<PositionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(new Set());
  const [openActionRow, setOpenActionRow] = useState("");
  // sidebar broker filter (null = all brokers), like FastForward2
  const [brokerFilter, setBrokerFilter] = useState<string | null>(null);
  // Deployed list: Strategy View (portfolio tree) or Positions View (every leg in one table)
  const [viewMode, setViewMode] = useState<ViewMode>("strategy");
  useEffect(() => { setBrokerFilter(null); }, [env]);

  const [riskTarget, setRiskTarget] = useState<RiskTarget | null>(null);
  const [form, setForm] = useState<RiskForm>(EMPTY_FORM);
  const [riskBusy, setRiskBusy] = useState(false);
  const [riskError, setRiskError] = useState("");
  const [confirm, setConfirm] = useState<ConfirmTarget | null>(null);
  // archive (closed strategies only): hidden + left out of every MTM, stored in Mongo
  const [archivingIds, setArchivingIds] = useState<Set<string>>(new Set());
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archivedList, setArchivedList] = useState<{ execution_id: string; name: string; group_name: string; broker_name: string; mtm_at_archive: number | null; archived_at: string }[]>([]);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);

  // live LTP from our own socket
  const [ltpMap, setLtpMap] = useState<Record<string, number>>({});
  const [socketStatus, setSocketStatus] = useState<"connecting" | "connected" | "closed">("closed");
  const pendingLtp = useRef<Record<string, number>>({});
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<number | null>(null);

  const loggedIn = !!session?.logged_in || !!session?.has_credentials;

  // why /session failed (e.g. an investor with no AlgoTest account linked) — shown instead of a blank page
  const [sessionError, setSessionError] = useState("");
  const loadSession = useCallback(async () => {
    try {
      const res = await authFetch(`${API_BASE}/session`);
      if (res.ok) { setSession(await res.json()); setSessionError(""); }
      else setSessionError(await readError(res));
    } catch (e) {
      setSessionError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const loadPositions = useCallback(async (silent = false, refresh = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!silent) setLoading(true);
    try {
      const res = await authFetch(`${API_BASE}/positions?environment=${env}${refresh ? "&refresh=true" : ""}`);
      if (!res.ok) {
        setError(await readError(res));
        if (res.status === 401) loadSession();
      } else {
        const body: PositionsResponse = await res.json();
        setData(body);
        setError(body.error || "");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [env, loadSession]);

  useEffect(() => { loadSession(); }, [loadSession]);

  useEffect(() => {
    if (!loggedIn) return;
    setData(null);
    loadPositions();
    const t = window.setInterval(() => loadPositions(true), POSITIONS_POLL_MS);
    return () => window.clearInterval(t);
  }, [loggedIn, env, loadPositions]);

  // ── /algo/ws/update: same socket + auth handshake FastForward2 uses ──
  useEffect(() => {
    if (!loggedIn) return;
    let stopped = false;
    const connect = () => {
      if (stopped) return;
      setSocketStatus("connecting");
      const ws = new WebSocket(WS_UPDATE_URL);
      wsRef.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token: getAuthToken() }));
      ws.onmessage = e => {
        let p: { type?: string; data?: { ltp?: { token: string; ltp: number }[] } };
        try { p = JSON.parse(e.data); } catch { return; }
        if (p.type === "connection_established" || p.type === "subscription_ack") { setSocketStatus("connected"); return; }
        if (p.type === "ltp_update" && Array.isArray(p.data?.ltp)) {
          setSocketStatus("connected");
          for (const item of p.data!.ltp!) {
            const v = Number(item.ltp);
            if (item.token && isFinite(v) && v > 0) pendingLtp.current[String(item.token)] = v;
          }
        }
      };
      ws.onclose = event => {
        if (wsRef.current !== ws) return;
        setSocketStatus("closed");
        if (event.code === 4401) { forceLogout(); return; }
        if (!stopped) reconnectRef.current = window.setTimeout(connect, 1000);
      };
      ws.onerror = () => setSocketStatus("closed");
    };
    connect();
    // batch ticks into one render every LTP_FLUSH_MS
    const flush = window.setInterval(() => {
      const batch = pendingLtp.current;
      if (!Object.keys(batch).length) return;
      pendingLtp.current = {};
      setLtpMap(prev => ({ ...prev, ...batch }));
    }, LTP_FLUSH_MS);
    return () => {
      stopped = true;
      window.clearInterval(flush);
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [loggedIn]);

  // ── session actions ──
  const doLogin = async () => {
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await authFetch(`${API_BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() || null, password: password || null, save_credentials: saveCreds }),
      });
      if (!res.ok) setLoginError(await readError(res));
      else { setSession(await res.json()); setPassword(""); }
    } catch (e) {
      setLoginError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoginBusy(false);
    }
  };

  const doManual = async () => {
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await authFetch(`${API_BASE}/session/manual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookie: manualCookie, csrf: manualCsrf }),
      });
      if (!res.ok) setLoginError(await readError(res));
      else { setSession(await res.json()); setManualCookie(""); setManualCsrf(""); setShowManual(false); }
    } finally {
      setLoginBusy(false);
    }
  };

  const doLogout = async (forget: boolean) => {
    await authFetch(`${API_BASE}/logout?forget_credentials=${forget}`, { method: "POST" });
    setData(null);
    loadSession();
  };

  // ── risk ──
  const openRisk = (t: RiskTarget) => {
    setRiskTarget(t);
    setForm(formFromSettings(data?.risks[`${t.scope}:${t.targetId}`]?.settings));
    setRiskError("");
  };

  const saveRisk = async () => {
    if (!riskTarget) return;
    setRiskBusy(true);
    setRiskError("");
    try {
      const res = await authFetch(`${API_BASE}/risk/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environment: env, scope: riskTarget.scope, target_id: riskTarget.targetId, name: riskTarget.name, ...settingsFromForm(form) }),
      });
      if (!res.ok) setRiskError(await readError(res));
      else { setRiskTarget(null); loadPositions(true); }
    } finally {
      setRiskBusy(false);
    }
  };

  const disableRisk = async () => {
    if (!riskTarget) return;
    setRiskBusy(true);
    try {
      await authFetch(`${API_BASE}/risk/disable`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environment: env, scope: riskTarget.scope, target_id: riskTarget.targetId }),
      });
      setRiskTarget(null);
      loadPositions(true);
    } finally {
      setRiskBusy(false);
    }
  };

  // ── square off ──
  // one click, no confirmation — hidden right away (optimistic), Unarchive
  // from the "Archived" list if it was a mistake
  const doArchive = async (ids: string[]) => {
    if (!ids.length) return;
    setArchivingIds(prev => new Set([...prev, ...ids]));
    try {
      const res = await authFetch(`${API_BASE}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environment: env, execution_ids: ids }),
      });
      if (!res.ok) setError(`Archive failed: ${await readError(res)}`);
      else {
        const body: { archived: string[]; skipped_running: string[] } = await res.json();
        if (body.skipped_running.length) {
          setNotice(`${body.skipped_running.length} still running — not archived.`);
          window.setTimeout(() => setNotice(""), 6000);
        }
      }
      await loadPositions(true);
    } finally {
      setArchivingIds(prev => { const n = new Set(prev); ids.forEach(i => n.delete(i)); return n; });
    }
  };

  const openArchived = async () => {
    setArchivedOpen(true);
    const res = await authFetch(`${API_BASE}/archived?environment=${env}`);
    if (res.ok) setArchivedList((await res.json()).archived ?? []);
  };

  const doUnarchive = async (id: string) => {
    await authFetch(`${API_BASE}/unarchive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ environment: env, execution_ids: [id] }),
    });
    setArchivedList(list => list.filter(a => a.execution_id !== id));
    loadPositions(true);
  };

  const doSquareOff = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    setConfirmError("");
    try {
      const res = await authFetch(`${API_BASE}/square-off`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ environment: env, scope: confirm.scope, target_id: confirm.targetId }),
      });
      if (!res.ok) setConfirmError(await readError(res));
      else {
        const body: { squared_off: string[]; already_squared_off: string[]; failed: Record<string, string> } = await res.json();
        const failed = Object.keys(body.failed ?? {}).length;
        const already = body.already_squared_off?.length ?? 0;
        if (failed) setConfirmError(`${body.squared_off.length} squared off, ${failed} failed: ${Object.values(body.failed).join("; ")}`);
        else {
          setConfirm(null);
          setNotice(!body.squared_off.length && already
            ? `Already squared off on AlgoTest (${already}) — no square-off call sent.`
            : `Squared off ${body.squared_off.length} strateg${body.squared_off.length === 1 ? "y" : "ies"} on AlgoTest${already ? `, ${already} were already squared off` : ""}.`);
          window.setTimeout(() => setNotice(""), 8000);
        }
        loadPositions(true);
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    setter(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const liveExecutions = useMemo(
    () => (data?.executions ?? []).filter(ex => !archivingIds.has(ex.id)).map(ex => withLivePrices(ex, ltpMap)),
    [data, ltpMap, archivingIds],
  );
  const allMtm = useMemo(() => liveExecutions.reduce((s, ex) => s + ex.mtm, 0), [liveExecutions]);
  const brokerEntries = useMemo(() => (data?.brokers ?? []).map(b => {
    const items = liveExecutions.filter(ex => ex.broker_id === b.id);
    return {
      ...b,
      mtm: items.reduce((s, ex) => s + ex.mtm, 0),
      strategyCount: items.length,
      runningCount: items.filter(ex => ex.active_on_server).length,
      openLegCount: items.reduce((s, ex) => s + ex.open_legs, 0),
    };
  }), [data, liveExecutions]);
  const selectedBroker = brokerEntries.find(b => b.id === brokerFilter) ?? null;
  const visibleExecutions = useMemo(() => (brokerFilter ? liveExecutions.filter(ex => ex.broker_id === brokerFilter) : liveExecutions), [liveExecutions, brokerFilter]);
  const groups = useMemo(() => groupExecutions(visibleExecutions), [visibleExecutions]);
  const totalMtm = useMemo(() => visibleExecutions.reduce((s, ex) => s + ex.mtm, 0), [visibleExecutions]);
  // Broker Settings card: the selected broker's rule, or the overall one
  const bsScope: Scope = selectedBroker ? "broker" : "all";
  const bsTargetId = selectedBroker ? selectedBroker.id : "all";
  const bsName = selectedBroker ? selectedBroker.name : env === "live" ? "All live brokers" : "All forward-test strategies";
  const overallRisk = data?.risks[`${bsScope}:${bsTargetId}`];
  const overallArmed = overallRisk?.status === "ACTIVE" || overallRisk?.status === "SQUARING";
  const runningCount = visibleExecutions.filter(e => e.active_on_server).length;
  const allOpenLegs = liveExecutions.reduce((s, ex) => s + ex.open_legs, 0);
  const allRunning = liveExecutions.filter(ex => ex.active_on_server).length;

  return (
    <>
      <PageMeta
        title={data ? `${allMtm >= 0 ? "▲" : "▼"} ${fmtMoney(Math.round(allMtm * 100) / 100)} | AlgoTest` : "AlgoTest Positions"}
        description="AlgoTest live and forward-test positions with our-side trail SL" />
      <div className="min-h-screen w-full font-body text-heading">

        {/* ── BTC / ETH day change ── */}
        <CryptoDayTicker />

        {/* ── AlgoTest connection ─────────────────────────────────────── */}
        <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px]">
          <span className="font-heading text-2xl font-extrabold tracking-tight text-heading">AlgoTest Positions</span>
          {/* sub-admin: view the page as one of their investors (narrows to that investor's broker) */}
          {(user?.role === "subadmin" || user?.is_admin) && loggedIn && (
            <InvestorFilter brokerFilter={brokerFilter} onSelect={setBrokerFilter}
              brokerName={(id) => data?.brokers.find((b) => b.id === id)?.name ?? null} />
          )}
          {session && (
            <>
              <span className={`inline-flex items-center px-2 py-[2px] rounded-sm border text-[11px] font-semibold uppercase ${session.logged_in ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "border-red-500/30 bg-red-500/10 text-red-500"}`}>
                {session.logged_in ? "AlgoTest connected" : "Not connected"}
              </span>
              {session.phone && <span className="text-body">{session.phone}</span>}
              {session.logged_in && session.expires_in_seconds != null && <span className="text-body">token expires in {formatExpiry(session.expires_in_seconds)}</span>}
              {session.has_credentials && <span className="text-muted">(auto re-login on)</span>}
              {loggedIn && (
                <span className="ml-2 inline-flex items-center gap-2 whitespace-nowrap">
                  <span className="h-4 w-px bg-border" />
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[12px] text-body">Running <b className="tabular-nums text-heading">{runningCount} / {data?.executions.length ?? 0}</b></span>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ${socketStatus === "connected" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
                    <i className={`h-1.5 w-1.5 rounded-full ${socketStatus === "connected" ? "bg-emerald-500" : "bg-amber-400"}`} />
                    {socketStatus === "connected" ? "Socket live" : socketStatus === "connecting" ? "Connecting…" : "Reconnecting…"}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[12px] text-body">Positions (AlgoTest) <b className="tabular-nums text-heading">{data?.fetched_at ? new Date(data.fetched_at).toLocaleTimeString() : "-"}</b></span>
                </span>
              )}
              {loggedIn && !readOnly && (
                <span className="ml-auto flex gap-2">
                  <button type="button" className={btnOutline} onClick={() => doLogout(false)}>Logout</button>
                  <button type="button" className="nx-btn nx-btn-danger h-8 px-4 text-xs" onClick={() => doLogout(true)}>Forget login</button>
                </span>
              )}
            </>
          )}
        </div>

        {!session && sessionError && (
          <div className="mb-6 max-w-[760px] rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-[13px] text-amber-600">
            {readOnly
              ? "Your positions aren't set up yet — ask your admin to link your AlgoTest account."
              : `Couldn't load the AlgoTest session: ${sessionError}`}
          </div>
        )}

        {readOnly && session && !loggedIn && (
          <div className="mb-6 max-w-[760px] rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-[13px] text-amber-600">
            Positions are temporarily unavailable. Please check again in a little while.
          </div>
        )}

        {session && !loggedIn && !readOnly && (
          <div className="mb-6 max-w-[760px] rounded-2xl border border-border bg-card p-6 shadow-[0_20px_50px_-28px_rgba(31,41,55,0.35)]">
            <p className="mb-3 font-heading text-[17px] font-bold text-heading">Login to AlgoTest</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-[12px] font-medium text-body">algotest.in phone (namma app login illa)
                <input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} placeholder="AlgoTest registered mobile" />
              </label>
              <label className="text-[12px] font-medium text-body">Password
                <input className={inputCls} type="password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && doLogin()} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-[13px] text-body">
                <input type="checkbox" checked={saveCreds} onChange={e => setSaveCreds(e.target.checked)} className="accent-primary" /> Save for auto re-login
              </label>
              <button type="button" className="nx-btn nx-btn-primary h-10 px-6 text-[13px]" disabled={loginBusy || !phone || !password} onClick={doLogin}>
                {loginBusy ? "Logging in…" : "Login"}
              </button>
              <button type="button" className="text-[12px] text-primary underline" onClick={() => setShowManual(v => !v)}>Captcha/OTP block aana? Browser cookie paste pannunga</button>
            </div>
            {showManual && (
              <div className="mt-3 grid gap-2">
                <textarea className="w-full h-20 rounded-xl border border-border bg-surface-alt/50 p-3 font-mono text-xs text-heading focus:border-primary focus:outline-none" value={manualCookie} onChange={e => setManualCookie(e.target.value)} placeholder="Cookie header from an api.algotest.in request (DevTools → Network → Copy as cURL)" />
                <input className={`${inputCls} font-mono text-xs`} value={manualCsrf} onChange={e => setManualCsrf(e.target.value)} placeholder="x-csrf-token-access (optional if cookie has csrf_access_token)" />
                <button type="button" className={`${btnOutline} w-fit`} disabled={loginBusy || !manualCookie} onClick={doManual}>Save session</button>
              </div>
            )}
            {(loginError || session.last_error) && <p className="mt-3 text-[13px] text-red-500">{loginError || session.last_error}</p>}
          </div>
        )}

        {loggedIn && (
          <div className="flex gap-5">
          {/* ── Sidebar: Total MTM + one card per AlgoTest broker account ── */}
          <aside className="nx-fade-up w-[250px] min-w-[250px] shrink-0 self-start overflow-hidden rounded-2xl border border-border bg-card shadow-[0_20px_50px_-30px_rgba(31,41,55,0.35)]">
            {/* header: title + live feed badge */}
            <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[#4cc3d6] text-white shadow-[0_8px_18px_-8px_rgb(var(--nx-primary-rgb)/0.8)]">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" /></svg>
                </span>
                <span className="font-heading text-[15px] font-bold leading-tight text-heading">Portfolio<br /><span className="text-[12px] font-semibold text-muted">Monitor</span></span>
              </div>
              <div className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide ${socketStatus === "connected" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
                <span className="relative flex h-2 w-2">
                  <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${socketStatus === "connected" ? "bg-green-500" : "bg-amber-400"}`} />
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${socketStatus === "connected" ? "bg-green-500" : "bg-amber-400"}`} />
                </span>
                {socketStatus === "connected" ? "Live LTP" : socketStatus === "connecting" ? "Connecting…" : "Reconnecting…"}
              </div>
            </div>

            {/* Total MTM: plain card, label and value on one line */}
            <div onClick={() => setBrokerFilter(null)} title="Show all brokers"
              className={`relative mx-3 cursor-pointer rounded-xl border px-3.5 py-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_30px_-18px_rgb(var(--nx-primary-rgb)/0.6)] ${brokerFilter === null ? "border-primary" : "border-border"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-heading">Total MTM</span>
                <span className="text-[14px] font-bold tabular-nums whitespace-nowrap" style={{ color: pnlColor(allMtm) }}>{fmtMoney(allMtm)}</span>
              </div>
              <p className="mt-1 text-[11px] text-muted"><b className="font-semibold text-body">{allRunning}/{liveExecutions.length}</b> running • <b className="font-semibold text-body">{allOpenLegs}</b> open legs</p>
              <LockPill state={lockState(data?.risks["all:all"])} mtm={allMtm} />
              <RiskConfigDetails risk={data?.risks["all:all"]} />
            </div>

            {/* brokers */}
            <div className="mt-4 flex items-center justify-between px-4">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">Brokers</span>
              <span className="rounded-full bg-surface-alt px-2 py-0.5 text-[10.5px] font-bold text-body">{brokerEntries.length}</span>
            </div>
            <div className="flex flex-col gap-2 px-3 pb-3 pt-2">
              {brokerEntries.length === 0
                ? <p className="text-[11px] text-muted px-1 py-2">No brokers with strategies.</p>
                : brokerEntries.map(entry => {
                  const isSelected = brokerFilter === entry.id;
                  const bRisk = data?.risks[`broker:${entry.id}`];
                  return (
                    <div key={entry.id} onClick={() => setBrokerFilter(entry.id)}
                      className={`group/broker relative flex flex-col overflow-hidden rounded-xl border px-3 py-2.5 cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_14px_30px_-18px_rgb(var(--nx-primary-rgb)/0.6)] ${isSelected ? "border-primary bg-primary/[0.07]" : "border-border bg-card"}`}>
                      <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] bg-primary transition-opacity duration-300 ${isSelected ? "opacity-100" : "opacity-0 group-hover/broker:opacity-50"}`} />
                      <div className="flex items-center gap-2.5">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-heading text-[13px] font-bold uppercase transition-colors duration-300 ${isSelected ? "bg-primary text-white" : "bg-surface-alt text-primary"}`}>{entry.name.charAt(0)}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-[13px] font-semibold text-heading truncate" title={entry.broker_type}>{entry.name}</span>
                            <span className="text-[13px] font-bold whitespace-nowrap shrink-0 tabular-nums" style={{ color: pnlColor(entry.mtm) }}>{fmtMoney(entry.mtm)}</span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] text-muted"><b className="font-semibold text-body">{entry.runningCount}/{entry.strategyCount}</b> running • <b className="font-semibold text-body">{entry.openLegCount}</b> open legs</p>
                        </div>
                      </div>
                      {bRisk && (bRisk.status === "ACTIVE" || bRisk.status === "SQUARING") ? (
                        <>
                          <LockPill state={lockState(bRisk)} mtm={entry.mtm} />
                          <RiskConfigDetails risk={bRisk} />
                        </>
                      ) : <RiskChips risk={bRisk} />}
                    </div>
                  );
                })}
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            {/* ── Live / Forward tabs ── */}
            <div className="nx-fade-up relative mb-4 inline-grid grid-cols-2 rounded-full border border-border bg-surface-alt p-1">
              <span aria-hidden className="absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-full bg-primary shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.7)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `translateX(${env === "paper" ? 100 : 0}%)` }} />
              {(["live", "paper"] as Env[]).map(e => (
                <button key={e} type="button" onClick={() => setEnv(e)}
                  className={`relative z-10 h-9 min-w-[140px] rounded-full px-6 font-heading text-[13px] font-semibold transition-colors duration-300 ${env === e ? "text-white" : "text-body hover:text-primary"}`}>
                  {e === "live" ? "Live Trade" : "Forward Test"}
                </button>
              ))}
            </div>

            {/* ── Broker Settings row ── */}
            <div className="nx-fade-up flex flex-wrap items-stretch justify-between gap-6 w-full px-5 py-4 mb-5 bg-card rounded-2xl border border-border shadow-[0_20px_50px_-28px_rgba(31,41,55,0.35)]">
              <div className="shrink-0">
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-1.5 pb-2.5 border-b border-border">
                    <p className="font-heading text-[18px] font-bold leading-tight tracking-tight text-heading">{selectedBroker ? `${selectedBroker.name} Broker Settings` : "Broker Settings"}</p>
                    {!selectedBroker && brokerEntries.length > 1 && <span className="text-[11px] text-muted">(all brokers)</span>}
                    {overallArmed && <span className="ml-1 inline-flex items-center px-[6px] py-[1px] rounded-sm border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">ARMED</span>}
                  </div>
                  <div className="flex flex-wrap items-stretch gap-0">
                    {[
                      { label: "Stop Loss", value: overallArmed ? fmtBsCurrency(overallRisk?.settings.StopLoss) : "-" },
                      { label: "Target Profit", value: overallArmed ? fmtBsCurrency(overallRisk?.settings.Target) : "-" },
                      { label: "Trailing Options", value: (() => {
                        const ls = lockState(overallRisk);
                        if (!ls) return "-";
                        if (ls.kind === "locked") return <span className="text-emerald-600 dark:text-emerald-400" title={`Lock & trail: ${trailingLabel(overallRisk?.settings)}`}>🔒 {fmtRound(ls.amount)}</span>;
                        if (ls.kind === "waiting") return <span className="text-[14px] text-muted" title={trailingLabel(overallRisk?.settings)}>Not locked</span>;
                        return <span style={{ color: pnlColor(ls.amount) }} title={trailingLabel(overallRisk?.settings)}>SL {fmtRound(ls.amount)}</span>;
                      })() },
                    ].map((m, i) => (
                      <div key={m.label} className={`min-w-[96px] px-4 ${i === 0 ? "pl-0" : ""} ${i === 2 ? "border-r-0" : "border-r border-border"}`}>
                        <div className="mb-1.5 text-[11px] font-medium text-body">{m.label}</div>
                        <div className="text-[18px] font-medium leading-none tracking-tight text-heading whitespace-nowrap">{m.value}</div>
                      </div>
                    ))}
                    {!readOnly && (
                    <button type="button" onClick={() => openRisk({ scope: bsScope, targetId: bsTargetId, name: bsName, mtm: totalMtm })}
                      className="nx-btn nx-btn-soft h-8 px-5 text-xs shrink-0 ml-4">
                      Edit
                    </button>
                    )}
                  </div>
                  {overallArmed && (() => { const ls = lockState(overallRisk); return ls && ls.kind !== "waiting" ? <div className="text-[11px] text-body">Peak profit {fmtMoney(overallRisk!.peak_pnl)}{ls.next ? ` · next lock ${fmtRound(ls.next.value)} at ${fmtRound(ls.next.at)}` : ""}</div> : ls ? <div className="text-[11px] text-body">{ls.note}</div> : null; })()}
                  {overallRisk && !overallArmed && <RiskChips risk={overallRisk} />}
                </div>
              </div>

              <div className="flex flex-1 items-center gap-4 border-l border-border px-6">
                <div className="flex items-center gap-2">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-body shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
                  <span className="text-[14px] font-semibold text-heading">Total MTM</span>
                </div>
                <span className="text-[15px] font-bold tabular-nums whitespace-nowrap" style={{ color: pnlColor(totalMtm) }}>{fmtMoney(totalMtm)}</span>
                <MtmTools totalMtm={totalMtm} records={visibleExecutions} title={`${selectedBroker ? selectedBroker.name : "All brokers"} — Total MTM`} />
                <button type="button" title="Re-fetch positions from AlgoTest" onClick={() => loadPositions(false, true)} className="w-9 h-9 flex items-center justify-center rounded-full bg-surface-alt text-heading hover:text-primary transition-colors">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className={loading ? "animate-spin" : ""}><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992V4.356M2.985 19.644v-4.992h4.992m0 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182" /></svg>
                </button>
              </div>

            </div>

            {/* ── Charges: brokerage, taxes, margin, net debit/credit ── */}
            <AlgoTestSummaryBar executions={visibleExecutions} />

            {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{error}</div>}
            {notice && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-600 dark:text-emerald-400">{notice}</div>}

            {/* ── Deployed ── */}
            <div className="flex items-center gap-3 mb-4 text-heading">
              <span className="font-heading text-xl font-bold">Deployed</span>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className="w-[22px] h-[22px] text-heading shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
              <span className="ml-auto"><ViewSwitch value={viewMode} onChange={setViewMode} /></span>
              {!readOnly && (<>
              <button type="button" onClick={openArchived}
                className="nx-btn nx-btn-outline h-[38px] px-5 text-[13px]">
                Archived{data?.archived_count ? ` (${data.archived_count})` : ""}
              </button>
              <button type="button" disabled={runningCount === 0}
                onClick={() => { setConfirmError(""); setConfirm({ scope: bsScope, targetId: bsTargetId, label: selectedBroker ? `ALL ${runningCount} running strategies on broker "${selectedBroker.name}"` : `ALL ${runningCount} running ${env === "live" ? "live" : "forward-test"} strategies (every broker)` }); }}
                className="nx-btn nx-btn-danger h-[38px] px-5 text-[13px]">
                Overall Square Off
              </button>
              </>)}
            </div>

            {viewMode === "positions" ? <AlgoTestPositionsView executions={visibleExecutions} /> : (
            <div className="overflow-x-auto pb-2 pl-4 dark:[color-scheme:dark]">
              <div className="min-w-full w-max">
                <div className={`${COLS} w-full pl-[14px] pr-[18px] py-3 rounded-xl bg-surface-alt text-body text-xs font-semibold uppercase tracking-wide`}>
                  <span>Name</span><span>Broker</span><span>Status</span><span>MTM</span><span className="text-right pr-2">Actions</span>
                </div>

                {!data && <div className="mt-4 px-[14px] py-[18px] border border-dashed border-border rounded-lg bg-card text-body text-[13px] text-center">{loading ? "Loading AlgoTest positions…" : error || "—"}</div>}
                {data && !groups.length && <div className="mt-4 px-[14px] py-[18px] border border-dashed border-border rounded-lg bg-card text-body text-[13px] text-center">No {env === "live" ? "live" : "forward-test"} strategies on AlgoTest.</div>}
                {groups.length > 0 && <div className="mt-6 mb-1 px-1 text-[13px] font-semibold text-body">Portfolios</div>}

                {groups.map(group => {
                  const gid = group.group_id;
                  const activeCount = group.items.filter(i => i.active_on_server).length;
                  const pStatus = activeCount > 0 ? { text: "RUNNING", cls: "running" } : { text: "SQD OFF", cls: "squared-off" };
                  const totalOpenPos = group.items.reduce((s, i) => s + i.open_legs, 0);
                  const gPnl = group.items.reduce((s, i) => s + i.mtm, 0);
                  const isExpanded = expandedGroups.has(gid);
                  const gRisk = data?.risks[`group:${gid}`];
                  return (
                    <div key={gid} className={`nx-acc-item nx-fade-up relative mt-4 w-full ${isExpanded ? "open" : ""}`}>
                      {/* Group row */}
                      <div className={`group ${COLS} min-h-[52px] pl-7 pr-[17px] py-1.5 cursor-pointer`}
                        onClick={() => { toggleSet(setExpandedGroups, gid); setOpenActionRow(`group:${gid}`); }}>
                        <div className="flex items-center gap-[10px] min-w-0">
                          <input type="checkbox" onClick={e => e.stopPropagation()} disabled={activeCount === 0} className="w-[18px] h-[18px] accent-primary cursor-pointer shrink-0" />
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <span aria-hidden className={`nx-acc-icon sm nx-tree-toggle parent ${isExpanded ? "open" : ""}`} />
                              <span className={`font-heading text-[15px] font-bold truncate transition-colors duration-300 ${isExpanded ? "text-primary" : "text-heading"}`}>{group.group_name}</span>
                              <span className="shrink-0 whitespace-nowrap text-[12px] text-muted">Open Pos: {totalOpenPos}</span>
                            </div>
                            <RiskChips risk={gRisk} />
                          </div>
                        </div>
                        <BrokerCell ex={group.items[0]} env={env} />
                        <div><StatusBadge text={`${pStatus.text} ${activeCount}/${group.items.length}`} cls={pStatus.cls} /></div>
                        <div className="text-[14px] font-bold whitespace-nowrap tabular-nums" style={{ color: pnlColor(gPnl) }}>{fmtMoney(gPnl)}</div>
                        <div className={`flex justify-end items-center gap-2 pr-2 transition-opacity duration-150 ${openActionRow === `group:${gid}` ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto"}`}
                          onClick={e => e.stopPropagation()}>
                          <MtmTools totalMtm={gPnl} records={group.items} title={group.group_name} />
                          <span className="h-5 w-px bg-border" />
                          {!readOnly && activeCount > 0 && (
                            <button type="button" className={btnSquare}
                              onClick={() => { setConfirmError(""); setConfirm({ scope: "group", targetId: gid, label: `group "${group.group_name}" (${activeCount} running)` }); }}>
                              Square Off
                            </button>
                          )}
                          {!readOnly && activeCount > 0 && (
                            <button type="button" className={btnOutline} onClick={() => openRisk({ scope: "group", targetId: gid, name: group.group_name, mtm: gPnl })}>Risk</button>
                          )}
                          {!readOnly && activeCount === 0 && (
                            <button type="button" className={btnOutline}
                              disabled={group.items.some(i => archivingIds.has(i.id))}
                              onClick={() => doArchive(group.items.map(i => i.id))}>
                              Archive
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Strategy rows */}
                      <Collapse open={isExpanded}>
                        <div className="nx-tree pr-4 pt-1 pb-4">
                          {group.items.map(ex => {
                            const sid = ex.id;
                            const st = strategyStatus(ex);
                            const detailOpen = expandedDetails.has(sid);
                            const sRisk = data?.risks[`strategy:${sid}`];
                            const hasEntered = ex.legs.some(l => l.entered);
                            return (
                              <div key={sid} className={`nx-acc-item child nx-tree-item group/row mt-3 first:mt-0 w-full ${ex.mtm > 0 ? "profit" : ex.mtm < 0 ? "loss" : ""} ${detailOpen ? "open" : ""}`}>
                                <div className={`${COLS} min-h-[48px] pl-7 pr-0 py-1.5 cursor-pointer`} onClick={() => setOpenActionRow(`strategy:${sid}`)}>
                                  <div className="flex items-center gap-[10px] min-w-0">
                                    <input type="checkbox" disabled={!ex.active_on_server} className="w-[18px] h-[18px] accent-primary cursor-pointer shrink-0" />
                                    <div className="min-w-0">
                                      <div className="flex min-w-0 items-center gap-2">
                                        <button type="button" aria-label={detailOpen ? "Hide Details" : "Show Details"} className={`nx-acc-icon sm nx-tree-toggle ${detailOpen ? "open" : ""}`}
                                          onClick={e => { e.stopPropagation(); toggleSet(setExpandedDetails, sid); }} />
                                        <span className={`text-[13px] font-semibold truncate transition-colors duration-300 ${detailOpen ? "text-primary" : "text-heading"}`}>{ex.name || "Untitled"}</span>
                                        <span className="shrink-0 whitespace-nowrap text-[12px] text-muted">{ex.ticker ? `${ex.ticker} • ` : ""}Open Pos: {ex.open_legs}</span>
                                      </div>
                                      <RiskChips risk={sRisk} />
                                    </div>
                                  </div>
                                  <BrokerCell ex={ex} env={env} />
                                  <div><StatusBadge text={st.text} cls={st.cls} /></div>
                                  <div>
                                    <CountdownOrMtm entryTime={ex.entry_time} pnl={ex.mtm} hasEntered={hasEntered} />
                                    {ex.is_open && !ex.fully_priced && <div className="text-[10px] text-amber-600 dark:text-amber-400">price missing</div>}
                                  </div>
                                  <div className={`flex justify-end items-center gap-2 pr-2 transition-opacity duration-150 ${openActionRow === `strategy:${sid}` ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none md:group-hover/row:opacity-100 md:group-hover/row:pointer-events-auto"}`}
                                    onClick={e => e.stopPropagation()}>
                                    <MtmTools totalMtm={ex.mtm} records={[ex]} title={ex.name || "Strategy"} />
                                    <span className="h-5 w-px bg-border" />
                                    <button type="button" className={btnOutline} onClick={() => toggleSet(setExpandedDetails, sid)}>{detailOpen ? "Hide Details" : "Show Details"}</button>
                                    {!readOnly && ex.active_on_server && (
                                      <button type="button" className={ex.open_legs > 0 ? btnSquare : btnOutline}
                                        onClick={() => { setConfirmError(""); setConfirm({ scope: "strategy", targetId: sid, label: `strategy "${ex.name}"` }); }}>
                                        {ex.open_legs > 0 ? "Square Off" : "Stop"}
                                      </button>
                                    )}
                                    {!readOnly && ex.active_on_server && (
                                      <button type="button" className={btnOutline} onClick={() => openRisk({ scope: "strategy", targetId: sid, name: ex.name, mtm: ex.mtm })}>Risk</button>
                                    )}
                                    {!readOnly && !ex.active_on_server && !ex.is_open && (
                                      <button type="button" className={btnOutline}
                                        disabled={archivingIds.has(sid)}
                                        onClick={() => doArchive([sid])}>
                                        Archive
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <Collapse open={detailOpen}><StrategyDetails ex={ex} /></Collapse>
                              </div>
                            );
                          })}
                        </div>
                      </Collapse>
                    </div>
                  );
                })}
              </div>
            </div>
            )}
          </div>
          </div>
        )}
      </div>

      {/* ── Risk modal ── */}
      <Modal isOpen={!!riskTarget} onClose={() => setRiskTarget(null)} className="m-4 max-w-[560px]"
        closeButtonClassName="-right-3! -top-3! sm:-right-3.5! sm:-top-3.5! flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-heading shadow-[0_10px_24px_-8px_rgba(1,19,22,0.45)] transition-all duration-300 hover:rotate-90 hover:border-primary hover:bg-primary hover:text-white">
        {riskTarget && (() => {
          const existing = data?.risks[`${riskTarget.scope}:${riskTarget.targetId}`];
          const armed = existing?.status === "ACTIVE" || existing?.status === "SQUARING";
          const lockOn = form.tab === "lock" || form.tab === "lock-trail";
          return (
            <div>
              {/* header: compact, a thin teal accent line on top */}
              <div className="relative overflow-hidden rounded-t-3xl border-b border-border px-6 pb-4 pt-5">
                <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-[#4cc3d6] to-accent" />
                <div className="flex items-center gap-3 pr-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                      <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" />
                      <path d="M9 12l2 2 4-4" />
                    </svg>
                  </span>
                  <div className="min-w-0 shrink-0">
                    <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-primary">{env === "live" ? "Live" : "Forward test"} · Risk</div>
                    <h2 className="truncate font-heading text-[17px] font-bold leading-tight text-heading">
                      {riskTarget.scope === "all" ? "Broker Settings — all brokers" : riskTarget.scope === "broker" ? `${riskTarget.name} Broker Settings` : riskTarget.scope === "group" ? "Portfolio Risk" : "Strategy Risk"}
                    </h2>
                  </div>
                  {/* name + MTM fill the space right of the title */}
                  <div className="ml-auto flex min-w-0 shrink flex-col items-end gap-1 text-[12px]">
                    <span className="max-w-[200px] truncate rounded-full bg-surface-alt px-2.5 py-0.5 font-medium text-heading" title={riskTarget.name}>{riskTarget.name}</span>
                    <span className="whitespace-nowrap text-muted">MTM <b className="font-heading text-[14px] tabular-nums" style={{ color: pnlColor(riskTarget.mtm) }}>{fmtMoney(riskTarget.mtm)}</b></span>
                  </div>
                </div>
                <p className="mt-3 text-[11.5px] text-muted">Hit aana AlgoTest la {riskTarget.scope === "strategy" ? "intha strategy" : "ithula running ellaa strategies um"} square off aagum.</p>
              </div>

              <div className="px-6 pb-2 pt-5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-[12px] font-semibold text-heading"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-red-500" />Stop Loss (₹ MTM loss)</span>
                    <span className="relative mt-1.5 block"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted">₹</span>
                    <input className={`${inputCls} mt-0! pl-8`} type="number" min={0} value={form.stopLoss} onChange={e => setForm({ ...form, stopLoss: e.target.value })} placeholder="e.g. 3500" /></span>
                  </label>
                  <label className="text-[12px] font-semibold text-heading"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-500" />Target Profit (₹)</span>
                    <span className="relative mt-1.5 block"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted">₹</span>
                    <input className={`${inputCls} mt-0! pl-8`} type="number" min={0} value={form.target} onChange={e => setForm({ ...form, target: e.target.value })} placeholder="e.g. 5000" /></span>
                  </label>
                </div>

                <div className="mt-5 rounded-2xl border border-border bg-surface-alt/40 p-4">
                  <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold text-heading">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-primary"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>
                    Trailing Options
                  </div>
                  <div className="relative grid grid-cols-4 rounded-full border border-border bg-card p-1">
                    <span aria-hidden className="absolute bottom-1 left-1 top-1 w-[calc(25%-2px)] rounded-full bg-primary shadow-[0_8px_20px_-8px_rgb(var(--nx-primary-rgb)/0.7)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{ transform: `translateX(${["none", "lock", "lock-trail", "trail-sl"].indexOf(form.tab) * 100}%)` }} />
                    {([["none", "None"], ["lock", "Lock"], ["lock-trail", "Lock & Trail"], ["trail-sl", "Trail SL"]] as [TrailTab, string][]).map(([k, label]) => (
                      <button key={k} type="button" onClick={() => setForm({ ...form, tab: k })}
                        className={`relative z-10 rounded-full px-2 py-2 text-[12px] font-semibold transition-colors duration-300 ${form.tab === k ? "text-white" : "text-body hover:text-primary"}`}>{label}</button>
                    ))}
                  </div>
                  {lockOn && (
                    <div className="nx-fade-up mt-3 grid grid-cols-2 gap-3">
                      <label className="text-[12px] font-medium text-body">If profit reaches (₹)
                        <input className={`${inputCls} bg-card!`} type="number" min={0} value={form.lockTrigger} onChange={e => setForm({ ...form, lockTrigger: e.target.value })} />
                      </label>
                      <label className="text-[12px] font-medium text-body">Lock profit at (₹)
                        <input className={`${inputCls} bg-card!`} type="number" min={0} value={form.lockProfit} onChange={e => setForm({ ...form, lockProfit: e.target.value })} />
                      </label>
                    </div>
                  )}
                  {(form.tab === "lock-trail" || form.tab === "trail-sl") && (
                    <div className="nx-fade-up mt-3 grid grid-cols-2 gap-3">
                      <label className="text-[12px] font-medium text-body">For every profit increase of (₹)
                        <input className={`${inputCls} bg-card!`} type="number" min={0} value={form.trailEvery} onChange={e => setForm({ ...form, trailEvery: e.target.value })} />
                      </label>
                      <label className="text-[12px] font-medium text-body">{form.tab === "trail-sl" ? "Tighten SL by (₹)" : "Trail locked profit by (₹)"}
                        <input className={`${inputCls} bg-card!`} type="number" min={0} value={form.trailBy} onChange={e => setForm({ ...form, trailBy: e.target.value })} />
                      </label>
                    </div>
                  )}
                  {form.tab === "trail-sl" && !form.stopLoss && <p className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-[12px] text-amber-600 dark:text-amber-400">Trail SL ku Stop Loss value venum (atha thaan tighten pannum).</p>}
                  {lockOn && form.target && <p className="mt-3 rounded-xl bg-primary/10 px-3 py-2 text-[12px] text-body">Profit Target ah thottaa square off; athukku munnadi profit kuranja locked floor la square off.</p>}
                </div>
                {armed && existing && (
                  <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-300">Now: peak {fmtMoney(existing.peak_pnl)}{existing.trailing_activated ? ` · floor ${fmtMoney(existing.current_floor)}` : ""}</p>
                )}
                {riskError && <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-[13px] text-red-500">{riskError}</p>}
              </div>
              <div className="mt-4 flex justify-between gap-2 rounded-b-3xl border-t border-border bg-surface-alt/40 px-6 py-4">
                <div>{armed && <button type="button" className="nx-btn nx-btn-danger h-10 px-5 text-[13px]" onClick={disableRisk} disabled={riskBusy}>Disable</button>}</div>
                <div className="flex gap-2">
                  <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setRiskTarget(null)}>Cancel</button>
                  <button type="button" className="nx-btn nx-btn-primary h-10 px-7 text-[13px]" onClick={saveRisk} disabled={riskBusy}>{riskBusy ? "Saving…" : "Save"}</button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ── Square-off confirm ── */}
      <Modal isOpen={!!confirm} onClose={() => !confirmBusy && setConfirm(null)} className="m-4 max-w-[440px]">
        {confirm && (
          <div className="p-6">
            <h2 className="font-heading text-xl font-bold text-heading">{confirm.scope === "all" || confirm.scope === "broker" ? "Overall Square Off" : "Square Off"}</h2>
            <p className="mt-2 text-[13px] text-body">
              Square off {confirm.label} on AlgoTest ({env === "live" ? <b className="text-red-500">LIVE</b> : "Forward test"})?
            </p>
            {confirmError && <p className="mt-3 text-[13px] text-red-500">{confirmError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setConfirm(null)} disabled={confirmBusy}>Cancel</button>
              <button type="button" className="nx-btn nx-btn-danger-solid h-10 px-6 text-[13px]" onClick={doSquareOff} disabled={confirmBusy}>{confirmBusy ? "Squaring off…" : "Square Off"}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Archived list ── */}
      <Modal isOpen={archivedOpen} onClose={() => setArchivedOpen(false)} className="m-4 max-w-[640px]">
        <div className="p-6">
          <h2 className="font-heading text-xl font-bold text-heading">Archived — {env === "live" ? "Live" : "Forward test"}</h2>
          <p className="mt-1 text-[12px] text-body">Ithu ellaam MTM la count aagaathu. Unarchive pannina thirumba page laiyum MTM laiyum varum.</p>
          <div className="mt-4 max-h-[420px] overflow-y-auto divide-y divide-border border border-border rounded-lg">
            {archivedList.length === 0 && <div className="px-4 py-6 text-center text-[13px] text-muted">Archived strategies illa.</div>}
            {archivedList.map(a => (
              <div key={a.execution_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-heading">{a.name || a.execution_id}</div>
                  <div className="text-[11px] text-muted">{[a.group_name, a.broker_name].filter(Boolean).join(" • ")} · archived {a.archived_at ? new Date(a.archived_at).toLocaleString() : "-"}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {a.mtm_at_archive != null && <span className="text-[13px] font-semibold tabular-nums" style={{ color: pnlColor(a.mtm_at_archive) }}>{fmtMoney(a.mtm_at_archive)}</span>}
                  <button type="button" className={btnOutline} onClick={() => doUnarchive(a.execution_id)}>Unarchive</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" className="nx-btn nx-btn-outline h-10 px-5 text-[13px]" onClick={() => setArchivedOpen(false)}>Close</button>
          </div>
        </div>
      </Modal>
    </>
  );
}
