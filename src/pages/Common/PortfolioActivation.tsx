import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import { useAuth } from "../../context/AuthContext";
import { useSubscription } from "../../context/SubscriptionContext";
import { AlgoTradeBuyLimitModal } from "../../components/algotrade/AlgoTradeBuyLimitModal";
import { AlgoTradeWalletModal } from "../../components/algotrade/AlgoTradeWalletModal";
import { AlgoTradeStatsBar } from "../../components/algotrade/AlgoTradeStatsBar";
import { Dropdown } from "../../components/ui/dropdown/Dropdown";
import { DropdownItem } from "../../components/ui/dropdown/DropdownItem";
import EditExecutionModal from "../../components/algotrade/EditExecutionModal";
import { isDeltaUnderlying } from "../../utils/deltaPnl";

// Same mapping api.py's ACTIVATION_MODE_TO_ALGOTRADE_TIER uses server-side — this page's
// :status URL param ("live"/"fast-forward"/"forward-test") uses hyphens, AlgoTradeStatsBar's
// tier prop (and algoTierBalances' keys) use underscores.
const ACTIVATION_MODE_TO_TIER: Record<string, "live_trade" | "fast_forward" | "forward_test"> = {
  "live": "live_trade",
  "fast-forward": "fast_forward",
  "forward-test": "forward_test",
};

const API_BASE    = import.meta.env.VITE_API_BASE_URL as string;

// ─── Types ────────────────────────────────────────────────────────────────────

interface BrokerConfig { _id: string; name: string; broker_type: string; user_id?: string; }

interface PreparedStrategy {
  source_strategy_id: string;
  assigned_strategy_id: string;
  number_of_executions: number;
  ticker?: string;
  trade_portfolio_id?: string;
  trade_index?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// creation_ts/last_activation_ts are pure audit-trail "record created/touched at"
// stamps, never compared against entry_time/exit_time — safe to send as a real
// UTC instant. toISOString() already gives '2026-08-31T07:38:30.075Z' natively,
// instead of the old local-getters + fake-microsecond-padding hack which quietly
// mislabeled browser-local wall clock as if it were UTC.
function formatActivationTs(d: Date): string {
  return d.toISOString();
}

function parseTimeTo24hHMS(timeStr: string): string {
  // "09:15 AM" / "09:15 PM" → "09:15:59" / "21:15:59"
  const ampm = timeStr.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = ampm[2];
    const period = ampm[4].toUpperCase();
    if (period === "PM" && h !== 12) h += 12;
    if (period === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${m}:59`;
  }
  // "09:15" or "09:15:30" → "09:15:59"
  const hm = timeStr.match(/^(\d{2}:\d{2})(?::\d{2})?$/);
  if (hm) return `${hm[1]}:59`;
  return timeStr;
}

// baseDate/current_datetime is now sent as true UTC (see nowIsoTs/formatUtcTs
// in FastForward.tsx/ForwardTest.tsx). Taking its date substring directly
// would be wrong for the ~5.5h window around IST midnight (UTC 18:30-23:59),
// where the UTC calendar date and the IST one differ — a strategy activated
// then would get entry_time/exit_time built for the wrong trading day. So
// convert to the IST calendar date first, before combining with the IST
// Hour:Minute entry/exit time below.
function istDateFromUtcIsoLike(value: string): string {
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const withZone = /Z$|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`;
  const parsed = new Date(withZone);
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 10);
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftDateStr(dateStr: string, days: number): string {
  const [y, mo, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

// dayOffset: crypto trades 24/7 with no NSE-style same-day session — an
// overnight window (e.g. entry 19:00 -> exit 09:00) needs its exit_time on
// the NEXT calendar day, not "9 AM earlier the same day" (which would put
// exit before entry). NSE strategies never pass a non-zero offset here,
// since entry/exit are always same-day market hours.
function buildStrategyDateTime(baseDate: string, timeStr: string, dayOffset = 0): string {
  if (!timeStr) return "";
  // already full datetime "2025-11-03 09:15:59"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(timeStr)) return timeStr;
  const istDate = istDateFromUtcIsoLike(baseDate || new Date().toISOString());
  const datePart = dayOffset ? shiftDateStr(istDate, dayOffset) : istDate;
  return `${datePart} ${parseTimeTo24hHMS(timeStr)}`;
}

// entry_time/exit_time are always NSE market-hour clock times (e.g. "09:40:59"),
// i.e. IST wall clock (UTC+5:30) regardless of the browser's own timezone — NSE
// market hours don't move just because the trader opened this page from a
// different zone. buildStrategyDateTime() above only stitches date+time together
// in that IST wall-clock reading; this does the actual IST->UTC shift (handling
// day rollover automatically via Date arithmetic) so what goes over the wire is
// a real UTC instant ('...Z'), matching every other timestamp this app now sends.
function istWallClockToUtcIso(istDateTime: string): string {
  const m = istDateTime.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) return istDateTime;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  return new Date(Date.UTC(y, mo - 1, d, h, mi, s) - IST_OFFSET_MS).toISOString();
}

const ALL_DAYS = ["M", "T", "W", "Th", "F", "Sa", "Su"] as const;
type Day = (typeof ALL_DAYS)[number];

/** Today's weekday chip code ("M".."Su") in the browser's local time. */
function todayDayCode(): Day {
  return (["Su", "M", "T", "W", "Th", "F", "Sa"] as const)[new Date().getDay()];
}
type FilterMode = "Weekdays" | "DTE";

interface StrategyRow {
  id: string; name: string; underlying: string; product: string;
  entry_time: string; exit_time: string;
  weekdays: Day[]; dte: number[];
  qty_multiplier: number; slippage: number; checked: boolean;
}
interface PortfolioData {
  _id?: string; name?: string; qty_multiplier?: number; is_weekdays?: boolean;
  strategies?: Array<{
    _id?: string; id?: string; name?: string; underlying?: string; product?: string;
    entry_time?: string; exit_time?: string; weekdays?: Day[]; dte?: number[];
    qty_multiplier?: number; slippage?: number; checked?: boolean;
  }>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt12h(hour: number, minute: number): string {
  const ampm = hour >= 12 ? "PM" : "AM";
  const h    = hour % 12 || 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`;
}

function extractTimeFromIndicators(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as Record<string, unknown>;
  if (n.IndicatorName === "IndicatorType.TimeIndicator") {
    const p = n.Parameters as { Hour?: number; Minute?: number } | undefined;
    if (p?.Hour != null) return fmt12h(Number(p.Hour), Number(p.Minute ?? 0));
  }
  if (n.Value && !Array.isArray(n.Value)) return extractTimeFromIndicators(n.Value);
  if (Array.isArray(n.Value)) {
    for (const child of n.Value) { const t = extractTimeFromIndicators(child); if (t) return t; }
  }
  return "";
}

// Avatar color palette — deterministic by string hash
const AVATAR_COLORS = [
  { bg: "bg-primary/10",   text: "text-primary"   },
  { bg: "bg-red-500/10",   text: "text-red-600"   },
  { bg: "bg-primary/10",   text: "text-primary"   },
  { bg: "bg-amber-500/10", text: "text-amber-600" },
  { bg: "bg-primary/10", text: "text-primary" },
  { bg: "bg-emerald-500/10",  text: "text-emerald-600"  },
  { bg: "bg-red-500/10",    text: "text-red-600"    },
  { bg: "bg-primary/10",    text: "text-primary"    },
];

function avatarColor(idx: number) { return AVATAR_COLORS[idx % AVATAR_COLORS.length]; }

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// ─── Main ─────────────────────────────────────────────────────────────────────

interface PortfolioActivationProps {
  // Algo Trade 2.0 (real crypto orders): list only Delta Exchange brokers.
  deltaBrokersOnly?: boolean;
  portfolioId?: string;
  status?: string;
  currentDatetime?: string;
  embedded?: boolean;
  onClose?: () => void;
  // Override for the broker-list + strategy-detail GETs below only (same
  // pattern as StrategySetupModal.tsx's own apiBase prop) — lets
  // FastForward2.tsx (algo-2_0, port 8010) point just those two calls at its
  // own backend while reusing this exact page/modal unchanged; the routed
  // page (old /portfolio/activation/... path) omits it and keeps hitting
  // API_BASE (8000) as before.
  apiBase?: string;
  // Selection-only mode (StraddleAlertButton.tsx's "activate on trigger"):
  // same screen, but the bottom button hands the ticked rows + broker back
  // to the caller instead of activating now.
  onSelect?: (selection: PortfolioActivationSelection) => void;
  selectLabel?: string;
  // Auto Activate setup: today's selection may legitimately be empty (the
  // strategies run on other days), so don't require a ticked row.
  allowEmptySelection?: boolean;
  // Auto Activate setup: every strategy starts ticked (each day's run picks
  // that day's own strategies) except the ones the user excluded before.
  checkAllRows?: boolean;
  initialUncheckedIds?: string[];
}

export interface PortfolioActivationSelection {
  portfolioId: string;
  portfolioName: string;
  broker: { _id: string; name: string };
  slippagePct: number;
  // qty_multiplier is final: row qty × portfolio qty.
  strategies: { id: string; name: string; qty_multiplier: number }[];
  // Every row (ticked or not), same final qty — Auto Activate picks each
  // day's strategies itself.
  allStrategies: { id: string; name: string; qty_multiplier: number }[];
  portfolioQty: number;
}

export default function PortfolioActivation({
  portfolioId: propPortfolioId, status: propStatus, currentDatetime: propCurrentDatetime, embedded = false, onClose,
  apiBase = API_BASE, onSelect, selectLabel = "Use Selected", deltaBrokersOnly = false, allowEmptySelection = false, checkAllRows = false, initialUncheckedIds,
}: PortfolioActivationProps = {}) {
  const params = useParams<{
    portfolioId: string; status: string; currentDatetime: string;
  }>();
  const portfolioId = propPortfolioId ?? params.portfolioId;
  const status = propStatus ?? params.status;
  const currentDatetime = propCurrentDatetime ?? params.currentDatetime;
  const navigate = useNavigate();
  const { token } = useAuth();
  const { refresh: refreshSubscription } = useSubscription();

  const activationMode  = status ?? "fast-forward";
  const decodedDatetime = decodeURIComponent(currentDatetime ?? "");

  const [portfolioName, setPortfolioName] = useState("");
  const [rows, setRows]                   = useState<StrategyRow[]>([]);
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState("");
  const [activating, setActivating]       = useState(false);
  const [saving, setSaving]               = useState(false);
  const [toast, setToast]                 = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [filterMode, setFilterMode]       = useState<FilterMode>("Weekdays");
  const [portfolioQty, setPortfolioQty]   = useState(1);
  // Slippage % for THIS activation only (default 0) — applied by the backend
  // to every entry and exit fill price of the strategies activated here.
  const [slippagePct, setSlippagePct]     = useState("0");
  const [search, setSearch]               = useState("");
  const [brokers, setBrokers]             = useState<BrokerConfig[]>([]);
  const [selectedBroker, setSelectedBroker] = useState<BrokerConfig | null>(null);
  const [brokerError, setBrokerError]     = useState(false);
  const [buyLimitOpen, setBuyLimitOpen]   = useState(false);
  // What actually triggered the buy-limit popup — so it can tell the user their current
  // balance for *this* tier and exactly how many more slots this activation needs, instead
  // of just dropping them into the generic "pick a plan" screen with no numbers at all.
  const [buyLimitContext, setBuyLimitContext] = useState<{ tier: string; currentlyRunning: number; tierBalance: number; needed: number } | null>(null);
  const [walletOpen, setWalletOpen]       = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [editExecutionStrategyId, setEditExecutionStrategyId] = useState<string | null>(null);
  const toastRef      = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type });
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    fetch(`${apiBase}/broker-configurations?broker_type=${encodeURIComponent(activationMode)}`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then((data: { records?: BrokerConfig[] }) => {
        const list = Array.isArray(data?.records) ? data.records : [];
        setBrokers(deltaBrokersOnly ? list.filter((b: { name?: string; broker?: string; broker_name?: string }) => /delta/i.test(`${b.name ?? ""} ${b.broker ?? ""} ${b.broker_name ?? ""}`)) : list);
      })
      .catch(() => setBrokers([]));
  }, [activationMode, apiBase]);


  useEffect(() => {
    if (!portfolioId) return;
    setLoading(true);
    fetch(`${apiBase}/portfolio/${encodeURIComponent(portfolioId)}`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(async (data: ({ portfolio?: PortfolioData } & PortfolioData)) => {
        const p: PortfolioData = data?.portfolio ?? data ?? {};
        setPortfolioName(p.name ?? "Portfolio");
        setPortfolioQty(p.qty_multiplier ?? 1);
        setFilterMode(p.is_weekdays === false ? "DTE" : "Weekdays");

        // Weekdays mode: only strategies scheduled for TODAY start checked —
        // the rest start unchecked (they're not meant to run today). The
        // user can still tick any of them by hand; a checked row is
        // activated now regardless of its weekdays.
        const weekdayMode = p.is_weekdays !== false;
        const today = todayDayCode();
        const baseRows: StrategyRow[] = (p.strategies ?? []).map(s => ({
          id: String(s._id ?? s.id ?? ""),
          name: s.name ?? "Untitled",
          underlying: s.underlying ?? "NIFTY",
          product: s.product ?? "INTRADAY",
          entry_time: s.entry_time ?? "",
          exit_time: s.exit_time ?? "",
          weekdays: s.weekdays ?? ["M", "T", "W", "Th", "F"],
          dte: s.dte ?? [0],
          // Always starts at 1 for every activation — the value picked last
          // time gets saved onto the portfolio, but must not carry over as
          // the next activation's default (the × portfolio Qty still applies).
          qty_multiplier: 1,
          slippage: s.slippage ?? 0,
          checked: checkAllRows
            ? !(initialUncheckedIds ?? []).includes(String(s._id ?? s.id ?? ""))
            : weekdayMode
              ? (s.weekdays ?? ["M", "T", "W", "Th", "F"]).includes(today)
              : s.checked !== false,
        }));
        setRows(baseRows);

        const results = await Promise.all(
          baseRows.map(row =>
            row.id
              ? fetch(`${apiBase}/strategy/${encodeURIComponent(row.id)}`)
                  .then(r => r.ok ? r.json() : null).catch(() => null)
              : Promise.resolve(null)
          )
        );
        setRows(prev => prev.map((row, i) => {
          const detail = results[i];
          if (!detail) return row;
          const fc  = detail?.full_config?.strategy ?? {};
          const et  = row.entry_time || detail.entry_time || extractTimeFromIndicators(fc.EntryIndicators) || "";
          const xt  = row.exit_time  || detail.exit_time  || extractTimeFromIndicators(fc.ExitIndicators)  || "";
          return { ...row, name: detail.name ?? row.name, underlying: detail.underlying ?? row.underlying, entry_time: et, exit_time: xt };
        }));
      })
      .catch(() => setError("Failed to load portfolio."))
      .finally(() => setLoading(false));
    return () => { if (toastRef.current) clearTimeout(toastRef.current); };
  }, [portfolioId, apiBase]);

  // ── derived
  // Strategies set to run TODAY (today's weekday chip selected) are listed
  // first, so it's obvious which ones this activation will actually trade;
  // everything else keeps its portfolio order below them.
  const todayDay: Day = todayDayCode();
  const runsToday = (r: StrategyRow) => r.weekdays.includes(todayDay);
  const filteredRows = rows
    .filter(r => !search || r.name.toLowerCase().includes(search.toLowerCase()) || r.underlying.toLowerCase().includes(search.toLowerCase()))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => filterMode === "Weekdays" ? (Number(runsToday(b.r)) - Number(runsToday(a.r))) || (a.i - b.i) : a.i - b.i)
    .map(({ r }) => r);
  const selectedRows = rows.filter(r => r.checked);
  const allChecked   = rows.length > 0 && rows.every(r => r.checked);
  const someChecked  = rows.some(r => r.checked) && !allChecked;

  // ── handlers
  const toggleAll  = () => setRows(p => p.map(r => ({ ...r, checked: !allChecked })));
  const toggleRow  = (id: string) => setRows(p => p.map(r => r.id === id ? { ...r, checked: !r.checked } : r));
  const changeGQty = (d: number) => setPortfolioQty(p => Math.max(1, p + d));
  const changeRQty = (id: string, d: number) => setRows(p => p.map(r => r.id !== id ? r : { ...r, qty_multiplier: Math.max(1, r.qty_multiplier + d) }));
  const setRQty = (id: string, v: number) => setRows(p => p.map(r => r.id !== id ? r : { ...r, qty_multiplier: v }));
  const toggleDay  = (id: string, day: Day) => setRows(p => p.map(r => {
    if (r.id !== id) return r;
    const has = r.weekdays.includes(day);
    return { ...r, weekdays: has ? r.weekdays.filter(d => d !== day) : [...r.weekdays, day] };
  }));

  const handleSave = async () => {
    if (!portfolioId) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/portfolio/save`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          portfolio_id: portfolioId, name: portfolioName,
          strategy_ids: rows.map(r => r.id),
          strategies: rows.map(r => ({ id: r.id, checked: r.checked, qty_multiplier: r.qty_multiplier, slippage: r.slippage, weekdays: r.weekdays, dte: r.dte })),
          qty_multiplier: portfolioQty, is_weekdays: filterMode === "Weekdays",
        }),
      });
      if (!res.ok) throw new Error();
      showToast("Portfolio updated successfully.");
    } catch { showToast("Failed to update portfolio", "error"); }
    finally { setSaving(false); }
  };

  const handleActivate = async () => {
    if (!selectedBroker) { setBrokerError(true); showToast("Please select broker.", "error"); return; }
    if (selectedRows.length === 0 && !(onSelect && allowEmptySelection)) { showToast("Select at least one strategy to activate.", "error"); return; }
    if (onSelect) {
      onSelect({
        portfolioId: portfolioId ?? "",
        portfolioName,
        broker: { _id: selectedBroker._id, name: selectedBroker.name },
        slippagePct: Math.max(0, Number(slippagePct) || 0),
        strategies: selectedRows.map(r => ({ id: r.id, name: r.name, qty_multiplier: r.qty_multiplier * portfolioQty })),
        allStrategies: rows.map(r => ({ id: r.id, name: r.name, qty_multiplier: r.qty_multiplier * portfolioQty })),
        portfolioQty,
      });
      return;
    }
    setActivating(true);
    try {
      // Step 0: check credits vs. currently-running strategies for this tier
      // *before* preparing/activating anything — so an over-limit attempt
      // shows the buy-limit popup immediately instead of only finding out
      // after prepare-activation has already written executed_strategies rows.
      const statusRes = await fetch(`${apiBase}/algotrade/subscription/deploy-status/${encodeURIComponent(activationMode)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (statusRes.ok) {
        const deployStatus = await statusRes.json() as { tier: string | null; tier_balance: number; currently_running: number };
        if (deployStatus.tier && deployStatus.currently_running + selectedRows.length > deployStatus.tier_balance) {
          showToast(
            `Deploy limit reached: ${deployStatus.currently_running}/${deployStatus.tier_balance} strategies already running on this plan. ` +
            `Buy more credits to activate ${selectedRows.length} more.`,
            "error",
          );
          setBuyLimitContext({
            tier: deployStatus.tier,
            currentlyRunning: deployStatus.currently_running,
            tierBalance: deployStatus.tier_balance,
            needed: (deployStatus.currently_running + selectedRows.length) - deployStatus.tier_balance,
          });
          setBuyLimitOpen(true);
          return;
        }
      }

      // Step 1: prepare-activation — assigns executed strategy IDs server-side
      const prepareRes = await fetch(`${apiBase}/portfolio/prepare-activation`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          portfolio_id: portfolioId,
          activation_mode: activationMode,
          current_datetime: decodedDatetime || undefined,
          strategies: selectedRows.map(r => ({
            strategy_id: r.id,
            name: r.name,
            broker: selectedBroker._id,
            qty_multiplier: r.qty_multiplier * portfolioQty,
            ticker: r.underlying?.toUpperCase() ?? "NIFTY",
          })),
        }),
      });
      if (!prepareRes.ok) { const d = await prepareRes.json().catch(() => ({})); throw new Error((d as { detail?: string }).detail || "Failed to prepare activation"); }
      const prepareData = await prepareRes.json() as { portfolio_id?: string; trade_portfolio_id?: string; executed_strategies?: PreparedStrategy[] };
      const executedStrategies: PreparedStrategy[] = Array.isArray(prepareData?.executed_strategies) ? prepareData.executed_strategies : [];
      if (!executedStrategies.length) throw new Error("Prepared strategy data missing");

      // Step 2: build full trade payload matching activation-curl-request format
      const activationNow = new Date();
      const nowTs = formatActivationTs(activationNow);
      const groupHex = Date.now().toString(16) + Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0");
      const sharedGroupId = `exec_${groupHex}group`;

      const trades = selectedRows.map(r => {
        const prepared = executedStrategies.find(e => e.source_strategy_id === r.id);
        const assignedId = prepared?.assigned_strategy_id ?? r.id;
        const execId = `exec_${groupHex}${r.id.slice(-8)}`;
        const ticker = r.underlying?.toUpperCase() ?? "NIFTY";
        const tradePortfolioId = String(prepared?.trade_portfolio_id ?? prepareData?.trade_portfolio_id ?? "").trim();
        if (!tradePortfolioId) throw new Error(`Prepared trade portfolio id missing for ${r.name}`);
        // Crypto's exit clock time can be numerically earlier than entry's
        // (e.g. entry 19:00 -> exit 09:00 next morning) — see
        // buildStrategyDateTime's dayOffset param.
        const entryHHMM = parseTimeTo24hHMS(r.entry_time || "").slice(0, 5);
        const exitHHMM  = parseTimeTo24hHMS(r.exit_time || "").slice(0, 5);
        const exitDayOffset = isDeltaUnderlying(ticker) && entryHHMM && exitHHMM && exitHHMM < entryHHMM ? 1 : 0;
        const entryTime = istWallClockToUtcIso(buildStrategyDateTime(decodedDatetime, r.entry_time));
        const exitTime  = istWallClockToUtcIso(buildStrategyDateTime(decodedDatetime, r.exit_time, exitDayOffset));

        return {
          _id: execId,
          active_on_server: true,
          activation_mode: activationMode,
          broker: selectedBroker._id,
          broker_type: selectedBroker.broker_type,
          check_after_ts: entryTime,
          config: { Ticker: ticker },
          creation_ts: nowTs,
          entry_time: entryTime,
          exit_time: exitTime,
          external_start: null,
          free_execution: false,
          is_ra_algo: false,
          is_shared: false,
          last_activation_ts: nowTs,
          legs: [],
          name: r.name,
          portfolio: { group_id: sharedGroupId, group_name: portfolioName, portfolio: portfolioId, trade_portfolio: tradePortfolioId },
          reentry_time_restriction: null,
          skip_initial_candles: 0,
          status: "StrategyStatus.Live_Running",
          trade_status: 1,
          strategy_id: assignedId,
          ticker,
          trade_portfolio_id: tradePortfolioId,
          trade_index: String(prepared?.trade_index ?? ticker).trim().toUpperCase(),
          source_strategy_id: r.id,
          executed_strategy_id: assignedId,
          number_of_executions: prepared?.number_of_executions ?? 1,
        };
      });

      // Step 3: activate
      const res = await fetch(`${apiBase}/portfolio/activate`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          portfolio_id: portfolioId,
          activation_mode: activationMode,
          current_datetime: decodedDatetime || undefined,
          slippage_pct: Math.max(0, Number(slippagePct) || 0),
          trades,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({})) as {
          detail?: { error?: string; message?: string; tier?: string; tier_balance?: number; currently_running?: number; requested?: number } | string;
        };
        if (res.status === 402 && typeof d.detail === "object" && d.detail?.error === "algotrade_tier_limit_exceeded") {
          showToast(d.detail.message || "Deploy limit reached. Buy more credits to activate more strategies.", "error");
          if (d.detail.tier != null && d.detail.tier_balance != null && d.detail.currently_running != null && d.detail.requested != null) {
            setBuyLimitContext({
              tier: d.detail.tier,
              currentlyRunning: d.detail.currently_running,
              tierBalance: d.detail.tier_balance,
              needed: (d.detail.currently_running + d.detail.requested) - d.detail.tier_balance,
            });
          }
          setBuyLimitOpen(true);
          return;
        }
        const detailMsg = typeof d.detail === "string" ? d.detail : (d.detail as { message?: string } | undefined)?.message;
        throw new Error(detailMsg || "Activation failed");
      }
      showToast("Activated successfully!");
      refreshSubscription();
      if (embedded) onClose?.(); else navigate(-1);
    } catch (err) { showToast((err as Error).message || "Activation failed. Please try again.", "error"); }
    finally { setActivating(false); }
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      {!embedded && <PageMeta title={`${portfolioName || "Portfolio"} Activation`} description="Activate portfolio strategies" />}

      <div className="relative min-h-screen bg-surface-alt/60">

        {/* ── Top toolbar (identity + portfolio settings + stats/actions, one row) ── */}
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-4 border-b border-border bg-card px-5 py-3 shadow-sm">
          {/* Identity */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button type="button" onClick={() => (embedded ? onClose?.() : navigate(-1))}
              className="shrink-0 text-muted hover:text-heading transition-colors">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 15.75L3 12m0 0l3.75-3.75M3 12h18" />
              </svg>
            </button>
            <span className="text-[17px] font-semibold text-heading truncate">
              {loading ? "Loading…" : (portfolioName || "Portfolio")}
            </span>
            {decodedDatetime && (
              <span className="hidden md:inline text-[11px] text-muted bg-surface-alt px-2 py-0.5 rounded">{decodedDatetime}</span>
            )}
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-primary/10 border border-primary/25 text-[11px] font-medium text-primary">{activationMode}</span>
          </div>

          <div className="hidden lg:block w-px h-6 bg-surface-alt shrink-0" />

          {/* Portfolio settings */}
          <div className="flex flex-wrap items-center gap-3 min-w-0" aria-label="Overall portfolio settings">
            {/* Qty stepper */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[12px] text-muted">Qty</span>
              <div className="flex items-center rounded-lg border border-border bg-surface-alt/60 overflow-hidden">
                <button onClick={() => changeGQty(-1)} disabled={portfolioQty <= 1}
                  className="w-7 h-7 flex items-center justify-center text-muted hover:bg-surface-alt disabled:opacity-40 border-r border-border font-medium">−</button>
                <QtyInput value={portfolioQty} onChange={setPortfolioQty} ariaLabel="Portfolio quantity multiplier"
                  className="w-14 h-7 bg-card text-center text-[13px] font-semibold text-heading outline-none focus:ring-2 focus:ring-inset focus:ring-primary" />
                <button onClick={() => changeGQty(1)}
                  className="w-7 h-7 flex items-center justify-center text-muted hover:bg-surface-alt disabled:opacity-40 border-l border-border font-medium">+</button>
              </div>
            </div>
            {/* Broker dropdown */}
            <div className="flex flex-col gap-0.5 shrink-0">
              <select
                value={selectedBroker?._id ?? ""}
                onChange={e => { setSelectedBroker(brokers.find(b => b._id === e.target.value) ?? null); setBrokerError(false); }}
                className={`px-2 py-1.5 rounded-lg border text-[12px] text-body bg-card outline-none focus:ring-1 transition-colors ${brokerError ? "border-red-500 focus:ring-red-500/30" : "border-border focus:border-primary focus:ring-primary/25"}`}
              >
                <option value="">Select Broker</option>
                {brokers.map(b => (
                  <option key={b._id} value={b._id}>{b.name}</option>
                ))}
              </select>
              {brokerError && <span className="text-[11px] text-red-500">Please select broker</span>}
            </div>
            {/* Edit portfolio btn */}
            <button type="button"
              onClick={() => portfolioId && window.open(`/portfolio/${portfolioId}`, "_blank")}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary text-primary text-[12px] font-semibold hover:bg-primary hover:text-white transition-colors">
              Edit Portfolio
            </button>
            {/* Slippage % — this activation only; entry/exit fills only. */}
            <label className="shrink-0 inline-flex items-center gap-1.5 text-[12px] text-muted">
              Slippage
              <span className="inline-flex items-center rounded-lg border border-border overflow-hidden">
                <input type="text" inputMode="decimal" aria-label="Slippage percent"
                  value={slippagePct}
                  onChange={e => setSlippagePct(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 6))}
                  onBlur={() => setSlippagePct(String(Math.max(0, Number(slippagePct) || 0)))}
                  onFocus={e => e.target.select()}
                  className="w-14 h-[30px] px-2 text-center text-[13px] font-semibold text-heading outline-none focus:ring-2 focus:ring-inset focus:ring-primary" />
                <span className="px-2 h-[30px] inline-flex items-center border-l border-border bg-surface-alt/60 text-muted">%</span>
              </span>
            </label>
            {/* Mode toggle */}
            <div className="flex shrink-0 border border-border rounded-lg overflow-hidden text-[12px] font-medium">
              {(["DTE", "Weekdays", "Budget Days"] as const).map((m, i, a) => (
                <button key={m} type="button"
                  onClick={() => (m === "DTE" || m === "Weekdays") && setFilterMode(m as FilterMode)}
                  className={`px-3 py-[5px] transition-colors ${i < a.length - 1 ? "border-r border-border" : ""} ${filterMode === m ? "bg-primary/10 text-primary font-semibold" : "bg-card text-muted hover:bg-surface-alt/60"}`}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Stats + overflow actions, pinned right */}
          <div className="flex items-center gap-3 ml-auto shrink-0">
            <div className="hidden lg:block w-px h-6 bg-surface-alt" />
            <AlgoTradeStatsBar tier={ACTIVATION_MODE_TO_TIER[activationMode] ?? "fast_forward"} />
            <div className="relative">
              <button type="button" onClick={() => setMoreActionsOpen(v => !v)}
                className="dropdown-toggle inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border text-muted hover:bg-surface-alt/60 transition-colors">
                <MoreIcon />
              </button>
              <Dropdown isOpen={moreActionsOpen} onClose={() => setMoreActionsOpen(false)} className="w-40 p-1.5">
                <DropdownItem
                  onItemClick={() => setMoreActionsOpen(false)}
                  baseClassName="flex items-center gap-2 w-full text-left px-3 py-2 rounded-lg text-[13px] text-body hover:bg-surface-alt/60"
                >
                  <DownloadIcon /> PDF
                </DropdownItem>
                <DropdownItem
                  onItemClick={() => setMoreActionsOpen(false)}
                  baseClassName="flex items-center gap-2 w-full text-left px-3 py-2 rounded-lg text-[13px] text-body hover:bg-surface-alt/60"
                >
                  <ExportIcon /> Export
                </DropdownItem>
                <DropdownItem
                  onItemClick={() => setMoreActionsOpen(false)}
                  baseClassName="flex items-center gap-2 w-full text-left px-3 py-2 rounded-lg text-[13px] text-red-500 hover:bg-red-500/10"
                >
                  <TrashIcon /> Delete
                </DropdownItem>
              </Dropdown>
            </div>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 px-4 py-3 rounded-lg border border-red-500/30 bg-red-500/10 text-[13px] text-red-600">{error}</div>
        )}

        {/* ── Body ─────────────────────────────────────────────────────── */}
        <div className="p-5 pb-36">

          {/* ── Recent Orders style card ─────────────────────────────── */}
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">

            {/* Card header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-border">
              <h2 className="text-[16px] font-semibold text-heading">
                Portfolio Strategies
                <span className="ml-2 text-[12px] font-normal text-muted">({filteredRows.length})</span>
              </h2>
              <div className="flex items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                  </svg>
                  <input value={search} onChange={e => setSearch(e.target.value)}
                    placeholder="Search..."
                    className="pl-9 pr-3 py-2 border border-border rounded-lg text-[13px] text-body placeholder:text-muted outline-none focus:border-primary focus:ring-1 focus:ring-primary/25 w-48 transition-all" />
                </div>
                {/* Filter */}
                <button type="button" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-[13px] text-body hover:bg-surface-alt/60 transition-colors font-medium">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" />
                  </svg>
                  Filter
                </button>
              </div>
            </div>

            {/* Table head */}
            <div className="grid grid-cols-[40px_1fr_90px_90px_140px_220px_100px_100px_120px] items-center gap-4 px-5 py-3 border-b border-border bg-card">
              <label className="flex items-center cursor-pointer">
                <input type="checkbox" checked={allChecked}
                  ref={el => { if (el) el.indeterminate = someChecked; }}
                  onChange={toggleAll}
                  className="w-4 h-4 accent-primary cursor-pointer rounded" />
              </label>
              {["Strategy", "Instrument", "Product", "Qty Multiplier", filterMode === "Weekdays" ? "Weekdays" : "DTE", "Entry", "Exit", ""].map((col, i) => (
                <span key={i} className="text-[12px] font-medium text-muted uppercase tracking-wide">{col}</span>
              ))}
            </div>

            {/* Rows */}
            {loading ? (
              <div className="py-16 text-center text-[13px] text-muted">Loading strategies…</div>
            ) : filteredRows.length === 0 ? (
              <div className="py-16 text-center text-[13px] text-muted">No strategies found.</div>
            ) : filteredRows.map((row, idx) => {
              const av = avatarColor(idx);
              return (
                <div key={row.id}
                  className={`grid grid-cols-[40px_1fr_90px_90px_140px_220px_100px_100px_120px] items-center gap-4 px-5 py-[18px] border-b border-border last:border-0 transition-colors ${row.checked ? "bg-primary/10" : "bg-card hover:bg-surface-alt/60"}`}>

                  {/* Checkbox */}
                  <label className="flex items-center cursor-pointer">
                    <input type="checkbox" checked={row.checked} onChange={() => toggleRow(row.id)}
                      className="w-4 h-4 accent-primary cursor-pointer rounded" />
                  </label>

                  {/* Strategy — avatar + name + underlying */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${av.bg}`}>
                      <span className={`text-[12px] font-bold ${av.text}`}>{initials(row.name)}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-heading truncate">{row.name}</p>
                      <p className="text-[12px] text-muted">{row.underlying}</p>
                    </div>
                  </div>

                  {/* Instrument */}
                  <span className="text-[13px] font-semibold text-body tracking-wide">{row.underlying.toUpperCase()}</span>

                  {/* Product */}
                  <span className="text-[13px] text-body">{row.product}</span>

                  {/* Qty multiplier — formula + steppers only */}
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => changeRQty(row.id, -1)} disabled={row.qty_multiplier <= 1}
                      className="w-5 h-5 rounded border border-border text-muted hover:bg-surface-alt disabled:opacity-40 text-[12px] font-semibold flex items-center justify-center transition-colors">−</button>
                    <QtyInput value={row.qty_multiplier} onChange={v => setRQty(row.id, v)} ariaLabel={`${row.name} quantity multiplier`}
                      className="w-12 h-6 rounded border border-border bg-card text-center text-[13px] text-body outline-none focus:ring-1 focus:ring-primary" />
                    <span className="text-muted text-[12px]">×</span>
                    <span className="text-[13px] text-body">{portfolioQty}</span>
                    <span className="text-muted text-[12px]">=</span>
                    <span className="text-[13px] font-bold text-primary">{row.qty_multiplier * portfolioQty}</span>
                    <button onClick={() => changeRQty(row.id, 1)}
                      className="w-5 h-5 rounded border border-border text-muted hover:bg-surface-alt disabled:opacity-40 text-[12px] font-semibold flex items-center justify-center transition-colors">+</button>
                  </div>

                  {/* DTE / Weekdays — separate column */}
                  <div>
                    {filterMode === "Weekdays" ? (
                      <div className="flex items-center gap-[4px]">
                        {ALL_DAYS.map(d => {
                          // Sat/Sun are selectable for crypto (Delta trades 24/7);
                          // NSE strategies keep them disabled.
                          const isWeekday = !["Sa", "Su"].includes(d) || isDeltaUnderlying(row.underlying);
                          const on = isWeekday && row.weekdays.includes(d);
                          return (
                            <button key={d} type="button"
                              onClick={() => isWeekday && toggleDay(row.id, d)}
                              disabled={!isWeekday}
                              className={`inline-flex items-center justify-center w-[26px] h-[26px] rounded-full text-[10px] font-semibold border transition-colors
                                ${on
                                  ? "border-primary bg-card text-primary"
                                  : isWeekday
                                    ? "border-border bg-card text-muted hover:border-primary/25 hover:text-primary"
                                    : "border-border bg-card text-muted cursor-default"}`}>
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[13px] text-muted">{row.dte.length ? row.dte.join(", ") : "0"} DTE</span>
                    )}
                  </div>

                  {/* Entry */}
                  <span className="text-[13px] text-body font-medium">{row.entry_time || "—"}</span>

                  {/* Exit */}
                  <span className="text-[13px] text-body font-medium">{row.exit_time || "—"}</span>

                  {/* Action */}
                  <div className="flex items-center justify-end gap-3">
                    <button type="button" onClick={() => setEditExecutionStrategyId(row.id)}
                      className="text-[12px] text-primary hover:underline font-medium whitespace-nowrap">
                      Edit Config
                    </button>
                    <button type="button" className="text-muted hover:text-red-500 transition-colors">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-[15px] h-[15px]">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Sticky bottom bar ──────────────────────────────────────────── */}
        <div className="fixed bottom-0 left-0 right-0 z-20 bg-card border-t border-border shadow-[0_-2px_12px_rgba(0,0,0,0.06)]">
          <div className="flex items-center justify-between px-5 py-3">
            <p className="text-[12px] text-muted">
              <span className="font-semibold text-body">{selectedRows.length}</span> of {rows.length} strategies selected
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={handleSave} disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border text-[13px] text-body hover:bg-surface-alt/60 transition-colors disabled:opacity-50 font-medium">
                {saving && <Spinner />} Save Changes
              </button>
              <button type="button" onClick={handleActivate}
                disabled={activating || selectedRows.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-primary text-white text-[13px] font-semibold hover:bg-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shadow-sm">
                {activating ? <Spinner /> : (
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                )}
                {onSelect ? selectLabel : "Activate Selected"} ({selectedRows.length})
              </button>
            </div>
          </div>
        </div>

        {/* ── Toast ──────────────────────────────────────────────────────── */}
        {toast && (
          <div className={`fixed bottom-28 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl shadow-xl text-[13px] font-semibold text-white transition-all ${toast.type === "error" ? "bg-red-500" : "bg-emerald-600"}`}>
            {toast.msg}
          </div>
        )}
      </div>

      <AlgoTradeBuyLimitModal isOpen={buyLimitOpen} onClose={() => setBuyLimitOpen(false)} onOpenWallet={() => setWalletOpen(true)} context={buyLimitContext} />
      <AlgoTradeWalletModal isOpen={walletOpen} onClose={() => setWalletOpen(false)} />

      {editExecutionStrategyId && (
        <EditExecutionModal
          strategyId={editExecutionStrategyId}
          strategyName={rows.find(r => r.id === editExecutionStrategyId)?.name ?? "Strategy"}
          portfolioId={portfolioId ?? ""}
          activationMode={activationMode}
          onClose={() => setEditExecutionStrategyId(null)}
        />
      )}
    </>
  );
}

// ─── Shared UI atoms ──────────────────────────────────────────────────────────

// Typeable quantity box (min 1, no upper limit) — can be empty mid-edit,
// snaps back to the last valid value on blur.
function QtyInput({ value, onChange, className, ariaLabel }: {
  value: number; onChange: (v: number) => void; className?: string; ariaLabel?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <input type="text" inputMode="numeric" aria-label={ariaLabel} value={text}
      onChange={e => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
        setText(digits);
        if (digits) onChange(Math.max(1, Number(digits)));
      }}
      onBlur={() => setText(String(value))}
      onFocus={e => e.target.select()}
      className={className} />
  );
}

function Spinner() {
  return <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin inline-block" />;
}

function MoreIcon() {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4"><path d="M12 6.75a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM12 13.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM12 20.25a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" /></svg>;
}

function DownloadIcon() {
  return <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>;
}

function ExportIcon() {
  return <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15" /></svg>;
}

function TrashIcon() {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4"><path fillRule="evenodd" d="M16.5 4.478v.227a48.816 48.816 0 013.878.512.75.75 0 11-.256 1.478l-.209-.035-1.005 13.07a3 3 0 01-2.991 2.77H8.084a3 3 0 01-2.991-2.77L4.087 6.66l-.209.035a.75.75 0 01-.256-1.478A48.567 48.567 0 017.5 4.705v-.227c0-1.564 1.213-2.9 2.816-2.951a52.662 52.662 0 013.369 0c1.603.051 2.815 1.387 2.815 2.951zm-6.136-1.452a51.196 51.196 0 013.273 0C14.39 3.05 15 3.684 15 4.478v.113a49.488 49.488 0 00-6 0v-.113c0-.794.609-1.428 1.364-1.452zm-.355 5.945a.75.75 0 10-1.5.058l.347 9a.75.75 0 101.499-.058l-.346-9zm5.48.058a.75.75 0 10-1.498-.058l-.347 9a.75.75 0 001.5.058l.345-9z" clipRule="evenodd" /></svg>;
}
